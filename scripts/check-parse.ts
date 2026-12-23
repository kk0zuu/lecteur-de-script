// Vérifie l'extraction PDF + le découpage sur le PDF de test.
// Usage : bun scripts/check-parse.ts
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { groupItemsIntoLines, type ExtractedPage, type TextItemLike } from '../src/lib/pdfLines';
import {
  buildIntroCue,
  extractTitlePage,
  isPageNumberText,
  looksLikeAuthorName,
  parseScript,
  NARRATOR,
  NARRATOR_ACTIONS,
} from '../src/lib/parse';
import { detectLanguage } from '../src/lib/language';
import {
  autoAssign,
  customModelIds,
  customModelSource,
  filterVoices,
  isNaturalVoice,
  PIPER_VOICES,
  suggestVoiceFilters,
  voiceById,
  voiceModel,
  voicesForLanguage,
} from '../src/lib/voices';
import { PATH_MAP } from '@diffusionstudio/vits-web';
import { detectGender } from '../src/lib/gender';
import { toSpeakable, splitForSpeech } from '../src/lib/speech';
import { filterKnownIds } from '../src/lib/phonemeIds';
import { preloadVoiceIds, upcomingVoiceIds } from '../src/lib/preload';
import type { Cue } from '../src/lib/types';

const pdfPath = process.argv[2] || 'scripts/test-script.pdf';
const data = new Uint8Array(readFileSync(pdfPath));

const pdf = await pdfjs.getDocument({ data, useWorkerFetch: false, isEvalSupported: false, useSystemFonts: true }).promise;
const pages: ExtractedPage[] = [];
for (let n = 1; n <= pdf.numPages; n++) {
  const page = await pdf.getPage(n);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items: TextItemLike[] = [];
  for (const raw of content.items) {
    if ('str' in raw) items.push(raw as unknown as TextItemLike);
  }
  pages.push({ page: n, width: viewport.width, height: viewport.height, lines: groupItemsIntoLines(items, viewport.width, viewport.height) });
}

const parsed = parseScript(pages);

let failures = 0;
function check(label: string, cond: boolean, detail = '') {
  if (cond) {
    console.log(`  ok   ${label}`);
  } else {
    failures++;
    console.log(`  FAIL ${label} ${detail}`);
  }
}

console.log(`PDF : ${pdfPath} — ${pages.length} page(s), ${parsed.cues.length} répliques, ${parsed.characters.length} personnages`);
console.log('Personnages :', parsed.characters.join(' | '));
console.log('Langue détectée :', detectLanguage(parsed.cues));
console.log('');
console.log('--- Répliques ---');
for (const c of parsed.cues) {
  const tag = c.muted ? '[muet]' : c.kind === 'dialogue' ? `[${c.speaker}]` : '[Narrateur]';
  console.log(`${tag}${c.kind === 'transition' ? ' ' + c.label : ''} ${c.text.slice(0, 80)}${c.text.length > 80 ? '…' : ''}`);
}
console.log('');

const spoken = parsed.cues.filter((c) => !c.muted).map((c) => c.text).join(' ');
const dialogue = parsed.cues.filter((c) => c.kind === 'dialogue' && !c.muted);
const bySpeaker = (name: string) => dialogue.filter((c) => c.speaker === name);

check('première réplique = CHRIS', dialogue[0]?.speaker === 'CHRIS' && dialogue[0]?.text === "J'ai cette manie…");
check('CHRIS (V.O.) et CHRIS (CONT\'D) fusionnés dans CHRIS', bySpeaker('CHRIS').length >= 4);
check('aucun nom de personnage dans le texte lu', !/\(V\.O\.\)|\(CONT'D\)|\(H\.C\.\)|CHUCHOTE|VIA CHRIS/.test(spoken));
check('scène reconnue', parsed.cues.some((c) => c.kind === 'scene' && c.text === 'INT. HALL LYCÉE - JOUR'));
check('I/E reconnu comme scène', parsed.cues.some((c) => c.kind === 'scene' && c.text.startsWith('I/E.')));
// Transitions : lues par le narrateur des indications.
check(
  'JUMP CUT lu par les indications',
  parsed.cues.some((c) => c.kind === 'transition' && !c.muted && c.speaker === NARRATOR && c.text === 'JUMP CUT TO:'),
);
check(
  'FIN DE L\'ÉPISODE lue par les indications',
  parsed.cues.some((c) => c.kind === 'transition' && !c.muted && c.speaker === NARRATOR && c.text.startsWith("FIN DE L'ÉPISODE")),
);
check(
  'Fin POV Chris lue par les indications',
  parsed.cues.some((c) => c.kind === 'transition' && !c.muted && c.speaker === NARRATOR && c.text === 'Fin POV Chris'),
);
check(
  'Fin alter Chris lue par les indications',
  parsed.cues.some((c) => c.kind === 'transition' && !c.muted && c.speaker === NARRATOR && c.text === 'Fin alter Chris'),
);

// Plans / indications en majuscules : séparés des actions, lus par les indications.
check(
  'CAMÉRA SUBJECTIVE = plan',
  parsed.cues.some((c) => c.kind === 'shot' && !c.muted && c.speaker === NARRATOR && c.text === 'CAMÉRA SUBJECTIVE - CHRIS'),
);
check(
  'GROS PLAN SUR L\'OEIL = plan',
  parsed.cues.some((c) => c.kind === 'shot' && !c.muted && c.speaker === NARRATOR && c.text === "GROS PLAN SUR L'OEIL DE CHRIS"),
);
check(
  'action avant un plan non polluée',
  parsed.cues.some((c) => c.kind === 'narration' && c.text === 'CHRIS est assis sur un banc dans le hall d’entrée du lycée, il trépigne frénétiquement du pied droit.'),
);
check(
  'action entre deux plans gardée entière',
  parsed.cues.some((c) => c.kind === 'narration' && c.text.startsWith('Il commence à s\'approcher de Soleil')),
);
check(
  'scène lue par les indications',
  parsed.cues.every((c) => c.kind !== 'scene' || (c.speaker === NARRATOR && !c.muted)),
);
check(
  'actions lues par le narrateur des actions',
  parsed.cues.filter((c) => c.kind === 'narration').every((c) => c.speaker === NARRATOR_ACTIONS && !c.muted),
);
check(
  'indications (scènes, plans, transitions) par le narrateur des indications',
  parsed.cues
    .filter((c) => ['scene', 'shot', 'transition'].includes(c.kind))
    .every((c) => c.speaker === NARRATOR),
);
// Détection synthétique des plans (PLAN LARGE, PLAN RAPPROCHÉ POITRINE…).
const synthShot = parseScript([
  {
    page: 1,
    width: 612,
    height: 792,
    lines: [
      { text: 'PLAN LARGE', x0: 108, x1: 180, y: 700, size: 12 },
      { text: 'Soleil fait quelques pas en arrière.', x0: 108, x1: 400, y: 686, size: 12 },
      { text: 'PLAN RAPPROCHÉ POITRINE', x0: 108, x1: 300, y: 660, size: 12 },
      { text: 'Chris arbore un sourire.', x0: 108, x1: 320, y: 646, size: 12 },
    ],
  },
]);
check(
  'PLAN LARGE et PLAN RAPPROCHÉ POITRINE = plans',
  synthShot.cues.filter((c) => c.kind === 'shot').length === 2 &&
    synthShot.cues.some((c) => c.kind === 'shot' && c.text === 'PLAN LARGE') &&
    synthShot.cues.some((c) => c.kind === 'shot' && c.text === 'PLAN RAPPROCHÉ POITRINE'),
);
check(
  'les actions autour des plans restent des actions',
  synthShot.cues.filter((c) => c.kind === 'narration').map((c) => c.text).join('|') ===
    'Soleil fait quelques pas en arrière.|Chris arbore un sourire.',
);
check('PLAN LARGE lu par les indications', synthShot.cues[0]?.speaker === NARRATOR);
check('action synthétique lue par le narrateur des actions', synthShot.cues[1]?.speaker === NARRATOR_ACTIONS);
// Indications de jeu : lues par le narrateur des indications.
check(
  '(silence) lu par les indications',
  parsed.cues.some((c) => c.kind === 'parenthetical' && !c.muted && c.speaker === NARRATOR && c.text === '(silence)'),
);
check(
  '(un temps) lu par les indications',
  parsed.cues.some((c) => c.kind === 'parenthetical' && !c.muted && c.speaker === NARRATOR && c.text === '(un temps)'),
);
check(
  '(silence - un temps) lu par les indications',
  parsed.cues.some((c) => c.kind === 'parenthetical' && !c.muted && c.speaker === NARRATOR && c.text === '(silence - un temps)'),
);
check(
  'toutes les indications de jeu sont lues par les indications',
  parsed.cues.filter((c) => c.kind === 'parenthetical').every((c) => !c.muted && c.speaker === NARRATOR),
);
// Indication de jeu au milieu d'une réplique : la réplique est coupée autour.
const synthParen = parseScript([
  {
    page: 1,
    width: 612,
    height: 792,
    lines: [
      { text: 'Il attend dans le couloir.', x0: 108, x1: 310, y: 714, size: 12 },
      { text: 'CHRIS', x0: 266, x1: 310, y: 700, size: 12 },
      { text: "J'ai cette manie…", x0: 180, x1: 320, y: 686, size: 12 },
      { text: '(silence)', x0: 222, x1: 290, y: 672, size: 12 },
      { text: 'Tu es qui ?', x0: 180, x1: 290, y: 658, size: 12 },
    ],
  },
]);
const parenCues = synthParen.cues.filter((c) => c.kind !== 'narration');
check(
  'parenthetical dans un dialogue : répliques séparées',
  parenCues.map((c) => `${c.kind}:${c.text}`).join('|') ===
    "dialogue:J'ai cette manie…|parenthetical:(silence)|dialogue:Tu es qui ?",
);
check(
  'parenthetical dans un dialogue : narrateur des indications',
  parenCues[1]?.speaker === NARRATOR && parenCues[1]?.muted === false,
);
check(
  'parenthetical dans un dialogue : même personnage autour',
  parenCues[0]?.speaker === 'CHRIS' && parenCues[2]?.speaker === 'CHRIS',
);
check(
  'parenthetical FR : (silence - un temps) → silence. un temps',
  toSpeakable('(silence - un temps)', 'fr', 'parenthetical') === 'silence. un temps',
);
check('parenthetical FR : (silence) → silence', toSpeakable('(silence)', 'fr', 'parenthetical') === 'silence');
check('VOIX DOCUMENTAIRE capté', bySpeaker('VOIX DOCUMENTAIRE').some((c) => c.text.startsWith('En moyenne')));
check('MAMAN (H.C.) capté', bySpeaker('MAMAN').some((c) => c.text === 'Chris ! Vient voir.'));
check('ENTITÉ - DÉNI capté (sans suffixe)', bySpeaker('ENTITÉ - DÉNI').length === 1);
check('FIG 1 et FIG 2 captés', bySpeaker('FIG 1').length === 1 && bySpeaker('FIG 2').length === 1);
check('Alter Chris (ÉTOILE) reste une action', !parsed.characters.includes('Alter Chris'));
// Page de garde : titre et auteur déduits, puis lus par le narrateur des actions.
check('page de garde : titre détecté', parsed.titlePage?.title === 'Chris & Soleil');
check('page de garde : auteur détecté sans mention « écrit par »', parsed.titlePage?.author === 'Ian GANDOU & Ethan MITRI');
check('page de garde : autres informations gardées', parsed.titlePage?.other.join('|') === 'First Draft');
const introFr = buildIntroCue(parsed.titlePage as NonNullable<typeof parsed.titlePage>, 'fr');
check(
  'intro lue par le narrateur des actions',
  introFr.speaker === NARRATOR_ACTIONS && !introFr.muted && introFr.kind === 'narration',
);
check(
  'intro : strictement le texte de la page de garde, sans rien ajouter',
  introFr.text === 'Chris & Soleil. First Draft. Ian GANDOU & Ethan MITRI' &&
    !introFr.text.includes('Écrit par'),
);
check('intro : pause de 1 seconde avant le script', introFr.pauseAfter === 1000);
const tpWritten = extractTitlePage(['Mon Film', 'Written by', 'John Doe', 'Version 2', 'contact@example.com']);
check(
  'page de garde avec « Written by »',
  tpWritten?.title === 'Mon Film' && tpWritten.author === 'John Doe' && tpWritten.other.join('|') === 'Version 2|contact@example.com',
);
check(
  'intro avec « Written by » écrit sur la page : lu tel quel',
  buildIntroCue(tpWritten as NonNullable<typeof tpWritten>, 'en').text ===
    'Mon Film. Written by John Doe. Version 2. contact@example.com',
);
const tpSimple = extractTitlePage(['Mon Film', 'Jean Dupont']);
check(
  'page de garde sans mention : 2 lignes = titre + auteur',
  tpSimple?.title === 'Mon Film' && tpSimple.author === 'Jean Dupont' && tpSimple.other.length === 0,
);
const tpInline = extractTitlePage(['Mon Film', 'Écrit par Jean Dupont', '2026']);
check(
  'page de garde : « Écrit par Jean Dupont » sur une ligne',
  tpInline?.author === 'Jean Dupont' && tpInline.other.join('|') === '2026',
);
const tpNoAuthor = extractTitlePage(['Mon Film', 'First Draft', '06 12 34 56 78']);
check(
  'page de garde sans auteur : titre + autres infos',
  tpNoAuthor?.author === undefined && tpNoAuthor?.other.join('|') === 'First Draft|06 12 34 56 78',
);
check(
  'nom d’auteur : rejette version, date, contact',
  looksLikeAuthorName('Jean Dupont') &&
    looksLikeAuthorName('Ian GANDOU & Ethan MITRI') &&
    !looksLikeAuthorName('First Draft') &&
    !looksLikeAuthorName('contact@example.com') &&
    !looksLikeAuthorName('Version 2'),
);
check("première réplique lue = CHRIS, pas le générique", parsed.cues.find((c) => !c.muted)?.speaker === 'CHRIS');
check('Alter Chris (ÉTOILE) muet (en-tête centré)', parsed.cues.some((c) => c.kind === 'title' && c.text === 'Alter Chris (ÉTOILE)'));
check('pas de numéro de page dans les répliques', !parsed.cues.some((c) => /^\d+\.?$/.test(c.text)));

// Numéros de page : reconnus en haut ou en bas, à gauche ou à droite.
const pageWithNumbers = (
  lines: Array<{ text: string; x0: number; x1: number; y: number; size?: number }>,
  page = 1,
) => ({
  page,
  width: 612,
  height: 792,
  lines: lines.map((l) => ({ size: 12, ...l })),
});
const numBase = [
  { text: 'Il marche dans la rue.', x0: 108, x1: 320, y: 650 },
  { text: 'Il s’arrête devant la porte.', x0: 108, x1: 340, y: 636 },
];
const topRightNum = parseScript([
  pageWithNumbers([...numBase, { text: '1.', x0: 480, x1: 494, y: 750 }]),
  pageWithNumbers([...numBase, { text: '2.', x0: 480, x1: 494, y: 750 }], 2),
]);
check(
  'numéro de page en haut à droite muet (1., 2.)',
  topRightNum.cues.length === 1 &&
    topRightNum.cues[0].text ===
      'Il marche dans la rue. Il s’arrête devant la porte. Il marche dans la rue. Il s’arrête devant la porte.',
);
check('numéro de page en haut à droite absent des répliques', !topRightNum.cues.some((c) => c.text.trim() === '1.' || c.text.trim() === '2.'));
const bottomLeftNum = parseScript([pageWithNumbers([...numBase, { text: '3', x0: 72, x1: 82, y: 40 }], 3)]);
const bottomRightNum = parseScript([pageWithNumbers([...numBase, { text: '- 4 -', x0: 500, x1: 540, y: 38 }], 4)]);
const topLeftNum = parseScript([pageWithNumbers([...numBase, { text: '5.', x0: 72, x1: 88, y: 756 }], 5)]);
check('numéro de page en bas à gauche muet', bottomLeftNum.cues.length === 1 && !bottomLeftNum.cues[0].text.includes('3'));
check('numéro de page en bas à droite muet', bottomRightNum.cues.length === 1 && !bottomRightNum.cues[0].text.includes('4'));
check('numéro de page en haut à gauche muet', topLeftNum.cues.length === 1 && !topLeftNum.cues[0].text.includes('5'));
const midNumber = parseScript([
  pageWithNumbers([
    { text: 'Il compte :', x0: 108, x1: 200, y: 420 },
    { text: '42', x0: 108, x1: 122, y: 406 },
  ]),
]);
check(
  'un nombre dans le corps du texte n’est pas pris pour une page',
  midNumber.cues.some((c) => c.text.includes('42')),
);
const topScene = parseScript([
  pageWithNumbers([
    { text: 'INT. HALL - JOUR', x0: 108, x1: 280, y: 750 },
    { text: 'Il entre.', x0: 108, x1: 180, y: 700 },
  ]),
]);
check('une scène en haut de page n’est pas muette', topScene.cues[0]?.kind === 'scene' && topScene.cues[0]?.text === 'INT. HALL - JOUR');
check(
  'isPageNumberText : motifs reconnus',
  ['1.', '12', '- 7 -', 'Page 3', '3 / 12'].every((t) => isPageNumberText(t)) &&
    ['INT. HALL', '42 ans', '1998', 'FIN'].every((t) => !isPageNumberText(t)),
);
// Double dialogue : deux colonnes côte à côte, jouées en même temps.
const splitItems: TextItemLike[] = [
  { str: 'En moyenne, une éclipse', width: 120, transform: [12, 0, 0, 12, 180, 600] },
  { str: 'Chris ! Vient voir.', width: 110, transform: [12, 0, 0, 12, 330, 600] },
];
const splitLines = groupItemsIntoLines(splitItems, 612, 792);
check(
  'deux colonnes sur une même ligne sont séparées',
  splitLines.length === 2 &&
    splitLines[0].text === 'En moyenne, une éclipse' &&
    splitLines[1].text === 'Chris ! Vient voir.' &&
    Math.abs(splitLines[0].y - splitLines[1].y) < 0.01 &&
    splitLines[1].x0 === 330,
);
const dualPage: ExtractedPage = {
  page: 1,
  width: 612,
  height: 792,
  lines: [
    { text: 'INT. SALON - JOUR', x0: 108, x1: 280, y: 700, size: 12 },
    { text: 'Chris regarde la télévision.', x0: 108, x1: 330, y: 680, size: 12 },
    { text: 'VOIX DOCUMENTAIRE', x0: 266, x1: 388, y: 640, size: 12 },
    { text: "(V.O.) (CONT'D)", x0: 266, x1: 374, y: 626, size: 12 },
    { text: 'MAMAN (H.C.)', x0: 430, x1: 516, y: 640, size: 12 },
    { text: 'En moyenne, une éclipse', x0: 180, x1: 330, y: 612, size: 12 },
    { text: 'Chris ! Vient voir.', x0: 330, x1: 440, y: 612, size: 12 },
    { text: 'totale se produit sur Terre', x0: 180, x1: 330, y: 598, size: 12 },
    { text: 'TITRE - "DÉNI"', x0: 108, x1: 220, y: 560, size: 12 },
  ],
};
const dual = parseScript([dualPage]);
const dualCues = dual.cues.filter((c) => c.overlapGroup);
check('double dialogue : deux répliques groupées', dualCues.length === 2);
check(
  'double dialogue : mêmes groupe et volume 50 %',
  !!dualCues[0]?.overlapGroup &&
    dualCues[0].overlapGroup === dualCues[1]?.overlapGroup &&
    dualCues[0].volume === 0.5 &&
    dualCues[1]?.volume === 0.5,
);
check(
  'double dialogue : voix, noms et textes',
  dualCues[0]?.speaker === 'VOIX DOCUMENTAIRE' &&
    dualCues[0]?.label === "VOIX DOCUMENTAIRE (V.O.) (CONT'D)" &&
    dualCues[0]?.text === 'En moyenne, une éclipse totale se produit sur Terre' &&
    dualCues[1]?.speaker === 'MAMAN' &&
    dualCues[1]?.label === 'MAMAN (H.C.)' &&
    dualCues[1]?.text === 'Chris ! Vient voir.',
);
check(
  'double dialogue : placé au bon endroit dans le script',
  dual.cues.map((c) => c.kind).join(',') === 'scene,narration,dialogue,dialogue,shot' &&
    dual.cues[0].text === 'INT. SALON - JOUR' &&
    dual.cues[4].text === 'TITRE - "DÉNI"',
);
check(
  'double dialogue : les deux personnages sont détectés',
  dual.characters.join('|') === 'VOIX DOCUMENTAIRE|MAMAN',
);
check('double dialogue : action avant conservée', dual.cues[1]?.text === 'Chris regarde la télévision.');
check('script simple : aucun double dialogue', parsed.cues.every((c) => !c.overlapGroup));

// Double dialogue réel : la colonne gauche commence au même bord que les actions.
// Le bloc doit s'arrêter au titre de séquence suivant, sans avaler la suite du script.
const dualRealPage: ExtractedPage = {
  page: 1,
  width: 612,
  height: 792,
  lines: [
    { text: 'Chris regarde la télévision.', x0: 108, x1: 480, y: 700, size: 12 },
    { text: 'VOIX DOCUMENTAIRE', x0: 190, x1: 310, y: 660, size: 12 },
    { text: "(V.O.) (CONT'D)", x0: 190, x1: 298, y: 646, size: 12 },
    { text: 'MAMAN (H.C.)', x0: 380, x1: 466, y: 660, size: 12 },
    { text: 'En moyenne, une éclipse solaire', x0: 108, x1: 330, y: 630, size: 12 },
    { text: 'Chris ! Vient voir.', x0: 330, x1: 430, y: 630, size: 12 },
    { text: 'totale se produit sur Terre tous', x0: 108, x1: 330, y: 616, size: 12 },
    { text: 'les 18 mois, et ne se reproduit au', x0: 108, x1: 330, y: 602, size: 12 },
    { text: 'même endroit que tout les 375 ans-', x0: 108, x1: 330, y: 588, size: 12 },
    { text: 'TITRE - "DÉNI"', x0: 108, x1: 220, y: 560, size: 12 },
    { text: 'La voix du documentaire s’étouffe et se brouille', x0: 108, x1: 480, y: 540, size: 12 },
    { text: 'jusqu’à devenir un bruit de fond.', x0: 108, x1: 340, y: 526, size: 12 },
  ],
};
const dualReal = parseScript([dualRealPage]);
const dualRealCues = dualReal.cues.filter((c) => c.overlapGroup);
check(
  'double dialogue réel : la colonne gauche s’arrête au bon endroit',
  dualRealCues.length === 2 &&
    dualRealCues[0]?.text ===
      'En moyenne, une éclipse solaire totale se produit sur Terre tous les 18 mois, et ne se reproduit au même endroit que tout les 375 ans-',
);
check(
  'double dialogue réel : le titre et l’action suivants ne sont pas avalés',
  dualReal.cues.some((c) => c.kind === 'shot' && c.text === 'TITRE - "DÉNI"') &&
    dualReal.cues.some((c) => c.kind === 'narration' && c.text.includes('La voix du documentaire s’étouffe')),
);
check(
  'double dialogue réel : ordre action, double dialogue, titre, action',
  dualReal.cues.map((c) => c.kind).join(',') === 'narration,dialogue,dialogue,shot,narration',
);
check('narrateur des actions présent', parsed.cues.some((c) => c.speaker === NARRATOR_ACTIONS && c.kind === 'narration' && !c.muted));
check('narrateur des indications présent', parsed.cues.some((c) => c.speaker === NARRATOR && !c.muted));
check('la première scène vient après la première réplique', parsed.cues.findIndex((c) => c.kind === 'scene') > parsed.cues.findIndex((c) => c.kind === 'dialogue'));
check('langue = fr', detectLanguage(parsed.cues) === 'fr');

// Attribution des voix Piper (7 voix françaises).
const speakers = [NARRATOR, ...parsed.characters];
const assign = autoAssign(speakers, 'fr');
check('narrateur et premier personnage ont des voix différentes', assign[NARRATOR].voiceId !== assign[parsed.characters[0]].voiceId);
const assign2 = autoAssign([NARRATOR, NARRATOR_ACTIONS, ...parsed.characters], 'fr', { CHRIS: 'm', SOLEIL: 'f' });
check('deux voix de narrateur différentes', assign2[NARRATOR].voiceId !== assign2[NARRATOR_ACTIONS].voiceId);
check('narrateur des indications = Siwis par défaut', assign2[NARRATOR].voiceId === 'fr_FR-siwis-medium');
check(
  'narrateur des actions = Pierre par défaut',
  assign2[NARRATOR_ACTIONS].voiceId === 'fr_FR-upmc-medium-pierre' &&
    voiceById(assign2[NARRATOR_ACTIONS].voiceId)?.gender === 'm',
);
check(
  'personnages : voix naturelles organiques par défaut',
  parsed.characters.every((c) => {
    const style = voiceById(assign2[c].voiceId)?.style;
    return style === 'veryNatural' || style === 'natural';
  }),
);
check(
  'personnages : aucune voix robotique par défaut',
  parsed.characters.every((c) => {
    const style = voiceById(assign2[c].voiceId)?.style;
    return style !== 'robotic' && style !== 'veryRobotic';
  }),
);
check(
  'personnages en anglais : voix naturelles par défaut',
  parsed.characters.every((c) => {
    const style = voiceById(autoAssign([NARRATOR, NARRATOR_ACTIONS, c], 'en', { [c]: 'f' })[c].voiceId)?.style;
    return style === 'veryNatural' || style === 'natural';
  }),
);
check(
  'aucun personnage ne prend les voix des narrateurs',
  parsed.characters.every((c) => assign2[c].voiceId !== assign2[NARRATOR].voiceId && assign2[c].voiceId !== assign2[NARRATOR_ACTIONS].voiceId),
);
check(
  'narrateur des actions en anglais = voix d’homme',
  voiceById(autoAssign([NARRATOR, NARRATOR_ACTIONS], 'en')[NARRATOR_ACTIONS].voiceId)?.gender === 'm',
);
check('les 5 premiers locuteurs ont 5 voix distinctes', new Set(speakers.slice(0, 5).map((s) => assign[s].voiceId)).size === 5);
check('personnages en surnombre -> voix recyclée', typeof assign[speakers[7]]?.voiceId === 'string');
check('tous les personnages ont une voix', parsed.characters.every((c) => !!assign[c]));
check('voix attribuées en français', Object.values(assign).every((a) => a.voiceId.startsWith('fr_')));
check("langue 'en' -> voix anglaises", Object.values(autoAssign(speakers, 'en')).every((a) => a.voiceId.startsWith('en_')));

// Genre des personnages et voix accordées.
check('CHRIS détecté homme', detectGender('CHRIS') === 'm');
check('MAMAN détectée femme', detectGender('MAMAN') === 'f');
check('rôle MÈRE DE CHRIS détecté femme', detectGender('MÈRE DE CHRIS') === 'f');
check('M. DUPONT détecté homme', detectGender('M. DUPONT') === 'm');
check('prénom inconnu, indice « elle » dans le script', detectGender('ZORBLAX', [{ speaker: 'AUTRE', text: 'ZORBLAX entre. Elle referme la porte.' }]) === 'f');
check('prénom inconnu, indice « il » dans le script', detectGender('ZORBLAX', [{ speaker: 'AUTRE', text: 'ZORBLAX entre. Il referme la porte.' }]) === 'm');
check('aucun indice -> genre inconnu', detectGender('ZORBLAX', []) === undefined);
check('narrateur sans genre', detectGender(NARRATOR) === undefined);
const frPool = voicesForLanguage('fr');
check('au moins 3 voix FR femmes et 3 hommes', frPool.filter((v) => v.gender === 'f').length >= 3 && frPool.filter((v) => v.gender === 'm').length >= 3);
check('voix EN hommes et femmes', voicesForLanguage('en').some((v) => v.gender === 'f') && voicesForLanguage('en').some((v) => v.gender === 'm'));
const gAssign = autoAssign([NARRATOR, 'CHRIS', 'MAMAN', 'SOLEIL'], 'fr', { CHRIS: 'm', MAMAN: 'f' });
check('CHRIS (homme) -> voix masculine', voiceById(gAssign.CHRIS.voiceId)?.gender === 'm');
check('MAMAN (femme) -> voix féminine', voiceById(gAssign.MAMAN.voiceId)?.gender === 'f');
check('CHRIS et MAMAN ont des voix différentes', gAssign.CHRIS.voiceId !== gAssign.MAMAN.voiceId);
check('genre conservé dans l’attribution', gAssign.CHRIS.gender === 'm' && gAssign.MAMAN.gender === 'f');
const pierre = voiceModel('fr_FR-upmc-medium-pierre');
check('Pierre = modèle UPMC, locuteur 1', pierre.modelId === 'fr_FR-upmc-medium' && pierre.speakerId === 1);
check('Jessica = modèle UPMC, locuteur 0', voiceModel('fr_FR-upmc-medium').speakerId === 0);

// Galerie des voix : catalogue étiqueté et filtres.
check(
  'aucune voix MLS dans le catalogue',
  !PIPER_VOICES.some((v) => /mls/i.test(v.id) || /mls/i.test(v.modelId ?? '') || /mls/i.test(v.name)),
);
check('catalogue FR : 9 voix, sans trou', voicesForLanguage('fr').length === 9);
check(
  'voix FR naturelles disponibles',
  voicesForLanguage('fr').filter(isNaturalVoice).length >= 5,
);
check(
  'voix FR : au moins 4 femmes et 4 hommes',
  voicesForLanguage('fr').filter((v) => v.gender === 'f').length >= 4 &&
    voicesForLanguage('fr').filter((v) => v.gender === 'm').length >= 4,
);
check(
  'source personnalisée Miro',
  customModelSource('fr_FR-miro-medium')?.baseName === 'miro_fr-FR' &&
    customModelSource('fr_FR-miro-medium')?.onnxUrl ===
      'https://huggingface.co/OpenVoiceOS/pipertts_fr-FR_miro/resolve/main/miro_fr-FR.onnx' &&
    customModelSource('fr_FR-miro-medium')?.configUrl ===
      'https://huggingface.co/OpenVoiceOS/pipertts_fr-FR_miro/resolve/main/miro_fr-FR.onnx.json',
);
check(
  'aucune source personnalisée pour le catalogue officiel',
  customModelSource('fr_FR-siwis-medium') === null &&
    customModelIds().length === PIPER_VOICES.filter((v) => v.repo && v.file && !v.modelId).length,
);
check('grande sélection EN', voicesForLanguage('en').length >= 20);
check(
  'chaque voix a genre, âge et style valides',
  PIPER_VOICES.every(
    (v) =>
      ['f', 'm'].includes(v.gender) &&
      ['young', 'adult', 'old'].includes(v.age) &&
      ['veryNatural', 'natural', 'robotic', 'veryRobotic'].includes(v.style),
  ),
);
check(
  'chaque modèle existe dans le catalogue Piper téléchargeable ou communautaire',
  PIPER_VOICES.every(
    (v) =>
      Boolean((PATH_MAP as Record<string, string>)[voiceModel(v.id).modelId]) ||
      customModelSource(voiceModel(v.id).modelId) !== null,
  ),
);
check(
  'chaque tranche d’âge a des voix (FR et EN)',
  ['young', 'adult', 'old'].every((age) =>
    PIPER_VOICES.some((v) => v.age === age),
  ),
);
check(
  'chaque style a des voix',
  ['veryNatural', 'natural', 'robotic', 'veryRobotic'].every((style) =>
    PIPER_VOICES.some((v) => v.style === style),
  ),
);
const frVoices = voicesForLanguage('fr');
check(
  'filtre Femme + Vieux + Très robotique',
  filterVoices(frVoices, { gender: 'f', age: 'old', style: 'veryRobotic' }).length === 0 &&
    filterVoices(PIPER_VOICES, { gender: 'm', age: 'old', style: 'veryRobotic' }).some(
      (v) => v.id === 'fr_FR-gilles-low',
    ),
);
check(
  'filtre Homme + Jeune',
  filterVoices(frVoices, { gender: 'm', age: 'young', style: 'all' }).map((v) => v.id).join(',') ===
    'fr_FR-tom-medium',
);
check(
  'filtre Tous laisse passer tout le catalogue',
  filterVoices(PIPER_VOICES, { gender: 'all', age: 'all', style: 'all' }).length === PIPER_VOICES.length,
);
check('suggestion : genre du personnage repris', suggestVoiceFilters('f').gender === 'f');
check('suggestion : narrateur sans genre → Tous', suggestVoiceFilters(undefined).gender === 'all');

// Préparation en arrière-plan : quelles voix préparer et quand.
const preloadMap = {
  [NARRATOR]: { voiceId: 'fr_FR-siwis-medium' },
  [NARRATOR_ACTIONS]: { voiceId: 'fr_FR-upmc-medium-pierre' },
  CHRIS: { voiceId: 'fr_FR-tom-medium' },
  MAMAN: { voiceId: 'fr_FR-upmc-medium' },
};
const preloadCues: Cue[] = [
  { id: 'a', kind: 'narration', speaker: NARRATOR_ACTIONS, label: NARRATOR_ACTIONS, text: 'Il marche.', page: 1, muted: false },
  { id: 'b', kind: 'narration', speaker: NARRATOR_ACTIONS, label: NARRATOR_ACTIONS, text: 'Il s’arrête.', page: 1, muted: false },
  { id: 'c', kind: 'dialogue', speaker: 'CHRIS', label: 'CHRIS', text: 'Salut.', page: 1, muted: false },
  { id: 'd', kind: 'transition', speaker: NARRATOR, label: NARRATOR, text: 'CUT TO:', page: 1, muted: false },
  { id: 'e', kind: 'dialogue', speaker: 'MAMAN', label: 'MAMAN', text: 'Viens.', page: 1, muted: false },
  { id: 'f', kind: 'title', speaker: NARRATOR, label: NARRATOR, text: 'TITRE', page: 1, muted: true },
];
check(
  'import : 3 premières voix préparées dans l’ordre',
  preloadVoiceIds(preloadCues, preloadMap, 'fr', 3).join(',') ===
    'fr_FR-upmc-medium-pierre,fr_FR-tom-medium,fr_FR-siwis-medium',
);
check(
  'import : au maximum 2 voix si demandé',
  preloadVoiceIds(preloadCues, preloadMap, 'fr', 2).join(',') ===
    'fr_FR-upmc-medium-pierre,fr_FR-tom-medium',
);
check(
  'import : sans doublon quand le même locuteur parle plusieurs fois',
  preloadVoiceIds([preloadCues[0], preloadCues[1]], preloadMap, 'fr', 3).join(',') ===
    'fr_FR-upmc-medium-pierre',
);
check(
  'pendant la lecture : voix de Chris préparée pendant que le narrateur parle',
  upcomingVoiceIds(preloadCues, 0, preloadMap, 'fr', 3).join(',') ===
    'fr_FR-upmc-medium-pierre,fr_FR-tom-medium,fr_FR-siwis-medium',
);
check(
  'pendant la lecture : Chris puis Maman après une réplique du narrateur',
  upcomingVoiceIds(preloadCues, 1, preloadMap, 'fr', 2).join(',') ===
    'fr_FR-tom-medium,fr_FR-siwis-medium',
);
check('pendant la lecture : dernière réplique → aucune voix à préparer', upcomingVoiceIds(preloadCues, 4, preloadMap, 'fr', 3).length === 0);
check(
  'voix par défaut si un locuteur n’a pas de voix attribuée',
  preloadVoiceIds([preloadCues[2]], {}, 'fr', 3).join(',') === 'fr_FR-siwis-medium',
);
check(
  'préchargement limité aux quelques répliques qui suivent',
  upcomingVoiceIds(preloadCues, 0, preloadMap, 'fr', 5, 1).join(',') === 'fr_FR-upmc-medium-pierre',
);

// Vocabulaire du narrateur et prononciation.
check('INT. -> Intérieur.', toSpeakable('INT. HALL LYCÉE - JOUR', 'fr', 'scene') === 'Intérieur. HALL LYCÉE. JOUR');
check('EXT. -> Extérieur.', toSpeakable('EXT. RUE - NUIT', 'fr', 'scene') === 'Extérieur. RUE. NUIT');
check('I/E -> Intérieur extérieur.', toSpeakable('I/E. MAISON - JOUR', 'fr', 'scene') === 'Intérieur extérieur. MAISON. JOUR');
check('INT. en anglais -> Interior.', toSpeakable('INT. HOUSE - DAY', 'en', 'scene') === 'Interior. HOUSE. DAY');
check('V.O. -> voix off', toSpeakable('Il parle en V.O.', 'fr', 'narration') === 'Il parle en voix off');
check('Chris prononcé Krisse en français', toSpeakable('CHRIS est assis.', 'fr', 'narration') === 'Krisse est assis.');
check('Chris inchangé en anglais', toSpeakable('CHRIS is sitting.', 'en', 'narration') === 'CHRIS is sitting.');
check('le texte du script reste intact', parsed.cues.some((c) => c.kind === 'scene' && c.text === 'INT. HALL LYCÉE - JOUR'));
check(
  'transition FR : JUMP CUT TO → Transition. Coupe sèche',
  toSpeakable('JUMP CUT TO:', 'fr', 'transition') === 'Transition. Coupe sèche',
);
check(
  'transition FR : SMASH CUT TO BLACK → Transition. Coupe brutale au noir',
  toSpeakable('SMASH CUT TO BLACK:', 'fr', 'transition') === 'Transition. Coupe brutale au noir',
);
check(
  'transition FR : Fin POV Chris → Transition. Fin. point de vue Krisse',
  toSpeakable('Fin POV Chris', 'fr', 'transition') === 'Transition. Fin. point de vue Krisse',
);
check(
  'scène et plan sans le mot Transition',
  toSpeakable('INT. HALL - JOUR', 'fr', 'scene') === 'Intérieur. HALL. JOUR' &&
    toSpeakable('PLAN LARGE', 'fr', 'shot') === 'PLAN LARGE',
);
check('plan FR : CAMÉRA SUBJECTIVE - CHRIS', toSpeakable('CAMÉRA SUBJECTIVE - CHRIS', 'fr', 'shot') === 'CAMÉRA SUBJECTIVE. Krisse');
check('plan FR : PLAN LARGE inchangé', toSpeakable('PLAN LARGE', 'fr', 'shot') === 'PLAN LARGE');
check(
  'transition EN : Transition. puis le nom, sans deux-points',
  toSpeakable('JUMP CUT TO:', 'en', 'transition') === 'Transition. JUMP CUT TO',
);

// Phonèmes : les voix anciennes (table de 130 symboles) ne reçoivent que leurs ids.
const oldVoiceMap: Record<string, number[]> = { _: [0], '^': [1], a: [14], e: [18], ɛ: [61], ʁ: [94] };
check(
  'ids inconnus d’une voix ancienne retirés (̃ = 141, chiffres, etc.)',
  JSON.stringify(filterKnownIds([1, 14, 61, 141, 0, 131, 94], { phoneme_id_map: oldVoiceMap })) ===
    '[1,14,61,0,94]',
);
check(
  'ids d’une voix récente conservés',
  JSON.stringify(
    filterKnownIds([1, 14, 141, 0], { phoneme_id_map: { ...oldVoiceMap, '̃': [141] } }),
  ) === '[1,14,141,0]',
);
check(
  'sans table de phonèmes : bornés par num_symbols',
  JSON.stringify(filterKnownIds([1, 129, 130, 141, 0], { num_symbols: 130 })) === '[1,129,0]',
);

// Découpage : ne jamais trancher un mot.
const longWord = 'anticonstitutionnellement'.repeat(11); // un seul « mot » de 275 caractères
const splitText = `ab ${longWord} fin`;
const chunks = splitForSpeech(splitText, 260);
check('découpage : morceaux non vides', chunks.length === 2 && chunks.every((c) => c.trim().length > 0));
check('découpage : aucun mot coupé', chunks.every((c) => c.split(' ').every((w) => w === 'ab' || w === longWord || w === 'fin')));

console.log('');
console.log(failures === 0 ? 'TOUS LES TESTS PASSENT' : `${failures} ÉCHEC(S)`);
process.exit(failures === 0 ? 0 : 1);
