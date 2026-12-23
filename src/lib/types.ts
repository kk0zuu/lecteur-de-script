export type CueKind =
  | 'dialogue'
  | 'narration'
  | 'scene'
  | 'shot'
  | 'transition'
  | 'parenthetical'
  | 'title';

export interface Cue {
  id: string;
  kind: CueKind;
  /** Clé du locuteur : narrateur (indications ou actions) ou nom de base du personnage (ex. 'CHRIS'). */
  speaker: string;
  /** Nom complet tel qu'écrit dans le script (ex. 'CHRIS (V.O.)'). */
  label: string;
  /** Texte réellement lu (sans le nom du personnage ni les indications de jeu). */
  text: string;
  page: number;
  /** true = ligne muette (transition, indication de jeu). */
  muted: boolean;
  /** Pause (en ms) après la lecture de cette réplique, avant la suivante. */
  pauseAfter?: number;
}

export interface ScriptDoc {
  title: string;
  fileName: string;
  language: 'fr' | 'en';
  cues: Cue[];
  /** Personnages, dans l'ordre d'apparition. */
  characters: string[];
}
