import { useEffect, useMemo, useRef, useState } from 'react';
import type { Cue } from '../lib/types';
import { clamp, splitForSpeech, toSpeakable } from '../lib/speech';
import { defaultVoiceFor, voiceName, type VoiceSlot } from '../lib/voices';
import { preloadVoiceIds, upcomingVoiceIds } from '../lib/preload';
import { piper } from '../lib/piperClient';
import { NARRATOR_ACTIONS, isNarratorSpeaker } from '../lib/parse';

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused';

export interface PlayerOptions {
  cues: Cue[];
  assignments: Record<string, VoiceSlot>;
  lang: 'fr' | 'en';
}

export interface PreviewProgress {
  loaded: number;
  total: number;
}

export interface Player {
  status: PlayerStatus;
  index: number | null;
  rate: number;
  /** Nombre de répliques lisibles. */
  total: number;
  /** Position (1-based) de la réplique en cours, 0 si aucune. */
  position: number;
  /** Message d'attente (téléchargement d'une voix, synthèse en cours). */
  notice: string | null;
  error: string | null;
  toggle(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  next(): void;
  prev(): void;
  setRate(rate: number): void;
  /** Lance la lecture à une réplique donnée (ou à la suivante lisible). */
  playFrom(index: number): void;
  preview(speaker: string, onProgress?: (p: PreviewProgress) => void): Promise<void>;
  /** Joue un court extrait avec une voix précise (galerie des voix). */
  previewVoice(voiceId: string, onProgress?: (p: PreviewProgress) => void): Promise<void>;
}

function isReadable(cue: Cue | undefined): boolean {
  return !!cue && !cue.muted && cue.text.trim().length > 0;
}

const MAX_SEGMENTS_IN_MEMORY = 160;
/**
 * Longueur max d'un morceau de synthèse (caractères).
 * Assez court pour que la synthèse d'un morceau soit rapide : le début d'une
 * réplique est prêt en ~1 s, et la suite se prépare pendant la lecture.
 */
const SEGMENT_LENGTH = 160;
/** Nombre de morceaux préparés d'avance pour la réplique suivante. */
const PREFETCH_SEGMENTS = 2;

interface SegmentOptions {
  token?: number;
  priority?: 'high' | 'low';
  onProgress?: (p: PreviewProgress) => void;
}

interface InflightSegment {
  token: number;
  promise: Promise<string>;
}

export function usePlayer({ cues, assignments, lang }: PlayerOptions): Player {
  const [status, setStatusState] = useState<PlayerStatus>('idle');
  const [index, setIndexState] = useState<number | null>(null);
  const [rate, setRateState] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const assignmentsRef = useRef(assignments);
  assignmentsRef.current = assignments;
  const langRef = useRef(lang);
  langRef.current = lang;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const statusRef = useRef<PlayerStatus>('idle');
  const indexRef = useRef<number | null>(null);
  /** Incrémenté à chaque nouvelle réplique jouée (invalide les boucles en attente). */
  const genRef = useRef(0);
  /** Incrémenté quand l'utilisateur démarre, saute ou arrête la lecture. */
  const navRef = useRef(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const endResolveRef = useRef<(() => void) | null>(null);
  const segmentCacheRef = useRef<Map<string, string>>(new Map());
  const segmentPromisesRef = useRef<Map<string, InflightSegment>>(new Map());

  const readable = useMemo(() => {
    const out: number[] = [];
    cues.forEach((c, i) => {
      if (isReadable(c)) out.push(i);
    });
    return out;
  }, [cues]);

  function setStatus(s: PlayerStatus) {
    statusRef.current = s;
    setStatusState(s);
  }
  function setIndex(i: number | null) {
    indexRef.current = i;
    setIndexState(i);
  }

  /** Ouvre une nouvelle session de lecture : abandonne ce qui était préparé. */
  function focusNew(): number {
    navRef.current += 1;
    piper.focus(navRef.current);
    return navRef.current;
  }

  function voiceFor(speaker: string): string {
    return assignmentsRef.current[speaker]?.voiceId || defaultVoiceFor(speaker, langRef.current);
  }

  function nextReadableAfter(from: number): number | null {
    for (let k = from + 1; k < cuesRef.current.length; k++) {
      if (isReadable(cuesRef.current[k])) return k;
    }
    return null;
  }

  function prevReadableBefore(from: number): number | null {
    for (let k = from - 1; k >= 0; k--) {
      if (isReadable(cuesRef.current[k])) return k;
    }
    return null;
  }

  function firstReadable(): number | null {
    return nextReadableAfter(-1);
  }

  function getAudio(): HTMLAudioElement {
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = 'auto';
      a.preservesPitch = true;
      audioRef.current = a;
    }
    return audioRef.current;
  }

  /** Renvoie l'URL audio d'un segment (synthèse mise en cache). */
  function getSegmentUrl(text: string, voiceId: string, opts: SegmentOptions = {}): Promise<string> {
    const key = `${voiceId}|${text}`;
    const cached = segmentCacheRef.current.get(key);
    if (cached) return Promise.resolve(cached);

    const token = opts.token ?? navRef.current;
    const inflight = segmentPromisesRef.current.get(key);
    if (inflight && inflight.token === token) return inflight.promise;

    const promise = piper
      .synthesize(text, voiceId, {
        token,
        priority: opts.priority ?? 'high',
        onProgress: opts.onProgress,
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        segmentCacheRef.current.set(key, url);
        while (segmentCacheRef.current.size > MAX_SEGMENTS_IN_MEMORY) {
          const oldest = segmentCacheRef.current.keys().next().value;
          if (oldest === undefined) break;
          const oldUrl = segmentCacheRef.current.get(oldest);
          segmentCacheRef.current.delete(oldest);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
        }
        return url;
      })
      .finally(() => {
        if (segmentPromisesRef.current.get(key)?.promise === promise) {
          segmentPromisesRef.current.delete(key);
        }
      });

    segmentPromisesRef.current.set(key, { token, promise });
    return promise;
  }

  function stopAudio() {
    const a = audioRef.current;
    if (a) {
      a.onended = null;
      a.onerror = null;
      a.pause();
    }
    const resolve = endResolveRef.current;
    endResolveRef.current = null;
    resolve?.();
  }

  function playUrl(gen: number, url: string): Promise<void> {
    return new Promise((resolve) => {
      if (gen !== genRef.current) {
        resolve();
        return;
      }
      const a = getAudio();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (endResolveRef.current === finish) endResolveRef.current = null;
        a.onended = null;
        a.onerror = null;
        resolve();
      };
      endResolveRef.current = finish;
      a.onended = finish;
      a.onerror = finish;
      a.src = url;
      a.playbackRate = clamp(rateRef.current, 0.5, 2);
      a.preservesPitch = true;
      const started = a.play();
      if (started && typeof started.catch === 'function') started.catch(() => finish());
    });
  }

  /** Attente annulable : s'arrête si une autre lecture démarre ou si on stoppe. */
  function waitFor(ms: number, gen: number): Promise<void> {
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = window.setInterval(() => {
        if (gen !== genRef.current || Date.now() - started >= ms) {
          window.clearInterval(timer);
          resolve();
        }
      }, 40);
    });
  }

  function describeProgress(voiceId: string, p: PreviewProgress): string {
    const name = voiceName(voiceId);
    if (p.total > 0) {
      const pct = Math.min(100, Math.round((p.loaded / p.total) * 100));
      return `Téléchargement de la voix ${name}… ${pct} %`;
    }
    return `Préparation de la voix ${name}…`;
  }

  /** Met en file la synthèse du début de la réplique suivante (priorité basse). */
  function prefetchCue(target: number | null, token: number, maxSegments = PREFETCH_SEGMENTS): void {
    if (target === null) return;
    const cue = cuesRef.current[target];
    if (!cue || !isReadable(cue)) return;
    const voiceId = voiceFor(cue.speaker);
    const segments = splitForSpeech(toSpeakable(cue.text, langRef.current, cue.kind), SEGMENT_LENGTH);
    for (const text of segments.slice(0, maxSegments)) {
      void getSegmentUrl(text, voiceId, { token, priority: 'low' }).catch(() => undefined);
    }
  }

  async function playCue(target: number, newNav = true): Promise<void> {
    const cue = cuesRef.current[target];
    if (!cue || !isReadable(cue)) return;

    const gen = ++genRef.current;
    const token = newNav ? focusNew() : navRef.current;

    stopAudio();
    setError(null);
    setIndex(target);
    setStatus('loading');
    setNotice('Préparation de la voix…');

    const voiceId = voiceFor(cue.speaker);
    const segments = splitForSpeech(toSpeakable(cue.text, langRef.current, cue.kind), SEGMENT_LENGTH);
    if (segments.length === 0) {
      setStatus('idle');
      setNotice(null);
      return;
    }

    try {
      // 1. Premier segment : peut télécharger la voix, avec progression.
      const urls: Promise<string>[] = [
        getSegmentUrl(segments[0], voiceId, {
          token,
          priority: 'high',
          onProgress: (p) => {
            if (gen === genRef.current) setNotice(describeProgress(voiceId, p));
          },
        }),
      ];
      // 2. Le reste de la réplique part tout de suite dans la file du worker,
      //    qui le prépare pendant que le premier segment est lu.
      for (let k = 1; k < segments.length; k++) {
        urls.push(getSegmentUrl(segments[k], voiceId, { token, priority: 'high' }));
      }
      // 3. Préparer en arrière-plan les voix des répliques qui suivent
      //    (téléchargement + modèle), pendant que la réplique actuelle est lue.
      for (const id of upcomingVoiceIds(cuesRef.current, target, assignmentsRef.current, langRef.current, 3)) {
        void piper.preload(id).catch(() => undefined);
      }
      // 4. Et derrière, le début de la réplique suivante, puis celle d'après.
      const nextIdx = nextReadableAfter(target);
      prefetchCue(nextIdx, token, PREFETCH_SEGMENTS);
      if (nextIdx !== null) prefetchCue(nextReadableAfter(nextIdx), token, 1);

      let started = false;
      for (let k = 0; k < segments.length; k++) {
        if (gen !== genRef.current) return;
        const url = await urls[k];
        if (gen !== genRef.current) return;
        if (!started) {
          started = true;
          setNotice(null);
          setStatus('playing');
        }
        await playUrl(gen, url);
      }

      if (gen !== genRef.current) return;
      // Pause éventuelle après la réplique (ex. 1 s après la page de garde).
      if (cue.pauseAfter && cue.pauseAfter > 0) {
        await waitFor(cue.pauseAfter, gen);
        if (gen !== genRef.current) return;
      }
      const next = nextReadableAfter(target);
      if (next === null) {
        setStatus('idle');
        setIndex(null);
        setNotice(null);
      } else {
        // Enchaînement automatique : même session de lecture, la file reste valable.
        void playCue(next, false);
      }
    } catch (e) {
      if (gen !== genRef.current) return;
      setNotice(null);
      setStatus('idle');
      setError(
        e instanceof Error
          ? `Lecture impossible : ${e.message}`
          : 'La lecture a échoué.',
      );
    }
  }

  function toggle(): void {
    if (statusRef.current === 'loading') {
      stop();
      return;
    }
    const a = audioRef.current;
    if (statusRef.current === 'playing' && a) {
      a.pause();
      setStatus('paused');
      return;
    }
    if (statusRef.current === 'paused' && a) {
      void a.play();
      setStatus('playing');
      return;
    }
    const cur = indexRef.current;
    const start = cur !== null && isReadable(cuesRef.current[cur]) ? cur : firstReadable();
    if (start !== null) void playCue(start);
  }

  function pause(): void {
    if (statusRef.current === 'playing' && audioRef.current) {
      audioRef.current.pause();
      setStatus('paused');
    }
  }

  function resume(): void {
    if (statusRef.current === 'paused' && audioRef.current) {
      void audioRef.current.play();
      setStatus('playing');
    }
  }

  function stop(): void {
    ++genRef.current;
    focusNew();
    stopAudio();
    setNotice(null);
    setStatus('idle');
    setIndex(null);
  }

  function next(): void {
    const cur = indexRef.current;
    const target = cur === null ? firstReadable() : nextReadableAfter(cur);
    if (target === null) return;
    if (statusRef.current === 'idle') {
      setIndex(target);
      return;
    }
    void playCue(target);
  }

  function prev(): void {
    const cur = indexRef.current;
    const target = cur === null ? firstReadable() : prevReadableBefore(cur);
    if (target === null) return;
    if (statusRef.current === 'idle') {
      setIndex(target);
      return;
    }
    void playCue(target);
  }

  function playFrom(position: number): void {
    const cur = cuesRef.current;
    let target: number | null = null;
    if (cur[position] && isReadable(cur[position])) target = position;
    else target = nextReadableAfter(position);
    if (target === null) return;
    void playCue(target);
  }

  function setRate(value: number): void {
    const r = clamp(Math.round(value * 100) / 100, 0.5, 2);
    rateRef.current = r;
    setRateState(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
  }

  async function playVoice(
    voiceId: string,
    text: string,
    onProgress?: (p: PreviewProgress) => void,
  ): Promise<void> {
    stop();
    const token = navRef.current;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }

    try {
      const url = await getSegmentUrl(text, voiceId, { token, priority: 'high', onProgress });
      const a = new Audio();
      previewAudioRef.current = a;
      a.src = url;
      await a.play();
    } catch (e) {
      const code = (e as Error & { code?: string }).code;
      if (code === 'skipped') return; // lecture lancée entre-temps
      setError(e instanceof Error ? `Voix indisponible : ${e.message}` : 'Voix indisponible.');
    }
  }

  /** Joue un court extrait avec la voix d'un personnage (panneau des voix). */
  async function preview(speaker: string, onProgress?: (p: PreviewProgress) => void): Promise<void> {
    const isFr = langRef.current === 'fr';
    const text = toSpeakable(
      isNarratorSpeaker(speaker)
        ? speaker === NARRATOR_ACTIONS
          ? isFr
            ? 'Voici la voix du narrateur pour les actions.'
            : 'This is the narrator voice for action lines.'
          : isFr
            ? 'Voici la voix du narrateur pour les indications.'
            : 'This is the narrator voice for scene headings.'
        : isFr
          ? `Bonjour, je suis ${speaker}.`
          : `Hello, I am ${speaker}.`,
      langRef.current,
    );
    await playVoice(voiceFor(speaker), text, onProgress);
  }

  /** Joue un court extrait avec une voix de la galerie. */
  async function previewVoice(voiceId: string, onProgress?: (p: PreviewProgress) => void): Promise<void> {
    const isFr = langRef.current === 'fr';
    const text = isFr
      ? 'Voici un exemple de cette voix.'
      : 'This is a sample of this voice.';
    await playVoice(voiceId, text, onProgress);
  }

  // Nettoyage quand on quitte la page.
  useEffect(() => {
    return () => {
      ++genRef.current;
      stopAudio();
      if (previewAudioRef.current) previewAudioRef.current.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Si les cues changent (nouveau script), on revient à l'arrêt.
  useEffect(() => {
    if (indexRef.current !== null && !cues[indexRef.current]) {
      stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cues]);

  // Dès l'import du script, préparer en arrière-plan les voix des premières répliques.
  useEffect(() => {
    if (cues.length === 0) return;
    for (const id of preloadVoiceIds(cues, assignments, lang, 3)) {
      void piper.preload(id).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cues, assignments, lang]);

  const position = index !== null ? readable.indexOf(index) + 1 : 0;

  return {
    status,
    index,
    rate,
    total: readable.length,
    position,
    notice,
    error,
    toggle,
    pause,
    resume,
    stop,
    next,
    prev,
    setRate,
    playFrom,
    preview,
    previewVoice,
  };
}
