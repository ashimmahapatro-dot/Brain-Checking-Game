// Attention puzzle data format (encoding only). Grids are rows of symbol strings.

export type Grid = string[][];

export type AttentionSpec =
  | { kind: 'diff'; a: Grid; b: Grid; q: 'count' | 'locate' | 'mirror-count' }
  | {
      kind: 'count';
      grid: Grid;
      q:
        | { q: 'single'; target: string }
        | { q: 'pair'; targets: [string, string] }
        | { q: 'conjunction'; target: string } // cells are "shape:colour"
        | { q: 'not'; target: string }
        | { q: 'row-max'; target: string };
    }
  | { kind: 'row'; row: string[]; q: { q: 'sequence'; first: string; second: string } | { q: 'between'; target: string; bound: string } }
  | { kind: 'match'; target: string; mode: 'exact' | 'reverse' }
  | { kind: 'scan'; grid: Grid; q: 'odd-one' | 'missing' | 'duplicate' }
  | { kind: 'stroop'; items: { word: string; ink: string }[]; q: { q: 'congruent' } | { q: 'ink'; ink: string } }
  | { kind: 'flanker'; rows: string[]; q: { q: 'middle' } | { q: 'count'; arrow: string } }
  | { kind: 'compare'; a: string; b: string }
  | { kind: 'text'; text: string; q: { q: 'letter'; letter: string } | { q: 'vowel-start' } };

export const ARROW_NAMES: Record<string, string> = { '←': 'left', '→': 'right', '↑': 'up', '↓': 'down' };

/** "row 2, column 3" (1-based). */
export const gridCell = (r: number, c: number) => `row ${r + 1}, column ${c + 1}`;
export const renderGrid = (g: Grid) => g.map((row) => row.join(' ')).join(' / ');
