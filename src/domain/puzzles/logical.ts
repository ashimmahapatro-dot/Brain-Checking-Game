// Logical reasoning generators. Each builds a hidden solution, adds true clues
// until the question has a unique answer (using its own enumeration code), then
// removes clues that are not needed. An independent solver re-checks later.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import {
  joinNames,
  renderAssignment,
  renderCat,
  renderCircleClue,
  renderClaim,
  renderFormula,
  renderOrderConstraint,
  sentence,
  ORDER_THEMES,
  type AssignClue,
  type AssignSpec,
  type Atom,
  type CatStatement,
  type CircleClue,
  type CircleSpec,
  type Formula,
  type KClaim,
  type KnightsSpec,
  type OrderConstraint,
  type OrderSpec,
  type PropSpec,
  type Quantifier,
  type SyllogismSpec,
} from './formats/logic';
import type { Rng } from './rng';

const CAT = 'logical' as const;

export const NAMES = [
  'Asha', 'Ben', 'Chen', 'Dara', 'Eli', 'Farah', 'Gita', 'Hugo', 'Ines', 'Jai', 'Kofi', 'Lena',
  'Mira', 'Nico', 'Omar', 'Priya', 'Quinn', 'Ravi', 'Sana', 'Tomas', 'Uma', 'Vik', 'Wen', 'Yara',
];
const NONSENSE = ['blickets', 'daxes', 'wugs', 'feps', 'tovs', 'zibs', 'lorps', 'mibs', 'quels', 'snarps', 'vosks', 'glims', 'drets', 'pobs'];

function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  const out: number[][] = [];
  for (const p of permutations(n - 1)) {
    for (let i = 0; i <= p.length; i++) out.push([...p.slice(0, i), n - 1, ...p.slice(i)]);
  }
  return out;
}

/** Repeatedly drops clues that are not needed for `ok(clues)`, in random order. */
function prune<C>(rng: Rng, clues: C[], ok: (cs: C[]) => boolean): C[] {
  let cur = [...clues];
  for (const c of rng.shuffle(clues)) {
    const without = cur.filter((x) => x !== c);
    if (ok(without)) cur = without;
  }
  return cur;
}

const ord = (n: number) => ['1st', '2nd', '3rd', '4th', '5th', '6th'][n]!;

// =============== Linear ordering ===============
// arrangement: arr[pos] = entity
function orderHolds(c: OrderConstraint, arr: number[]): boolean {
  const p = (e: number) => arr.indexOf(e);
  switch (c.t) {
    case 'before':
      return p(c.a) < p(c.b);
    case 'immediately':
      return p(c.a) + 1 === p(c.b);
    case 'adjacent':
      return Math.abs(p(c.a) - p(c.b)) === 1;
    case 'not-adjacent':
      return Math.abs(p(c.a) - p(c.b)) !== 1;
    case 'at':
      return p(c.a) === c.pos;
    case 'not-at':
      return p(c.a) !== c.pos;
  }
}

const sameConstraint = (x: OrderConstraint, y: OrderConstraint) => JSON.stringify(x) === JSON.stringify(y);

function randomOrderConstraint(rng: Rng, hidden: number[], types: OrderConstraint['t'][]): OrderConstraint {
  const n = hidden.length;
  for (;;) {
    const t = rng.pick(types);
    const a = rng.int(0, n - 1);
    const b = rng.int(0, n - 1);
    let c: OrderConstraint;
    if (t === 'at' || t === 'not-at') c = { t, a, pos: rng.int(0, n - 1) };
    else {
      if (a === b) continue;
      c = { t, a, b };
    }
    if (orderHolds(c, hidden)) return c;
  }
}

const ORDER_TYPES: Record<Level, OrderConstraint['t'][]> = {
  1: ['before', 'at'],
  2: ['before', 'immediately', 'at'],
  3: ['before', 'immediately', 'adjacent', 'not-at'],
  4: ['before', 'adjacent', 'not-adjacent', 'not-at', 'immediately'],
  5: ['before', 'not-adjacent', 'not-at', 'adjacent'],
};
const ORDER_SIZE: Record<Level, number> = { 1: 3, 2: 4, 3: 5, 4: 5, 5: 6 };

function orderTemplate(query: 'who-at' | 'must-be-true', levels: Level[]): Template {
  return {
    id: `order-${query}`,
    category: CAT,
    subtype: 'ordering',
    levels,
    generate(rng, level) {
      const n = ORDER_SIZE[level];
      const theme = rng.pick(Object.keys(ORDER_THEMES));
      const names = rng.sample(NAMES, n);
      const hidden = rng.shuffle([...Array(n).keys()]);
      const all = permutations(n);
      const fits = (cs: OrderConstraint[]) => all.filter((arr) => cs.every((c) => orderHolds(c, arr)));
      const types = ORDER_TYPES[level];
      const clues: OrderConstraint[] = [];
      const add = () => {
        const c = randomOrderConstraint(rng, hidden, types);
        if (!clues.some((x) => sameConstraint(x, c))) clues.push(c);
      };

      if (query === 'who-at') {
        const pos = rng.int(0, n - 1);
        const unique = (cs: OrderConstraint[]) => new Set(fits(cs).map((arr) => arr[pos])).size === 1;
        let guard = 0;
        while (!unique(clues) && guard++ < 40) add();
        if (!unique(clues)) retry('ordering not determined');
        let final = prune(rng, clues, unique);
        // Forbid a clue that states the answer outright.
        if (final.some((c) => c.t === 'at' && c.pos === pos)) retry('answer given directly');
        if (final.length < 2) retry('too few clues');
        final = rng.shuffle(final);
        const sols = fits(final);
        const answer = names[sols[0]![pos]!]!;
        const th = ORDER_THEMES[theme]!;
        const spec: OrderSpec = { kind: 'order', theme, entities: names, constraints: final, query: { type: 'who-at', pos } };
        const posText = th.pos(pos, n);
        return {
          category: CAT,
          subtype: 'ordering',
          template: this.id,
          difficulty: level,
          question: [
            th.intro(joinNames(names)),
            ...final.map((c) => renderOrderConstraint(c, names, theme)),
            `Who ${theme === 'race' ? 'finished' : 'is'} ${posText}?`,
          ].join(' '),
          options: rng.shuffle([...names]),
          correctAnswer: answer,
          explanation: [
            step(
              `Exactly ${sols.length} arrangement${sols.length > 1 ? 's satisfy' : ' satisfies'} every clue: ${sols
                .slice(0, 3)
                .map((arr) => arr.map((e) => names[e]).join(' → '))
                .join('; ')}${sols.length > 3 ? '; …' : ''}.`,
              { kind: 'order-count', input: { n, constraints: final }, expected: sols.length },
            ),
            step(`In ${sols.length > 1 ? 'every one of them' : 'it'}, ${answer} is ${posText}.`, {
              kind: 'order-who-at',
              input: { entities: names, constraints: final, pos },
              expected: answer,
            }),
          ],
          solvingMethod: 'Place the fixed clues first, then test the remaining positions one by one.',
          estimatedDifficulty: level,
          timeLimit: TIME_BY_LEVEL[level] + 30,
          data: spec,
        } satisfies PuzzleDraft;
      }

      // must-be-true
      let guard = 0;
      while ((clues.length < 3 || fits(clues).length > 4) && guard++ < 40) add();
      const final = rng.shuffle(prune(rng, clues, (cs) => fits(cs).length <= fits(clues).length));
      const sols = fits(final);
      const pool: OrderConstraint[] = [];
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          if (a !== b) pool.push({ t: 'before', a, b }, { t: 'adjacent', a, b });
        }
        for (let pos = 0; pos < n; pos++) pool.push({ t: 'at', a, pos });
      }
      const isClue = (c: OrderConstraint) => final.some((x) => sameConstraint(x, c));
      const entailed = pool.filter((c) => !isClue(c) && sols.every((arr) => orderHolds(c, arr)));
      const notEntailed = pool.filter((c) => !sols.every((arr) => orderHolds(c, arr)));
      // Avoid the symmetric duplicate of an adjacency statement.
      const dedupe = (cs: OrderConstraint[]) =>
        cs.filter((c) => !(c.t === 'adjacent' && c.a > c.b));
      const correctPool = dedupe(entailed);
      if (correctPool.length === 0) retry('nothing non-trivial must be true');
      const correct = rng.pick(correctPool);
      const wrong = rng.sample(dedupe(notEntailed), 3);
      if (wrong.length < 3) retry('too few distractors');
      const optionMap: Record<string, OrderConstraint> = {};
      for (const c of [correct, ...wrong]) optionMap[renderOrderConstraint(c, names, theme).replace(/\.$/, '')] = c;
      const options = Object.keys(optionMap);
      if (options.length !== 4) retry('duplicate option text');
      const answer = renderOrderConstraint(correct, names, theme).replace(/\.$/, '');
      const th = ORDER_THEMES[theme]!;
      const spec: OrderSpec = { kind: 'order', theme, entities: names, constraints: final, query: { type: 'must-be-true', options: optionMap } };
      return {
        category: CAT,
        subtype: 'ordering',
        template: this.id,
        difficulty: level,
        question: [th.intro(joinNames(names)), ...final.map((c) => renderOrderConstraint(c, names, theme)), 'Which statement must be true?'].join(' '),
        options: rng.shuffle(options),
        correctAnswer: answer,
        explanation: [
          step(`${sols.length} arrangement${sols.length > 1 ? 's fit' : ' fits'} all the clues.`, {
            kind: 'order-count',
            input: { n, constraints: final },
            expected: sols.length,
          }),
          ...wrong.map((w) =>
            step(`"${renderOrderConstraint(w, names, theme).replace(/\.$/, '')}" fails in at least one of them, so it need not be true.`, {
              kind: 'order-entails',
              input: { n, constraints: final, statement: w },
              expected: false,
            }),
          ),
          step(`"${answer}" holds in every arrangement, so it must be true.`, {
            kind: 'order-must-be-true',
            input: { n, constraints: final, options: optionMap },
            expected: answer,
          }),
        ],
        solvingMethod: 'List every arrangement the clues allow, then test each statement against all of them.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level] + 45,
        data: spec,
      };
    },
  };
}

// =============== Syllogisms ===============
function vennFollows(k: number, premises: CatStatement[], concl: CatStatement): boolean {
  const regions = (1 << k) - 1; // region r in 1..2^k-1, bit i = inside term i
  for (let model = 1; model < 1 << regions; model++) {
    const inhabited = (r: number) => (model >> (r - 1)) & 1;
    let ok = true;
    for (let t = 0; t < k && ok; t++) {
      let any = false;
      for (let r = 1; r <= regions; r++) if (inhabited(r) && (r >> t) & 1) any = true;
      ok = any; // existential import: every term has members
    }
    if (!ok) continue;
    const holds = (s: CatStatement) => {
      let both = false;
      let sNotP = false;
      for (let r = 1; r <= regions; r++) {
        if (!inhabited(r) || !((r >> s.s) & 1)) continue;
        if ((r >> s.p) & 1) both = true;
        else sNotP = true;
      }
      return s.q === 'all' ? !sNotP : s.q === 'some' ? both : s.q === 'no' ? !both : sNotP;
    };
    if (premises.every(holds) && !holds(concl)) return false;
  }
  return true;
}

const SYL_FORMS: Record<Level, Quantifier[][]> = {
  1: [['all', 'all']],
  2: [['all', 'no'], ['no', 'all'], ['all', 'all']],
  3: [['some', 'all'], ['all', 'some'], ['some', 'no']],
  4: [['all', 'some-not'], ['some-not', 'all'], ['no', 'some'], ['some', 'no']],
  5: [['all', 'all', 'no'], ['some', 'all', 'all'], ['all', 'no', 'all'], ['some', 'all', 'no']],
};

const syllogismTemplate: Template = {
  id: 'syllogism',
  category: CAT,
  subtype: 'syllogism',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const forms = rng.pick(SYL_FORMS[level]);
    const k = forms.length + 1; // chain of terms 0..k-1
    const terms = rng.sample(NONSENSE, k);
    // premise i links term i and term i+1, in a random direction (figure)
    const premises: CatStatement[] = forms.map((q, i) => (rng.bool() || q === 'some-not' ? { q, s: i, p: i + 1 } : { q, s: i + 1, p: i }));
    const ends = [0, k - 1];
    const pool: CatStatement[] = [];
    for (const q of ['all', 'some', 'no', 'some-not'] as Quantifier[]) {
      pool.push({ q, s: ends[0]!, p: ends[1]! }, { q, s: ends[1]!, p: ends[0]! });
    }
    const follows = pool.filter((c) => vennFollows(k, premises, c));
    const nots = pool.filter((c) => !vennFollows(k, premises, c));
    if (follows.length === 0) retry('no conclusion follows');
    if (nots.length < 3) retry('too few distractors');
    const correct = rng.pick(follows);
    const wrong = rng.sample(nots, 3);
    const optionMap: Record<string, CatStatement> = {};
    for (const c of [correct, ...wrong]) optionMap[renderCat(c, terms)] = c;
    const answer = renderCat(correct, terms);
    const spec: SyllogismSpec = { kind: 'syllogism', terms, premises, options: optionMap };
    return {
      category: CAT,
      subtype: 'syllogism',
      template: `syllogism-${forms.join('-')}`,
      difficulty: level,
      question: `Assume the statements are true and that every group named has at least one member. ${premises
        .map((p) => renderCat(p, terms))
        .join(' ')} Which conclusion must follow?`,
      options: rng.shuffle(Object.keys(optionMap)),
      correctAnswer: answer,
      explanation: [
        ...wrong.map((w) =>
          step(`"${renderCat(w, terms)}" does not have to be true: some situation fits every statement but not this one.`, {
            kind: 'syllogism-follows',
            input: { k, premises, conclusion: w },
            expected: false,
          }),
        ),
        step(`"${answer}" is true in every situation that fits the statements.`, {
          kind: 'syllogism-only-valid',
          input: { k, premises, options: optionMap },
          expected: answer,
        }),
      ],
      solvingMethod: 'Draw the groups as overlapping circles and look for a situation where the conclusion fails.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level] + 15,
      data: spec,
    };
  },
};

// =============== Propositional logic ===============
const ATOMS: Atom[] = [
  { pos: 'the alarm rings', neg: 'the alarm does not ring' },
  { pos: 'the door is locked', neg: 'the door is not locked' },
  { pos: 'the lights are on', neg: 'the lights are not on' },
  { pos: 'the train is late', neg: 'the train is not late' },
  { pos: 'the shop is open', neg: 'the shop is not open' },
  { pos: 'the fan is running', neg: 'the fan is not running' },
  { pos: 'the gate is closed', neg: 'the gate is not closed' },
  { pos: 'the kettle is hot', neg: 'the kettle is not hot' },
];

const A = (i: number): Formula => ({ t: 'atom', i });
const N = (f: Formula): Formula => ({ t: 'not', f });
const IMP = (a: Formula, b: Formula): Formula => ({ t: 'imp', a, b });
const OR = (a: Formula, b: Formula): Formula => ({ t: 'or', a, b });
const AND = (a: Formula, b: Formula): Formula => ({ t: 'and', a, b });
const IFF = (a: Formula, b: Formula): Formula => ({ t: 'iff', a, b });

function evalF(f: Formula, v: boolean[]): boolean {
  switch (f.t) {
    case 'atom':
      return v[f.i]!;
    case 'not':
      return !evalF(f.f, v);
    case 'and':
      return evalF(f.a, v) && evalF(f.b, v);
    case 'or':
      return evalF(f.a, v) || evalF(f.b, v);
    case 'imp':
      return !evalF(f.a, v) || evalF(f.b, v);
    case 'iff':
      return evalF(f.a, v) === evalF(f.b, v);
  }
}

function entails(nAtoms: number, premises: Formula[], c: Formula): boolean {
  for (let m = 0; m < 1 << nAtoms; m++) {
    const v = [...Array(nAtoms).keys()].map((i) => ((m >> i) & 1) === 1);
    if (premises.every((p) => evalF(p, v)) && !evalF(c, v)) return false;
  }
  return true;
}

interface PropForm {
  id: string;
  atoms: number;
  premises: Formula[];
  conclusion: Formula;
  method: string;
}

const PROP_FORMS: Record<Level, PropForm[]> = {
  1: [{ id: 'modus-ponens', atoms: 2, premises: [IMP(A(0), A(1)), A(0)], conclusion: A(1), method: 'If the condition holds, the result holds.' }],
  2: [
    { id: 'modus-tollens', atoms: 2, premises: [IMP(A(0), A(1)), N(A(1))], conclusion: N(A(0)), method: 'If the result is false, the condition must be false.' },
    { id: 'disjunctive', atoms: 2, premises: [OR(A(0), A(1)), N(A(0))], conclusion: A(1), method: 'If one of two options is ruled out, the other must hold.' },
  ],
  3: [
    { id: 'chain-ponens', atoms: 3, premises: [IMP(A(0), A(1)), IMP(A(1), A(2)), A(0)], conclusion: A(2), method: 'Follow the chain of "if … then" links.' },
    { id: 'hypothetical', atoms: 3, premises: [IMP(A(0), A(1)), IMP(A(1), A(2))], conclusion: IMP(A(0), A(2)), method: 'Two linked conditionals give a direct one.' },
    { id: 'not-both', atoms: 2, premises: [N(AND(A(0), A(1))), A(0)], conclusion: N(A(1)), method: 'If two things cannot both hold and one does, the other does not.' },
  ],
  4: [
    { id: 'dilemma', atoms: 3, premises: [OR(A(0), A(1)), IMP(A(0), A(2)), IMP(A(1), A(2))], conclusion: A(2), method: 'Both possible cases lead to the same result.' },
    { id: 'chain-tollens', atoms: 3, premises: [IMP(A(0), A(1)), IMP(A(1), A(2)), N(A(2))], conclusion: N(A(0)), method: 'Work backwards along the chain from the false result.' },
    { id: 'tollens-disjunctive', atoms: 3, premises: [OR(A(0), A(1)), IMP(A(1), A(2)), N(A(2))], conclusion: A(0), method: 'Rule out one option by its false consequence.' },
  ],
  5: [
    { id: 'iff-chain', atoms: 3, premises: [IFF(A(0), A(1)), OR(N(A(1)), A(2)), A(0)], conclusion: A(2), method: '"If and only if" works in both directions; then eliminate.' },
    { id: 'destructive-dilemma', atoms: 4, premises: [IMP(A(0), A(2)), IMP(A(1), A(3)), OR(N(A(2)), N(A(3))), A(1)], conclusion: N(A(0)), method: 'Find which consequence must fail, then work backwards.' },
    { id: 'imp-or', atoms: 3, premises: [IMP(A(0), OR(A(1), A(2))), N(A(1)), A(0)], conclusion: A(2), method: 'Apply the conditional, then rule out one option.' },
  ],
};

function propPool(n: number): Formula[] {
  const lits: Formula[] = [];
  for (let i = 0; i < n; i++) lits.push(A(i), N(A(i)));
  const out = [...lits];
  for (const x of lits) {
    for (const y of lits) {
      if (JSON.stringify(x) === JSON.stringify(y)) continue;
      out.push(IMP(x, y));
      if (JSON.stringify(x) < JSON.stringify(y)) out.push(AND(x, y), OR(x, y));
    }
  }
  return out;
}

const propTemplate: Template = {
  id: 'propositional',
  category: CAT,
  subtype: 'propositional',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const form = rng.pick(PROP_FORMS[level]);
    const atoms = rng.sample(ATOMS, form.atoms);
    if (!entails(form.atoms, form.premises, form.conclusion)) throw new Error(`form ${form.id} is not valid`);
    const pool = propPool(form.atoms).filter((f) => !entails(form.atoms, form.premises, f));
    const wrong = rng.sample(pool, 3);
    const text = (f: Formula) => sentence(renderFormula(f, atoms));
    const optionMap: Record<string, Formula> = {};
    for (const f of [form.conclusion, ...wrong]) optionMap[text(f)] = f;
    if (Object.keys(optionMap).length !== 4) retry('duplicate option text');
    const answer = text(form.conclusion);
    const spec: PropSpec = { kind: 'prop', atoms, premises: form.premises, options: optionMap };
    return {
      category: CAT,
      subtype: 'propositional',
      template: `prop-${form.id}`,
      difficulty: level,
      question: `Suppose all of these are true. ${form.premises.map(text).join(' ')} Which statement must also be true?`,
      options: rng.shuffle(Object.keys(optionMap)),
      correctAnswer: answer,
      explanation: [
        ...wrong.map((w) =>
          step(`"${text(w)}" can be false while every given statement is true, so it does not follow.`, {
            kind: 'prop-entails',
            input: { atoms: form.atoms, premises: form.premises, formula: w },
            expected: false,
          }),
        ),
        step(`"${answer}" is true whenever all the given statements are true. ${form.method}`, {
          kind: 'prop-only-entailed',
          input: { atoms: form.atoms, premises: form.premises, options: optionMap },
          expected: answer,
        }),
      ],
      solvingMethod: form.method,
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level] + 15,
      data: spec,
    };
  },
};

// =============== Knights and knaves ===============
function claimTrue(c: KClaim, a: boolean[]): boolean {
  switch (c.t) {
    case 'knight':
      return a[c.p]!;
    case 'knave':
      return !a[c.p]!;
    case 'not':
      return !claimTrue(c.f, a);
    case 'and':
      return claimTrue(c.a, a) && claimTrue(c.b, a);
    case 'or':
      return claimTrue(c.a, a) || claimTrue(c.b, a);
    case 'same':
      return a[c.a] === a[c.b];
    case 'count':
      return a.filter(Boolean).length === c.n;
  }
}

function randomClaim(rng: Rng, n: number, speaker: number, level: Level): KClaim {
  const other = () => {
    const o = rng.int(0, n - 2);
    return o >= speaker ? o + 1 : o;
  };
  const simple = (): KClaim => {
    const r = rng.int(0, 3);
    if (r === 0) return { t: 'knave', p: other() };
    if (r === 1) return { t: 'knight', p: other() };
    if (r === 2) {
      const o = other();
      return rng.bool() ? { t: 'same', a: speaker, b: o } : { t: 'same', a: o, b: speaker };
    }
    return { t: 'count', n: rng.int(0, n) };
  };
  if (level >= 4 && rng.bool(0.5)) {
    const x = simple();
    const y = simple();
    if (JSON.stringify(x) === JSON.stringify(y)) return x;
    return rng.bool() ? { t: 'and', a: x, b: y } : { t: 'or', a: x, b: y };
  }
  if (level >= 3 && rng.bool(0.3)) return { t: 'knave', p: speaker === 0 ? 1 : 0 };
  return simple();
}

const knightsTemplate: Template = {
  id: 'knights-knaves',
  category: CAT,
  subtype: 'knights-knaves',
  levels: [2, 3, 4, 5],
  generate(rng, level) {
    const n = level <= 3 ? 2 : 3;
    const people = rng.sample(NAMES, n);
    const statements = [...Array(n).keys()].map((speaker) => ({ speaker, claim: randomClaim(rng, n, speaker, level) }));
    const all = [...Array(1 << n).keys()].map((m) => [...Array(n).keys()].map((i) => ((m >> i) & 1) === 1));
    const consistent = all.filter((a) => statements.every((s) => claimTrue(s.claim, a) === a[s.speaker]));
    if (consistent.length !== 1) retry(`${consistent.length} consistent assignments`);
    const sol = consistent[0]!;
    const wrong = rng.sample(
      all.filter((a) => JSON.stringify(a) !== JSON.stringify(sol)),
      3,
    );
    const optionMap: Record<string, boolean[]> = {};
    for (const a of [sol, ...wrong]) optionMap[renderAssignment(a, people)] = a;
    const answer = renderAssignment(sol, people);
    const spec: KnightsSpec = { kind: 'kk', people, statements, options: optionMap };
    const said = statements.map((s) => `${people[s.speaker]} says: "${sentence(renderClaim(s.claim, people, s.speaker)).slice(0, -1)}."`);
    return {
      category: CAT,
      subtype: 'knights-knaves',
      template: `kk-${n}`,
      difficulty: level,
      question: `On an island, knights always tell the truth and knaves always lie. Everyone is one or the other. ${said.join(' ')} Who is what?`,
      options: rng.shuffle(Object.keys(optionMap)),
      correctAnswer: answer,
      explanation: [
        ...wrong.map((w) => {
          const broken = statements.find((s) => claimTrue(s.claim, w) !== w[s.speaker])!;
          return step(
            `If ${renderAssignment(w, people)}, then ${people[broken.speaker]}'s statement would be ${claimTrue(broken.claim, w) ? 'true' : 'false'}, which a ${w[broken.speaker] ? 'knight' : 'knave'} cannot say.`,
            { kind: 'kk-consistent', input: { n, statements, assignment: w }, expected: false },
          );
        }),
        step(`With ${answer}, every statement matches its speaker, and no other assignment does.`, {
          kind: 'kk-unique',
          input: { n, statements, options: optionMap },
          expected: answer,
        }),
      ],
      solvingMethod: 'Assume one person is a knight, follow the consequences, and look for a contradiction.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level] + 30,
      data: spec,
    };
  },
};

// =============== Assignment grid ===============
const ASSIGN_CATS = [
  { name: 'pet', values: ['cat', 'dog', 'rabbit', 'parrot'] },
  { name: 'instrument', values: ['violin', 'drum', 'flute', 'guitar'] },
  { name: 'fruit', values: ['apple', 'banana', 'cherry', 'plum'] },
  { name: 'colour', values: ['red', 'blue', 'green', 'yellow'] },
];
const ASSIGN_SHAPE: Record<Level, { people: number; cats: number; links: boolean }> = {
  1: { people: 3, cats: 1, links: false },
  2: { people: 3, cats: 2, links: true },
  3: { people: 4, cats: 2, links: false },
  4: { people: 4, cats: 2, links: true },
  5: { people: 4, cats: 3, links: true },
};

function renderAssignClue(c: AssignClue, spec: Pick<AssignSpec, 'people' | 'categories'>): string {
  const v = (cat: number, val: number) => {
    const name = spec.categories[cat]!.name;
    const value = spec.categories[cat]!.values[val]!;
    return name === 'colour' ? `the ${value} hat` : `the ${value}`;
  };
  switch (c.t) {
    case 'is':
      return `${spec.people[c.p]} has ${v(c.c, c.v)}.`;
    case 'not':
      return `${spec.people[c.p]} does not have ${v(c.c, c.v)}.`;
    case 'link':
      return `Whoever has ${v(c.c1, c.v1)} also has ${v(c.c2, c.v2)}.`;
    case 'unlink':
      return `Whoever has ${v(c.c1, c.v1)} does not have ${v(c.c2, c.v2)}.`;
  }
}

const assignTemplate: Template = {
  id: 'assignment',
  category: CAT,
  subtype: 'assignment',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const shape = ASSIGN_SHAPE[level];
    const n = shape.people;
    const people = rng.sample(NAMES, n);
    const categories = rng.sample(ASSIGN_CATS, shape.cats).map((c) => ({ name: c.name, values: rng.sample(c.values, n) }));
    // hidden[c][person] = value index
    const hidden = categories.map(() => rng.shuffle([...Array(n).keys()]));
    const perms = permutations(n);
    const holds = (c: AssignClue, sol: number[][]) => {
      switch (c.t) {
        case 'is':
          return sol[c.c]![c.p] === c.v;
        case 'not':
          return sol[c.c]![c.p] !== c.v;
        case 'link':
        case 'unlink': {
          const who = sol[c.c1]!.indexOf(c.v1);
          return (sol[c.c2]![who] === c.v2) === (c.t === 'link');
        }
      }
    };
    const allSolutions = (cs: AssignClue[]) => {
      let sols: number[][][] = [[]];
      for (let ci = 0; ci < categories.length; ci++) {
        const next: number[][][] = [];
        for (const s of sols) for (const p of perms) next.push([...s, p]);
        sols = next;
      }
      return sols.filter((s) => cs.every((c) => holds(c, s)));
    };
    const randomClue = (): AssignClue => {
      for (;;) {
        const kind = shape.links && categories.length > 1 ? rng.pick(['is', 'not', 'not', 'link', 'unlink'] as const) : rng.pick(['is', 'not', 'not'] as const);
        let c: AssignClue;
        if (kind === 'is' || kind === 'not') c = { t: kind, p: rng.int(0, n - 1), c: rng.int(0, categories.length - 1), v: rng.int(0, n - 1) };
        else {
          const c1 = rng.int(0, categories.length - 1);
          let c2 = rng.int(0, categories.length - 2);
          if (c2 >= c1) c2++;
          c = { t: kind, c1, v1: rng.int(0, n - 1), c2, v2: rng.int(0, n - 1) };
        }
        if (holds(c, hidden)) return c;
      }
    };
    const unique = (cs: AssignClue[]) => allSolutions(cs).length === 1;
    const clues: AssignClue[] = [];
    let guard = 0;
    while (!unique(clues) && guard++ < 60) {
      const c = randomClue();
      if (!clues.some((x) => JSON.stringify(x) === JSON.stringify(c))) clues.push(c);
    }
    if (!unique(clues)) retry('assignment not determined');
    const final = rng.shuffle(prune(rng, clues, unique));
    const qc = rng.int(0, categories.length - 1);
    const spec0 = { people, categories };
    let query: AssignSpec['query'];
    let answer: string;
    let options: string[];
    let questionText: string;
    if (rng.bool()) {
      const p = rng.int(0, n - 1);
      if (final.some((c) => c.t === 'is' && c.p === p && c.c === qc)) retry('answer stated');
      query = { type: 'value-of', p, c: qc };
      answer = categories[qc]!.values[hidden[qc]![p]!]!;
      options = rng.shuffle([...categories[qc]!.values]);
      questionText = `Which ${categories[qc]!.name} does ${people[p]} have?`;
    } else {
      const v = rng.int(0, n - 1);
      if (final.some((c) => c.t === 'is' && c.v === v && c.c === qc)) retry('answer stated');
      query = { type: 'who-has', c: qc, v };
      answer = people[hidden[qc]!.indexOf(v)]!;
      options = rng.shuffle([...people]);
      const val = categories[qc]!.values[v]!;
      questionText = `Who has the ${val}${categories[qc]!.name === 'colour' ? ' hat' : ''}?`;
    }
    const spec: AssignSpec = { kind: 'assign', people, categories, clues: final, query };
    const catText = categories
      .map((c) => `${c.name === 'colour' ? 'hat colour' : c.name} (${c.values.join(', ')})`)
      .join(' and a different ');
    return {
      category: CAT,
      subtype: 'assignment',
      template: `assign-${n}x${categories.length}`,
      difficulty: level,
      question: `${joinNames(people)} each have a different ${catText}. ${final.map((c) => renderAssignClue(c, spec0)).join(' ')} ${questionText}`,
      options,
      correctAnswer: answer,
      explanation: [
        step(`Only one complete assignment satisfies every clue.`, { kind: 'assign-count', input: { n, cats: categories.length, clues: final }, expected: 1 }),
        step(`In it, the answer is ${answer}.`, { kind: 'assign-answer', input: spec, expected: answer }),
      ],
      solvingMethod: 'Use a grid: cross out what each clue rules out, and fill a cell when only one choice is left.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level] + 60,
      data: spec,
    };
  },
};

// =============== Circular seating ===============
const circleTemplate: Template = {
  id: 'circle',
  category: CAT,
  subtype: 'circular-seating',
  levels: [2, 3, 4, 5],
  generate(rng, level) {
    const n = level <= 3 ? 4 : level === 4 ? 5 : 6;
    const people = rng.sample(NAMES, n);
    // seats[s] = person; person 0 fixed at seat 0 (rotations are equivalent)
    const arrangements = permutations(n - 1).map((p) => [0, ...p.map((x) => x + 1)]);
    const hidden = rng.pick(arrangements);
    const seatOf = (arr: number[], p: number) => arr.indexOf(p);
    const holds = (c: CircleClue, arr: number[]) => {
      const sa = seatOf(arr, c.a);
      const sb = seatOf(arr, c.b);
      const d = (sa - sb + n) % n;
      switch (c.t) {
        case 'opposite':
          return n % 2 === 0 && d === n / 2;
        case 'left':
          return d === 1; // a is at seat(b)+1
        case 'next':
          return d === 1 || d === n - 1;
        case 'not-next':
          return !(d === 1 || d === n - 1);
      }
    };
    const types: CircleClue['t'][] = n % 2 === 0 ? ['opposite', 'left', 'next', 'not-next'] : ['left', 'next', 'not-next'];
    const queryType: CircleSpec['query']['type'] = n % 2 === 0 && rng.bool() ? 'opposite-of' : 'left-of';
    const qp = rng.int(0, n - 1);
    const answerIn = (arr: number[]) => {
      const s = seatOf(arr, qp);
      return queryType === 'opposite-of' ? arr[(s + n / 2) % n]! : arr[(s + 1) % n]!;
    };
    const unique = (cs: CircleClue[]) => new Set(arrangements.filter((a) => cs.every((c) => holds(c, a))).map(answerIn)).size === 1;
    const clues: CircleClue[] = [];
    let guard = 0;
    while (!unique(clues) && guard++ < 40) {
      const a = rng.int(0, n - 1);
      let b = rng.int(0, n - 2);
      if (b >= a) b++;
      const c: CircleClue = { t: rng.pick(types), a, b };
      if (holds(c, hidden) && !clues.some((x) => JSON.stringify(x) === JSON.stringify(c))) clues.push(c);
    }
    if (!unique(clues)) retry('seating not determined');
    const final = rng.shuffle(prune(rng, clues, unique));
    const target = answerIn(hidden);
    if (final.some((c) => (c.t === 'opposite' && queryType === 'opposite-of' && [c.a, c.b].includes(qp) && [c.a, c.b].includes(target)) || (c.t === 'left' && queryType === 'left-of' && c.a === target && c.b === qp))) {
      retry('answer stated');
    }
    if (final.length < 2) retry('too few clues');
    const answer = people[target]!;
    const spec: CircleSpec = { kind: 'circle', people, clues: final, query: queryType === 'opposite-of' ? { type: 'opposite-of', p: qp } : { type: 'left-of', p: qp } };
    const qText = queryType === 'opposite-of' ? `Who sits directly opposite ${people[qp]}?` : `Who sits immediately to ${people[qp]}'s left?`;
    const options = makeOptions(
      rng,
      answer,
      people.filter((_, i) => i !== qp),
      Math.min(4, n - 1),
    );
    return {
      category: CAT,
      subtype: 'circular-seating',
      template: `circle-${n}-${queryType}`,
      difficulty: level,
      question: `${joinNames(people)} sit evenly spaced around a round table, all facing the centre. ${final.map((c) => renderCircleClue(c, people)).join(' ')} ${qText}`,
      options,
      correctAnswer: answer,
      explanation: [
        step(`Fix ${people[0]}'s seat (turning the whole table changes nothing) and try the others around it. Every seating that fits the clues puts the same person in the asked-for seat.`, {
          kind: 'circle-answer',
          input: spec,
          expected: answer,
        }),
      ],
      solvingMethod: "Sketch the table, fix one person, and remember: facing the centre, your left is the next seat clockwise.",
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level] + 45,
      data: spec,
    };
  },
};

export const LOGICAL_TEMPLATES: Template[] = [
  orderTemplate('who-at', [1, 2, 3, 4, 5]),
  orderTemplate('must-be-true', [3, 4, 5]),
  syllogismTemplate,
  propTemplate,
  knightsTemplate,
  assignTemplate,
  circleTemplate,
];

export { ord };
