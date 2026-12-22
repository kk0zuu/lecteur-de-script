import type { ExtractedPage } from './pdfLines';
import type { Cue, CueKind } from './types';

/** Narrateur des indications : scènes, plans, transitions. */
export const NARRATOR = 'Narrateur';
/** Narrateur des actions (texte courant). */
export const NARRATOR_ACTIONS = 'Narrateur (actions)';

export function isNarratorSpeaker(name: string): boolean {
  return name === NARRATOR || name === NARRATOR_ACTIONS;
}

/** Décalages (en points) par rapport à la marge gauche de l'action. */
const DIALOG_INDENT = 36;
const CHAR_INDENT = 96;
const SHORT_NAME_MAX = 60;

const SCENE_RE = /^(INT|EXT|EST|I\/E|E\/I)\b/i;
const TRANSITION_RE =
  /^(CUT TO|MATCH CUT TO|SMASH CUT TO|JUMP CUT TO|FADE TO BLACK|FADE OUT|FADE IN|DISSOLVE TO|THE END|FIN DE L['’]ÉPISODE|FIN\b)\s*[:.]?/i;

interface Line {
  text: string;
  x0: number;
  x1: number;
  page: number;
  pageWidth: number;
  height: number;
  offset: number;
}

function stripParens(text: string): string {
  return text.replace(/\([^)]*\)/g, ' ');
}

function isParenthetical(text: string): boolean {
  const t = text.trim();
  return t.startsWith('(') && t.endsWith(')');
}

/** Vrai si la ligne est un nom de personnage : majuscules, hors parenthèses. */
function isAllCapsName(text: string): boolean {
  if (isParenthetical(text)) return false;
  const core = stripParens(text).replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  return core.length >= 2 && core === core.toLocaleUpperCase('fr');
}

/** Vrai si la ligne est une indication de plan, écrite en majuscules (PLAN LARGE, CAMÉRA SUBJECTIVE…). */
function isPlanLine(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 90 || isParenthetical(t)) return false;
  const letters = t.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  return letters.length >= 3 && letters === letters.toLocaleUpperCase('fr');
}

/**
 * Vrai si la ligne est un numéro de page seul : « 3. », « 3 », « - 3 - »,
 * « Page 3 », « 3 / 12 ». Le nombre seul doit tenir sur 1 à 3 chiffres.
 */
export function isPageNumberText(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 12) return false;
  return (
    /^[-–—]?\s*\d{1,3}\s*[.\-–—]?$/.test(t) ||
    /^page\s+\d{1,3}\s*[.\-–—]?$/i.test(t) ||
    /^\d{1,3}\s*\/\s*\d{1,3}$/.test(t)
  );
}

/** Le numéro de page est dans la marge haute ou basse de la page, pas dans le texte. */
function isPageNumberLine(text: string, y: number, height: number, size: number): boolean {
  if (size >= 16) return false;
  const nearEdge = y >= height * 0.82 || y <= height * 0.18;
  return nearEdge && isPageNumberText(text);
}

function baseName(label: string): string {
  const b = stripParens(label).replace(/\s+/g, ' ').trim();
  return b || label.trim();
}

export interface ParsedScript {
  cues: Cue[];
  characters: string[];
}

export function parseScript(pages: ExtractedPage[]): ParsedScript {
  // 1. Aplatir les pages et retirer les numéros de page.
  const all: Line[] = [];
  for (const p of pages) {
    for (const l of p.lines) {
      const text = l.text.trim();
      if (!text) continue;
      // Numéro de page (en haut à droite, en bas à gauche… peu importe le côté) : muet.
      if (isPageNumberLine(text, l.y, p.height, l.size)) continue;
      all.push({ text, x0: l.x0, x1: l.x1, page: p.page, pageWidth: p.width, height: p.height, offset: 0 });
    }
  }
  if (all.length === 0) return { cues: [], characters: [] };

  // 2. Marge gauche = x0 le plus à gauche parmi les lignes d'une certaine longueur.
  let left = Infinity;
  for (const l of all) {
    if (l.text.length >= 12) left = Math.min(left, l.x0);
  }
  if (!isFinite(left)) left = Math.min(...all.map((l) => l.x0));
  for (const l of all) l.offset = Math.round(l.x0 - left);

  const isRightAligned = (l: Line) => l.x1 >= l.pageWidth - left - 14 && l.offset > 50;
  const nextIndented = (i: number) => i + 1 < all.length && all[i + 1].offset >= DIALOG_INDENT;
  const isTransition = (l: Line) =>
    isRightAligned(l) || (l.text.length <= 60 && TRANSITION_RE.test(l.text));
  const isCharacterStart = (l: Line, i: number) =>
    l.offset >= CHAR_INDENT &&
    l.text.length <= SHORT_NAME_MAX &&
    isAllCapsName(l.text) &&
    nextIndented(i);

  const cues: Cue[] = [];
  let id = 0;
  const push = (kind: CueKind, speaker: string, label: string, text: string, page: number, muted: boolean) => {
    cues.push({ id: `cue-${id++}`, kind, speaker, label, text, page, muted });
  };

  // 3. Regrouper les lignes en répliques.
  let i = 0;
  while (i < all.length) {
    const l = all[i];
    const text = l.text;

    if (isTransition(l)) {
      push('transition', NARRATOR, NARRATOR, text, l.page, false);
      i++;
      continue;
    }

    if (isCharacterStart(l, i)) {
      let label = text;
      let j = i + 1;

      // Suffixes de nom sur les lignes suivantes (ex. « (V.O.) (CONT'D) »).
      while (j < all.length && isParenthetical(all[j].text) && all[j].offset >= l.offset - 15) {
        label += ` ${all[j].text}`;
        j++;
      }

      let spoken = '';
      const flushSpoken = () => {
        if (spoken.trim()) {
          push('dialogue', baseName(label), label, spoken.trim(), l.page, false);
          spoken = '';
        }
      };
      while (j < all.length) {
        const n = all[j];
        if (n.offset < DIALOG_INDENT) break;
        // Une transition alignée à droite peut être indentée comme un dialogue : on s'arrête.
        if (isTransition(n)) break;
        if (isCharacterStart(n, j)) break;
        // Indication de jeu au milieu d'une réplique : elle devient sa propre réplique
        // (lue par le narrateur des indications), et le personnage reprend après.
        if (isParenthetical(n.text)) {
          flushSpoken();
          push('parenthetical', NARRATOR, NARRATOR, n.text, n.page, false);
          j++;
          continue;
        }
        spoken += (spoken ? ' ' : '') + n.text;
        j++;
      }
      flushSpoken();
      i = j;
      continue;
    }

    if (isParenthetical(text) && l.offset >= DIALOG_INDENT) {
      push('parenthetical', NARRATOR, NARRATOR, text, l.page, false);
      i++;
      continue;
    }

    // Ligne centrée (page de titre, en-tête de séquence) : muette.
    const centerRatio = (l.x0 + l.x1) / 2 / l.pageWidth;
    const isCentered =
      l.offset >= 90 &&
      l.x1 <= l.pageWidth - left - 60 &&
      Math.abs(centerRatio - 0.5) < 0.07 &&
      text.length <= 80;
    if (isCentered) {
      push('title', NARRATOR, NARRATOR, text, l.page, true);
      i++;
      continue;
    }

    if (l.offset >= DIALOG_INDENT) {
      // Ligne indentée sans nom de personnage : on la rattache à la réplique précédente si possible.
      const prev = cues[cues.length - 1];
      if (prev && prev.kind === 'dialogue') {
        prev.text += ` ${text}`;
      } else {
        push('narration', NARRATOR_ACTIONS, NARRATOR_ACTIONS, text, l.page, false);
      }
      i++;
      continue;
    }

    if (SCENE_RE.test(text)) {
      push('scene', NARRATOR, NARRATOR, text, l.page, false);
      i++;
      continue;
    }

    // Plan / indication en majuscules : regrouper les lignes de majuscules consécutives.
    if (isPlanLine(text)) {
      let shot = text;
      let j = i + 1;
      while (j < all.length) {
        const n = all[j];
        if (n.offset >= DIALOG_INDENT) break;
        if (isTransition(n)) break;
        if (SCENE_RE.test(n.text)) break;
        if (!isPlanLine(n.text)) break;
        shot += ` ${n.text}`;
        j++;
      }
      push('shot', NARRATOR, NARRATOR, shot, l.page, false);
      i = j;
      continue;
    }

    // Action : regrouper les lignes consécutives en un paragraphe.
    let action = text;
    let j = i + 1;
    while (j < all.length) {
      const n = all[j];
      if (n.offset >= DIALOG_INDENT) break;
      if (isTransition(n)) break;
      if (SCENE_RE.test(n.text)) break;
      if (isPlanLine(n.text)) break;
      action += ` ${n.text}`;
      j++;
    }
    push('narration', NARRATOR_ACTIONS, NARRATOR_ACTIONS, action, l.page, false);
    i = j;
  }

  // 4. Liste des personnages dans l'ordre d'apparition.
  const characters: string[] = [];
  for (const c of cues) {
    if (c.kind === 'dialogue' && !c.muted && !characters.includes(c.speaker)) characters.push(c.speaker);
  }

  return { cues, characters };
}
