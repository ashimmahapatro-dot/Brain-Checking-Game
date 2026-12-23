// Independent numerical solver. It does not know which template made a puzzle:
// it tries a library of rule families against the given terms, keeps every
// family that fits, and requires all fitting families to predict the same
// value. The signature is the simplest fitting family (fixed priority order).
import { digits, isPrime } from '../checks/common';
import { SolverError, type SolveResult, type Solver } from '../types';

type Family = { name: string; predict: (t: number[]) => number | null };

const diffs = (t: number[]) => t.slice(1).map((v, i) => v - t[i]!);
const allEqual = (xs: number[]) => xs.length > 0 && xs.every((x) => x === xs[0]);
const isInt = (x: number) => Number.isInteger(x);

function ratiosOf(t: number[]): number[] | null {
  if (t.slice(0, -1).some((x) => x === 0)) return null;
  return t.slice(1).map((v, i) => v / t[i]!);
}

/** Polynomial of exact degree d, confirmed by at least 3 equal d-th differences. */
function polyFamily(d: number): Family {
  return {
    name: `poly${d}`,
    predict: (t) => {
      if (t.length < d + 3) return null;
      const layers = [t];
      for (let i = 0; i < d; i++) layers.push(diffs(layers[i]!));
      const top = layers[d]!;
      if (!allEqual(top) || top[0] === 0) return null;
      // Exact degree d: the (d-1)-th differences must not be constant.
      if (d > 1 && allEqual(layers[d - 1]!)) return null;
      let next = top[0]!;
      for (let i = d - 1; i >= 0; i--) next = layers[i]![layers[i]!.length - 1]! + next;
      return next;
    },
  };
}

function powerOffsetFamily(name: string, p: number): Family {
  return {
    name,
    predict: (t) => {
      // t[i] = (k+i)^p + c for integer k >= 0 and small c
      for (let k = 0; k <= 30; k++) {
        const c = t[0]! - k ** p;
        if (Math.abs(c) > 20) continue;
        if (t.every((v, i) => v === (k + i) ** p + c)) return (k + t.length) ** p + c;
      }
      return null;
    },
  };
}

function interleaveKind(s: number[]): { kind: string; next: number } | null {
  if (s.length < 3) return null;
  const d = diffs(s);
  if (allEqual(d) && d[0] !== 0) return { kind: 'arith', next: s[s.length - 1]! + d[0]! };
  const r = ratiosOf(s);
  if (r && allEqual(r) && isInt(r[0]!) && r[0]! >= 2) return { kind: 'geo', next: s[s.length - 1]! * r[0]! };
  return null;
}

const FAMILIES: Family[] = [
  {
    name: 'arithmetic',
    predict: (t) => {
      const d = diffs(t);
      return allEqual(d) && d[0] !== 0 ? t[t.length - 1]! + d[0]! : null;
    },
  },
  {
    name: 'geometric',
    predict: (t) => {
      const r = ratiosOf(t);
      return r && allEqual(r) && r[0] !== 1 && isInt(r[0]!) ? t[t.length - 1]! * r[0]! : null;
    },
  },
  powerOffsetFamily('squares-offset', 2),
  powerOffsetFamily('cubes-offset', 3),
  polyFamily(2),
  polyFamily(3),
  {
    name: 'fibonacci',
    predict: (t) => {
      if (t.length < 5) return null;
      for (let i = 2; i < t.length; i++) if (t[i] !== t[i - 1]! + t[i - 2]!) return null;
      return t[t.length - 1]! + t[t.length - 2]!;
    },
  },
  {
    name: 'tribonacci',
    predict: (t) => {
      if (t.length < 6) return null;
      for (let i = 3; i < t.length; i++) if (t[i] !== t[i - 1]! + t[i - 2]! + t[i - 3]!) return null;
      return t[t.length - 1]! + t[t.length - 2]! + t[t.length - 3]!;
    },
  },
  {
    name: 'multiply-add',
    predict: (t) => {
      // t[i+1] = r*t[i] + c with integer r >= 2, c != 0, confirmed on >= 2 extra steps
      if (t.length < 5 || t[1] === t[0]) return null;
      const r = (t[2]! - t[1]!) / (t[1]! - t[0]!);
      if (!isInt(r) || r < 2) return null;
      const c = t[1]! - r * t[0]!;
      if (c === 0) return null;
      for (let i = 1; i < t.length; i++) if (t[i] !== r * t[i - 1]! + c) return null;
      return r * t[t.length - 1]! + c;
    },
  },
  {
    name: 'alternating-differences',
    predict: (t) => {
      const d = diffs(t);
      if (d.length < 4) return null;
      const even = d.filter((_, i) => i % 2 === 0);
      const odd = d.filter((_, i) => i % 2 === 1);
      if (!allEqual(even) || !allEqual(odd) || even[0] === odd[0]) return null;
      return t[t.length - 1]! + (d.length % 2 === 0 ? even[0]! : odd[0]!);
    },
  },
  {
    name: 'alternating-ratios',
    predict: (t) => {
      const r = ratiosOf(t);
      if (!r || r.length < 4) return null;
      const even = r.filter((_, i) => i % 2 === 0);
      const odd = r.filter((_, i) => i % 2 === 1);
      if (!allEqual(even) || !allEqual(odd) || even[0] === odd[0]) return null;
      const next = t[t.length - 1]! * (r.length % 2 === 0 ? even[0]! : odd[0]!);
      return isInt(next) ? next : null;
    },
  },
  {
    name: 'alternating-add-multiply',
    predict: (t) => {
      if (t.length < 6) return null;
      for (const phase of [0, 1]) {
        const adds: number[] = [];
        const muls: number[] = [];
        let ok = true;
        for (let i = 0; i + 1 < t.length; i++) {
          if (i % 2 === phase) adds.push(t[i + 1]! - t[i]!);
          else if (t[i] === 0) ok = false;
          else muls.push(t[i + 1]! / t[i]!);
        }
        if (!ok || !allEqual(adds) || !allEqual(muls) || adds[0] === 0) continue;
        if (!isInt(muls[0]!) || muls[0]! < 2) continue;
        const nextIsAdd = (t.length - 1) % 2 === phase;
        return nextIsAdd ? t[t.length - 1]! + adds[0]! : t[t.length - 1]! * muls[0]!;
      }
      return null;
    },
  },
  {
    name: 'growing-multiplier',
    predict: (t) => {
      const r = ratiosOf(t);
      if (!r || r.length < 3 || !r.every(isInt)) return null;
      const d = diffs(r);
      if (!allEqual(d) || d[0] === 0) return null;
      return t[t.length - 1]! * (r[r.length - 1]! + d[0]!);
    },
  },
  {
    name: 'add-digit-sum',
    predict: (t) => {
      if (t.length < 4 || t.some((x) => x < 0)) return null;
      const ds = (n: number) => digits(n).reduce((a, b) => a + b, 0);
      for (let i = 1; i < t.length; i++) if (t[i] !== t[i - 1]! + ds(t[i - 1]!)) return null;
      return t[t.length - 1]! + ds(t[t.length - 1]!);
    },
  },
  {
    name: 'consecutive-primes-offset',
    predict: (t) => {
      for (let c = -3; c <= 3; c++) {
        const p = t.map((x) => x - c);
        if (!p.every(isPrime)) continue;
        let consecutive = true;
        for (let i = 1; i < p.length && consecutive; i++) {
          for (let q = p[i - 1]! + 1; q < p[i]!; q++) if (isPrime(q)) consecutive = false;
          if (p[i]! <= p[i - 1]!) consecutive = false;
        }
        if (!consecutive) continue;
        let n = p[p.length - 1]! + 1;
        while (!isPrime(n)) n++;
        return n + c;
      }
      return null;
    },
  },
  {
    name: 'fibonacci-differences',
    predict: (t) => {
      const d = diffs(t);
      if (d.length < 5) return null;
      for (let i = 2; i < d.length; i++) if (d[i] !== d[i - 1]! + d[i - 2]!) return null;
      return t[t.length - 1]! + d[d.length - 1]! + d[d.length - 2]!;
    },
  },
  {
    name: 'interleaved',
    predict: (t) => {
      if (t.length < 6) return null;
      const a = interleaveKind(t.filter((_, i) => i % 2 === 0));
      const b = interleaveKind(t.filter((_, i) => i % 2 === 1));
      if (!a || !b) return null;
      return t.length % 2 === 0 ? a.next : b.next;
    },
  },
];

function interleaveSignature(t: number[]): string {
  const a = interleaveKind(t.filter((_, i) => i % 2 === 0));
  const b = interleaveKind(t.filter((_, i) => i % 2 === 1));
  return `interleaved-${a?.kind}-${b?.kind}`;
}

function resolve(predictions: { name: string; value: number }[], options: string[] | undefined, what: string): SolveResult {
  if (predictions.length === 0) throw new SolverError(`no known rule fits the ${what}`);
  const values = [...new Set(predictions.map((p) => p.value))];
  const signature = predictions[0]!.name;
  const ambiguity =
    values.length > 1 ? `rules disagree: ${predictions.map((p) => `${p.name}→${p.value}`).join(', ')}` : undefined;
  const answers = options ? options.filter((o) => values.includes(Number(o))) : values.map(String);
  return ambiguity ? { answers, signature, ambiguity } : { answers, signature };
}

const sequenceSolver: Solver = {
  solve(data, options) {
    const { terms } = data as { terms: number[] };
    if (!Array.isArray(terms) || terms.length < 4) throw new SolverError('sequence needs at least 4 terms');
    const preds: { name: string; value: number }[] = [];
    for (const f of FAMILIES) {
      const v = f.predict(terms);
      if (v !== null && Number.isFinite(v)) preds.push({ name: f.name === 'interleaved' ? interleaveSignature(terms) : f.name, value: v });
    }
    const res = resolve(preds, options, 'sequence');
    return { ...res, signature: `sequence:${res.signature}` };
  },
};

// ---------- function pairs ----------
type PairFamily = { name: string; fit: (ex: [number, number][]) => ((x: number) => number) | null };
const reverseDigits = (n: number) => Number(String(n).split('').reverse().join(''));

const PAIR_FAMILIES: PairFamily[] = [
  {
    name: 'linear',
    fit: (ex) => {
      const [[x0, y0], [x1, y1]] = ex as [[number, number], [number, number]];
      if (x0 === x1) return null;
      const a = (y1 - y0) / (x1 - x0);
      const b = y0 - a * x0;
      if (!isInt(a) || !isInt(b) || a === 0) return null;
      return (x) => a * x + b;
    },
  },
  {
    name: 'square-offset',
    fit: (ex) => {
      const c = ex[0]![1] - ex[0]![0] ** 2;
      return (x) => x * x + c;
    },
  },
  {
    name: 'cube-offset',
    fit: (ex) => {
      const c = ex[0]![1] - ex[0]![0] ** 3;
      return (x) => x ** 3 + c;
    },
  },
  { name: 'digit-sum', fit: () => (x) => digits(x).reduce((a, b) => a + b, 0) },
  { name: 'digit-product', fit: () => (x) => digits(x).reduce((a, b) => a * b, 1) },
  { name: 'digit-reverse', fit: () => reverseDigits },
];

const pairSolver: Solver = {
  solve(data, options) {
    const { examples, query } = data as { examples: [number, number][]; query: number };
    if (examples.length < 3) throw new SolverError('need at least 3 examples');
    const preds: { name: string; value: number }[] = [];
    for (const fam of PAIR_FAMILIES) {
      const f = fam.fit(examples);
      if (f && examples.every(([x, y]) => f(x) === y)) preds.push({ name: fam.name, value: f(query) });
    }
    const res = resolve(preds, options, 'pairs');
    return { ...res, signature: `function-pair:${res.signature}` };
  },
};

// ---------- number grids ----------
const GRID_RULES: [string, (a: number, b: number) => number][] = [
  ['a+b', (a, b) => a + b],
  ['a-b', (a, b) => a - b],
  ['b-a', (a, b) => b - a],
  ['a*b', (a, b) => a * b],
  ['2(a+b)', (a, b) => 2 * (a + b)],
  ['a^2+b', (a, b) => a * a + b],
  ['a+b^2', (a, b) => a + b * b],
  ['a^2-b', (a, b) => a * a - b],
  ['a^2+b^2', (a, b) => a * a + b * b],
  ['(a+b)^2', (a, b) => (a + b) ** 2],
  ['a*b+a', (a, b) => a * b + a],
  ['a*b+b', (a, b) => a * b + b],
  ['a*b-a', (a, b) => a * b - a],
  ['a*b-b', (a, b) => a * b - b],
  ['a*b+1', (a, b) => a * b + 1],
  ['a*b-1', (a, b) => a * b - 1],
  ['a+b+1', (a, b) => a + b + 1],
  ['a+b-1', (a, b) => a + b - 1],
  ['2a+b', (a, b) => 2 * a + b],
  ['a+2b', (a, b) => a + 2 * b],
  ['2a-b', (a, b) => 2 * a - b],
  ['2ab', (a, b) => 2 * a * b],
];

const gridSolver: Solver = {
  solve(data, options) {
    const { rows } = data as { rows: [number, number, number | null][] };
    const complete = rows.filter((r) => r[2] !== null) as [number, number, number][];
    const target = rows.find((r) => r[2] === null);
    if (complete.length < 2 || !target) throw new SolverError('grid needs 2 complete rows and 1 missing');
    const preds = GRID_RULES.filter(([, f]) => complete.every(([a, b, c]) => f(a, b) === c)).map(([name, f]) => ({
      name,
      value: f(target[0], target[1]),
    }));
    const res = resolve(preds, options, 'grid');
    return { ...res, signature: `number-grid:${res.signature}` };
  },
};

// ---------- odd one out ----------
const isSquare = (n: number) => n >= 0 && Math.round(Math.sqrt(n)) ** 2 === n;
const isCube = (n: number) => Math.round(Math.cbrt(n)) ** 3 === n;
const digitSum = (n: number) => digits(n).reduce((a, b) => a + b, 0);

const oddSolver: Solver = {
  solve(data, options) {
    const { numbers } = data as { numbers: number[] };
    const n = numbers.length;
    const props: [string, (x: number) => boolean, boolean][] = [
      // [name, predicate, may a single possessor be the odd one?]
      ['prime', isPrime, true],
      ['square', isSquare, true],
      ['cube', isCube, true],
      ['even', (x) => x % 2 === 0, true],
      ['odd', (x) => x % 2 !== 0, true],
    ];
    for (let k = 3; k <= 12; k++) props.push([`multiple-of-${k}`, (x) => x % k === 0, false]);
    const sums = numbers.map(digitSum);
    for (const s of new Set(sums)) props.push([`digit-sum-${s}`, (x) => digitSum(x) === s, false]);

    // Pass 1: one number lacks a property all others share. Pass 2: one number
    // alone has a natural property. Both count as defensible answers.
    const candidates = new Map<number, string>();
    for (const [name, pred] of props) {
      const have = numbers.filter(pred);
      if (have.length === n - 1) {
        const odd = numbers.find((x) => !pred(x))!;
        if (!candidates.has(odd)) candidates.set(odd, name);
      }
    }
    for (const [name, pred, solo] of props) {
      const have = numbers.filter(pred);
      if (solo && have.length === 1 && !candidates.has(have[0]!)) candidates.set(have[0]!, `only-${name}`);
    }
    if (candidates.size === 0) throw new SolverError('no property singles out one number');
    const vals = [...candidates.keys()];
    const answers = options ? options.filter((o) => vals.includes(Number(o))) : vals.map(String);
    const first = [...candidates.values()][0]!.replace(/-\d+$/, '').replace(/^only-/, '');
    const signature = `odd-one-out:${first.startsWith('digit-sum') ? 'digit-sum' : first.startsWith('multiple-of') ? 'multiple' : first}`;
    return vals.length > 1
      ? { answers, signature, ambiguity: `several defensible answers: ${[...candidates].map(([v, p]) => `${v} (${p})`).join(', ')}` }
      : { answers, signature };
  },
};

export const NUMERICAL_SOLVERS: Record<string, Solver> = {
  sequence: sequenceSolver,
  'function-pair': pairSolver,
  'number-grid': gridSolver,
  'odd-one-out': oddSolver,
};
