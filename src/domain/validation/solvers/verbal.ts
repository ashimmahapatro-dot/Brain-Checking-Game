// Independent verbal checker. It builds its own indexes from the lexicon data
// and decides every relation, code and ordering from scratch.
import { LEXICON } from '@/domain/lexicon';
import { relationLabel, type AnalogyRelation, type VerbalSpec } from '@/domain/puzzles/formats/verbal';
import { SolverError, type CheckFn, type SolveResult, type Solver } from '../types';

const catByWord: Record<string, { name: string; parent: string | null }> = {};
for (const c of LEXICON.categories) {
  for (const w of c.words) {
    if (catByWord[w]) throw new SolverError(`lexicon: ${w} is in two categories`);
    catByWord[w] = { name: c.name, parent: c.parent };
  }
}
const synIndex: Record<string, { group: number; opposite: number }> = {};
LEXICON.concepts.forEach((c, i) => {
  for (const w of c.words) synIndex[w] = { group: 2 * i, opposite: 2 * i + 1 };
  for (const w of c.opposite) synIndex[w] = { group: 2 * i + 1, opposite: 2 * i };
});
const pairSet = new Set<string>();
for (const [r, pairs] of Object.entries(LEXICON.relations)) for (const [a, b] of pairs) pairSet.add(`${r}|${a}|${b}`);

/** Every relation that holds from a to b, by the lexicon. */
export function relationsBetween(a: string, b: string): AnalogyRelation[] {
  const out: AnalogyRelation[] = [];
  if (catByWord[a]?.name === b) out.push('category');
  const sa = synIndex[a];
  const sb = synIndex[b];
  if (sa && sb && a !== b) {
    if (sa.group === sb.group) out.push('synonym');
    if (sa.opposite === sb.group) out.push('antonym');
  }
  for (const r of Object.keys(LEXICON.relations)) if (pairSet.has(`${r}|${a}|${b}`)) out.push(r as AnalogyRelation);
  return out.sort();
}

function groupsOf(w: string): string[] {
  const c = catByWord[w];
  if (!c) throw new SolverError(`${w} has no category`);
  return c.parent ? [c.name, c.parent] : [c.name];
}

const ABC = 'abcdefghijklmnopqrstuvwxyz';
function encode(family: string, k: number, word: string): string {
  const letters = word.toLowerCase().split('');
  let out: string[];
  if (family === 'shift') out = letters.map((ch) => ABC[(ABC.indexOf(ch) + k + 26 * 3) % 26]!);
  else if (family === 'reverse') out = letters.slice().reverse();
  else if (family === 'reverse-shift') out = letters.slice().reverse().map((ch) => ABC[(ABC.indexOf(ch) + k + 26 * 3) % 26]!);
  else if (family === 'atbash') out = letters.map((ch) => ABC[25 - ABC.indexOf(ch)]!);
  else if (family === 'swap-pairs') out = letters.map((_, i) => (i % 2 === 0 ? (letters[i + 1] ?? letters[i]!) : letters[i - 1]!));
  else throw new SolverError(`unknown code family ${family}`);
  return out.join('').toUpperCase();
}
const FAMILIES = ['reverse', 'swap-pairs', 'atbash', 'shift', 'reverse-shift'];

export function solveVerbal(spec: VerbalSpec, options: string[] = []): SolveResult {
  switch (spec.kind) {
    case 'analogy': {
      const rels = relationsBetween(spec.a, spec.b);
      if (rels.length === 0) throw new SolverError(`no relation between ${spec.a} and ${spec.b}`);
      const byRel = rels.map((r) => options.filter((o) => relationsBetween(spec.c, o).includes(r)));
      const answers = [...new Set(byRel.flat())];
      const nonEmpty = byRel.filter((x) => x.length > 0);
      const ambiguity = nonEmpty.length > 1 && new Set(nonEmpty.map((x) => x.join())).size > 1 ? 'the first pair fits two relationships that pick different options' : undefined;
      return { answers, signature: `analogy:${rels.join('+')}`, ...(ambiguity ? { ambiguity } : {}) };
    }
    case 'odd-word': {
      if (new Set(spec.words).size !== spec.words.length) throw new SolverError('repeated word');
      const answers = spec.words.filter((cand) => {
        const rest = spec.words.filter((w) => w !== cand);
        const shared = groupsOf(rest[0]!).filter((g) => rest.every((w) => groupsOf(w).includes(g)));
        return shared.some((g) => !groupsOf(cand).includes(g));
      });
      let signature = 'odd-word:unknown';
      if (answers.length === 1) {
        const odd = catByWord[answers[0]!]!;
        const main = catByWord[spec.words.find((w) => w !== answers[0])!]!;
        signature = odd.parent !== null && odd.parent === main.parent ? 'odd-word:near' : 'odd-word:far';
      }
      return { answers: answers.filter((a) => options.includes(a)), signature };
    }
    case 'vocab': {
      const s = synIndex[spec.word];
      if (!s) throw new SolverError(`${spec.word} is not in a synonym group`);
      const want = spec.mode === 'synonym' ? s.group : s.opposite;
      return { answers: options.filter((o) => o !== spec.word && synIndex[o]?.group === want), signature: `vocab:${spec.mode}` };
    }
    case 'relation-id': {
      const holds = relationsBetween(spec.a, spec.b);
      const answers = options.filter((o) => holds.some((r) => relationLabel(r, spec.a, spec.b) === o));
      return { answers, signature: 'relation-id' };
    }
    case 'code': {
      const [plain, coded] = spec.example;
      const fits: { family: string; k: number }[] = [];
      for (const family of FAMILIES) {
        const ks = family === 'shift' || family === 'reverse-shift' ? [...Array(51).keys()].map((i) => i - 25).filter((k) => k !== 0) : [0];
        for (const k of ks) if (encode(family, k, plain) === coded) fits.push({ family, k });
      }
      if (fits.length === 0) throw new SolverError('no known code fits the example');
      const predictions = [...new Set(fits.map((f) => encode(f.family, f.k, spec.word)))];
      const answers = options.filter((o) => predictions.includes(o));
      return {
        answers,
        signature: `letter-code:${fits[0]!.family}`,
        ...(predictions.length > 1 ? { ambiguity: `the example fits codes that disagree: ${predictions.join(', ')}` } : {}),
      };
    }
    case 'anagram': {
      const key = (w: string) => w.toLowerCase().split('').sort().join('');
      const target = key(spec.scrambled);
      const cat = LEXICON.categories.find((c) => c.name === spec.category);
      if (!cat) throw new SolverError(`unknown category ${spec.category}`);
      const all = cat.words.filter((w) => key(w) === target);
      return {
        answers: options.filter((o) => all.includes(o)),
        signature: 'anagram',
        ...(all.length > 1 ? { ambiguity: `several ${spec.category} words use these letters: ${all.join(', ')}` } : {}),
      };
    }
    case 'alpha-order': {
      if (new Set(spec.words).size !== spec.words.length) throw new SolverError('repeated word');
      // compare letter by letter (independent of Array#sort on strings)
      const before = (x: string, y: string) => {
        for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x.charCodeAt(i) < y.charCodeAt(i);
        return x.length < y.length;
      };
      const rank = (w: string) => spec.words.filter((o) => before(o, w)).length;
      return { answers: options.filter((o) => spec.words.includes(o) && rank(o) === spec.position), signature: 'alpha-order' };
    }
  }
}

const verbalSolver: Solver = { solve: (data, options) => solveVerbal(data as VerbalSpec, options) };

export const VERBAL_SOLVERS: Record<string, Solver> = {
  analogy: verbalSolver,
  'odd-word': verbalSolver,
  vocab: verbalSolver,
  'relation-id': verbalSolver,
  'letter-code': verbalSolver,
  anagram: verbalSolver,
  'alpha-order': verbalSolver,
};

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
export const VERBAL_CHECKS: Record<string, CheckFn> = {
  'verbal-relations': cast((i: { a: string; b: string }) => relationsBetween(i.a, i.b)),
  'verbal-solve': cast((i: { spec: VerbalSpec; options: string[] }) => {
    const a = solveVerbal(i.spec, i.options).answers;
    return a.length === 1 ? a[0] : a;
  }),
};
