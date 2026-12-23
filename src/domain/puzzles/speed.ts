// Speed rounds: short, timed items where accuracy under time pressure is the skill.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, type PuzzleDraft, type Template } from './draft';
import { EQUAL_TEXT, hhmm, OPERATORS, SPEED_SUBTYPE, type SpeedKind, type SpeedSpec } from './formats/speed';
import type { Rng } from './rng';

const CAT = 'speed' as const;
const TIME: Record<Level, number> = { 1: 10, 2: 12, 3: 15, 4: 18, 5: 20 };
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

interface Made {
  n: Record<string, number>;
  list?: (number | string)[];
  question: string;
  answer: string;
  distractors: string[];
  how: string;
  steps?: string[];
}
interface Kind {
  kind: SpeedKind;
  levels: Level[];
  make(rng: Rng, level: Level): Made;
}
const near = (x: number, ds = [1, -1, 2, -2, 10, -10]) => ds.map((d) => String(x + d));
const mag = (level: Level) => [9, 20, 50, 99, 199][level - 1]!;

const KINDS: Kind[] = [
  {
    kind: 'add',
    levels: [1, 2, 3],
    make(rng, level) {
      const a = rng.int(10, mag(level) * 5);
      const b = rng.int(10, mag(level) * 5);
      return { n: { a, b }, question: `${a} + ${b} = ?`, answer: String(a + b), distractors: near(a + b), how: 'Add tens first, then units.' };
    },
  },
  {
    kind: 'subtract',
    levels: [1, 2, 3],
    make(rng, level) {
      const a = rng.int(20, mag(level) * 6);
      const b = rng.int(5, a - 1);
      return { n: { a, b }, question: `${a} − ${b} = ?`, answer: String(a - b), distractors: near(a - b), how: 'Count up from the smaller number to the larger.' };
    },
  },
  {
    kind: 'multiply',
    levels: [1, 2, 3, 4],
    make(rng, level) {
      const a = rng.int(2, level <= 2 ? 9 : 19);
      const b = rng.int(2, level <= 3 ? 12 : 25);
      return { n: { a, b }, question: `${a} × ${b} = ?`, answer: String(a * b), distractors: [...near(a * b, [a, -a, b, -b]), String(a + b)], how: 'Split one number into tens and units and multiply each part.' };
    },
  },
  {
    kind: 'divide',
    levels: [2, 3, 4],
    make(rng, level) {
      const q = rng.int(2, level === 2 ? 12 : 25);
      const d = rng.int(2, level === 2 ? 9 : 15);
      return { n: { a: q * d, b: d }, question: `${q * d} ÷ ${d} = ?`, answer: String(q), distractors: near(q, [1, -1, 2, -2, d]), how: 'Ask: what times the divisor gives the number?' };
    },
  },
  {
    kind: 'precedence',
    levels: [2, 3, 4, 5],
    make(rng, level) {
      const a = rng.int(2, 20);
      const b = rng.int(2, 9);
      const c = rng.int(2, 9 + level);
      const ans = a + b * c;
      return { n: { a, b, c }, question: `${a} + ${b} × ${c} = ?`, answer: String(ans), distractors: [String((a + b) * c), ...near(ans)], how: 'Multiplication comes before addition.' };
    },
  },
  {
    kind: 'square',
    levels: [2, 3, 4, 5],
    make(rng, level) {
      const x = rng.int(4, [0, 0, 15, 20, 25, 35][level]!);
      return { n: { x }, question: `${x}² = ?`, answer: String(x * x), distractors: [String(2 * x), ...near(x * x, [x, -x, 1, 10])], how: 'For numbers near a round number, use (a + b)² = a² + 2ab + b².' };
    },
  },
  {
    kind: 'percent',
    levels: [2, 3, 4],
    make(rng) {
      const p = rng.pick([10, 20, 25, 50, 5, 15]);
      const x = rng.int(2, 40) * 20;
      const ans = (p * x) / 100;
      if (!Number.isInteger(ans)) retry('not whole');
      return { n: { p, x }, question: `${p}% of ${x} = ?`, answer: String(ans), distractors: [String(ans * 2), String(ans + 10), String(x - ans), String(ans / 2)], how: 'Find 10% first by dividing by 10, then scale.' };
    },
  },
  {
    kind: 'sum-list',
    levels: [1, 2, 3, 4, 5],
    make(rng, level) {
      const list = [...Array(3 + level)].map(() => rng.int(1, 9));
      const s = list.reduce((a, b) => a + b, 0);
      return { n: {}, list, question: `Add: ${list.join(' + ')}`, answer: String(s), distractors: near(s, [1, -1, 2, -2, 3]), how: 'Pair numbers that make 10.' };
    },
  },
  {
    kind: 'complement-100',
    levels: [1, 2],
    make(rng) {
      const x = rng.int(11, 89);
      return { n: { x }, question: `What must be added to ${x} to make 100?`, answer: String(100 - x), distractors: near(100 - x, [10, -10, 1, -1]), how: 'The units must make 10 and the tens must make 9.' };
    },
  },
  {
    kind: 'double-chain',
    levels: [3, 4, 5],
    make(rng, level) {
      const x = rng.int(3, 15);
      const k = level;
      return { n: { x, k }, question: `Start at ${x} and double it ${k} times. What do you get?`, answer: String(x * 2 ** k), distractors: [String(x * 2 ** (k - 1)), String(x * 2 ** (k + 1)), String(x * 2 * k), String(x + 2 ** k)], how: 'Count the doublings on your fingers as you go.' };
    },
  },
  {
    kind: 'round',
    levels: [1, 2, 3],
    make(rng, level) {
      const to = level === 1 ? 10 : 100;
      const x = rng.int(101, 9999);
      const ans = Math.round(x / to) * to;
      if (x % to === to / 2) retry('exact half');
      return { n: { x, to }, question: `Round ${x} to the nearest ${to}.`, answer: String(ans), distractors: [String(ans + to), String(ans - to), String(Math.floor(x / to) * to === ans ? ans + to : Math.floor(x / to) * to)], how: 'Look only at the digit after the one you are rounding to.' };
    },
  },
  {
    kind: 'fraction-compare',
    levels: [3, 4, 5],
    make(rng) {
      const a = rng.int(1, 8);
      const b = rng.int(a + 1, 12);
      const c = rng.int(1, 8);
      const d = rng.int(c + 1, 12);
      if (a * d === b * c) retry('equal');
      const larger = a * d > b * c ? `${a}/${b}` : `${c}/${d}`;
      return { n: { a, b, c, d }, question: `Which is larger: ${a}/${b} or ${c}/${d}?`, answer: larger, distractors: [`${a}/${b}`, `${c}/${d}`, EQUAL_TEXT], how: 'Cross-multiply: compare a × d with b × c.' };
    },
  },
  {
    kind: 'product-compare',
    levels: [3, 4, 5],
    make(rng) {
      const [a, b, c, d] = [rng.int(3, 19), rng.int(3, 19), rng.int(3, 19), rng.int(3, 19)];
      if (a * b === c * d || Math.abs(a * b - c * d) > 30) retry('too easy or equal');
      const larger = a * b > c * d ? `${a} × ${b}` : `${c} × ${d}`;
      return { n: { a, b, c, d }, question: `Which is larger: ${a} × ${b} or ${c} × ${d}?`, answer: larger, distractors: [`${a} × ${b}`, `${c} × ${d}`, EQUAL_TEXT], how: 'Estimate both, then check the close case exactly.' };
    },
  },
  {
    kind: 'letter-step',
    levels: [2, 3, 4, 5],
    make(rng, level) {
      const k = rng.int(level <= 2 ? 1 : 2, level <= 3 ? 3 : 5) * (level === 5 && rng.bool() ? -1 : 1);
      const start = k > 0 ? rng.int(0, 25 - 4 * k) : rng.int(-4 * k, 25);
      const list = [0, 1, 2, 3].map((i) => ALPHA[start + i * k]!);
      const ans = ALPHA[start + 4 * k]!;
      return { n: { start, k }, list, question: `Next letter: ${list.join(' ')} ?`, answer: ans, distractors: [ALPHA[start + 4 * k + 1], ALPHA[start + 4 * k - 1], ALPHA[start + 3 * k + 1], ALPHA[start + 4 * k + 2], ALPHA[start + 4 * k - 2], ALPHA[start + 3 * k]].filter((x): x is string => !!x), how: 'Find the gap between neighbouring letters.' };
    },
  },
  {
    kind: 'true-product',
    levels: [1, 2, 3, 4],
    make(rng, level) {
      const eqs = [...Array(4)].map(() => [rng.int(3, 9 + level), rng.int(3, 12)] as [number, number]);
      const good = rng.int(0, 3);
      const list = eqs.map(([a, b], i) => `${a} × ${b} = ${i === good ? a * b : a * b + rng.pick([-2, -1, 1, 2, a, -b])}`);
      if (new Set(list).size !== 4) retry('duplicate equations');
      return { n: {}, list, question: 'Which equation is correct?', answer: list[good]!, distractors: list.filter((_, i) => i !== good), how: 'Check the last digit first: it rules most out instantly.' };
    },
  },
  {
    kind: 'true-sum',
    levels: [1, 2, 3],
    make(rng, level) {
      const eqs = [...Array(4)].map(() => [rng.int(10, mag(level) * 3), rng.int(10, mag(level) * 3)] as [number, number]);
      const good = rng.int(0, 3);
      const list = eqs.map(([a, b], i) => `${a} + ${b} = ${i === good ? a + b : a + b + rng.pick([-10, -1, 1, 10])}`);
      if (new Set(list).size !== 4) retry('duplicate equations');
      return { n: {}, list, question: 'Which equation is correct?', answer: list[good]!, distractors: list.filter((_, i) => i !== good), how: 'Check the units digit, then the tens.' };
    },
  },
  {
    kind: 'estimate-product',
    levels: [3, 4, 5],
    make(rng, level) {
      const a = rng.int(21, 99);
      const b = rng.int(21, level === 5 ? 199 : 99);
      const step = 500;
      const exact = a * b;
      const ans = Math.round(exact / step) * step;
      if (Math.abs(exact - ans) > step * 0.3) retry('too close to a midpoint');
      return { n: { a, b, step }, question: `Which is closest to ${a} × ${b}?`, answer: String(ans), distractors: [String(ans + step), String(ans - step), String(ans + 2 * step), String(ans * 10)].filter((x) => Number(x) > 0), how: 'Round each number, multiply, then adjust.' };
    },
  },
  {
    kind: 'clock-add',
    levels: [2, 3, 4],
    make(rng) {
      const start = rng.int(6 * 60, 20 * 60);
      const add = rng.int(20, 200);
      return { n: { start, add }, question: `It is ${hhmm(start)}. What time will it be in ${add} minutes?`, answer: hhmm(start + add), distractors: [hhmm(start + add + 60), hhmm(start + add - 10), hhmm(start + add + 40), hhmm(start + add - 60)], how: 'Add whole hours first, then the leftover minutes.' };
    },
  },
  {
    kind: 'clock-diff',
    levels: [3, 4, 5],
    make(rng) {
      const a = rng.int(6 * 60, 15 * 60);
      const b = a + rng.int(25, 240);
      return { n: { a, b }, question: `How many minutes is it from ${hhmm(a)} to ${hhmm(b)}?`, answer: String(b - a), distractors: near(b - a, [10, -10, 40, -40, 60]), how: 'Go to the next whole hour first, then count on.' };
    },
  },
  {
    kind: 'same-pairs',
    levels: [2, 3, 4, 5],
    make(rng, level) {
      const chars = 'ABDEHKMNPRSTWXZ23456789'.split('');
      const pairs = [...Array(4 + (level >= 4 ? 1 : 0))].map(() => {
        const a = [...Array(3 + level)].map(() => rng.pick(chars)).join('');
        if (rng.bool()) return [a, a];
        const b = a.split('');
        const i = rng.int(0, b.length - 1);
        b[i] = rng.pick(chars.filter((c) => c !== b[i]));
        return [a, b.join('')];
      });
      const same = pairs.filter(([a, b]) => a === b).length;
      return { n: {}, list: pairs.map(([a, b]) => `${a}/${b}`), question: `How many of these pairs are exactly the same? ${pairs.map(([a, b]) => `${a} – ${b}`).join(';  ')}`, answer: String(same), distractors: [0, 1, 2, 3, 4, 5].filter((x) => x !== same && x <= pairs.length).map(String), how: 'Compare each pair character by character; one change is enough to make them different.' };
    },
  },
  {
    kind: 'operator',
    levels: [1, 2, 3],
    make(rng, level) {
      const a = rng.int(2, 6 + level * 4);
      const b = rng.int(2, 9);
      const op = rng.int(0, 3);
      const results = [a + b, a - b, a * b, a / b];
      const r = results[op]!;
      if (!Number.isInteger(r) || r < 0) retry('awkward result');
      if (results.filter((x) => x === r).length > 1) retry('two operators work');
      return { n: { a, b, r }, question: `${a} ? ${b} = ${r}. Which sign replaces the ?`, answer: OPERATORS[op]!, distractors: OPERATORS.filter((_, i) => i !== op), how: 'Compare the size of the result with the two numbers first.' };
    },
  },
  {
    kind: 'count-even',
    levels: [1, 2, 3, 4],
    make(rng, level) {
      const list = [...Array(5 + level)].map(() => rng.int(10, 99 * level));
      const ev = list.filter((x) => x % 2 === 0).length;
      return { n: {}, list, question: `How many of these numbers are even? ${list.join(', ')}`, answer: String(ev), distractors: near(ev, [1, -1, 2, -2]).filter((x) => Number(x) >= 0), how: 'Look only at the last digit.' };
    },
  },
];

function template(k: Kind): Template {
  return {
    id: k.kind,
    category: CAT,
    subtype: SPEED_SUBTYPE[k.kind],
    levels: k.levels,
    generate(rng, level): PuzzleDraft {
      const m = k.make(rng, level);
      const numeric = /^\d+$/.test(m.answer);
      const pool = [...new Set(m.distractors.filter((d) => !d.startsWith('-') && d !== m.answer && (!numeric || /^\d+$/.test(d))))];
      const options = makeOptions(rng, m.answer, rng.shuffle(pool), Math.min(4, 1 + pool.length));
      const spec: SpeedSpec = { kind: k.kind, n: m.n, ...(m.list ? { list: m.list } : {}) };
      return {
        category: CAT,
        subtype: SPEED_SUBTYPE[k.kind],
        template: k.kind,
        difficulty: level,
        question: m.question,
        options,
        correctAnswer: m.answer,
        explanation: [...(m.steps ?? []).map((s) => step(s)), step(`The answer is ${m.answer}.`, { kind: 'speed-solve', input: { spec, options }, expected: m.answer })],
        solvingMethod: m.how,
        estimatedDifficulty: level,
        timeLimit: TIME[level],
        data: spec,
      };
    },
  };
}

export const SPEED_TEMPLATES: Template[] = KINDS.map(template);
