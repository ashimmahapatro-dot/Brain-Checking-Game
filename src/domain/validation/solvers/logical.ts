// Independent logic solvers: exhaustive search over every possible world,
// written separately from the generators (backtracking, truth tables, Venn
// regions). Also provides the explanation checks for logical puzzles.
import type {
  AssignClue,
  AssignSpec,
  CatStatement,
  CircleClue,
  CircleSpec,
  Formula,
  KClaim,
  KnightsSpec,
  OrderConstraint,
  OrderSpec,
  PropSpec,
  SyllogismSpec,
} from '@/domain/puzzles/formats/logic';
import { SolverError, type CheckFn, type Solver } from '../types';

const uniq = <T>(xs: T[]) => [...new Set(xs)];
const pick = (options: string[] | undefined, values: string[]) => (options ? options.filter((o) => values.includes(o)) : values);

// ---------- ordering: backtracking over positions ----------
function orderOk(c: OrderConstraint, pos: number[]): boolean {
  // pos[e] = position of entity e
  const pa = pos[c.a]!;
  if (c.t === 'at') return pa === c.pos;
  if (c.t === 'not-at') return pa !== c.pos;
  const pb = pos[c.b]!;
  const gap = pb - pa;
  if (c.t === 'before') return gap > 0;
  if (c.t === 'immediately') return gap === 1;
  if (c.t === 'adjacent') return gap === 1 || gap === -1;
  return gap !== 1 && gap !== -1; // not-adjacent
}

/** All position vectors (pos[e]) satisfying the constraints. */
export function orderWorlds(n: number, constraints: OrderConstraint[]): number[][] {
  const out: number[][] = [];
  const pos: number[] = [];
  const used = new Set<number>();
  const go = (e: number) => {
    if (e === n) {
      if (constraints.every((c) => orderOk(c, pos))) out.push([...pos]);
      return;
    }
    for (let p = 0; p < n; p++) {
      if (used.has(p)) continue;
      used.add(p);
      pos[e] = p;
      go(e + 1);
      used.delete(p);
    }
  };
  go(0);
  return out;
}

const orderingSolver: Solver = {
  solve(data, options) {
    const s = data as OrderSpec;
    const n = s.entities.length;
    const worlds = orderWorlds(n, s.constraints);
    if (worlds.length === 0) throw new SolverError('clues are contradictory');
    const types = uniq(s.constraints.map((c) => c.t)).sort().join('+');
    const signature = `ordering:${n}:${s.query.type}:${types}`;
    if (s.query.type === 'who-at') {
      const at = s.query.pos;
      const who = uniq(worlds.map((w) => s.entities[w.indexOf(at)]!));
      return who.length > 1
        ? { answers: pick(options, who), signature, ambiguity: `position can be held by ${who.join(' or ')}` }
        : { answers: pick(options, who), signature };
    }
    const must = Object.entries(s.query.options)
      .filter(([, c]) => worlds.every((w) => orderOk(c, w)))
      .map(([text]) => text);
    return { answers: pick(options, must), signature };
  },
};

// ---------- syllogisms: Venn regions ----------
function catHolds(st: CatStatement, regions: boolean[][], inhabited: boolean[]): boolean {
  let sp = false;
  let sNotP = false;
  regions.forEach((member, r) => {
    if (!inhabited[r] || !member[st.s]) return;
    if (member[st.p]) sp = true;
    else sNotP = true;
  });
  switch (st.q) {
    case 'all':
      return !sNotP;
    case 'no':
      return !sp;
    case 'some':
      return sp;
    case 'some-not':
      return sNotP;
  }
}

export function syllogismFollows(k: number, premises: CatStatement[], conclusion: CatStatement): boolean {
  // regions = every non-empty combination of membership in the k groups
  const regions: boolean[][] = [];
  for (let m = 1; m < 2 ** k; m++) regions.push([...Array(k).keys()].map((i) => Math.floor(m / 2 ** i) % 2 === 1));
  const R = regions.length;
  for (let world = 0; world < 2 ** R; world++) {
    const inhabited = [...Array(R).keys()].map((r) => Math.floor(world / 2 ** r) % 2 === 1);
    const groupsNonEmpty = [...Array(k).keys()].every((t) => regions.some((mem, r) => inhabited[r] && mem[t]));
    if (!groupsNonEmpty) continue;
    if (premises.every((p) => catHolds(p, regions, inhabited)) && !catHolds(conclusion, regions, inhabited)) return false;
  }
  return true;
}

function canonTerms(sts: CatStatement[]): string {
  const map = new Map<number, number>();
  const id = (t: number) => {
    if (!map.has(t)) map.set(t, map.size);
    return map.get(t)!;
  };
  return sts.map((s) => `${s.q}(${id(s.s)},${id(s.p)})`).join(';');
}

const syllogismSolver: Solver = {
  solve(data, options) {
    const s = data as SyllogismSpec;
    const k = s.terms.length;
    const valid = Object.entries(s.options)
      .filter(([, c]) => syllogismFollows(k, s.premises, c))
      .map(([text]) => text);
    return { answers: pick(options, valid), signature: `syllogism:${canonTerms(s.premises)}` };
  },
};

// ---------- propositional: truth tables ----------
function truth(f: Formula, v: boolean[]): boolean {
  if (f.t === 'atom') return v[f.i]!;
  if (f.t === 'not') return !truth(f.f, v);
  const a = truth(f.a, v);
  const b = truth(f.b, v);
  if (f.t === 'and') return a && b;
  if (f.t === 'or') return a || b;
  if (f.t === 'imp') return !a || b;
  return a === b;
}

export function propEntails(atoms: number, premises: Formula[], f: Formula): boolean {
  const rows = 2 ** atoms;
  for (let r = 0; r < rows; r++) {
    const v = [...Array(atoms).keys()].map((i) => Math.floor(r / 2 ** i) % 2 === 1);
    if (premises.every((p) => truth(p, v)) && !truth(f, v)) return false;
  }
  return true;
}

function shape(f: Formula, names: Map<number, string>): string {
  if (f.t === 'atom') {
    if (!names.has(f.i)) names.set(f.i, String.fromCharCode(97 + names.size));
    return names.get(f.i)!;
  }
  if (f.t === 'not') return `~${shape(f.f, names)}`;
  return `${f.t}(${shape(f.a, names)},${shape(f.b, names)})`;
}

const propSolver: Solver = {
  solve(data, options) {
    const s = data as PropSpec;
    const n = s.atoms.length;
    if (!s.premises.length) throw new SolverError('no premises');
    // the premises must be satisfiable, otherwise everything follows
    if (propEntails(n, s.premises, { t: 'and', a: { t: 'atom', i: 0 }, b: { t: 'not', f: { t: 'atom', i: 0 } } })) {
      throw new SolverError('premises are contradictory');
    }
    const ok = Object.entries(s.options)
      .filter(([, f]) => propEntails(n, s.premises, f))
      .map(([t]) => t);
    const names = new Map<number, string>();
    return { answers: pick(options, ok), signature: `propositional:${s.premises.map((p) => shape(p, names)).join(';')}` };
  },
};

// ---------- knights and knaves ----------
function said(c: KClaim, knight: boolean[]): boolean {
  switch (c.t) {
    case 'knight':
      return knight[c.p] === true;
    case 'knave':
      return knight[c.p] === false;
    case 'not':
      return !said(c.f, knight);
    case 'and':
      return said(c.a, knight) && said(c.b, knight);
    case 'or':
      return said(c.a, knight) || said(c.b, knight);
    case 'same':
      return knight[c.a] === knight[c.b];
    case 'count':
      return knight.reduce((acc, k) => acc + (k ? 1 : 0), 0) === c.n;
  }
}

export function kkConsistent(statements: KnightsSpec['statements'], knight: boolean[]): boolean {
  return statements.every((s) => said(s.claim, knight) === knight[s.speaker]);
}

function claimShape(c: KClaim, speaker: number): string {
  switch (c.t) {
    case 'knight':
    case 'knave':
      return `${c.t}(${c.p === speaker ? 'self' : 'other'})`;
    case 'not':
      return `not(${claimShape(c.f, speaker)})`;
    case 'and':
    case 'or':
      return `${c.t}(${[claimShape(c.a, speaker), claimShape(c.b, speaker)].sort().join(',')})`;
    case 'same':
      return c.a === speaker || c.b === speaker ? 'same(self)' : 'same(others)';
    case 'count':
      return `count${c.n}`;
  }
}

const kkSolver: Solver = {
  solve(data, options) {
    const s = data as KnightsSpec;
    const n = s.people.length;
    const worlds: boolean[][] = [];
    for (let m = 0; m < 2 ** n; m++) {
      const knight = [...Array(n).keys()].map((i) => Math.floor(m / 2 ** i) % 2 === 1);
      if (kkConsistent(s.statements, knight)) worlds.push(knight);
    }
    const signature = `knights-knaves:${n}:${s.statements.map((st) => claimShape(st.claim, st.speaker)).sort().join('|')}`;
    if (worlds.length !== 1) return { answers: [], signature, ambiguity: `${worlds.length} consistent worlds` };
    const ok = Object.entries(s.options)
      .filter(([, a]) => a.length === n && a.every((v, i) => v === worlds[0]![i]))
      .map(([t]) => t);
    return { answers: pick(options, ok), signature };
  },
};

// ---------- assignment grids: backtracking per category ----------
function assignOk(c: AssignClue, sol: number[][]): boolean {
  // sol[cat][person] = value
  if (c.t === 'is') return sol[c.c]![c.p] === c.v;
  if (c.t === 'not') return sol[c.c]![c.p] !== c.v;
  const person = sol[c.c1]!.findIndex((v) => v === c.v1);
  const has = sol[c.c2]![person] === c.v2;
  return c.t === 'link' ? has : !has;
}

export function assignWorlds(n: number, cats: number, clues: AssignClue[]): number[][][] {
  const perms: number[][] = [];
  const build = (cur: number[]) => {
    if (cur.length === n) perms.push([...cur]);
    else for (let v = 0; v < n; v++) if (!cur.includes(v)) build([...cur, v]);
  };
  build([]);
  const out: number[][][] = [];
  const go = (sol: number[][]) => {
    if (sol.length === cats) {
      if (clues.every((c) => assignOk(c, sol))) out.push(sol);
      return;
    }
    for (const p of perms) go([...sol, p]);
  };
  go([]);
  return out;
}

function assignAnswers(s: AssignSpec): string[] {
  const worlds = assignWorlds(s.people.length, s.categories.length, s.clues);
  const q = s.query;
  return uniq(
    worlds.map((w) =>
      q.type === 'value-of' ? s.categories[q.c]!.values[w[q.c]![q.p]!]! : s.people[w[q.c]!.findIndex((v) => v === q.v)]!,
    ),
  );
}

const assignSolver: Solver = {
  solve(data, options) {
    const s = data as AssignSpec;
    const worlds = assignWorlds(s.people.length, s.categories.length, s.clues);
    if (worlds.length === 0) throw new SolverError('clues are contradictory');
    const values = assignAnswers(s);
    const signature = `assignment:${s.people.length}x${s.categories.length}:${uniq(s.clues.map((c) => c.t)).sort().join('+')}:${s.query.type}`;
    return values.length > 1
      ? { answers: pick(options, values), signature, ambiguity: `answer could be ${values.join(' or ')}` }
      : { answers: pick(options, values), signature };
  },
};

// ---------- circular seating ----------
function circleOk(c: CircleClue, seat: number[], n: number): boolean {
  // seat[p] = seat index, numbered clockwise; left of X = seat(X)+1
  const diff = (((seat[c.a]! - seat[c.b]!) % n) + n) % n;
  if (c.t === 'opposite') return n % 2 === 0 && diff === n / 2;
  if (c.t === 'left') return diff === 1;
  const nextTo = diff === 1 || diff === n - 1;
  return c.t === 'next' ? nextTo : !nextTo;
}

export function circleAnswers(s: CircleSpec): string[] {
  const n = s.people.length;
  const answers = new Set<string>();
  const seat: number[] = [0]; // rotations are equivalent: person 0 in seat 0
  const used = new Set([0]);
  const go = (p: number) => {
    if (p === n) {
      if (!s.clues.every((c) => circleOk(c, seat, n))) return;
      const q = s.query;
      const target = q.type === 'opposite-of' ? (seat[q.p]! + n / 2) % n : (seat[q.p]! + 1) % n;
      answers.add(s.people[seat.indexOf(target)]!);
      return;
    }
    for (let k = 1; k < n; k++) {
      if (used.has(k)) continue;
      used.add(k);
      seat[p] = k;
      go(p + 1);
      used.delete(k);
    }
  };
  go(1);
  return [...answers];
}

const circleSolver: Solver = {
  solve(data, options) {
    const s = data as CircleSpec;
    const n = s.people.length;
    if (s.query.type === 'opposite-of' && n % 2 !== 0) throw new SolverError('no one sits opposite at an odd table');
    const values = circleAnswers(s);
    if (values.length === 0) throw new SolverError('clues are contradictory');
    const signature = `circular-seating:${n}:${uniq(s.clues.map((c) => c.t)).sort().join('+')}:${s.query.type}`;
    return values.length > 1
      ? { answers: pick(options, values), signature, ambiguity: `answer could be ${values.join(' or ')}` }
      : { answers: pick(options, values), signature };
  },
};

export const LOGICAL_SOLVERS: Record<string, Solver> = {
  ordering: orderingSolver,
  syllogism: syllogismSolver,
  propositional: propSolver,
  'knights-knaves': kkSolver,
  assignment: assignSolver,
  'circular-seating': circleSolver,
};

// ---------- explanation checks ----------
const chk = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
const only = (entries: string[]) => (entries.length === 1 ? entries[0] : entries);

export const LOGICAL_CHECKS: Record<string, CheckFn> = {
  'order-count': chk((i: { n: number; constraints: OrderConstraint[] }) => orderWorlds(i.n, i.constraints).length),
  'order-who-at': chk((i: { entities: string[]; constraints: OrderConstraint[]; pos: number }) =>
    only(uniq(orderWorlds(i.entities.length, i.constraints).map((w) => i.entities[w.indexOf(i.pos)]!)))),
  'order-entails': chk((i: { n: number; constraints: OrderConstraint[]; statement: OrderConstraint }) =>
    orderWorlds(i.n, i.constraints).every((w) => orderOk(i.statement, w))),
  'order-must-be-true': chk((i: { n: number; constraints: OrderConstraint[]; options: Record<string, OrderConstraint> }) => {
    const worlds = orderWorlds(i.n, i.constraints);
    return only(Object.entries(i.options).filter(([, c]) => worlds.every((w) => orderOk(c, w))).map(([t]) => t));
  }),
  'syllogism-follows': chk((i: { k: number; premises: CatStatement[]; conclusion: CatStatement }) =>
    syllogismFollows(i.k, i.premises, i.conclusion)),
  'syllogism-only-valid': chk((i: { k: number; premises: CatStatement[]; options: Record<string, CatStatement> }) =>
    only(Object.entries(i.options).filter(([, c]) => syllogismFollows(i.k, i.premises, c)).map(([t]) => t))),
  'prop-entails': chk((i: { atoms: number; premises: Formula[]; formula: Formula }) => propEntails(i.atoms, i.premises, i.formula)),
  'prop-only-entailed': chk((i: { atoms: number; premises: Formula[]; options: Record<string, Formula> }) =>
    only(Object.entries(i.options).filter(([, f]) => propEntails(i.atoms, i.premises, f)).map(([t]) => t))),
  'kk-consistent': chk((i: { statements: KnightsSpec['statements']; assignment: boolean[] }) => kkConsistent(i.statements, i.assignment)),
  'kk-unique': chk((i: { n: number; statements: KnightsSpec['statements']; options: Record<string, boolean[]> }) =>
    only(Object.entries(i.options).filter(([, a]) => kkConsistent(i.statements, a)).map(([t]) => t))),
  'assign-count': chk((i: { n: number; cats: number; clues: AssignClue[] }) => assignWorlds(i.n, i.cats, i.clues).length),
  'assign-answer': chk((i: AssignSpec) => only(assignAnswers(i))),
  'circle-answer': chk((i: CircleSpec) => only(circleAnswers(i))),
};
