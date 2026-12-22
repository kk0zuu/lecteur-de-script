// Voix Piper : modèles libres et gratuits, exécutés dans le navigateur.
import { NARRATOR, NARRATOR_ACTIONS, isNarratorSpeaker } from './parse';

export type Gender = 'm' | 'f';

export interface VoiceSlot {
  voiceId: string;
  /** Genre du personnage : la voix proposée suit ce choix. */
  gender?: Gender;
}

export interface PiperVoice {
  id: string;
  name: string;
  lang: 'fr' | 'en';
  /** Taille indicative du modèle à télécharger. */
  size: string;
  gender: Gender;
  /** Modèle Piper réel quand plusieurs voix partagent le même fichier. */
  modelId?: string;
  /** Locuteur dans un modèle multi-voix (UPMC : 0 = Jessica, 1 = Pierre). */
  speakerId?: number;
}

export const PIPER_VOICES: PiperVoice[] = [
  // Voix françaises.
  { id: 'fr_FR-siwis-medium', name: 'Siwis', lang: 'fr', size: '60 Mo', gender: 'f' },
  { id: 'fr_FR-tom-medium', name: 'Tom', lang: 'fr', size: '61 Mo', gender: 'm' },
  { id: 'fr_FR-upmc-medium', name: 'Jessica', lang: 'fr', size: '73 Mo', gender: 'f', speakerId: 0 },
  { id: 'fr_FR-mls_1840-low', name: 'MLS 1840', lang: 'fr', size: '60 Mo', gender: 'm' },
  { id: 'fr_FR-siwis-low', name: 'Siwis léger', lang: 'fr', size: '27 Mo', gender: 'f' },
  { id: 'fr_FR-gilles-low', name: 'Gilles', lang: 'fr', size: '60 Mo', gender: 'm' },
  {
    id: 'fr_FR-upmc-medium-pierre',
    name: 'Pierre',
    lang: 'fr',
    size: '73 Mo',
    gender: 'm',
    modelId: 'fr_FR-upmc-medium',
    speakerId: 1,
  },
  // Voix anglaises.
  { id: 'en_US-lessac-medium', name: 'Lessac', lang: 'en', size: '60 Mo', gender: 'f' },
  { id: 'en_US-ryan-medium', name: 'Ryan', lang: 'en', size: '60 Mo', gender: 'm' },
  { id: 'en_US-amy-medium', name: 'Amy', lang: 'en', size: '60 Mo', gender: 'f' },
  { id: 'en_US-joe-medium', name: 'Joe', lang: 'en', size: '60 Mo', gender: 'm' },
  { id: 'en_US-hfc_female-medium', name: 'HFC femme', lang: 'en', size: '60 Mo', gender: 'f' },
  { id: 'en_US-hfc_male-medium', name: 'HFC homme', lang: 'en', size: '60 Mo', gender: 'm' },
  { id: 'en_GB-alba-medium', name: 'Alba', lang: 'en', size: '60 Mo', gender: 'f' },
  { id: 'en_GB-cori-medium', name: 'Cori', lang: 'en', size: '61 Mo', gender: 'f' },
  { id: 'en_GB-alan-medium', name: 'Alan', lang: 'en', size: '60 Mo', gender: 'm' },
];

/** Voix du narrateur des indications (scènes, plans, transitions). */
export const DEFAULT_VOICE: Record<'fr' | 'en', string> = {
  fr: 'fr_FR-siwis-medium',
  en: 'en_US-lessac-medium',
};

/** Voix du narrateur des actions : voix d'homme au ton plat, proche d'un narrateur informatif. */
export const DEFAULT_ACTION_VOICE: Record<'fr' | 'en', string> = {
  fr: 'fr_FR-mls_1840-low',
  en: 'en_US-ryan-medium',
};

export function defaultVoiceFor(speaker: string, lang: 'fr' | 'en'): string {
  return speaker === NARRATOR_ACTIONS ? DEFAULT_ACTION_VOICE[lang] : DEFAULT_VOICE[lang];
}

export function voicesForLanguage(lang: 'fr' | 'en'): PiperVoice[] {
  return PIPER_VOICES.filter((v) => v.lang === lang);
}

export function voiceById(id: string): PiperVoice | undefined {
  return PIPER_VOICES.find((v) => v.id === id);
}

export function voiceName(id: string): string {
  return voiceById(id)?.name ?? id;
}

/** Fichier modèle et locuteur à utiliser pour une voix du catalogue. */
export function voiceModel(voiceId: string): { modelId: string; speakerId: number } {
  const v = voiceById(voiceId);
  return { modelId: v?.modelId ?? voiceId, speakerId: v?.speakerId ?? 0 };
}

/**
 * Attribue une voix à chaque locuteur :
 * - le narrateur prend la voix par défaut de la langue ;
 * - un personnage dont le genre est connu prend une voix de ce genre ;
 * - sinon, les voix restantes sont distribuées dans l'ordre.
 * S'il y a plus de locuteurs que de voix, les voix sont recyclées.
 */
export function autoAssign(
  speakers: string[],
  lang: 'fr' | 'en',
  genders: Record<string, Gender | undefined> = {},
): Record<string, VoiceSlot> {
  const pool = voicesForLanguage(lang);
  const result: Record<string, VoiceSlot> = {};
  if (pool.length === 0) return result;

  const counts = new Map<string, number>();
  const pick = (candidates: PiperVoice[]): PiperVoice => {
    let best = candidates[0];
    let bestCount = Infinity;
    for (const v of candidates) {
      const c = counts.get(v.id) ?? 0;
      if (c < bestCount) {
        best = v;
        bestCount = c;
      }
    }
    counts.set(best.id, (counts.get(best.id) ?? 0) + 1);
    return best;
  };

  for (const speaker of speakers) {
    if (isNarratorSpeaker(speaker)) {
      const def = pool.find((v) => v.id === defaultVoiceFor(speaker, lang));
      const v = def && !counts.get(def.id) ? pick([def]) : pick(pool);
      result[speaker] = { voiceId: v.id };
      // Les voix des narrateurs sont gardées en dernier recours pour un personnage.
      counts.set(v.id, 999);
      continue;
    }
    const gender = genders[speaker];
    const candidates = gender ? pool.filter((v) => v.gender === gender) : pool;
    const v = pick(candidates.length > 0 ? candidates : pool);
    result[speaker] = gender ? { voiceId: v.id, gender } : { voiceId: v.id };
  }
  return result;
}

/** Choisit une voix pour un personnage (genre donné de préférence non utilisée par les autres). */
export function pickVoiceFor(
  lang: 'fr' | 'en',
  gender: Gender | undefined,
  speaker: string,
  assignments: Record<string, VoiceSlot>,
): PiperVoice | null {
  const pool = voicesForLanguage(lang);
  if (pool.length === 0) return null;
  const candidates = gender ? pool.filter((v) => v.gender === gender) : pool;
  const options = candidates.length > 0 ? candidates : pool;

  const usedByOthers = new Map<string, number>();
  for (const [name, slot] of Object.entries(assignments)) {
    if (name === speaker) continue;
    usedByOthers.set(slot.voiceId, (usedByOthers.get(slot.voiceId) ?? 0) + 1);
  }
  const unused = options.find((v) => !usedByOthers.has(v.id));
  if (unused) return unused;
  // Toutes les voix du genre sont prises : on recycle la moins utilisée,
  // et on évite celles des narrateurs tant qu'une autre est libre.
  const narratorVoices = new Set(
    [assignments[NARRATOR]?.voiceId, assignments[NARRATOR_ACTIONS]?.voiceId].filter(Boolean),
  );
  const weight = (v: PiperVoice) =>
    (usedByOthers.get(v.id) ?? 0) + (narratorVoices.has(v.id) ? 100 : 0);
  return options.slice().sort((a, b) => weight(a) - weight(b))[0];
}
