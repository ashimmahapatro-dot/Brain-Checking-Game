// Independent speed-round checker. Recomputes each item from its givens;
// equations shown as options are parsed and checked one by one.
import { EQUAL_TEXT, OPERATORS, SPEED_SUBTYPE, type SpeedSpec } from '@/domain/puzzles/formats/speed';
import { SolverError, type CheckFn, type SolveResult, type Solver } from '../types';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const toClock = (mins: number) => {
  const m = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h < 10 ? '0' : ''}${h}:${m % 60 < 10 ? '0' : ''}${m % 60}`;
};

function checkEquation(text: string): boolean {
  const m = /^(\d+) ([+×]) (\d+) = (\d+)$/.exec(text);
  if (!m) throw new SolverError(`cannot read equation "${text}"`);
  const a = Number(m[1]);
  const b = Number(m[3]);
  const c = Number(m[4]);
  if (m[2] === '+') return a + b === c;
  let prod = 0;
  for (let i = 0; i < b; i++) prod += a; // repeated addition
  return prod === c;
}

function larger(x: number, y: number, xs: string, ys: string): string {
  return x > y ? xs : y > x ? ys : EQUAL_TEXT;
}

/** All correct responses as option text (more than one means the item is ambiguous). */
export function speedAnswers(spec: SpeedSpec, options: string[]): string[] {
  const n = (k: string) => {
    const v = spec.n[k];
    if (typeof v !== 'number') throw new SolverError(`missing ${k}`);
    return v;
  };
  const list = spec.list ?? [];
  switch (spec.kind) {
    case 'add':
      return [String(n('a') + n('b'))];
    case 'subtract':
      return [String(n('a') - n('b'))];
    case 'multiply':
      return [String(n('a') * n('b'))];
    case 'divide': {
      if (n('a') % n('b') !== 0) throw new SolverError('division is not exact');
      return [String(n('a') / n('b'))];
    }
    case 'precedence':
      return [String(n('a') + n('b') * n('c'))];
    case 'square':
      return [String(n('x') * n('x'))];
    case 'percent': {
      const v = (n('x') * n('p')) / 100;
      if (!Number.isInteger(v)) throw new SolverError('not whole');
      return [String(v)];
    }
    case 'sum-list':
      return [String(list.reduce<number>((s, x) => s + Number(x), 0))];
    case 'complement-100':
      return [String(100 - n('x'))];
    case 'double-chain': {
      let v = n('x');
      for (let i = 0; i < n('k'); i++) v += v;
      return [String(v)];
    }
    case 'round': {
      const to = n('to');
      const below = n('x') - (n('x') % to);
      const rem = n('x') - below;
      if (rem * 2 === to) throw new SolverError('exactly halfway');
      return [String(rem * 2 > to ? below + to : below)];
    }
    case 'fraction-compare':
      return [larger(n('a') / n('b'), n('c') / n('d'), `${n('a')}/${n('b')}`, `${n('c')}/${n('d')}`)];
    case 'product-compare':
      return [larger(n('a') * n('b'), n('c') * n('d'), `${n('a')} × ${n('b')}`, `${n('c')} × ${n('d')}`)];
    case 'letter-step': {
      const idx = list.map((ch) => ABC.indexOf(String(ch)));
      if (idx.some((i) => i < 0) || idx.length < 3) throw new SolverError('bad letter run');
      const gap = idx[1]! - idx[0]!;
      for (let i = 2; i < idx.length; i++) if (idx[i]! - idx[i - 1]! !== gap) throw new SolverError('letters do not step evenly');
      const next = ABC[idx[idx.length - 1]! + gap];
      if (!next) throw new SolverError('runs off the alphabet');
      return [next];
    }
    case 'true-product':
    case 'true-sum':
      return options.filter(checkEquation);
    case 'estimate-product': {
      const exact = n('a') * n('b');
      const dist = options.map((o) => Math.abs(Number(o) - exact));
      const min = Math.min(...dist);
      return options.filter((_, i) => dist[i] === min);
    }
    case 'clock-add':
      return [toClock(n('start') + n('add'))];
    case 'clock-diff':
      return [String(n('b') - n('a'))];
    case 'same-pairs':
      return [String(list.filter((p) => {
        const [a, b] = String(p).split('/');
        return a === b;
      }).length)];
    case 'operator': {
      const [a, b, r] = [n('a'), n('b'), n('r')];
      const works = [a + b === r, a - b === r, a * b === r, b !== 0 && a === r * b];
      return OPERATORS.filter((_, i) => works[i]);
    }
    case 'count-even':
      return [String(list.filter((x) => Number(x) % 2 === 0).length)];
  }
  throw new SolverError(`unknown speed kind ${String((spec as SpeedSpec).kind)}`);
}

function solve(data: unknown, options?: string[]): SolveResult {
  const spec = data as SpeedSpec;
  const answer = speedAnswers(spec, options ?? []);
  return {
    answers: options ? options.filter((o) => answer.includes(o)) : answer,
    signature: `round:${spec.kind}`,
    ...(answer.length > 1 ? { ambiguity: `several correct responses: ${answer.join(', ')}` } : {}),
  };
}
const speedSolver: Solver = { solve };

export const SPEED_SOLVERS: Record<string, Solver> = Object.fromEntries([...new Set(Object.values(SPEED_SUBTYPE))].map((s) => [s, speedSolver]));

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
export const SPEED_CHECKS: Record<string, CheckFn> = {
  'speed-solve': cast((i: { spec: SpeedSpec; options?: string[] }) => {
    const a = solve(i.spec, i.options).answers;
    return a.length === 1 ? a[0] : a;
  }),
};
