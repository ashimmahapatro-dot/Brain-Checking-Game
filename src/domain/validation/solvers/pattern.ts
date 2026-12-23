// Independent pattern solver: infers per-feature rules from the figures alone
// and checks every option against them.
import { ATTRS, attrValue, encodeFigure, FILLS, MAX_COUNT, parseFigure, ROTATIONS, SHAPES, SIZES, type Attr, type Figure } from '@/domain/puzzles/formats/figure';
import { SolverError, type CheckFn, type SolveResult, type Solver } from '../types';

const RANGES: Record<Attr, [number, number]> = {
  shape: [-1, SHAPES.length - 1],
  count: [1, MAX_COUNT],
  fill: [0, FILLS.length - 1],
  size: [0, SIZES.length - 1],
  rot: [0, ROTATIONS - 1],
};
const valid = (a: Attr, v: number) => Number.isInteger(v) && v >= RANGES[a][0] && v <= RANGES[a][1];
const mod8 = (v: number) => ((v % ROTATIONS) + ROTATIONS) % ROTATIONS;
const allSame = (xs: number[]) => xs.every((x) => x === xs[0]);

function withAttr(f: Figure, a: Attr, v: number): Figure {
  if (a === 'shape') return { ...f, shape: v === -1 ? 'arrow' : SHAPES[v]! };
  return { ...f, [a]: v };
}

// ---------- sequences ----------
type Pred = { rule: string; value: number };

function nextPredictions(a: Attr, vals: number[]): Pred[] {
  const out: Pred[] = [];
  const n = vals.length;
  if (allSame(vals)) out.push({ rule: 'constant', value: vals[0]! });
  const d = vals.slice(1).map((v, i) => (a === 'rot' ? mod8(v - vals[i]!) : v - vals[i]!));
  if (allSame(d) && d[0] !== 0) {
    const v = a === 'rot' ? mod8(vals[n - 1]! + d[0]!) : vals[n - 1]! + d[0]!;
    if (valid(a, v)) out.push({ rule: 'step', value: v });
  }
  for (const p of [2, 3]) {
    if (n <= p || allSame(vals)) continue;
    if (vals.every((v, i) => i < p || v === vals[i - p])) {
      // the shorter cycle would already explain it
      if (p === 3 && vals.every((v, i) => i < 2 || v === vals[i - 2])) continue;
      out.push({ rule: `cycle${p}`, value: vals[n - p]! });
    }
  }
  return out;
}

export function attrNext(a: Attr, vals: number[]): number | number[] {
  const values = [...new Set(nextPredictions(a, vals).map((p) => p.value))];
  return values.length === 1 ? values[0]! : values;
}

const sequenceSolver: Solver = {
  solve(data, options) {
    const figs = (data as { figures: string[] }).figures.map(parseFigure);
    if (figs.length < 4) throw new SolverError('need at least 4 figures');
    let next: Figure = { ...figs[0]! };
    const parts: string[] = [];
    let ambiguity: string | undefined;
    for (const a of ATTRS) {
      const vals = figs.map((f) => attrValue(f, a));
      const preds = nextPredictions(a, vals);
      const values = [...new Set(preds.map((p) => p.value))];
      if (values.length === 0) throw new SolverError(`no rule explains the ${a}`);
      if (values.length > 1) ambiguity = `${a} could continue as ${values.join(' or ')}`;
      next = withAttr(next, a, values[0]!);
      if (preds[0]!.rule !== 'constant') parts.push(`${a}=${preds[0]!.rule.replace(/\d+$/, '')}`);
    }
    const enc = encodeFigure(next);
    const signature = `figure-sequence:${parts.sort().join('+')}`;
    const answers = options ? options.filter((o) => o === enc) : [enc];
    return ambiguity ? { answers, signature, ambiguity } : { answers, signature };
  },
};

// ---------- matrices ----------
function rowRules(a: Attr, rows: number[][]): string[] {
  const rules: string[] = [];
  if (rows.every((r) => allSame(r))) rules.push('row-constant');
  const steps = rows.map((r) => [r[1]! - r[0]!, r[2]! - r[1]!].map((x) => (a === 'rot' ? mod8(x) : x)));
  if (steps.every((s) => s[0] === s[1]) && allSame(steps.map((s) => s[0]!)) && steps[0]![0] !== 0) rules.push('progression');
  const key = (r: number[]) => [...r].sort((x, y) => x - y).join(',');
  if (rows.every((r) => new Set(r).size === 3 && key(r) === key(rows[0]!))) rules.push('distribution');
  if (a === 'count' && rows.every((r) => r[0]! + r[1]! === r[2]!)) rules.push('addition');
  return rules;
}

function matrixFits(cells: Figure[]): { ok: boolean; parts: string[] } {
  const parts: string[] = [];
  for (const a of ATTRS) {
    const rows = [0, 1, 2].map((r) => [0, 1, 2].map((c) => attrValue(cells[r * 3 + c]!, a)));
    if (allSame(rows.flat())) continue;
    const rules = rowRules(a, rows);
    if (rules.length === 0) return { ok: false, parts };
    parts.push(`${a}=${rules[0]}`);
  }
  return { ok: true, parts };
}

const matrixSolver: Solver = {
  solve(data, options) {
    const cells = (data as { cells: (string | null)[] }).cells;
    if (cells.length !== 9 || cells.filter((c) => c === null).length !== 1 || cells[8] !== null) {
      throw new SolverError('expected a 3×3 grid missing its last cell');
    }
    if (!options) throw new SolverError('matrix puzzles need options');
    const known = cells.slice(0, 8).map((c) => parseFigure(c!));
    let signature = 'matrix:';
    const answers: string[] = [];
    for (const o of options) {
      const res = matrixFits([...known, parseFigure(o)]);
      if (res.ok) {
        answers.push(o);
        if (answers.length === 1) signature = `matrix:${res.parts.sort().join('+')}`;
      }
    }
    return { answers, signature };
  },
};

export function matrixAttr(a: Attr, rows: (number | null)[][]): number | number[] {
  const fits: number[] = [];
  for (let v = RANGES[a][0]; v <= RANGES[a][1]; v++) {
    const full = rows.map((r) => r.map((x) => (x === null ? v : x)));
    if (allSame(full.flat()) || rowRules(a, full).length > 0) fits.push(v);
  }
  return fits.length === 1 ? fits[0]! : fits;
}

// ---------- odd one out ----------
const SIDES: Record<string, number> = { triangle: 3, square: 4, pentagon: 5, hexagon: 6 };
type Prop = { name: string; key: (f: Figure) => string | null };

const ODD_PROPS: Prop[] = [
  ...ATTRS.map((a) => ({ name: a, key: (f: Figure) => String(attrValue(f, a)) })),
  { name: 'count-parity', key: (f) => String(f.count % 2) },
  { name: 'rot-diagonal', key: (f) => (f.shape === 'arrow' ? String(f.rot % 2) : null) },
  { name: 'count-equals-sides', key: (f) => (f.shape === 'arrow' ? null : String(SIDES[f.shape] === f.count)) },
];

export function oddIndex(figs: Figure[], prop: Prop): number {
  const keys = figs.map(prop.key);
  if (keys.some((k) => k === null)) return -1;
  for (let i = 0; i < figs.length; i++) {
    const rest = keys.filter((_, j) => j !== i);
    if (allSameStr(rest) && keys[i] !== rest[0]) return i;
  }
  return -1;
}
const allSameStr = (xs: (string | null)[]) => xs.every((x) => x === xs[0]);

const oddSolver: Solver = {
  solve(_data, options) {
    if (!options || options.length < 4) throw new SolverError('odd-figure needs the figures as options');
    const figs = options.map(parseFigure);
    const found = new Map<number, string>();
    for (const p of ODD_PROPS) {
      const i = oddIndex(figs, p);
      if (i >= 0 && !found.has(i)) found.set(i, p.name);
    }
    if (found.size === 0) throw new SolverError('no property singles out one figure');
    const answers = [...found.keys()].map((i) => options[i]!);
    const signature = `odd-figure:${[...found.values()][0]}`;
    return found.size > 1
      ? { answers, signature, ambiguity: `figures ${[...found].map(([i, p]) => `${i + 1} (${p})`).join(', ')} each stand out` }
      : { answers, signature };
  },
};

// ---------- analogies ----------
function analogyPreds(a: Attr, pairs: [number, number][], q: number): Pred[] {
  const out: Pred[] = [];
  const [[x1, y1], [x2, y2]] = pairs as [[number, number], [number, number]];
  if (x1 === y1 && x2 === y2) out.push({ rule: 'same', value: q });
  const d1 = a === 'rot' ? mod8(y1 - x1) : y1 - x1;
  const d2 = a === 'rot' ? mod8(y2 - x2) : y2 - x2;
  if (d1 === d2 && d1 !== 0) {
    const v = a === 'rot' ? mod8(q + d1) : q + d1;
    out.push({ rule: 'add', value: v });
  }
  if (y1 === y2) out.push({ rule: 'set', value: y1 });
  if (a === 'count' && y1 === 2 * x1 && y2 === 2 * x2) out.push({ rule: 'double', value: q * 2 });
  return out.filter((p) => valid(a, p.value));
}

export function analogyAttr(a: Attr, pairs: [number, number][], q: number): number | number[] {
  const values = [...new Set(analogyPreds(a, pairs, q).map((p) => p.value))];
  return values.length === 1 ? values[0]! : values;
}

const analogySolver: Solver = {
  solve(data, options) {
    const d = data as { pairs: [string, string][]; query: string };
    const pairs = d.pairs.map(([x, y]) => [parseFigure(x), parseFigure(y)] as const);
    const q = parseFigure(d.query);
    let out: Figure = { ...q };
    const parts: string[] = [];
    let ambiguity: string | undefined;
    for (const a of ATTRS) {
      const vals = pairs.map(([x, y]) => [attrValue(x, a), attrValue(y, a)] as [number, number]);
      const preds = analogyPreds(a, vals, attrValue(q, a));
      const values = [...new Set(preds.map((p) => p.value))];
      if (values.length === 0) throw new SolverError(`no consistent change for ${a}`);
      if (values.length > 1) ambiguity = `${a} could become ${values.join(' or ')}`;
      out = withAttr(out, a, values[0]!);
      const main = preds.find((p) => p.rule !== 'same' && p.rule !== 'set') ?? preds[0]!;
      if (!(vals.every(([x, y]) => x === y))) parts.push(`${a}=${main.rule}`);
    }
    const enc = encodeFigure(out);
    const answers = options ? options.filter((o) => o === enc) : [enc];
    const signature = `figure-analogy:${parts.sort().join('+')}`;
    return ambiguity ? { answers, signature, ambiguity } : { answers, signature };
  },
};

export const PATTERN_SOLVERS: Record<string, Solver> = {
  'figure-sequence': sequenceSolver,
  matrix: matrixSolver,
  'odd-figure': oddSolver,
  'figure-analogy': analogySolver,
};

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;

export const PATTERN_CHECKS: Record<string, CheckFn> = {
  'figure-encode': cast((f: Figure) => encodeFigure(f)),
  'attr-next': cast((i: { attr: Attr; values: number[] }) => attrNext(i.attr, i.values)),
  'matrix-attr': cast((i: { attr: Attr; rows: (number | null)[][] }) => matrixAttr(i.attr, i.rows)),
  'odd-figure-index': cast((i: { figures: string[]; property: string }) => {
    const prop = ODD_PROPS.find((p) => p.name === i.property);
    if (!prop) throw new Error(`unknown property ${i.property}`);
    return oddIndex(i.figures.map(parseFigure), prop);
  }),
  'analogy-attr': cast((i: { attr: Attr; pairs: [number, number][]; query: number }) => analogyAttr(i.attr, i.pairs, i.query)),
};

export type { SolveResult };
