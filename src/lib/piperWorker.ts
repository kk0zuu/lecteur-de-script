// Worker dédié : téléchargement des voix Piper et synthèse vocale locale.
// Le phonémiseur et le modèle ONNX tournent dans le navigateur (WebAssembly),
// sans serveur ni clé API.
//
// Point clé pour le rythme : le modèle d'une voix n'est chargé qu'une fois,
// puis gardé en mémoire (cache de plusieurs voix). Les demandes sont traitées
// par priorité : la réplique en cours passe avant les répliques préparées
// d'avance, et un saut de réplique vide la file d'attente.
import * as tts from '@diffusionstudio/vits-web';
import { HF_BASE, ONNX_BASE, PATH_MAP, WASM_BASE } from '@diffusionstudio/vits-web';
import { createPiperPhonemize } from 'piper-phonemize';
import * as ort from 'onnxruntime-web';
import { customModelIds, customModelSource, voiceModel } from './voices';
import { filterKnownIds, type ModelPhonemeConfig } from './phonemeIds';

interface Progress {
  loaded: number;
  total: number;
}

type PredictMsg = {
  id: number;
  type: 'predict';
  voiceId: string;
  text: string;
  /** Jeton de lecture : change quand l'utilisateur saute ou arrête. */
  token: number;
  priority: 'high' | 'low';
};

type InMsg =
  | { id: number; type: 'stored' }
  | { id: number; type: 'download'; voiceId: string }
  | { id: number; type: 'preload'; voiceId: string }
  | PredictMsg
  | { id: number; type: 'focus'; token: number };

interface WorkerScope {
  onmessage: ((event: MessageEvent<InMsg>) => void) | null;
  postMessage(message: unknown): void;
}

const ctx = self as unknown as WorkerScope;

// ---------- Modèles ----------

/** Nombre de voix gardées en mémoire (~60 Mo chacune). */
const MODEL_CACHE_LIMIT = 4;

interface ModelConfig extends ModelPhonemeConfig {
  espeak: { voice: string };
  audio: { sample_rate: number };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  speaker_id_map?: Record<string, number>;
}

interface LoadedModel {
  session: ort.InferenceSession;
  config: ModelConfig;
}

const models = new Map<string, Promise<LoadedModel>>();
let ortReady = false;

function setupOrt(): void {
  if (ortReady) return;
  ortReady = true;
  ort.env.allowLocalModels = false;
  ort.env.wasm.numThreads = navigator.hardwareConcurrency || 1;
  ort.env.wasm.wasmPaths = ONNX_BASE;
}

async function opfsDir(create: boolean): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('piper', { create });
}

async function readStoredFile(name: string): Promise<File | null> {
  try {
    const dir = await opfsDir(false);
    const handle = await dir.getFileHandle(name);
    return await handle.getFile();
  } catch {
    return null;
  }
}

async function saveFile(name: string, blob: Blob): Promise<void> {
  try {
    const dir = await opfsDir(true);
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  } catch {
    // Stockage refusé (quota, navigation privée) : le modèle reste utilisable pour la session.
  }
}

async function fetchBlob(url: string, onProgress?: (p: Progress) => void): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Téléchargement impossible (${res.status}).`);
  const total = Number(res.headers.get('Content-Length') ?? 0);
  const reader = res.body?.getReader();
  if (!reader) {
    const blob = await res.blob();
    onProgress?.({ loaded: blob.size, total: total || blob.size });
    return blob;
  }
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.({ loaded, total });
  }
  return new Blob(chunks as BlobPart[], { type: res.headers.get('Content-Type') ?? undefined });
}

async function getFile(name: string, url: string, onProgress?: (p: Progress) => void): Promise<Blob> {
  const stored = await readStoredFile(name);
  if (stored) return stored;
  const blob = await fetchBlob(url, onProgress);
  await saveFile(name, blob);
  return blob;
}

/** Charge le modèle ONNX d'une voix, une seule fois, puis le garde en mémoire. */
function getModel(modelId: string, onProgress?: (p: Progress) => void): Promise<LoadedModel> {
  const existing = models.get(modelId);
  if (existing) {
    // Remettre en tête de cache (ordre d'utilisation).
    models.delete(modelId);
    models.set(modelId, existing);
    return existing;
  }

  const custom = customModelSource(modelId);
  const path = (PATH_MAP as Record<string, string | undefined>)[modelId];
  if (!custom && !path) return Promise.reject(new Error(`Voix inconnue : ${modelId}`));

  const promise = (async () => {
    setupOrt();
    const baseName = custom ? custom.baseName : (path as string).split('/').pop() as string;
    const configUrl = custom ? custom.configUrl : `${HF_BASE}/${path}.json`;
    const onnxUrl = custom ? custom.onnxUrl : `${HF_BASE}/${path}`;
    const cfgBlob = await getFile(`${baseName}.json`, configUrl);
    const config = JSON.parse(await cfgBlob.text()) as ModelConfig;
    const onnx = await getFile(baseName, onnxUrl, onProgress);
    const session = await ort.InferenceSession.create(new Uint8Array(await onnx.arrayBuffer()));
    return { session, config };
  })();

  models.set(modelId, promise);
  promise.catch(() => {
    if (models.get(modelId) === promise) models.delete(modelId);
  });

  // Évincer la voix la moins récente quand le cache est plein.
  while (models.size > MODEL_CACHE_LIMIT) {
    const oldest = models.keys().next().value;
    if (oldest === undefined || oldest === modelId) break;
    const old = models.get(oldest);
    models.delete(oldest);
    void old?.then((m) => m.session.release()).catch(() => undefined);
  }
  return promise;
}

// ---------- Phonèmes et audio ----------

function phonemize(text: string, espeakVoice: string): Promise<number[]> {
  return new Promise<number[]>((resolve, reject) => {
    let done = false;
    let errMsg = '';
    const finish = (ids: number[]) => {
      if (done) return;
      done = true;
      resolve(ids);
    };
    const fail = (message: string) => {
      if (done) return;
      done = true;
      reject(new Error(message || 'Phonémisation impossible.'));
    };

    createPiperPhonemize({
      print: (line: string) => {
        if (done) return;
        try {
          const parsed = JSON.parse(line) as { phoneme_ids?: number[] };
          if (Array.isArray(parsed.phoneme_ids)) finish(parsed.phoneme_ids);
        } catch {
          // Ligne d'information du phonémiseur : on l'ignore.
        }
      },
      printErr: (line: string) => {
        errMsg += line;
      },
      locateFile: (file: string) => {
        if (file.endsWith('.wasm')) return `${WASM_BASE}.wasm`;
        if (file.endsWith('.data')) return `${WASM_BASE}.data`;
        return file;
      },
    })
      .then((mod) => {
        try {
          mod.callMain([
            '-l',
            espeakVoice,
            '--input',
            JSON.stringify([{ text }]),
            '--espeak_data',
            '/espeak-ng-data',
          ]);
        } catch (err) {
          fail(err instanceof Error ? err.message : String(err));
          return;
        }
        // Si callMain s'est terminé sans résultat, on échoue proprement.
        if (!done) {
          setTimeout(() => fail(errMsg.trim()), 0);
        }
      })
      .catch((err) => fail(err instanceof Error ? err.message : String(err)));
  });
}

/** Encode un signal mono flottant [-1, 1] en WAV PCM 16 bits. */
function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Modèles déjà téléchargés : catalogue officiel + modèles communautaires (OPFS). */
async function storedModels(): Promise<string[]> {
  const all = new Set<string>((await tts.stored()) as string[]);
  for (const modelId of customModelIds()) {
    if (all.has(modelId)) continue;
    const src = customModelSource(modelId);
    if (src && (await readStoredFile(src.baseName))) all.add(modelId);
  }
  return [...all];
}

async function synthesize(voiceId: string, text: string, onProgress?: (p: Progress) => void): Promise<Blob> {
  const { modelId, speakerId } = voiceModel(voiceId);
  const { session, config } = await getModel(modelId, onProgress);
  const rawIds = await phonemize(text.trim(), config.espeak.voice);
  const ids = filterKnownIds(rawIds, config);
  if (ids.length === 0) throw new Error('Texte vide.');

  const feeds: Record<string, ort.Tensor> = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, (v) => BigInt(v)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor(
      'float32',
      Float32Array.from([
        config.inference.noise_scale,
        config.inference.length_scale,
        config.inference.noise_w,
      ]),
      [3],
    ),
  };
  if (Object.keys(config.speaker_id_map ?? {}).length > 0) {
    feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(speakerId)]), [1]);
  }

  const output = await session.run(feeds);
  const audio = output.output?.data as unknown as Float32Array | undefined;
  if (!audio || audio.length === 0) throw new Error('Audio vide.');
  // Petit silence au début (inspiration) : le premier mot n'est jamais coupé
  // par la latence de démarrage de la lecture audio.
  const sampleRate = config.audio.sample_rate;
  const leadSamples = Math.round(sampleRate * 0.2);
  const padded = new Float32Array(audio.length + leadSamples);
  padded.set(audio, leadSamples);
  return encodeWav(padded, sampleRate);
}

// ---------- File d'attente ----------

const queue: InMsg[] = [];
let draining = false;
/** Chaîne des préchargements en arrière-plan (hors file de lecture). */
let preloadChain: Promise<void> = Promise.resolve();
/** Jeton de la lecture en cours : seules ses demandes restent dans la file. */
let focusToken = 0;

function skip(id: number): void {
  ctx.postMessage({ id, ok: false, skipped: true, error: 'Demande annulée.' });
}

function throttledProgress(id: number): (p: Progress) => void {
  let last = 0;
  return (p) => {
    const now = Date.now();
    if (now - last > 120 || (p.total > 0 && p.loaded >= p.total)) {
      last = now;
      ctx.postMessage({ id, type: 'progress', loaded: p.loaded, total: p.total });
    }
  };
}

async function handle(msg: Exclude<InMsg, { type: 'focus' }>): Promise<void> {
  const { id } = msg;
  try {
    if (msg.type === 'stored') {
      const ids = await storedModels();
      ctx.postMessage({ id, ok: true, stored: ids });
      return;
    }
    if (msg.type === 'download') {
      const stored = await storedModels();
      const modelId = voiceModel(msg.voiceId).modelId;
      if (!stored.includes(modelId)) {
        if (customModelSource(modelId)) {
          await getModel(modelId, throttledProgress(id));
        } else {
          await tts.download(modelId as tts.VoiceId, throttledProgress(id));
        }
      }
      ctx.postMessage({ id, ok: true });
      return;
    }
    if (msg.type === 'preload') {
      // Prépare la voix en arrière-plan : téléchargement si besoin + modèle
      // chargé en mémoire, pour que la synthèse soit immédiate le moment venu.
      const { modelId } = voiceModel(msg.voiceId);
      await getModel(modelId, throttledProgress(id));
      ctx.postMessage({ id, ok: true });
      return;
    }
    const blob = await synthesize(msg.voiceId, msg.text, throttledProgress(id));
    ctx.postMessage({ id, ok: true, blob });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length > 0) {
      // La lecture en cours (high) et les messages de service passent avant
      // les préparations d'avance (low).
      let idx = queue.findIndex((m) => m.type !== 'predict' || (m.priority === 'high' && m.token === focusToken));
      if (idx === -1) idx = queue.findIndex((m) => m.type !== 'predict' || m.priority === 'high');
      if (idx === -1) idx = 0;
      const msg = queue.splice(idx, 1)[0];
      if (msg.type === 'focus') continue;
      if (msg.type === 'predict' && msg.token !== focusToken) {
        skip(msg.id);
        continue;
      }
      await handle(msg);
    }
  } finally {
    draining = false;
  }
}

ctx.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === 'focus') {
    focusToken = msg.token;
    // Abandonner les demandes de l'ancienne lecture encore en file.
    let write = 0;
    for (let read = 0; read < queue.length; read++) {
      const queued = queue[read];
      if (queued.type === 'predict' && queued.token !== focusToken) skip(queued.id);
      else queue[write++] = queued;
    }
    queue.length = write;
    return;
  }
  if (msg.type === 'preload') {
    // Hors file d'attente : le préchargement ne bloque jamais la lecture.
    // Les préchargements passent l'un après l'autre (un seul modèle préparé à la fois).
    preloadChain = preloadChain.then(() => handle(msg)).catch(() => undefined);
    return;
  }
  queue.push(msg);
  void drain();
};
