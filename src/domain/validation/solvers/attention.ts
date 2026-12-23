// Independent attention checker: recounts and rescans the stimulus itself.
import { ARROW_NAMES, gridCell, type AttentionSpec, type Grid } from '@/domain/puzzles/formats/attention';
import { SolverError, type CheckFn, type SolveResult, type Solver } from '../types';

function cellsOf(g: Grid): { r: number; c: number; s: string }[] {
  const out: { r: number; c: number; s: string }[] = [];
  for (let r = 0; r < g.length; r++) for (let c = 0; c < g[r]!.length; c++) out.push({ r, c, s: g[r]![c]! });
  return out;
}
function tally(items: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of items) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
}
function square(g: Grid) {
  if (g.some((row) => row.length !== g.length)) throw new SolverError('grid is not square');
}

/** The correct response(s) as option text. */
export function attentionAnswer(spec: AttentionSpec): { answer: string[]; signature: string } {
  switch (spec.kind) {
    case 'diff': {
      square(spec.a);
      square(spec.b);
      if (spec.a.length !== spec.b.length) throw new SolverError('grids differ in size');
      const n = spec.a.length;
      const expected = (r: number, c: number) => (spec.q === 'mirror-count' ? spec.a[r]![n - 1 - c]! : spec.a[r]![c]!);
      const diffs = cellsOf(spec.b).filter((x) => x.s !== expected(x.r, x.c));
      if (spec.q === 'locate') {
        if (diffs.length !== 1) throw new SolverError(`expected exactly one difference, found ${diffs.length}`);
        return { answer: [gridCell(diffs[0]!.r, diffs[0]!.c)], signature: 'diff:locate' };
      }
      return { answer: [String(diffs.length)], signature: `diff:${spec.q}` };
    }
    case 'count': {
      const all = cellsOf(spec.grid).map((x) => x.s);
      const q = spec.q;
      switch (q.q) {
        case 'single':
        case 'conjunction':
          return { answer: [String(tally(all).get(q.target) ?? 0)], signature: `count:${q.q}` };
        case 'pair': {
          const t = tally(all);
          if (q.targets[0] === q.targets[1]) throw new SolverError('pair repeats a symbol');
          return { answer: [String((t.get(q.targets[0]) ?? 0) + (t.get(q.targets[1]) ?? 0))], signature: 'count:pair' };
        }
        case 'not':
          return { answer: [String(all.length - (tally(all).get(q.target) ?? 0))], signature: 'count:not' };
        case 'row-max': {
          const per = spec.grid.map((row) => tally(row).get(q.target) ?? 0);
          const best = per.reduce((m, x) => (x > m ? x : m), -1);
          const rows = per.flatMap((x, i) => (x === best ? [`row ${i + 1}`] : []));
          return { answer: rows, signature: 'count:row-max' };
        }
      }
      break;
    }
    case 'row': {
      const q = spec.q;
      if (q.q === 'sequence') {
        let n = 0;
        spec.row.forEach((s, i) => {
          if (s === q.second && spec.row[i - 1] === q.first) n++;
        });
        return { answer: [String(n)], signature: 'row:sequence' };
      }
      const at = spec.row.flatMap((s, i) => (s === q.bound ? [i] : []));
      if (at.length !== 2) throw new SolverError(`expected two boundary symbols, found ${at.length}`);
      let n = 0;
      for (let i = at[0]! + 1; i < at[1]!; i++) if (spec.row[i] === q.target) n++;
      return { answer: [String(n)], signature: 'row:between' };
    }
    case 'match': {
      let want = '';
      if (spec.mode === 'exact') want = spec.target;
      else for (let i = spec.target.length - 1; i >= 0; i--) want += spec.target[i];
      return { answer: [want], signature: `match:${spec.mode}` };
    }
    case 'scan': {
      const cells = cellsOf(spec.grid);
      if (spec.q === 'odd-one') {
        const t = tally(cells.map((x) => x.s));
        const lonely = [...t].filter(([, n]) => n === 1).map(([s]) => s);
        if (t.size !== 2 || lonely.length !== 1) throw new SolverError('grid must be one symbol plus exactly one odd symbol');
        const hit = cells.find((x) => x.s === lonely[0])!;
        return { answer: [gridCell(hit.r, hit.c)], signature: 'scan:odd-one' };
      }
      const nums = cells.map((x) => Number(x.s));
      if (nums.some((x) => !Number.isInteger(x) || x < 1)) throw new SolverError('grid must hold positive whole numbers');
      const t = tally(nums.map(String));
      if (spec.q === 'duplicate') {
        const twice = [...t].filter(([, n]) => n === 2).map(([s]) => s);
        const max = Math.max(...nums);
        if (twice.length !== 1 || t.size !== max || [...t].some(([, n]) => n > 2)) throw new SolverError('not a 1..N list with one duplicate');
        return { answer: twice, signature: 'scan:duplicate' };
      }
      const top = nums.length + 1;
      const missing: string[] = [];
      for (let k = 1; k <= top; k++) if (!t.has(String(k))) missing.push(String(k));
      if (missing.length !== 1 || t.size !== nums.length) throw new SolverError('not a 1..N list with one missing number');
      return { answer: missing, signature: 'scan:missing' };
    }
    case 'stroop': {
      const q = spec.q;
      const n = q.q === 'congruent' ? spec.items.filter((x) => x.word === x.ink).length : spec.items.filter((x) => x.ink === q.ink).length;
      return { answer: [String(n)], signature: `stroop:${q.q}` };
    }
    case 'flanker': {
      const q = spec.q;
      if (q.q === 'middle') {
        const row = [...spec.rows[0]!];
        if (spec.rows.length !== 1 || row.length % 2 === 0) throw new SolverError('middle needs one odd-length row');
        const mid = row[(row.length - 1) / 2]!;
        const name = ARROW_NAMES[mid];
        if (!name) throw new SolverError(`not an arrow: ${mid}`);
        return { answer: [name], signature: 'flanker:middle' };
      }
      const n = spec.rows.reduce((sum, row) => sum + [...row].filter((ch) => ch === q.arrow).length, 0);
      return { answer: [String(n)], signature: 'flanker:count' };
    }
    case 'compare': {
      if (spec.a.length !== spec.b.length) throw new SolverError('strings differ in length');
      let i = 0;
      while (i < spec.a.length && spec.a[i] === spec.b[i]) i++;
      if (i === spec.a.length) throw new SolverError('strings are identical');
      return { answer: [String(i + 1)], signature: 'compare:first-diff' };
    }
    case 'text': {
      const q = spec.q;
      if (q.q === 'letter') {
        let n = 0;
        for (const ch of spec.text) if (ch === q.letter) n++;
        return { answer: [String(n)], signature: 'text:letter' };
      }
      const n = spec.text.split(/\s+/).filter((w) => /^[aeiou]/.test(w)).length;
      return { answer: [String(n)], signature: 'text:vowel-start' };
    }
  }
  throw new SolverError('unknown attention spec');
}

function solve(data: unknown, options?: string[]): SolveResult {
  const { answer, signature } = attentionAnswer(data as AttentionSpec);
  const ambiguity = answer.length > 1 ? `several correct responses: ${answer.join(', ')}` : undefined;
  return { answers: options ? options.filter((o) => answer.includes(o)) : answer, signature, ...(ambiguity ? { ambiguity } : {}) };
}
const attentionSolver: Solver = { solve };

export const ATTENTION_SOLVERS: Record<string, Solver> = {
  'find-difference': attentionSolver,
  'symbol-count': attentionSolver,
  'symbol-row': attentionSolver,
  'string-match': attentionSolver,
  'visual-scan': attentionSolver,
  'colour-word': attentionSolver,
  arrows: attentionSolver,
  'compare-strings': attentionSolver,
  'text-scan': attentionSolver,
};

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
export const ATTENTION_CHECKS: Record<string, CheckFn> = {
  'attention-solve': cast((i: { spec: AttentionSpec; options?: string[] }) => {
    const a = solve(i.spec, i.options).answers;
    return a.length === 1 ? a[0] : a;
  }),
};
