// Client du worker Piper : envoie les demandes et reçoit l'audio (WAV).
import PiperWorker from './piperWorker?worker';

export interface DownloadProgress {
  loaded: number;
  total: number;
}

export interface SynthesisOptions {
  /** Jeton de lecture : identifie la session de lecture en cours. */
  token?: number;
  /** 'high' = réplique en cours de lecture, 'low' = préparation d'avance. */
  priority?: 'high' | 'low';
  onProgress?: (p: DownloadProgress) => void;
}

interface Pending {
  resolve: (reply: Reply) => void;
  reject: (error: Error & { code?: string }) => void;
  onProgress?: (p: DownloadProgress) => void;
}

interface Reply {
  id: number;
  ok: boolean;
  type?: 'progress';
  loaded?: number;
  total?: number;
  blob?: Blob;
  stored?: string[];
  skipped?: boolean;
  error?: string;
}

class PiperClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new PiperWorker();
    w.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      const p = this.pending.get(reply.id);
      if (!p) return;
      if (reply.type === 'progress') {
        p.onProgress?.({ loaded: reply.loaded ?? 0, total: reply.total ?? 0 });
        return;
      }
      this.pending.delete(reply.id);
      if (reply.ok) {
        p.resolve(reply);
      } else {
        const error = new Error(reply.error || 'Le moteur vocal a échoué.') as Error & { code?: string };
        error.code = reply.skipped ? 'skipped' : 'tts';
        p.reject(error);
      }
    };
    w.onerror = (event) => {
      const error = new Error(event.message || 'Le moteur vocal n’a pas pu démarrer.');
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private send(msg: Record<string, unknown>, onProgress?: (p: DownloadProgress) => void): Promise<Reply> {
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise<Reply>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ ...msg, id });
    });
  }

  /** Voix déjà téléchargées et gardées par le navigateur. */
  async stored(): Promise<string[]> {
    const reply = await this.send({ type: 'stored' });
    return reply.stored ?? [];
  }

  /** Télécharge une voix (une seule fois), avec progression. */
  async download(voiceId: string, onProgress?: (p: DownloadProgress) => void): Promise<void> {
    await this.send({ type: 'download', voiceId }, onProgress);
  }

  /**
   * Prépare une voix en arrière-plan (téléchargement + modèle en mémoire).
   * Ne passe pas par la file d'attente : ne retarde jamais la lecture.
   */
  async preload(voiceId: string, onProgress?: (p: DownloadProgress) => void): Promise<void> {
    await this.send({ type: 'preload', voiceId }, onProgress);
  }

  /**
   * Indique au worker la lecture en cours : les préparations d'avance de
   * l'ancienne lecture sont abandonnées, la nouvelle demande passe en premier.
   */
  focus(token: number): void {
    try {
      this.ensure().postMessage({ type: 'focus', token });
    } catch {
      // Le worker sera créé à la première demande.
    }
  }

  /** Synthétise un texte en WAV. Télécharge la voix au premier usage. */
  async synthesize(text: string, voiceId: string, opts: SynthesisOptions = {}): Promise<Blob> {
    const reply = await this.send(
      {
        type: 'predict',
        voiceId,
        text,
        token: opts.token ?? 0,
        priority: opts.priority ?? 'high',
      },
      opts.onProgress,
    );
    if (!reply.blob) throw new Error('Audio vide.');
    return reply.blob;
  }
}

export const piper = new PiperClient();
