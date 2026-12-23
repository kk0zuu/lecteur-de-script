export interface PositionedLine {
  text: string;
  x0: number;
  x1: number;
  y: number;
  size: number;
}

export interface ExtractedPage {
  page: number;
  width: number;
  height: number;
  lines: PositionedLine[];
}

export interface TextItemLike {
  str: string;
  width: number;
  transform: number[];
  height?: number;
}

/**
 * Regroupe les fragments de texte d'une page en lignes visuelles,
 * avec leur position horizontale (x0, x1) et verticale (y).
 */
export function groupItemsIntoLines(items: TextItemLike[], _pageWidth: number, _pageHeight: number): PositionedLine[] {
  const rows: { y: number; items: TextItemLike[] }[] = [];

  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;
    const y = item.transform[5];
    let row = rows.find((r) => Math.abs(r.y - y) <= 3);
    if (!row) {
      row = { y, items: [] };
      rows.push(row);
    }
    row.items.push(item);
  }

  const lines: PositionedLine[] = [];
  /** Écart horizontal (points) au-delà duquel deux textes sont dans deux colonnes. */
  const COLUMN_GAP = 14;

  for (const row of rows) {
    row.items.sort((a, b) => a.transform[4] - b.transform[4]);

    // Deux colonnes côte à côte (double dialogue) : chaque colonne devient une ligne
    // séparée, avec sa propre position horizontale.
    const segments: TextItemLike[][] = [];
    let current: TextItemLike[] = [];
    let prevEnd: number | null = null;
    for (const item of row.items) {
      const x = item.transform[4];
      const w = item.width || 0;
      if (prevEnd !== null && x - prevEnd > COLUMN_GAP && current.length > 0) {
        segments.push(current);
        current = [];
      }
      current.push(item);
      prevEnd = x + w;
    }
    if (current.length > 0) segments.push(current);

    const first = row.items[0];
    const size = first.height || Math.abs(first.transform[3]) || Math.abs(first.transform[0]) || 12;

    for (const seg of segments) {
      let text = '';
      let padEnd: number | null = null;
      let x0 = Infinity;
      let x1 = -Infinity;
      for (const item of seg) {
        const x = item.transform[4];
        const w = item.width || 0;
        if (padEnd !== null && x - padEnd > 1.2 && !text.endsWith(' ') && !item.str.startsWith(' ')) {
          text += ' ';
        }
        text += item.str;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + w);
        padEnd = x + w;
      }
      lines.push({ text: text.replace(/\s+/g, ' ').trim(), x0, x1, y: row.y, size });
    }
  }

  // De haut en bas, puis de gauche à droite sur une même ligne.
  lines.sort((a, b) => b.y - a.y || a.x0 - b.x0);
  return lines;
}
