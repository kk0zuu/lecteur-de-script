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

  for (const row of rows) {
    row.items.sort((a, b) => a.transform[4] - b.transform[4]);
    let text = '';
    let prevEnd: number | null = null;
    let x0 = Infinity;
    let x1 = -Infinity;

    for (const item of row.items) {
      const x = item.transform[4];
      const w = item.width || 0;
      if (prevEnd !== null && x - prevEnd > 1.2 && !text.endsWith(' ') && !item.str.startsWith(' ')) {
        text += ' ';
      }
      text += item.str;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + w);
      prevEnd = x + w;
    }

    const first = row.items[0];
    const size = first.height || Math.abs(first.transform[3]) || Math.abs(first.transform[0]) || 12;

    lines.push({ text: text.replace(/\s+/g, ' ').trim(), x0, x1, y: row.y, size });
  }

  // De haut en bas.
  lines.sort((a, b) => b.y - a.y);
  return lines;
}
