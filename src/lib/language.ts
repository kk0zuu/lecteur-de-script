import type { Cue } from './types';

const FR_WORDS = [
  'le', 'la', 'les', 'des', 'que', 'qui', 'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils',
  'est', 'sont', 'pas', 'dans', 'mais', 'pour', 'avec', 'sur', 'une', 'un', 'et', 'de', 'du',
  'au', 'ne', 'se', 'ce', 'cette', 'mon', 'ma', 'mes', 'ton', 'ta', 'son', 'sa', 'ses', 'quoi',
  'comment', 'pourquoi', 'oui', 'non', 'tout', 'bien', 'très', 'plus', 'moi', 'toi', 'lui',
  'c\u2019est', "c'est", 'j\u2019ai', "j'ai", 'ça', 'cela', 'sans', 'être', 'avoir', 'fait',
];

const EN_WORDS = [
  'the', 'and', 'you', 'that', 'it', 'to', 'of', 'in', 'is', 'was', 'for', 'with', 'on', 'this',
  'but', 'what', 'not', 'are', 'my', 'me', 'we', 'she', 'he', 'they', 'have', 'do', 'from',
  'just', 'like', 'know', "don't", "i'm", "it's", "can't", 'all', 'about', 'there', 'here',
  'your', 'will', 'would', 'were', 'been', 'his', 'her', 'their', 'what', 'when', 'where',
];

/** Devine la langue du script : 'fr' ou 'en'. Le français est le choix par défaut. */
export function detectLanguage(cues: Cue[]): 'fr' | 'en' {
  const sample = cues
    .filter((c) => !c.muted && c.text)
    .slice(0, 60)
    .map((c) => c.text)
    .join(' ')
    .toLowerCase();

  const words = sample.match(/[a-zà-öø-ÿ\u2019']+/g) ?? [];
  const frSet = new Set(FR_WORDS);
  const enSet = new Set(EN_WORDS);

  let fr = 0;
  let en = 0;
  for (const w of words) {
    const clean = w.replace(/[’']/g, "'");
    if (frSet.has(w) || frSet.has(clean)) fr++;
    if (enSet.has(w) || enSet.has(clean)) en++;
  }

  // Les accents sont un indice fort pour le français.
  const accents = (sample.match(/[àâçéèêëîïôùûüÿœ]/g) ?? []).length;
  fr += accents * 2;

  return fr >= en ? 'fr' : 'en';
}
