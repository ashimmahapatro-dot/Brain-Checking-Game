// Independent math checker. It works forward from the givens; wherever a small
// search is possible (ages, digit puzzles, multiples, counting) it searches
// instead of using the closed-form formula the generator used.
import { MATH_SUBTYPE, type MathSpec } from '@/domain/puzzles/formats/math';
import { SolverError, type CheckFn, type SolveResult, type Solver } from '../types';

function hcf(a: number, b: number): number {
  for (let d = Math.min(a, b); d >= 1; d--) if (a % d === 0 && b % d === 0) return d;
  throw new SolverError('no common factor');
}
function reduce(num: number, den: number): string {
  if (!Number.isInteger(num) || !Number.isInteger(den) || den <= 0) throw new SolverError('bad fraction');
  const g = num === 0 ? den : hcf(Math.abs(num), den);
  return `${num / g}/${den / g}`;
}
/** Every whole-number value in [lo, hi] that passes the test. */
function search(lo: number, hi: number, ok: (x: number) => boolean): number[] {
  const out: number[] = [];
  for (let x = lo; x <= hi; x++) if (ok(x)) out.push(x);
  return out;
}
const one = (xs: number[], what: string): number => {
  if (xs.length !== 1) throw new SolverError(`${what}: ${xs.length} solutions`);
  return xs[0]!;
};
const whole = (x: number, what: string): number => {
  if (Math.abs(x - Math.round(x)) > 1e-9) throw new SolverError(`${what} is not a whole number (${x})`);
  return Math.round(x);
};

export function mathAnswer(spec: MathSpec): string {
  const p = spec.p;
  const g = (k: string) => {
    const v = p[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new SolverError(`missing given ${k}`);
    return v;
  };
  switch (spec.kind) {
    case 'percent-of':
      return String(whole((g('n') / 100) * g('pct'), 'percentage'));
    case 'percent-change':
      return String(whole((Math.abs(g('now') - g('old')) / g('old')) * 100, 'change'));
    case 'reverse-percent':
      return String(one(search(1, g('after'), (x) => x * (100 + g('pct')) === g('after') * 100), 'original'));
    case 'successive-percent': {
      const afterUp = g('price') + (g('price') * g('up')) / 100;
      return String(whole(afterUp - (afterUp * g('down')) / 100, 'final price'));
    }
    case 'ratio-share': {
      const parts = search(1, g('total'), (x) => (x * g('a')) / g('a') === x && x * (g('a') + g('b')) === g('total'));
      return String(one(parts, 'share') * g('a'));
    }
    case 'ratio-scale':
      return String(whole((g('amount') / g('base')) * g('servings'), 'amount'));
    case 'inverse-proportion':
      return String(one(search(1, 10000, (d) => d * g('w2') === g('w1') * g('d1')), 'days'));
    case 'travel-time':
      return String(one(search(1, 1000, (min) => (g('speed') * min) / 60 === g('dist')), 'minutes'));
    case 'average-speed': {
      const time = g('d') / g('v1') + g('d') / g('v2');
      return String(whole((2 * g('d')) / time, 'average speed'));
    }
    case 'work-together': {
      // simulate minute by minute: fraction of tank filled per minute
      const perMin = 1 / (60 * g('a')) + 1 / (60 * g('b'));
      return String(whole(1 / perMin, 'minutes'));
    }
    case 'meeting-time':
      return String(one(search(1, 10000, (min) => ((g('v1') + g('v2')) * min) / 60 === g('d')), 'minutes'));
    case 'age-ratio':
      return String(one(search(1, 120, (s) => (g('k') * s + g('y')) === g('m') * (s + g('y'))), 'son age'));
    case 'age-sum': {
      const older = search(1, g('sum'), (a) => a - (g('sum') - a) === g('diff'));
      return String(one(older, 'older age'));
    }
    case 'profit-percent':
      return String(whole(((g('sell') - g('cost')) * 100) / g('cost'), 'profit'));
    case 'simple-interest': {
      let interest = 0;
      for (let y = 0; y < g('years'); y++) interest += (g('principal') * g('rate')) / 100;
      return String(whole(interest, 'interest'));
    }
    case 'compound-interest': {
      let amount = g('principal');
      for (let y = 0; y < g('years'); y++) amount += (amount * g('rate')) / 100;
      return String(whole(amount, 'amount'));
    }
    case 'mixture': {
      const juice = (g('v1') * g('c1')) / 100 + (g('v2') * g('c2')) / 100;
      return String(whole((juice / (g('v1') + g('v2'))) * 100, 'percentage'));
    }
    case 'average-missing': {
      const scores = Object.keys(p)
        .filter((k) => /^s\d+$/.test(k))
        .map((k) => p[k]!);
      if (scores.length !== g('n') - 1) throw new SolverError('score count mismatch');
      return String(one(search(0, 100, (x) => (scores.reduce((a, b) => a + b, 0) + x) === g('mean') * g('n')), 'score'));
    }
    case 'average-new':
      return String(whole((g('n') * g('mean') + g('added')) / (g('n') + 1), 'average'));
    case 'sum-difference': {
      const larger = search(1, g('sum'), (x) => {
        const y = g('sum') - x;
        return y >= 1 && x - y === g('diff');
      });
      return String(one(larger, 'larger number'));
    }
    case 'consecutive-sum': {
      const k = g('k');
      return String(
        one(
          search(0, g('sum'), (s) => {
            let t = 0;
            for (let i = 0; i < k; i++) t += s + i;
            return t === g('sum');
          }),
          'smallest',
        ),
      );
    }
    case 'digit-reversal':
      return String(
        one(
          search(10, 99, (n) => {
            const t = Math.floor(n / 10);
            const u = n % 10;
            return t + u === g('digitSum') && 10 * u + t - n === g('increase');
          }),
          'number',
        ),
      );
    case 'handshakes': {
      let count = 0;
      for (let i = 0; i < g('n'); i++) for (let j = i + 1; j < g('n'); j++) count++;
      return String(count);
    }
    case 'arrangements': {
      const n = g('n');
      const r = g('r');
      let count = 0;
      const used: boolean[] = [];
      const rec = (depth: number) => {
        if (depth === r) {
          count++;
          return;
        }
        for (let i = 0; i < n; i++) {
          if (used[i]) continue;
          used[i] = true;
          rec(depth + 1);
          used[i] = false;
        }
      };
      rec(0);
      return String(count);
    }
    case 'probability-one': {
      const total = g('red') + g('blue') + g('green');
      return reduce(g('red'), total);
    }
    case 'probability-two': {
      // enumerate ordered pairs of distinct counters
      const bag = [...Array(g('red')).fill('r'), ...Array(g('blue')).fill('b')] as string[];
      let fav = 0;
      let all = 0;
      for (let i = 0; i < bag.length; i++)
        for (let j = 0; j < bag.length; j++) {
          if (i === j) continue;
          all++;
          if (bag[i] === 'r' && bag[j] === 'r') fav++;
        }
      return reduce(fav, all);
    }
    case 'rectangle-area': {
      const w = g('perimeter') / 2 - g('length');
      if (!(w > 0)) throw new SolverError('impossible rectangle');
      return String(whole(w * g('length'), 'area'));
    }
    case 'lcm-meet':
      return String(one(search(1, g('a') * g('b'), (t) => t % g('a') === 0 && t % g('b') === 0).slice(0, 1), 'meeting'));
    case 'gcd-tiles':
      return String(hcf(g('a'), g('b')));
    case 'clock-angle': {
      const minuteDeg = (g('m') / 60) * 360;
      const hourDeg = ((g('h') % 12) + g('m') / 60) * 30;
      const gap = Math.abs(hourDeg - minuteDeg);
      return String(whole(Math.min(gap, 360 - gap), 'angle'));
    }
  }
  throw new SolverError(`unknown math kind ${String((spec as MathSpec).kind)}`);
}

const mathSolver: Solver = {
  solve(data, options): SolveResult {
    const spec = data as MathSpec;
    const answer = mathAnswer(spec);
    return { answers: options ? options.filter((o) => o === answer) : [answer], signature: `word-problem:${spec.kind}` };
  },
};

export const MATH_SOLVERS: Record<string, Solver> = Object.fromEntries([...new Set(Object.values(MATH_SUBTYPE))].map((s) => [s, mathSolver]));

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
export const MATH_CHECKS: Record<string, CheckFn> = {
  gcd: cast((i: { a: number; b: number }) => hcf(i.a, i.b)),
  fraction: cast((i: { num: number; den: number }) => reduce(i.num, i.den)),
};
