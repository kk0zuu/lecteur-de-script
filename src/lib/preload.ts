// Choix des voix à préparer en arrière-plan (téléchargement + modèle).
import type { Cue } from './types';
import { defaultVoiceFor, type VoiceSlot } from './voices';

function isReadableCue(cue: Cue | undefined): boolean {
  return !!cue && !cue.muted && cue.text.trim().length > 0;
}

function voiceOf(cue: Cue, assignments: Record<string, VoiceSlot>, lang: 'fr' | 'en'): string {
  return assignments[cue.speaker]?.voiceId || defaultVoiceFor(cue.speaker, lang);
}

/** Voix des premières répliques lisibles du script, dans l'ordre et sans doublon. */
export function preloadVoiceIds(
  cues: Cue[],
  assignments: Record<string, VoiceSlot>,
  lang: 'fr' | 'en',
  max = 3,
): string[] {
  const out: string[] = [];
  for (const cue of cues) {
    if (!isReadableCue(cue)) continue;
    const voiceId = voiceOf(cue, assignments, lang);
    if (!out.includes(voiceId)) {
      out.push(voiceId);
      if (out.length >= max) break;
    }
  }
  return out;
}

/**
 * Voix des répliques qui suivent `fromIndex` (on regarde quelques répliques
 * en avant). Sert à préparer la voix d'un personnage pendant que le locuteur
 * actuel parle encore.
 */
export function upcomingVoiceIds(
  cues: Cue[],
  fromIndex: number,
  assignments: Record<string, VoiceSlot>,
  lang: 'fr' | 'en',
  max = 3,
  maxCues = 8,
): string[] {
  const out: string[] = [];
  let seen = 0;
  for (let k = fromIndex + 1; k < cues.length && seen < maxCues; k++) {
    const cue = cues[k];
    if (!isReadableCue(cue)) continue;
    seen++;
    const voiceId = voiceOf(cue, assignments, lang);
    if (!out.includes(voiceId)) {
      out.push(voiceId);
      if (out.length >= max) break;
    }
  }
  return out;
}
