// Génère un PDF de test au format scénario (comme un export WriterDuet).
// Usage : node scripts/make-test-pdf.mjs [sortie.pdf]
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fs from 'node:fs';

const out = process.argv[2] || 'scripts/test-script.pdf';

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_L = 108;
const MARGIN_R = 504;
const TOP = 720;
const BOTTOM = 78;
const SIZE = 12;
const LEAD = 14.5;
const CHAR_W = 7.2; // Courier 12

// Colonnes (en points depuis le bord gauche de la page).
const X = {
  action: MARGIN_L, // 108
  scene: MARGIN_L, // 108
  transitionRight: MARGIN_R, // aligné à droite
  character: 266,
  parenthetical: 222,
  dialogue: 180,
};
// Largeurs maximales.
const W = {
  action: MARGIN_R - MARGIN_L, // 396 ? -> en standard l'action va jusqu'à 504 (largeur 396)
  character: 216,
  parenthetical: 252,
  dialogue: 252,
  transition: 240,
};
// En standard l'action va de 1.5" à 7.0" (largeur 396pt).
const blocks = [
  ['actionC', 'Chris & Soleil'],
  ['actionC', 'First Draft'],
  ['actionC', 'Ian GANDOU & Ethan MITRI'],
  ['character', 'CHRIS (V.O.)'],
  ['dialogue', "J'ai cette manie…"],
  ['scene', 'INT. HALL LYCÉE - JOUR'],
  [
    'action',
    "CHRIS est assis sur un banc dans le hall d’entrée du lycée, il trépigne frénétiquement du pied droit.",
  ],
  ['action', 'CAMÉRA SUBJECTIVE - CHRIS'],
  [
    'action',
    'Sa respiration est rapide, irrégulière, mais silencieuse. Il regarde ses mains tremblantes. Sa main gauche commence légèrement à devenir difforme.',
  ],
  [
    'action',
    "SOLEIL s'accroupit en face de Chris et pose sa main par-dessus celles de Chris. La chaleur et la douceur de cette dernière calme Chris et sa main gauche reprend calmement sa forme initiale.",
  ],
  ['action', 'Fin POV Chris'],
  ['character', 'CHRIS (V.O.)'],
  [
    'dialogue',
    "J'ai cette manie de ne jamais remettre en cause la confiance que j'accorde aux gens que j'aime, et à cause de ça…",
  ],
  ['transition', 'JUMP CUT TO:'],
  ['action', 'Chris arbore une expression choquée.'],
  ['parenthetical', '(silence - un temps)'],
  ['action', "La main gauche de Chris se déforme violemment et s’élance dans tous les sens."],
  ['transition', 'SMASH CUT TO BLACK:'],
  ['character', "CHRIS (V.O.) (CONT'D)"],
  ['dialogue', 'Je ne vois pas les choses venir.'],
  ['parenthetical', '(silence)'],
  ['scene', 'I/E. Noir (CAUCHEMAR)'],
  ['actionC', 'Alter Chris (ÉTOILE)'],
  ['action', 'CHRIS est debout dans le vide, les yeux dirigés vers le bas.'],
  ['parenthetical', '(un temps)'],
  ['action', "GROS PLAN SUR L'OEIL DE CHRIS"],
  ['character', 'CHRIS (ÉTOILE)'],
  ['dialogue', 'Tu es revenu…'],
  ['action', "Il commence à s'approcher de Soleil et tend sa main droite."],
  ['character', "CHRIS (CONT'D)"],
  [
    'dialogue',
    "J'ai cru que je t'avais perdu pour toujours. Ne me refais plus jamais ça…",
  ],
  ['action', 'Fin alter Chris'],
  ['scene', 'INT. HALL LYCÉE - JOUR (PLUS TARD)'],
  ['character', 'CHRIS (V.O.)'],
  ['dialogue', 'Je crois que c’est à partir de là que le cauchemar a recommencé.'],
  ['transition', 'MATCH CUT TO:'],
  ['scene', 'INT. CHAMBRE DE CHRIS - SOIR'],
  ['character', 'VOIX DOCUMENTAIRE'],
  ['parentheticalNom', '(V.O.) (CONT\'D)'],
  [
    'dialogue',
    "En moyenne, une éclipse solaire totale se produit sur Terre tous les 18 mois, et ne se reproduit au même endroit que tout les 375 ans-",
  ],
  ['character', 'MAMAN (H.C.)'],
  ['dialogue', 'Chris ! Vient voir.'],
  ['character', 'ENTITÉ - DÉNI (VIA CHRIS)'],
  [
    'dialogue',
    "Non, pas du tout, tout va bien, c'est juste que, tu connais, j'ai hâte d'être le week-end parce que les cours sont long mais sinon il n'y a rien !",
  ],
  ['character', 'CHRIS'],
  ['dialogue', 'Tu es qui ? Tu es quoi ? Pourquoi tu m\'as fait dire ça-'],
  ['character', 'POLLY'],
  ['dialogue', 'Eh, elle veut plus te voir, t\'es grave glauque, dégage de là !'],
  ['character', 'FIG 1 (CHUCHOTE)'],
  ['dialogue', 'Il est trop bizarre sérieux.'],
  ['character', 'FIG 2 (CHUCHOTE)'],
  ['dialogue', "Je te jure ! C'est quoi son problème !"],
  ['transition', "FIN DE L'ÉPISODE 1."],
  ['scene', 'INT. TOILETTES DU LYCÉE RDC - JOUR'],
  ['action', 'Chris est recroquévillé sur les toilettes et tape du pied.'],
  ['character', 'LAMINE (H.C.)'],
  ['dialogue', 'Wesh, Chris !'],
  ['action', 'Chris s’arrête et regarde en direction de la voix.'],
];

function wrap(text, maxWidth) {
  const maxChars = Math.max(8, Math.floor(maxWidth / CHAR_W));
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

const doc = await PDFDocument.create();
const courier = await doc.embedFont(StandardFonts.Courier);
const courierBold = await doc.embedFont(StandardFonts.CourierBold);
const pages = [];
let page = null;
let y = 0;

function newPage() {
  page = doc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  y = TOP;
}

newPage();

for (const [type, text] of blocks) {
  let x = X.action;
  let lines;
  let font = courier;
  let align = 'left';
  let maxW = W.action;

  if (type === 'scene') {
    x = X.scene;
    font = courierBold;
    lines = wrap(text, W.action);
  } else if (type === 'action') {
    x = X.action;
    lines = wrap(text, W.action);
  } else if (type === 'actionC') {
    // Ligne centrée (page de titre).
    font = courierBold;
    lines = [text];
    x = (PAGE_W - text.length * CHAR_W) / 2;
  } else if (type === 'character') {
    x = X.character;
    maxW = W.character;
    lines = wrap(text, maxW);
  } else if (type === 'parentheticalNom') {
    // Retour à la ligne du nom, aligné sur la colonne personnage.
    x = X.character;
    lines = [text];
  } else if (type === 'dialog') {
    x = X.dialogue;
  } else if (type === 'dialogue') {
    x = X.dialogue;
    lines = wrap(text, W.dialogue);
  } else if (type === 'parenthetical') {
    x = X.parenthetical;
    lines = wrap(text, W.parenthetical);
  } else if (type === 'transition') {
    x = X.transitionRight;
    align = 'right';
    lines = wrap(text, W.transition);
  } else {
    throw new Error(`Type inconnu : ${type}`);
  }

  const needed = lines.length * LEAD;
  if (y - needed < BOTTOM) newPage();

  for (const line of lines) {
    const textW = line.length * CHAR_W;
    const drawX = align === 'right' ? X.transitionRight - textW : x;
    page.drawText(line, { x: drawX, y: y - SIZE, size: SIZE, font, color: rgb(0, 0, 0) });
    y -= LEAD;
  }
  // Petit espace entre les blocs (sans changer l'ordre).
  if (type === 'scene' || type === 'transition') y -= 4;
}

// Numéros de page en bas à droite.
pages.forEach((p, i) => {
  p.drawText(`${i + 1}.`, {
    x: PAGE_W - MARGIN_L - 10,
    y: 40,
    size: SIZE,
    font: courier,
    color: rgb(0, 0, 0),
  });
});

const bytes = await doc.save();
fs.writeFileSync(out, bytes);
console.log(`PDF de test écrit : ${out} (${pages.length} page(s), ${blocks.length} blocs)`);
