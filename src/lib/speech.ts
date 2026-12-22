import type { CueKind } from './types';

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Découpe un texte en morceaux courts (une phrase ou moins).
 * Cela évite le bug de Chrome qui coupe la parole après ~15 secondes.
 */
export function splitForSpeech(text: string, maxLen = 180): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.match(/[^.!?…]+[.!?…]+["»”)]*\s*|[^.!?…]+$/g) ?? [clean];
  const out: string[] = [];
  let buf = '';

  const flush = () => {
    if (buf.trim()) out.push(buf.trim());
    buf = '';
  };

  const pushLong = (part: string) => {
    let rest = part.trim();
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf(' ', maxLen);
      if (cut < Math.floor(maxLen * 0.4)) {
        // Aucun espace utile avant la limite : on coupe au mot suivant au lieu
        // de trancher un mot en deux (le moteur vocal avalerait la fin du mot).
        const next = rest.indexOf(' ', maxLen);
        cut = next === -1 ? rest.length : next;
      }
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) buf = rest;
  };

  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    const candidate = buf ? `${buf} ${s}` : s;
    if (candidate.length <= maxLen) {
      buf = candidate;
      continue;
    }
    flush();
    if (s.length <= maxLen) {
      buf = s;
      continue;
    }
    // Phrase trop longue : couper aux virgules / points-virgules.
    const parts = s.split(/(?<=[,;:])\s+/);
    for (const p of parts) {
      const next = buf ? `${buf} ${p}` : p;
      if (next.length <= maxLen) {
        buf = next;
      } else {
        flush();
        if (p.length <= maxLen) buf = p;
        else pushLong(p);
      }
    }
  }
  flush();
  return out;
}

const FR_SCENE_START: Array<[RegExp, string]> = [
  [/^I\/E\.?\s*/i, 'Intérieur extérieur. '],
  [/^E\/I\.?\s*/i, 'Extérieur intérieur. '],
  [/^INT\.?\s*/i, 'Intérieur. '],
  [/^EXT\.?\s*/i, 'Extérieur. '],
  [/^EST\.?\s*/i, 'Est. '],
];

const EN_SCENE_START: Array<[RegExp, string]> = [
  [/^I\/E\.?\s*/i, 'Interior exterior. '],
  [/^E\/I\.?\s*/i, 'Exterior interior. '],
  [/^INT\.?\s*/i, 'Interior. '],
  [/^EXT\.?\s*/i, 'Exterior. '],
  [/^EST\.?\s*/i, 'Establishing. '],
];

const FR_TRANSITIONS: Array<[RegExp, string]> = [
  [/^SMASH CUT TO BLACK\b[\s:.]*/i, 'Coupe brutale au noir'],
  [/^SMASH CUT TO\b[\s:.]*/i, 'Coupe brutale'],
  [/^MATCH CUT TO\b[\s:.]*/i, 'Coupe raccord'],
  [/^JUMP CUT TO\b[\s:.]*/i, 'Coupe sèche'],
  [/^CUT TO\b[\s:.]*/i, 'Coupe'],
  [/^FADE TO BLACK\b[\s:.]*/i, 'Fondu au noir'],
  [/^DISSOLVE TO\b[\s:.]*/i, 'Fondu enchaîné'],
  [/^FADE OUT\b[\s:.]*/i, 'Fondu sortant'],
  [/^FADE IN\b[\s:.]*/i, 'Fondu entrant'],
  [/^THE END\b[\s:.]*/i, 'Fin'],
  [/^FIN DE L[’']ÉPISODE\b[\s:.]*/i, 'Fin de l’épisode'],
  [/^FIN\b[\s:.]*/i, 'Fin'],
];

/** Remplace le début d'un texte par un mot français et garde la suite. */
function replaceStart(text: string, re: RegExp, replacement: string): string | null {
  if (!re.test(text)) return null;
  const rest = text.replace(re, '').trim();
  return rest ? `${replacement}. ${rest}` : replacement;
}

/**
 * Transforme un texte de script en texte à prononcer :
 * - vocabulaire du narrateur : « INT. » → « Intérieur. », « EXT. » → « Extérieur. »,
 *   « I/E » → « Intérieur extérieur. », « V.O. » → « voix off », « POV » → « point de vue » ;
 * - lexique de prononciation française : les mots que le phonémiseur français
 *   dit de travers (« Chris » se lirait « kri » → on écrit « Krisse »).
 * Le texte affiché dans le script ne change pas.
 */
export function toSpeakable(text: string, lang: 'fr' | 'en', kind?: CueKind): string {
  let out = text.replace(/\s+/g, ' ').trim();
  if (!out) return out;

  if (kind === 'scene') {
    const starts = lang === 'fr' ? FR_SCENE_START : EN_SCENE_START;
    for (const [re, replacement] of starts) {
      if (re.test(out)) {
        out = out.replace(re, replacement);
        break;
      }
    }
    // « INT. HALL LYCÉE - JOUR » : le tiret devient une pause.
    out = out.replace(/\s+[-–—]\s+/g, '. ').replace(/[.:]\s*$/, '');
  }

  if (kind === 'shot') {
    // « CAMÉRA SUBJECTIVE - CHRIS » : le tiret devient une pause.
    out = out.replace(/\s+[-–—]\s+/g, '. ').replace(/[.:]\s*$/, '');
  }

  if (kind === 'parenthetical') {
    // « (silence - un temps) » → « silence. un temps » : les parenthèses ne sont pas lues.
    out = out.replace(/^\(\s*/, '').replace(/\s*\)$/, '');
    out = out.replace(/\s+[-–—]\s+/g, '. ');
  }

  if (kind === 'transition') {
    out = out.replace(/[:.]+\s*$/, '').trim();
    if (lang === 'fr') {
      for (const [re, replacement] of FR_TRANSITIONS) {
        const next = replaceStart(out, re, replacement);
        if (next !== null) {
          out = next;
          break;
        }
      }
    }
    // Le narrateur annonce toujours qu'il s'agit d'une transition.
    out = `Transition. ${out}`;
  }

  if (lang === 'fr') {
    out = out
      .replace(/\bV\.O\./gi, 'voix off')
      .replace(/\bH\.C\./gi, 'hors champ')
      .replace(/\bI\/E\b\.?/gi, 'intérieur extérieur')
      .replace(/\bE\/I\b\.?/gi, 'extérieur intérieur')
      .replace(/\bINT\./gi, 'intérieur.')
      .replace(/\bEXT\./gi, 'extérieur.')
      .replace(/\bPOV\b/g, 'point de vue')
      .replace(/\bChris\b/gi, 'Krisse');
  } else {
    out = out
      .replace(/\bV\.O\./gi, 'voice over')
      .replace(/\bH\.C\./gi, 'off camera')
      .replace(/\bI\/E\b\.?/gi, 'interior exterior')
      .replace(/\bE\/I\b\.?/gi, 'exterior interior')
      .replace(/\bINT\./gi, 'interior.')
      .replace(/\bEXT\./gi, 'exterior.');
  }

  return out.replace(/\s{2,}/g, ' ').trim();
}

/** Voix de secours quand aucune voix de la langue n'est disponible. */
export function fallbackLang(lang: 'fr' | 'en'): string {
  return lang === 'fr' ? 'fr-FR' : 'en-US';
}
