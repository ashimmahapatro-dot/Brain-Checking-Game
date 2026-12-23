// Independent critical-thinking checker. Uses different methods from the
// generators: Dijkstra instead of path enumeration, dynamic programming instead
// of subset enumeration, fixed-point relaxation for schedules, algebra for
// break-even, and its own evaluators for rules, claims and statements.
import {
  renderClaim,
  SUFFICIENCY_OPTIONS,
  type Claim,
  type Constraint,
  type CriticalSpec,
  type Item,
  type Rule,
  type Table,
} from '@/domain/puzzles/formats/critical';
import { SolverError, type CheckFn, type SolveResult, type Solver } from '../types';

function evalRule(r: Rule, it: Item): boolean {
  switch (r.op) {
    case 'and':
      for (const a of r.args) if (!evalRule(a, it)) return false;
      return true;
    case 'or':
      for (const a of r.args) if (evalRule(a, it)) return true;
      return false;
    case 'not':
      return !evalRule(r.arg, it);
    case 'is': {
      const v = it.attrs[r.attr];
      if (v !== 0 && v !== 1) throw new SolverError(`${it.name}.${r.attr} is not yes/no`);
      return v === 1;
    }
    case 'ge':
    case 'lt': {
      const v = it.attrs[r.attr];
      if (typeof v !== 'number') throw new SolverError(`${it.name} has no ${r.attr}`);
      return r.op === 'ge' ? !(v < r.value) : v < r.value;
    }
  }
}

function rowOf(t: Table, name: string): number[] {
  const i = t.rows.indexOf(name);
  if (i < 0) throw new SolverError(`unknown row ${name}`);
  return t.values[i]!;
}
function claimTrue(t: Table, c: Claim): boolean {
  const total = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  switch (c.t) {
    case 'greater-every': {
      const a = rowOf(t, c.a);
      const b = rowOf(t, c.b);
      return a.every((x, i) => x > b[i]!);
    }
    case 'total-greater':
      return total(rowOf(t, c.a)) > total(rowOf(t, c.b));
    case 'rose-every': {
      const a = rowOf(t, c.a);
      for (let i = 1; i < a.length; i++) if (!(a[i]! > a[i - 1]!)) return false;
      return true;
    }
    case 'highest-in': {
      const col = t.cols.indexOf(c.col);
      if (col < 0) throw new SolverError(`unknown column ${c.col}`);
      const mine = rowOf(t, c.a)[col]!;
      return t.values.filter((_, i) => t.rows[i] !== c.a).every((row) => row[col]! < mine);
    }
  }
}

function dijkstra(edges: [string, string, number][], src: string): Record<string, number> {
  const dist: Record<string, number> = { [src]: 0 };
  const done = new Set<string>();
  for (;;) {
    let at: string | null = null;
    for (const [k, d] of Object.entries(dist)) if (!done.has(k) && (at === null || d < dist[at]!)) at = k;
    if (at === null) return dist;
    done.add(at);
    for (const [a, b, w] of edges) {
      if (w <= 0) throw new SolverError('road lengths must be positive');
      const nb = a === at ? b : b === at ? a : null;
      if (nb && (dist[nb] === undefined || dist[at]! + w < dist[nb]!)) dist[nb] = dist[at]! + w;
    }
  }
}

function satisfies(c: Constraint, x: number): boolean {
  switch (c.t) {
    case 'multiple':
      return x - Math.floor(x / c.m) * c.m === 0;
    case 'remainder':
      return x - Math.floor(x / c.m) * c.m === c.r;
    case 'gt':
      return x > c.v;
    case 'lt':
      return x < c.v;
    case 'digit-sum': {
      let s = 0;
      for (let y = x; y > 0; y = Math.floor(y / 10)) s += y % 10;
      return s === c.s;
    }
    case 'even':
      return (x & 1) === 0;
    case 'odd':
      return (x & 1) === 1;
    case 'square': {
      for (let r = 1; r * r <= x; r++) if (r * r === x) return true;
      return false;
    }
  }
}

const best = (names: string[], scores: number[], highest: boolean) => {
  const target = highest ? Math.max(...scores) : Math.min(...scores);
  return names.filter((_, i) => scores[i] === target);
};

export function criticalAnswer(spec: CriticalSpec): { answer: string[]; signature: string } {
  switch (spec.kind) {
    case 'decision': {
      const r = spec.rule;
      const names = spec.items.map((x) => x.name);
      if (r.q === 'filter-best') {
        const ok = spec.items.filter((it) =>
          r.need.every((n) => {
            const v = it.attrs[n.attr];
            if (typeof v !== 'number') throw new SolverError(`missing ${n.attr}`);
            return n.op === 'at-most' ? v <= n.value : v >= n.value;
          }),
        );
        if (ok.length === 0) throw new SolverError('no option meets the requirements');
        return { answer: best(ok.map((x) => x.name), ok.map((x) => x.attrs[r.goal.attr]!), r.goal.best === 'highest'), signature: `decision:filter-${r.goal.best}` };
      }
      if (r.q === 'weighted') {
        const scores = spec.items.map((it) => Object.entries(r.weights).reduce((s, [k, w]) => s + w * (it.attrs[k] ?? NaN), 0));
        if (scores.some((s) => Number.isNaN(s))) throw new SolverError('missing score');
        return { answer: best(names, scores, true), signature: 'decision:weighted' };
      }
      const keys = Object.keys(spec.items[0]!.attrs);
      const beaten = spec.items.filter((x) =>
        spec.items.some((y) => y !== x && keys.every((k) => y.attrs[k]! >= x.attrs[k]!) && keys.some((k) => y.attrs[k]! > x.attrs[k]!)),
      );
      return { answer: beaten.map((x) => x.name), signature: 'decision:dominated' };
    }
    case 'break-even': {
      const saving = spec.a.per - spec.b.per;
      const extra = spec.b.fixed - spec.a.fixed;
      if (saving <= 0 || extra <= 0) throw new SolverError('plan B never becomes cheaper');
      // strictly cheaper: n * saving > extra
      return { answer: [String(Math.floor(extra / saving) + 1)], signature: 'break-even' };
    }
    case 'schedule': {
      const names = spec.tasks.map((t) => t.name);
      const finish: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
      for (let round = 0; round <= names.length; round++) {
        let changed = false;
        for (const t of spec.tasks) {
          for (const a of t.after) if (!names.includes(a)) throw new SolverError(`unknown prerequisite ${a}`);
          const start = t.after.reduce((m, a) => Math.max(m, finish[a]!), 0);
          if (start + t.dur !== finish[t.name]) {
            finish[t.name] = start + t.dur;
            changed = true;
          }
        }
        if (!changed) {
          const q = spec.q;
          if (q.q === 'total') return { answer: [String(Math.max(...Object.values(finish)))], signature: 'schedule:total' };
          const t = spec.tasks.find((x) => x.name === q.task);
          if (!t) throw new SolverError(`unknown task ${q.task}`);
          return { answer: [String(finish[t.name]! - t.dur)], signature: 'schedule:earliest-start' };
        }
      }
      throw new SolverError('tasks depend on each other in a loop');
    }
    case 'deadlines': {
      const names = spec.jobs.map((j) => j.name).sort();
      const answer = Object.entries(spec.orders)
        .filter(([, order]) => {
          if ([...order].sort().join() !== names.join()) throw new SolverError('an order does not list every job once');
          let clock = 0;
          for (const n of order) {
            const j = spec.jobs.find((x) => x.name === n)!;
            clock += j.dur;
            if (clock > j.due) return false;
          }
          return true;
        })
        .map(([label]) => label);
      return { answer, signature: 'deadlines' };
    }
    case 'table': {
      const t = spec.table;
      const q = spec.q;
      if (q.q === 'max-change') return { answer: best(t.rows, t.values.map((v) => v[v.length - 1]! - v[0]!), true), signature: 'table:max-change' };
      if (q.q === 'average-max') return { answer: best(t.rows, t.values.map((v) => v.reduce((s, x) => s + x, 0) / v.length), true), signature: 'table:average-max' };
      if (q.q === 'consistent') return { answer: t.rows.filter((_, i) => Math.min(...t.values[i]!) > q.min), signature: 'table:consistent' };
      const all = t.values.flat().reduce((s, x) => s + x, 0);
      const pct = (rowOf(t, q.row).reduce((s, x) => s + x, 0) / all) * 100;
      if (Math.abs(pct - Math.round(pct)) > 1e-9) throw new SolverError('share is not a whole percentage');
      return { answer: [String(Math.round(pct))], signature: 'table:share' };
    }
    case 'eligibility': {
      const yes = spec.people.filter((p) => evalRule(spec.rule, p)).map((p) => p.name);
      return spec.q === 'who' ? { answer: yes, signature: 'eligibility:who' } : { answer: [String(yes.length)], signature: 'eligibility:count' };
    }
    case 'diagnose': {
      const ill = spec.cases.filter((c) => c.affected);
      const fine = spec.cases.filter((c) => !c.affected);
      if (ill.length === 0 || fine.length === 0) throw new SolverError('need ill and fine cases');
      const inAllIll = spec.factors.filter((f) => ill.every((c) => c.present.includes(f)));
      return { answer: inAllIll.filter((f) => !fine.some((c) => c.present.includes(f))), signature: 'diagnose' };
    }
    case 'claim': {
      for (const [text, c] of Object.entries(spec.claims)) if (renderClaim(c) !== text) throw new SolverError('claim text does not match its meaning');
      return { answer: Object.entries(spec.claims).filter(([, c]) => claimTrue(spec.table, c)).map(([text]) => text), signature: 'claim' };
    }
    case 'route': {
      const d = (a: string, b: string) => {
        const v = dijkstra(spec.edges, a)[b];
        if (v === undefined) throw new SolverError(`no road from ${a} to ${b}`);
        return v;
      };
      const total = spec.via ? d(spec.from, spec.via) + d(spec.via, spec.to) : d(spec.from, spec.to);
      return { answer: [String(total)], signature: spec.via ? 'route:via' : 'route:shortest' };
    }
    case 'budget': {
      // dp[c] = best value with total cost at most c
      const dp = new Array<number>(spec.budget + 1).fill(0);
      for (const it of spec.items) for (let c = spec.budget; c >= it.cost; c--) dp[c] = Math.max(dp[c]!, dp[c - it.cost]! + it.value);
      return { answer: [String(dp[spec.budget])], signature: 'budget' };
    }
    case 'sets': {
      const onlyA = spec.a - spec.both;
      const onlyB = spec.b - spec.both;
      const neither = spec.total - onlyA - onlyB - spec.both;
      if (onlyA < 0 || onlyB < 0 || neither < 0) throw new SolverError('impossible group counts');
      return { answer: [String(spec.q === 'neither' ? neither : onlyA + onlyB)], signature: `sets:${spec.q}` };
    }
    case 'sufficiency': {
      const xs: number[] = [];
      for (let x = spec.lo; x <= spec.hi; x++) xs.push(x);
      const one = xs.filter((x) => satisfies(spec.s1, x)).length;
      const two = xs.filter((x) => satisfies(spec.s2, x)).length;
      const both = xs.filter((x) => satisfies(spec.s1, x) && satisfies(spec.s2, x)).length;
      if (both === 0) throw new SolverError('the statements contradict each other');
      let key: keyof typeof SUFFICIENCY_OPTIONS;
      if (one === 1 && two === 1) key = 'each';
      else if (one === 1) key = 'one';
      else if (two === 1) key = 'two';
      else if (both === 1) key = 'both';
      else key = 'neither';
      return { answer: [SUFFICIENCY_OPTIONS[key]], signature: 'sufficiency' };
    }
  }
}

function solve(data: unknown, options?: string[]): SolveResult {
  const { answer, signature } = criticalAnswer(data as CriticalSpec);
  return { answers: options ? options.filter((o) => answer.includes(o)) : answer, signature };
}
const criticalSolver: Solver = { solve };

export const CRITICAL_SOLVERS: Record<string, Solver> = Object.fromEntries(
  ['decision', 'break-even', 'schedule', 'deadlines', 'table', 'eligibility', 'diagnose', 'claim', 'route', 'budget', 'sets', 'sufficiency'].map((k) => [`ct-${k}`, criticalSolver]),
);

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
export const CRITICAL_CHECKS: Record<string, CheckFn> = {
  'critical-solve': cast((i: { spec: CriticalSpec; options?: string[] }) => {
    const a = solve(i.spec, i.options).answers;
    return a.length === 1 ? a[0] : a;
  }),
};
