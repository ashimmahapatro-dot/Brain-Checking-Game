// Independent memory checker: recomputes the expected response from the stimulus spec.
import type { Cell } from '@/domain/puzzles/formats/cells';
import type { MemorySpec } from '@/domain/puzzles/formats/memory';
import { SolverError, type CheckFn, type Solver } from '../types';

const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
const label = (c: Cell) => `row ${c[0] + 1}, column ${c[1] + 1}`;
const cellsKey = (cs: readonly Cell[]) =>
  [...cs]
    .map((c) => [c[0], c[1]] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((c) => `${c[0]},${c[1]}`)
    .join(';');

export function listOp(op: string, items: string[]): string {
  switch (op) {
    case 'identity':
      return items.join(' ');
    case 'reverse':
      return [...items].reverse().join(' ');
    case 'sort-asc':
      return [...items].sort((a, b) => Number(a) - Number(b)).join(' ');
    case 'plus-one':
      return items.map((d) => String((Number(d) + 1) % 10)).join(' ');
    case 'odd-positions':
      return items.filter((_, i) => i % 2 === 0).join(' ');
    default:
      throw new SolverError(`unknown list op ${op}`);
  }
}

/** The single correct response, or a list of acceptable option texts for set-style questions. */
export function memoryAnswer(spec: MemorySpec, options?: string[]): string[] {
  switch (spec.kind) {
    case 'sequence': {
      const it = spec.items;
      if (new Set(it).size !== it.length) throw new SolverError('repeated items make positions ambiguous');
      const q = spec.query;
      switch (q.q) {
        case 'forward':
          return [listOp('identity', it)];
        case 'backward':
          return [listOp('reverse', it)];
        case 'ascending':
          return [listOp('sort-asc', it)];
        case 'plus-one':
          return [listOp('plus-one', it)];
        case 'odd-positions':
          return [listOp('odd-positions', it)];
        case 'at-position':
          return [it[q.pos]!];
        case 'position-of':
          return [ORD[it.indexOf(q.item)]!];
        case 'came-after':
          return [it[it.indexOf(q.item) + 1]!];
        case 'count-even':
          return [String(it.filter((d) => Number(d) % 2 === 0).length)];
        case 'not-shown':
          return (options ?? []).filter((o) => !it.includes(o));
        case 'came-first': {
          const present = (options ?? []).filter((o) => it.includes(o));
          if (present.length !== (options ?? []).length) throw new SolverError('an option was not in the list');
          const first = Math.min(...present.map((o) => it.indexOf(o)));
          return [it[first]!];
        }
      }
      break;
    }
    case 'grid': {
      const q = spec.query;
      if (q.q === 'same-pattern') return [cellsKey(spec.cells)];
      if (q.q === 'mirror-pattern') return [cellsKey(spec.cells.map((c) => [c[0], spec.size - 1 - c[1]] as Cell))];
      const before = new Set(spec.cells.map((c) => `${c[0]},${c[1]}`));
      const after = new Set(q.probe.map((c) => `${c[0]},${c[1]}`));
      const diff = q.q === 'added-cell' ? q.probe.filter((c) => !before.has(`${c[0]},${c[1]}`)) : spec.cells.filter((c) => !after.has(`${c[0]},${c[1]}`));
      return diff.map(label);
    }
    case 'pairs': {
      const q = spec.query;
      const text = (p: readonly [string, string]) => `${p[0]} – ${p[1]}`;
      if (new Set(spec.pairs.map((p) => p[0])).size !== spec.pairs.length) throw new SolverError('repeated cue');
      if (q.q === 'cue-to-target') return spec.pairs.filter((p) => p[0] === q.cue).map((p) => p[1]);
      if (q.q === 'target-to-cue') return spec.pairs.filter((p) => p[1] === q.target).map((p) => p[0]);
      if (q.q === 'pair-order') return [text(spec.pairs[0]!)];
      const seen = new Set(spec.pairs.map(text));
      return (options ?? []).filter((o) => seen.has(o));
    }
    case 'layout': {
      const q = spec.query;
      const where: Record<string, Cell> = {};
      spec.grid.forEach((row, r) => row.forEach((s, c) => s && (where[s] = [r, c])));
      if (q.q === 'where-was') return where[q.symbol] ? [label(where[q.symbol]!)] : [];
      if (q.q === 'what-was-at') {
        const s = spec.grid[q.cell[0]]?.[q.cell[1]];
        return s ? [s] : [];
      }
      const moved: string[] = [];
      q.probe.forEach((row, r) => row.forEach((s, c) => s && spec.grid[r]![c] !== s && moved.push(s)));
      return moved.length === 2 ? [[...moved].sort().join(' and ')] : [];
    }
  }
  throw new SolverError('unknown memory spec');
}

const memorySolver: Solver = {
  solve(data, options) {
    const spec = data as MemorySpec;
    const expected = memoryAnswer(spec, options);
    const signature = `${spec.kind}:${spec.query.q}`;
    if (!options) return { answers: expected, signature };
    return { answers: options.filter((o) => expected.includes(o)), signature };
  },
};

export const MEMORY_SOLVERS: Record<string, Solver> = {
  'sequence-recall': memorySolver,
  'grid-recall': memorySolver,
  'pair-recall': memorySolver,
  'layout-recall': memorySolver,
};

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
export const MEMORY_CHECKS: Record<string, CheckFn> = {
  'list-op': cast((i: { op: string; items: string[] }) => listOp(i.op, i.items)),
  'memory-answer': cast((i: { spec: MemorySpec; options?: string[] }) => {
    const a = memoryAnswer(i.spec, i.options);
    return a.length === 1 ? a[0] : a;
  }),
};
