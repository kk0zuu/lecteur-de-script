// Détection du genre d'un personnage : rôles explicites (MAMAN, MÈRE…),
// prénoms courants français et anglais, puis indices dans les actions du script.
import { isNarratorSpeaker } from './parse';
import type { Gender } from './voices';

interface CueLike {
  speaker: string;
  text: string;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .trim();
}

const FEMALE_ROLES =
  /\b(maman|mere|mamie|grand mere|madame|mademoiselle|mme|mlle|fille|femme|soeur|tante|niece|reine|princesse|dame|infirmiere|serveuse|voisine|amie|copine|fiancee|epouse|miss|mrs|ms|lady|queen|woman|girl|mother|mom|mum|sister|aunt|daughter|wife|girlfriend|nurse|waitress|princess)\b/;

const MALE_ROLES =
  /\b(pere|papa|papi|grand pere|monsieur|mister|m|mr|homme|garcon|frere|oncle|neveu|roi|prince|serveur|voisin|ami|copain|fiance|epoux|sir|king|man|boy|father|dad|brother|uncle|son|husband|boyfriend|waiter)\b/;

const MALE_NAMES = new Set(
  (
    'aaron adam adrien alain albert alex alexandre alfred ali amine antoine arnaud arthur augustin ayoub bastien ' +
    'benjamin bernard bilal boris bruno bryan calvin carl carlos cedric charles charlie chris christian christophe ' +
    'claude clement corentin cyril damien daniel dany david denis didier diego dimitri dominique donald douglas dylan ' +
    'edouard elias elliot emile emmanuel enzo eric ethan etienne eugene evan fabien fabrice farid felix fernand ' +
    'florent franck francois frederic gabriel gaston geoffrey george gerard gilbert gilles gregoire guillaume gustave ' +
    'guy hamza harry hassan henri herve hugo ian idris isaac ismael ivan jack jacob jacques james jamie jason javier ' +
    'jay jean jeremy jerome jesse jim joel john jonathan jordan jose joseph josh joshua juan jules julien justin ' +
    'karim kevin kylian laurent leo leon leonard liam lionel loic louis luc lucas lucien ludovic luis luke mahmoud ' +
    'malik marc marcel marco marcus mario martin mathieu mathis matteo matthew matthias maurice max maxence maxime ' +
    'mehdi michael michel miguel mike mohamed mohammed morgan nathan nicolas noah noel olivier omar oscar pablo pascal ' +
    'patrick paul pedro peter philippe pierre pierrick quentin rafael raoul raphael raymond remi richard rick robert ' +
    'robin roger roland romain ronan ruben rudy ryan sam sami samuel sacha scott sean sebastien serge seth simon ' +
    'sofiane stephane steve steven sylvain ted terry thibault thibaut theo thierry thomas tim timothee tobias todd ' +
    'tom tommy tony travis tristan tyler valentin victor vincent walid william xavier yacine yanis yann yannick yves ' +
    'zacharie zack'
  ).split(' '),
);

const FEMALE_NAMES = new Set(
  (
    'adele adeline agathe agnes aicha aimee alba alice alicia aline alison amanda amber amelie amy ana anais andrea ' +
    'angela angelina anita ann anna anne annette annie anouk antonia ariane arlette ashley astrid audrey aurore ' +
    'axelle barbara beatrice becky belinda benedicte bernadette berenice betty beverly blanche bonnie brenda brigitte ' +
    'brittany camille candice carmen carol carole caroline cassandra catherine cathy cecile cecilia celine chantal ' +
    'charlotte cheryl chloe christelle christiane christine cindy claire clara clemence clotilde colette colleen ' +
    'conchita constance coralie corinne cynthia daisy dalila danielle daphne darya dawn debbie deborah delphine ' +
    'denise diana diane dolores donna dora doris dorothee edith edwige eleonore eliane elisa elisabeth elise elodie ' +
    'eloise elsa elsie elvire emilie emily emma emmanuelle enora erica erika estelle esther eugenie eva evelyne ' +
    'fabienne fanny fatima fatoumata fiona flora florence frances francesca francoise frederique gabrielle gaelle ' +
    'genevieve georgette geraldine germaine gertrude ghislaine gina ginette gisele gloria grace gwendoline ' +
    'gwenaelle hannah heather helen helena helene henriette hilary holly honorine huguette ida ines ingrid irene ' +
    'iris isa isabelle jacqueline jade jane janet janine jasmine jeanne jennifer jenny jessica jessie jill joan ' +
    'joanna joelle johanna josephine josette joy joyce judith judy julia julie juliette june justine karen karla ' +
    'kate katherine kathleen kathy katia katrina kelly kendra kenza kim kirsten kristen kristin laetitia laila lana ' +
    'lara larissa laura laure laurence laurie lea leila lena leonie leslie lila lili lily lina linda lindsay lisa ' +
    'lise lola lorena loretta louise lucie lucienne lucy ludivine luisa lydia lynn mabel madeleine madeline magalie ' +
    'maia maisie maite malika manon manuela margaux margaret margarita margot marguerite maria marianne marie ' +
    'marina marion marlene marta martha marthe martine mary maryse mathilde maud maureen mavis maxine maya megan ' +
    'melanie melinda melissa mia michele micheline mildred millie mimi miranda mireille miriam molly mona monica ' +
    'monique morgane muriel mylene myriam nadia nadine nancy naomi natalie natasha nathalie nelly nina noemie nora ' +
    'norma odette odile olga olive olympia ophelie oumou pam pamela paola patricia patty paula paule paulette ' +
    'pauline pearl peggy penelope perla petra phoebe pierrette polly priscilla rachel rachida ruth sabine sadia ' +
    'safia sandra sandy sarah sasha scarlet selma serena severine sharon sheila shelley sherry sidonie silvia ' +
    'simone solange solene sonia sophie stacy stella stephanie sue suzanne sylvie tania tatiana theresa therese ' +
    'tiffany tina tracey tracy valentine valerie vanessa vera veronique victoire victoria violette virginie viviane ' +
    'wanda wendy whitney yasmina yasmine yvette yvonne zaina zara zelie zoe zoey zora'
  ).split(' '),
);

// Prénoms mixtes : ni l'un ni l'autre seuls (le contexte du script décide).
for (const unisex of ['dominique', 'sasha', 'leslie', 'andrea', 'sacha', 'michele', 'morgan']) {
  MALE_NAMES.delete(unisex);
  FEMALE_NAMES.delete(unisex);
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Indices dans les actions : « CHRIS entre. Il referme la porte. » */
function contextGender(name: string, cues: CueLike[]): Gender | undefined {
  const norm = normalize(name);
  const words = norm.split(' ').filter((w) => w.length >= 2);
  if (words.length === 0) return undefined;
  const fullRe = new RegExp(`\\b${escapeRe(words.join(' '))}\\b`);
  const firstRe = words.length > 1 && words[0].length >= 4 ? new RegExp(`\\b${escapeRe(words[0])}\\b`) : null;

  let male = 0;
  let female = 0;
  for (const cue of cues) {
    if (cue.speaker === name) continue; // ses propres répliques parlent de lui (« je »)
    const text = normalize(cue.text);
    if (!text) continue;
    if (!fullRe.test(text) && !(firstRe && firstRe.test(text))) continue;
    male += (text.match(/\bil(?:s)?\b/g) ?? []).length;
    female += (text.match(/\belle(?:s)?\b/g) ?? []).length;
    male += (text.match(/\b(homme|garcon|monsieur|pere|frere|fils)\b/g) ?? []).length;
    female += (text.match(/\b(femme|fille|madame|mere|soeur)\b/g) ?? []).length;
  }
  if (male > female) return 'm';
  if (female > male) return 'f';
  return undefined;
}

/** Devine le genre d'un personnage. Renvoie undefined si rien n'indique le genre. */
export function detectGender(name: string, cues: CueLike[] = []): Gender | undefined {
  if (!name || isNarratorSpeaker(name)) return undefined;
  const norm = normalize(name);
  if (!norm) return undefined;

  // 1. Rôles explicites : MAMAN, MÈRE, MONSIEUR, MISTER…
  if (FEMALE_ROLES.test(norm)) return 'f';
  if (MALE_ROLES.test(norm)) return 'm';

  // 2. Prénoms courants.
  for (const token of norm.split(' ')) {
    if (MALE_NAMES.has(token)) return 'm';
    if (FEMALE_NAMES.has(token)) return 'f';
  }

  // 3. Ce que dit le script autour du nom.
  return contextGender(name, cues);
}
