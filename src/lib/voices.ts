// Voix Piper : modèles libres et gratuits, exécutés dans le navigateur.
import { NARRATOR, NARRATOR_ACTIONS, isNarratorSpeaker } from './parse';

export type Gender = 'm' | 'f';
export type VoiceAge = 'young' | 'adult' | 'old';
export type VoiceStyle = 'veryNatural' | 'natural' | 'robotic' | 'veryRobotic';

export interface VoiceSlot {
  voiceId: string;
  /** Genre du personnage : la voix proposée suit ce choix. */
  gender?: Gender;
}

export interface PiperVoice {
  id: string;
  name: string;
  lang: 'fr' | 'en';
  /** Taille du modèle à télécharger (une seule fois). */
  size: string;
  gender: Gender;
  /** Tranche d'âge de la voix. */
  age: VoiceAge;
  /** Rendu de la voix, du plus naturel au plus robotique. */
  style: VoiceStyle;
  /** Modèle Piper réel quand plusieurs voix partagent le même fichier. */
  modelId?: string;
  /** Locuteur dans un modèle multi-voix (UPMC : 0 = Jessica, 1 = Pierre). */
  speakerId?: number;
  /** Dépôt Hugging Face d'un modèle communautaire (hors catalogue officiel). */
  repo?: string;
  /** Nom du fichier .onnx dans ce dépôt (sans extension). */
  file?: string;
}

export const GENDER_LABELS: Record<Gender, string> = { f: 'Femme', m: 'Homme' };
export const AGE_LABELS: Record<VoiceAge, string> = {
  young: 'Jeune',
  adult: 'Adulte',
  old: 'Vieux',
};
export const STYLE_LABELS: Record<VoiceStyle, string> = {
  veryNatural: 'Très naturel',
  natural: 'Naturel',
  robotic: 'Robotique',
  veryRobotic: 'Très robotique',
};

export const PIPER_VOICES: PiperVoice[] = [
  // Voix françaises.
  { id: 'fr_FR-siwis-medium', name: 'Siwis', lang: 'fr', size: '60 Mo', gender: 'f', age: 'adult', style: 'veryNatural' },
  { id: 'fr_FR-tom-medium', name: 'Tom', lang: 'fr', size: '61 Mo', gender: 'm', age: 'young', style: 'veryNatural' },
  { id: 'fr_FR-upmc-medium', name: 'Jessica', lang: 'fr', size: '73 Mo', gender: 'f', age: 'adult', style: 'natural', speakerId: 0 },
  {
    id: 'fr_FR-upmc-medium-pierre',
    name: 'Pierre',
    lang: 'fr',
    size: '73 Mo',
    gender: 'm',
    age: 'adult',
    style: 'natural',
    modelId: 'fr_FR-upmc-medium',
    speakerId: 1,
  },
  { id: 'fr_FR-siwis-low', name: 'Siwis léger', lang: 'fr', size: '27 Mo', gender: 'f', age: 'adult', style: 'robotic' },
  { id: 'fr_FR-gilles-low', name: 'Gilles', lang: 'fr', size: '60 Mo', gender: 'm', age: 'old', style: 'veryRobotic' },
  // Voix françaises supplémentaires (modèle MLS multi-locuteurs, 4 locuteurs + Miro + robots).
  {
    id: 'fr_FR-mls-medium-1474',
    name: 'MLS 1474',
    lang: 'fr',
    size: '73 Mo',
    gender: 'f',
    age: 'adult',
    style: 'natural',
    modelId: 'fr_FR-mls-medium',
    speakerId: 3,
  },
  {
    id: 'fr_FR-mls-medium-12709',
    name: 'MLS 12709',
    lang: 'fr',
    size: '73 Mo',
    gender: 'f',
    age: 'adult',
    style: 'natural',
    modelId: 'fr_FR-mls-medium',
    speakerId: 4,
  },
  {
    id: 'fr_FR-mls-medium-7423',
    name: 'MLS 7423',
    lang: 'fr',
    size: '73 Mo',
    gender: 'm',
    age: 'adult',
    style: 'natural',
    modelId: 'fr_FR-mls-medium',
    speakerId: 5,
  },
  {
    id: 'fr_FR-mls-medium-9242',
    name: 'MLS 9242',
    lang: 'fr',
    size: '73 Mo',
    gender: 'm',
    age: 'adult',
    style: 'natural',
    modelId: 'fr_FR-mls-medium',
    speakerId: 6,
  },
  {
    id: 'fr_FR-miro-medium',
    name: 'Miro',
    lang: 'fr',
    size: '61 Mo',
    gender: 'm',
    age: 'adult',
    style: 'natural',
    repo: 'OpenVoiceOS/pipertts_fr-FR_miro',
    file: 'miro_fr-FR',
  },
  {
    id: 'fr_FR-glados-medium',
    name: 'GLaDOS',
    lang: 'fr',
    size: '61 Mo',
    gender: 'f',
    age: 'adult',
    style: 'veryRobotic',
    repo: 'fox3000foxy/piper-checkpoints-glados_p1_fr_clean',
    file: 'glados_p1_fr_clean',
  },
  {
    id: 'fr_FR-wheatley-medium',
    name: 'Wheatley',
    lang: 'fr',
    size: '61 Mo',
    gender: 'm',
    age: 'adult',
    style: 'veryRobotic',
    repo: 'fox3000foxy/piper-checkpoints-wheatley-fr',
    file: 'wheatley-fr',
  },

  // Voix anglaises.
  { id: 'en_US-lessac-medium', name: 'Lessac', lang: 'en', size: '60 Mo', gender: 'f', age: 'adult', style: 'natural' },
  { id: 'en_US-lessac-high', name: 'Lessac (qualité haute)', lang: 'en', size: '109 Mo', gender: 'f', age: 'adult', style: 'veryNatural' },
  { id: 'en_US-amy-medium', name: 'Amy', lang: 'en', size: '60 Mo', gender: 'f', age: 'young', style: 'natural' },
  { id: 'en_US-amy-low', name: 'Amy (léger)', lang: 'en', size: '60 Mo', gender: 'f', age: 'young', style: 'robotic' },
  { id: 'en_US-hfc_female-medium', name: 'HFC femme', lang: 'en', size: '60 Mo', gender: 'f', age: 'adult', style: 'natural' },
  { id: 'en_US-kristin-medium', name: 'Kristin', lang: 'en', size: '61 Mo', gender: 'f', age: 'young', style: 'natural' },
  { id: 'en_US-ljspeech-high', name: 'LJSpeech (qualité haute)', lang: 'en', size: '109 Mo', gender: 'f', age: 'adult', style: 'veryNatural' },
  { id: 'en_US-ljspeech-medium', name: 'LJSpeech', lang: 'en', size: '61 Mo', gender: 'f', age: 'adult', style: 'natural' },
  { id: 'en_US-kathleen-low', name: 'Kathleen', lang: 'en', size: '60 Mo', gender: 'f', age: 'old', style: 'robotic' },
  { id: 'en_GB-alba-medium', name: 'Alba', lang: 'en', size: '60 Mo', gender: 'f', age: 'adult', style: 'natural' },
  { id: 'en_GB-cori-high', name: 'Cori (qualité haute)', lang: 'en', size: '109 Mo', gender: 'f', age: 'adult', style: 'veryNatural' },
  { id: 'en_GB-cori-medium', name: 'Cori', lang: 'en', size: '61 Mo', gender: 'f', age: 'adult', style: 'natural' },
  { id: 'en_GB-jenny_dioco-medium', name: 'Jenny', lang: 'en', size: '60 Mo', gender: 'f', age: 'young', style: 'natural' },
  { id: 'en_GB-southern_english_female-low', name: 'Southern anglaise', lang: 'en', size: '60 Mo', gender: 'f', age: 'adult', style: 'robotic' },
  { id: 'en_US-ryan-medium', name: 'Ryan', lang: 'en', size: '60 Mo', gender: 'm', age: 'adult', style: 'natural' },
  { id: 'en_US-ryan-high', name: 'Ryan (qualité haute)', lang: 'en', size: '115 Mo', gender: 'm', age: 'adult', style: 'veryNatural' },
  { id: 'en_US-ryan-low', name: 'Ryan (léger)', lang: 'en', size: '60 Mo', gender: 'm', age: 'adult', style: 'robotic' },
  { id: 'en_US-joe-medium', name: 'Joe', lang: 'en', size: '60 Mo', gender: 'm', age: 'adult', style: 'natural' },
  { id: 'en_US-hfc_male-medium', name: 'HFC homme', lang: 'en', size: '60 Mo', gender: 'm', age: 'adult', style: 'natural' },
  { id: 'en_US-kusal-medium', name: 'Kusal', lang: 'en', size: '60 Mo', gender: 'm', age: 'young', style: 'natural' },
  { id: 'en_GB-alan-medium', name: 'Alan', lang: 'en', size: '60 Mo', gender: 'm', age: 'old', style: 'natural' },
  { id: 'en_GB-alan-low', name: 'Alan (léger)', lang: 'en', size: '60 Mo', gender: 'm', age: 'old', style: 'veryRobotic' },
  { id: 'en_GB-northern_english_male-medium', name: 'Nord anglais', lang: 'en', size: '60 Mo', gender: 'm', age: 'adult', style: 'natural' },
  { id: 'en_US-danny-low', name: 'Danny', lang: 'en', size: '60 Mo', gender: 'm', age: 'young', style: 'robotic' },
];

/** Voix du narrateur des indications (scènes, plans, transitions) : Siwis léger en français. */
export const DEFAULT_VOICE: Record<'fr' | 'en', string> = {
  fr: 'fr_FR-siwis-low',
  en: 'en_US-lessac-medium',
};

/** Voix du narrateur des actions : Siwis (voix naturelle) en français. */
export const DEFAULT_ACTION_VOICE: Record<'fr' | 'en', string> = {
  fr: 'fr_FR-siwis-medium',
  en: 'en_US-ryan-medium',
};

export function defaultVoiceFor(speaker: string, lang: 'fr' | 'en'): string {
  return speaker === NARRATOR_ACTIONS ? DEFAULT_ACTION_VOICE[lang] : DEFAULT_VOICE[lang];
}

export function voicesForLanguage(lang: 'fr' | 'en'): PiperVoice[] {
  return PIPER_VOICES.filter((v) => v.lang === lang);
}

/** Voix « naturelles organiques » : styles très naturel et naturel. */
export function isNaturalVoice(v: PiperVoice): boolean {
  return v.style === 'veryNatural' || v.style === 'natural';
}

/**
 * Source de téléchargement d'un modèle communautaire (repo Hugging Face + fichier).
 * Renvoie null pour les modèles du catalogue officiel (lus via PATH_MAP).
 */
export function customModelSource(
  modelId: string,
): { baseName: string; onnxUrl: string; configUrl: string } | null {
  const v = PIPER_VOICES.find((x) => (x.modelId ?? x.id) === modelId && x.repo && x.file);
  if (!v || !v.repo || !v.file) return null;
  const base = `https://huggingface.co/${v.repo}/resolve/main/${v.file}`;
  return { baseName: v.file, onnxUrl: `${base}.onnx`, configUrl: `${base}.onnx.json` };
}

/** Identifiants des modèles communautaires du catalogue. */
export function customModelIds(): string[] {
  const ids = new Set<string>();
  for (const v of PIPER_VOICES) {
    if (v.repo && v.file) ids.add(v.modelId ?? v.id);
  }
  return [...ids];
}

/** Voix naturelles d'une langue (toutes les voix si aucune n'est classée naturelle). */
function naturalVoices(lang: 'fr' | 'en'): PiperVoice[] {
  const pool = voicesForLanguage(lang);
  const natural = pool.filter(isNaturalVoice);
  return natural.length > 0 ? natural : pool;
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

// ---------- Galerie : filtres ----------

export interface VoiceFilters {
  gender: Gender | 'all';
  age: VoiceAge | 'all';
  style: VoiceStyle | 'all';
}

export const DEFAULT_FILTERS: VoiceFilters = { gender: 'all', age: 'all', style: 'all' };

/**
 * Filtres initiaux proposés pour un locuteur : si le genre du personnage est
 * connu, la galerie s'ouvre directement sur les voix de ce genre.
 */
export function suggestVoiceFilters(gender: Gender | undefined): VoiceFilters {
  return { gender: gender ?? 'all', age: 'all', style: 'all' };
}

export function filterVoices(voices: PiperVoice[], filters: VoiceFilters): PiperVoice[] {
  return voices.filter(
    (v) =>
      (filters.gender === 'all' || v.gender === filters.gender) &&
      (filters.age === 'all' || v.age === filters.age) &&
      (filters.style === 'all' || v.style === filters.style),
  );
}

/**
 * Attribue une voix à chaque locuteur :
 * - le narrateur prend la voix par défaut de la langue ;
 * - un personnage reçoit par défaut une voix naturelle (organique), de son genre
 *   si le genre est connu ;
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
    const natural = naturalVoices(lang);
    const byGender = gender ? natural.filter((v) => v.gender === gender) : natural;
    const v = pick(byGender.length > 0 ? byGender : natural);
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
  const natural = naturalVoices(lang);
  const byGender = gender ? natural.filter((v) => v.gender === gender) : natural;
  const options = byGender.length > 0 ? byGender : natural;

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
