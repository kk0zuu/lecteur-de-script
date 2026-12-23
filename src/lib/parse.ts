import type { ExtractedPage, PositionedLine } from './pdfLines';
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
  y: number;
  page: number;
  pageWidth: number;
  height: number;
  offset: number;
}

/** Bloc de double dialogue : deux répliques côte à côte, jouées en même temps. */
interface SideBlock {
  top: number;
  bottom: number;
  label: string;
  speaker: string;
  text: string;
  lines: PositionedLine[];
}

interface DualBlock {
  page: number;
  top: number;
  parts: SideBlock[];
  lines: PositionedLine[];
}

/**
 * Trouve les blocs de personnage d'une colonne (gauche ou droite) :
 * un nom en majuscules, suivi d'un texte plus indenté à gauche que le nom.
 */
function findColumnBlocks(p: ExtractedPage, rightSide: boolean): SideBlock[] {
  const splitX = p.width * 0.44;
  const onSide = (x: number) => (rightSide ? x >= splitX : x < splitX);
  const lines = p.lines
    .filter((l) => l.text.trim() && onSide(l.x0))
    .slice()
    .sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const blocks: SideBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const sp = lines[i];
    const text = sp.text.trim();
    const candidate = text.length <= SHORT_NAME_MAX && !isParenthetical(text) && isAllCapsName(text);
    if (!candidate) {
      i++;
      continue;
    }
    let j = i + 1;
    let label = text;
    const extra: PositionedLine[] = [sp];
    while (j < lines.length && isParenthetical(lines[j].text) && Math.abs(lines[j].x0 - sp.x0) <= 25) {
      label += ` ${lines[j].text.trim()}`;
      extra.push(lines[j]);
      j++;
    }
    if (j >= lines.length) {
      i++;
      continue;
    }
    const first = lines[j];
    const dialogX = first.x0;
    // Le dialogue commence plus à gauche que le nom du personnage.
    if (sp.x0 - dialogX < 20) {
      i++;
      continue;
    }
    const dialogLines: PositionedLine[] = [];
    let k = j;
    let prevY: number | null = null;
    while (k < lines.length) {
      const l = lines[k];
      if (Math.abs(l.x0 - dialogX) > 25) break;
      if (prevY !== null && prevY - l.y > 36) break;
      const t = l.text.trim();
      // Le texte de la colonne gauche s'arrête avant la gouttière : une ligne qui
      // s'étend sur toute la largeur est la suite du script, pas le dialogue.
      if (!rightSide && l.x1 > p.width * 0.56) break;
      // Un titre de séquence, une scène ou un nom en majuscules marque la fin du bloc
      // (ex. « TITRE - "DÉNI" » juste après le double dialogue).
      if (dialogLines.length > 0 && (isPlanLine(t) || SCENE_RE.test(t) || TRANSITION_RE.test(t))) break;
      dialogLines.push(l);
      prevY = l.y;
      k++;
    }
    if (dialogLines.length === 0) {
      i++;
      continue;
    }
    const spoken = dialogLines
      .map((l) => l.text.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    blocks.push({
      top: sp.y,
      bottom: dialogLines[dialogLines.length - 1].y,
      label,
      speaker: baseName(label),
      text: spoken,
      lines: [...extra, ...dialogLines],
    });
    i = k;
  }
  return blocks;
}

/** Détecte les doubles dialogues : deux blocs de personnages alignés côte à côte. */
function detectDualBlocks(pages: ExtractedPage[]): { blocks: DualBlock[]; used: Set<PositionedLine> } {
  const blocks: DualBlock[] = [];
  const used = new Set<PositionedLine>();
  for (const p of pages) {
    const left = findColumnBlocks(p, false);
    const right = findColumnBlocks(p, true);
    if (left.length === 0 || right.length === 0) continue;
    const taken = new Set<SideBlock>();
    for (const lb of left) {
      let best: SideBlock | null = null;
      let bestDiff = Infinity;
      for (const rb of right) {
        if (taken.has(rb)) continue;
        const diff = Math.abs(rb.top - lb.top);
        if (diff <= 20 && diff < bestDiff) {
          best = rb;
          bestDiff = diff;
        }
      }
      if (!best) continue;
      taken.add(best);
      const lines = [...lb.lines, ...best.lines];
      for (const l of lines) used.add(l);
      blocks.push({ page: p.page, top: Math.max(lb.top, best.top), parts: [lb, best], lines });
    }
  }
  blocks.sort((a, b) => a.page - b.page || b.top - a.top);
  return { blocks, used };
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

/** Informations de la page de garde (titre, auteur, autres lignes). */
export interface TitlePageInfo {
  title: string;
  author?: string;
  /** Version, date, contact… dans l'ordre du document. */
  other: string[];
  /** Toutes les lignes de la page de garde, dans l'ordre exact du document. */
  lines?: string[];
}

export interface ParsedScript {
  cues: Cue[];
  characters: string[];
  titlePage?: TitlePageInfo;
}

/** Ligne centrée dans la page (en-tête, page de garde). */
function isCenteredLine(l: Line, left: number): boolean {
  const centerRatio = (l.x0 + l.x1) / 2 / l.pageWidth;
  return (
    l.offset >= 90 &&
    l.x1 <= l.pageWidth - left - 60 &&
    Math.abs(centerRatio - 0.5) < 0.07 &&
    l.text.length <= 80
  );
}

/** « Written by », « Écrit par », « Scénario de »… ou ligne « by » / « par » seule. */
const WRITTEN_BY_RE =
  /^(?:written\s+by|writen\s+by|écrit\s+par|ecrit\s+par|un\s+scénario\s+de|scénario\s+de|scenario\s+de|un\s+film\s+de|créé\s+par|cree\s+par|created\s+by|auteur|author)\b[\s:.\-–—]*(.*)$/i;
const BY_ONLY_RE = /^(?:by|par)[\s:.\-–—]*$/i;
/** Mots qui indiquent une information de page de garde, pas un nom d'auteur. */
const INFO_WORDS_RE =
  /\b(draft|version|date|script|scénario|scenario|adaptation|based|episode|épisode|saison|season|copyright|tous droits|rights|story|histoire|idée|idea|réalisé|realise|directed|produced|produit|contact|adresse|address|tel|tél|mail|http|www|page)\b|©|@/i;
const NAME_CONNECTORS = new Set(['et', 'and', 'de', 'da', 'van', 'von', 'la', 'le', 'du', 'des', 'the', 'of']);

/** Vrai si la ligne ressemble à un nom d'auteur (un ou plusieurs noms, sans chiffres). */
export function looksLikeAuthorName(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 70 || /\d/.test(t) || INFO_WORDS_RE.test(t)) return false;
  const names = t.split(/\s*(?:&|\bet\b|\band\b)\s*/i).filter(Boolean);
  if (names.length === 0) return false;
  for (const name of names) {
    const words = name.split(/[\s.]+/).filter(Boolean);
    if (words.length === 0) return false;
    const real = words.filter((w) => !NAME_CONNECTORS.has(w.toLowerCase()));
    if (real.length === 0) return false;
    for (const w of real) {
      if (!/[A-ZÀ-ÖØ-Þ]/.test(w[0])) return false;
    }
  }
  return true;
}

/**
 * Déduit titre, auteur et autres informations à partir des lignes de la page de garde :
 * - si « Écrit par / Written by » est présent : lignes avant = titre, ligne suivante = auteur ;
 * - sinon : première ligne = titre, première ligne qui ressemble à un nom = auteur ;
 * - le reste = autres informations (version, date, contact…).
 */
export function extractTitlePage(lines: string[]): TitlePageInfo | undefined {
  const items = lines.map((t) => t.trim()).filter(Boolean);
  if (items.length === 0) return undefined;

  let labelIdx = -1;
  let inlineAuthor = '';
  for (let i = 0; i < items.length; i++) {
    const m = WRITTEN_BY_RE.exec(items[i]);
    const only = i > 0 || items.length > 1 ? BY_ONLY_RE.test(items[i]) : false;
    if (m) {
      labelIdx = i;
      inlineAuthor = (m[1] ?? '').trim();
      break;
    }
    if (only) {
      labelIdx = i;
      inlineAuthor = '';
      break;
    }
  }

  if (labelIdx >= 0) {
    const before = items.slice(0, labelIdx).filter((t) => !WRITTEN_BY_RE.test(t) && !BY_ONLY_RE.test(t));
    const title = before.join(' ').trim() || items[0];
    let author: string | undefined;
    const other: string[] = [];
    const after = items.slice(labelIdx + 1);
    if (inlineAuthor) {
      author = inlineAuthor;
      other.push(...after);
    } else if (after.length > 0) {
      author = after[0];
      other.push(...after.slice(1));
    }
    return {
      title,
      author,
      other: other.filter((t) => !WRITTEN_BY_RE.test(t) && !BY_ONLY_RE.test(t)),
      lines: items,
    };
  }

  // Sans mention « écrit par » : titre = première ligne, auteur = premier nom trouvé ensuite.
  const title = items[0];
  let author: string | undefined;
  const other: string[] = [];
  for (let i = 1; i < items.length; i++) {
    const t = items[i];
    if (!author && looksLikeAuthorName(t)) author = t;
    else other.push(t);
  }
  return { title, author, other, lines: items };
}

/** Assemble deux morceaux de phrase pour la lecture (point entre les phrases). */
function joinSentence(base: string, part: string): string {
  const b = base.replace(/\s+/g, ' ').trim();
  const p = part.replace(/\s+/g, ' ').trim();
  if (!b) return p;
  if (!p) return b;
  return /[.!?…]$/.test(b) ? `${b} ${p}` : `${b}. ${p}`;
}

/**
 * Réplique d'introduction lue par le narrateur des actions avant le script :
 * strictement le texte de la page de garde (titre, auteur, autres lignes),
 * sans rien ajouter, puis pause de 1 s.
 */
export function buildIntroCue(tp: TitlePageInfo, _lang: 'fr' | 'en' = 'fr'): Cue {
  const lines = (tp.lines ?? [tp.title, ...(tp.author ? [tp.author] : []), ...tp.other])
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  let text = '';
  for (const line of lines) {
    const t = line.replace(/[.\s]+$/, '');
    if (!t) continue;
    if (!text) {
      text = t;
    } else if (/\b(?:written\s+by|by|écrit\s+par|ecrit\s+par|par)$/i.test(text)) {
      // « Written by » / « Écrit par » : le nom suit sur la même phrase.
      text = `${text} ${t}`;
    } else {
      text = joinSentence(text, t);
    }
  }
  if (!text) text = tp.title.replace(/\s+/g, ' ').trim();
  return {
    id: 'cue-intro',
    kind: 'narration',
    speaker: NARRATOR_ACTIONS,
    label: NARRATOR_ACTIONS,
    text,
    page: 1,
    muted: false,
    pauseAfter: 1000,
  };
}

export function parseScript(pages: ExtractedPage[]): ParsedScript {
  if (pages.every((p) => p.lines.every((l) => !l.text.trim()))) return { cues: [], characters: [] };

  // 0. Repérer les doubles dialogues (deux colonnes côte à côte).
  const { blocks: dualBlocks, used: dualLines } = detectDualBlocks(pages);

  // 1. Aplatir les pages et retirer les numéros de page et les blocs de double dialogue.
  const allLines: Line[] = [];
  for (const p of pages) {
    for (const l of p.lines) {
      const text = l.text.trim();
      if (!text) continue;
      // Numéro de page (en haut à droite, en bas à gauche… peu importe le côté) : muet.
      if (isPageNumberLine(text, l.y, p.height, l.size)) continue;
      // Les lignes d'un double dialogue sont traitées à part.
      if (dualLines.has(l)) continue;
      allLines.push({ text, x0: l.x0, x1: l.x1, y: l.y, page: p.page, pageWidth: p.width, height: p.height, offset: 0 });
    }
  }

  // 2. Marge gauche = x0 le plus à gauche parmi les lignes d'une certaine longueur.
  let left = Infinity;
  for (const l of allLines) {
    if (l.text.length >= 12) left = Math.min(left, l.x0);
  }
  if (!isFinite(left)) left = allLines.length > 0 ? Math.min(...allLines.map((l) => l.x0)) : 0;
  for (const l of allLines) l.offset = Math.round(l.x0 - left);

  // 2 bis. Page de garde : lignes du début de la première page avant le script.
  let titlePage: TitlePageInfo | undefined;
  let consumed = 0;
  const firstPageNo = pages[0]?.page ?? 1;
  const firstPageLines = allLines.filter((l) => l.page === firstPageNo);
  if (firstPageLines.length > 0 && isCenteredLine(firstPageLines[0], left)) {
    let boundary = -1;
    for (let k = 0; k < firstPageLines.length; k++) {
      const l = firstPageLines[k];
      const startsScript =
        (SCENE_RE.test(l.text) && l.offset < DIALOG_INDENT) ||
        (isParenthetical(l.text) && l.offset >= DIALOG_INDENT) ||
        (l.offset >= CHAR_INDENT && l.text.length <= SHORT_NAME_MAX && isAllCapsName(l.text) && k + 1 < firstPageLines.length && firstPageLines[k + 1].offset >= DIALOG_INDENT) ||
        (l.text.length <= 60 && TRANSITION_RE.test(l.text) && !isCenteredLine(l, left)) ||
        (l.x1 >= l.pageWidth - left - 14 && l.offset > 50 && !isCenteredLine(l, left));
      if (startsScript) {
        boundary = k;
        break;
      }
    }
    const count = boundary === -1 ? firstPageLines.length : boundary;
    if (count > 0) {
      titlePage = extractTitlePage(firstPageLines.slice(0, count).map((l) => l.text));
      consumed = count;
    }
  }
  const all = allLines.slice(consumed);

  // 2 ter. Les blocs de double dialogue sont insérés à leur place dans l'ordre du script.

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
  let dualIdx = 0;
  const pushDual = (b: DualBlock) => {
    const group = `dual-${b.page}-${Math.round(b.top)}`;
    for (const part of b.parts) {
      cues.push({
        id: `cue-${id++}`,
        kind: 'dialogue',
        speaker: part.speaker,
        label: part.label,
        text: part.text,
        page: b.page,
        muted: false,
        overlapGroup: group,
        volume: 0.5,
      });
    }
  };
  const flushDualBefore = (page: number, y: number) => {
    while (dualIdx < dualBlocks.length) {
      const b = dualBlocks[dualIdx];
      if (b.page < page || (b.page === page && b.top >= y)) {
        pushDual(b);
        dualIdx++;
      } else break;
    }
  };

  // 3. Regrouper les lignes en répliques.
  let i = 0;
  while (i < all.length) {
    const l = all[i];
    const text = l.text;
    flushDualBefore(l.page, l.y);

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

    // Ligne centrée (en-tête de séquence) : muette.
    if (isCenteredLine(l, left)) {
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

  while (dualIdx < dualBlocks.length) {
    pushDual(dualBlocks[dualIdx]);
    dualIdx++;
  }

  // 4. Liste des personnages dans l'ordre d'apparition.
  const characters: string[] = [];
  for (const c of cues) {
    if (c.kind === 'dialogue' && !c.muted && !characters.includes(c.speaker)) characters.push(c.speaker);
  }

  return { cues, characters, titlePage };
}
