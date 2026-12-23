// Data format for grid cells (spatial and memory puzzles). Encoding only.

export type Cell = readonly [row: number, col: number];

/** Moves the cell set so its minimum row and column are 0, sorted. */
export function normalizeCells(cells: readonly Cell[]): Cell[] {
  if (cells.length === 0) return [];
  const minR = Math.min(...cells.map((c) => c[0]));
  const minC = Math.min(...cells.map((c) => c[1]));
  return cells
    .map((c) => [c[0] - minR, c[1] - minC] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** "r,c;r,c;..." of the normalized set. */
export function encodeShape(cells: readonly Cell[]): string {
  return normalizeCells(cells)
    .map((c) => `${c[0]},${c[1]}`)
    .join(';');
}

/** Encodes cells at their exact positions (no translation), sorted. */
export function encodeCellsExact(cells: readonly Cell[]): string {
  return [...cells]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((c) => `${c[0]},${c[1]}`)
    .join(';');
}

export function parseCells(s: string): Cell[] {
  if (s === '') return [];
  return s.split(';').map((p) => {
    const [r, c] = p.split(',').map(Number);
    if (!Number.isInteger(r) || !Number.isInteger(c)) throw new Error(`Bad cell encoding: ${s}`);
    return [r!, c!] as const;
  });
}
