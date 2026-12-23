// Data formats for memory tasks: what is studied, how it is presented, and what is asked.
import type { Cell } from './cells';

export type SequenceQuery =
  | { q: 'forward' }
  | { q: 'backward' }
  | { q: 'ascending' }
  | { q: 'plus-one' }
  | { q: 'odd-positions' }
  | { q: 'at-position'; pos: number }
  | { q: 'position-of'; item: string }
  | { q: 'not-shown' }
  | { q: 'came-first' }
  | { q: 'came-after'; item: string }
  | { q: 'count-even' };

export interface SequenceMemory {
  kind: 'sequence';
  content: 'digits' | 'letters' | 'words';
  items: string[];
  perItemMs: number;
  query: SequenceQuery;
}

export type GridQuery = { q: 'same-pattern' } | { q: 'mirror-pattern' } | { q: 'added-cell'; probe: Cell[] } | { q: 'removed-cell'; probe: Cell[] };
export interface GridMemory {
  kind: 'grid';
  size: number;
  cells: Cell[];
  studyMs: number;
  query: GridQuery;
}

export type PairQuery = { q: 'cue-to-target'; cue: string } | { q: 'target-to-cue'; target: string } | { q: 'which-pair' } | { q: 'pair-order' };
export interface PairMemory {
  kind: 'pairs';
  pairs: [cue: string, target: string][];
  perPairMs: number;
  query: PairQuery;
}

export type LayoutQuery = { q: 'where-was'; symbol: string } | { q: 'what-was-at'; cell: Cell } | { q: 'swapped'; probe: (string | null)[][] };
export interface LayoutMemory {
  kind: 'layout';
  /** grid[r][c] = symbol or null */
  grid: (string | null)[][];
  studyMs: number;
  query: LayoutQuery;
}

export type MemorySpec = SequenceMemory | GridMemory | PairMemory | LayoutMemory;

export const cellLabel = (c: Cell) => `row ${c[0] + 1}, column ${c[1] + 1}`;
export const pairLabel = (p: readonly [string, string]) => `${p[0]} – ${p[1]}`;
export const positionLabel = (i: number) => ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][i]!;
export const joinItems = (xs: string[]) => xs.join(' ');
