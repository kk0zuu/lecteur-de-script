/** Partie de la config d'un modèle Piper liée aux symboles d'entrée. */
export interface ModelPhonemeConfig {
  phoneme_id_map?: Record<string, number | number[]>;
  num_symbols?: number;
}

/**
 * Le phonémiseur espeak renvoie des ids de sa propre table, qui peut contenir
 * des symboles (chiffres, accents combinants…) absents de la table du modèle.
 * Ces ids feraient planter le modèle (erreur Gather : indice hors limites).
 * On ne garde donc que les ids connus du modèle, comme le fait Piper.
 */
export function filterKnownIds(ids: number[], config: ModelPhonemeConfig): number[] {
  const map = config.phoneme_id_map;
  if (map && Object.keys(map).length > 0) {
    const known = new Set<number>();
    for (const value of Object.values(map)) {
      for (const n of Array.isArray(value) ? value : [value]) known.add(n);
    }
    return ids.filter((id) => known.has(id));
  }
  if (typeof config.num_symbols === 'number' && config.num_symbols > 0) {
    const limit = config.num_symbols;
    return ids.filter((id) => id >= 0 && id < limit);
  }
  return ids;
}
