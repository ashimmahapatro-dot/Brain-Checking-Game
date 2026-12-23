// Numerical reasoning generators: sequences, function pairs, number grids,
// odd-one-out. Each template builds its terms with its own formula; answers
// are confirmed later by an independent solver (validation/solvers/numerical).
import type { ExplanationStep, Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import type { Rng } from './rng';

const CAT = 'numerical' as const;

function nonZero(rng: Rng, min: number, max: number): number {
  for (;;) {
    const v = rng.int(min, max);
    if (v !== 0) return v;
  }
}

function numDistractors(answer: number, terms: number[]): string[] {
  const last = terms[terms.length - 1]!;
  const prev = terms[terms.length - 2] ?? last;
  const d = last - prev;
  const c = [answer + 1, answer - 1, answer + 2, answer - 2, last + d, answer + d, answer - d, answer * 2, last + 2 * d];
  return [...new Set(c)].filter((x) => Number.isInteger(x) && x !== answer && Math.abs(x) < 1e7).map(String);
}

interface SeqBuild {
  terms: number[];
  next: number;
  method: string;
  steps: ExplanationStep[];
}

function seqTemplate(id: string, levels: Level[], build: (rng: Rng, level: Level) => SeqBuild): Template {
  return {
    id,
    category: CAT,
    subtype: 'sequence',
    levels,
    generate(rng, level): PuzzleDraft {
      const b = build(rng, level);
      if (b.terms.some((t) => !Number.isSafeInteger(t) || Math.abs(t) > 1e6) || !Number.isSafeInteger(b.next)) {
        retry('terms out of range');
      }
      const answer = String(b.next);
      return {
        category: CAT,
        subtype: 'sequence',
        template: id,
        difficulty: level,
        question: `What number comes next? ${b.terms.join(', ')}, ?`,
        options: makeOptions(rng, answer, numDistractors(b.next, b.terms)),
        correctAnswer: answer,
        explanation: b.steps,
        solvingMethod: b.method,
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'seq', terms: b.terms },
      };
    },
  };
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const finalStep = (text: string, expr: string, value: number) => step(text, { kind: 'expr', input: { expr }, expected: value });

const SEQUENCES: Template[] = [
  seqTemplate('arith', [1, 2], (rng, level) => {
    const d = level === 1 ? rng.int(2, 9) : nonZero(rng, -12, 15);
    if (Math.abs(d) < 2) retry('step too small');
    const a = level === 1 ? rng.int(1, 20) : rng.int(-10, 60);
    const m = level === 1 ? 5 : 6;
    const terms = range(m).map((i) => a + i * d);
    const last = terms[m - 1]!;
    return {
      terms,
      next: last + d,
      method: 'Look at the difference between neighbouring terms.',
      steps: [
        step(`The difference between neighbouring terms is always ${d}.`, {
          kind: 'differences',
          input: terms,
          expected: Array(m - 1).fill(d),
        }),
        finalStep(`So the next term is ${last} ${d < 0 ? '−' : '+'} ${Math.abs(d)} = ${last + d}.`, `${last} + (${d})`, last + d),
      ],
    };
  }),
  seqTemplate('geometric', [1, 2, 3], (rng, level) => {
    const r = level === 1 ? 2 : rng.int(2, level === 2 ? 3 : 4);
    const a = rng.int(1, level === 3 ? 7 : 5);
    const terms = range(5).map((i) => a * r ** i);
    const last = terms[4]!;
    return {
      terms,
      next: last * r,
      method: 'Divide each term by the one before it.',
      steps: [
        step(`Each term is ${r} times the one before it.`, { kind: 'ratios', input: terms, expected: Array(4).fill(r) }),
        finalStep(`So the next term is ${last} × ${r} = ${last * r}.`, `${last} * ${r}`, last * r),
      ],
    };
  }),
  seqTemplate('quadratic', [2, 3, 4], (rng, level) => {
    const a0 = rng.int(1, 12);
    const d0 = rng.int(1, 6);
    const c = rng.int(1, level === 2 ? 2 : 4);
    const terms = range(6).map((n) => a0 + n * d0 + (c * n * (n - 1)) / 2);
    const diffs = terms.slice(1).map((t, i) => t - terms[i]!);
    const nextDiff = diffs[diffs.length - 1]! + c;
    const last = terms[5]!;
    return {
      terms,
      next: last + nextDiff,
      method: 'Look at the differences, then at the differences of the differences.',
      steps: [
        step(`The differences are ${diffs.join(', ')}.`, { kind: 'differences', input: terms, expected: diffs }),
        step(`The differences grow by ${c} each time, so the next difference is ${nextDiff}.`, {
          kind: 'differences',
          input: diffs,
          expected: Array(4).fill(c),
        }),
        finalStep(`So the next term is ${last} + ${nextDiff} = ${last + nextDiff}.`, `${last} + ${nextDiff}`, last + nextDiff),
      ],
    };
  }),
  seqTemplate('squares', [2, 3], (rng) => {
    const k = rng.int(1, 6);
    const c = rng.int(-3, 3);
    const bases = range(6).map((i) => i + k);
    const terms = bases.map((b) => b * b + c);
    const nb = k + 6;
    const cs = c === 0 ? '' : c > 0 ? ` + ${c}` : ` − ${-c}`;
    return {
      terms,
      next: nb * nb + c,
      method: 'Compare each term with the square numbers.',
      steps: [
        step(`The terms are ${bases[0]}², ${bases[1]}², … ${bases[5]}²${cs}.`, {
          kind: 'map',
          input: { values: bases, expr: `x^2 + (${c})` },
          expected: terms,
        }),
        finalStep(`So the next term is ${nb}²${cs} = ${nb * nb + c}.`, `${nb}^2 + (${c})`, nb * nb + c),
      ],
    };
  }),
  seqTemplate('cubic', [4, 5], (rng) => {
    const k = rng.int(1, 4);
    const c = rng.int(-5, 5);
    const bases = range(6).map((i) => i + k);
    const terms = bases.map((b) => b ** 3 + c);
    const nb = k + 6;
    const cs = c === 0 ? '' : c > 0 ? ` + ${c}` : ` − ${-c}`;
    return {
      terms,
      next: nb ** 3 + c,
      method: 'Compare each term with the cube numbers.',
      steps: [
        step(`The terms are ${bases[0]}³, ${bases[1]}³, … ${bases[5]}³${cs}.`, {
          kind: 'map',
          input: { values: bases, expr: `x^3 + (${c})` },
          expected: terms,
        }),
        finalStep(`So the next term is ${nb}³${cs} = ${nb ** 3 + c}.`, `${nb}^3 + (${c})`, nb ** 3 + c),
      ],
    };
  }),
  seqTemplate('affine', [3, 4, 5], (rng, level) => {
    const r = level === 3 ? 2 : rng.int(2, 3);
    const c = nonZero(rng, -5, 7);
    const terms = [rng.int(1, 6)];
    for (let i = 1; i < 5 + (level >= 4 ? 1 : 0); i++) terms.push(terms[i - 1]! * r + c);
    const last = terms[terms.length - 1]!;
    const cs = c > 0 ? `+ ${c}` : `− ${-c}`;
    return {
      terms,
      next: last * r + c,
      method: 'Try "multiply, then add" between neighbouring terms.',
      steps: [
        step(`Each term is the previous term × ${r}, then ${cs}.`, {
          kind: 'map',
          input: { values: terms.slice(0, -1), expr: `x*${r} + (${c})` },
          expected: terms.slice(1),
        }),
        finalStep(`So the next term is ${last} × ${r} ${cs} = ${last * r + c}.`, `${last}*${r} + (${c})`, last * r + c),
      ],
    };
  }),
  seqTemplate('fibonacci', [2, 3], (rng) => {
    const terms = [rng.int(1, 9), rng.int(1, 9)];
    for (let i = 2; i < 6; i++) terms.push(terms[i - 1]! + terms[i - 2]!);
    const [p, q] = [terms[4]!, terms[5]!];
    return {
      terms,
      next: p + q,
      method: 'Compare each term with the two terms before it.',
      steps: [
        step(`Each term is the sum of the two before it, e.g. ${terms[2]} + ${terms[3]} = ${terms[4]}.`, {
          kind: 'expr',
          input: { expr: `${terms[2]} + ${terms[3]}` },
          expected: terms[4],
        }),
        finalStep(`So the next term is ${p} + ${q} = ${p + q}.`, `${p} + ${q}`, p + q),
      ],
    };
  }),
  seqTemplate('tribonacci', [4, 5], (rng) => {
    const terms = [rng.int(1, 5), rng.int(1, 5), rng.int(1, 5)];
    for (let i = 3; i < 6; i++) terms.push(terms[i - 1]! + terms[i - 2]! + terms[i - 3]!);
    const [a, b, c] = terms.slice(3) as [number, number, number];
    return {
      terms,
      next: a + b + c,
      method: 'Compare each term with the three terms before it.',
      steps: [
        step(`Each term is the sum of the three before it, e.g. ${terms[0]} + ${terms[1]} + ${terms[2]} = ${terms[3]}.`, {
          kind: 'expr',
          input: { expr: `${terms[0]} + ${terms[1]} + ${terms[2]}` },
          expected: terms[3],
        }),
        finalStep(`So the next term is ${a} + ${b} + ${c} = ${a + b + c}.`, `${a} + ${b} + ${c}`, a + b + c),
      ],
    };
  }),
  seqTemplate('alt-add-mul', [3, 4, 5], (rng, level) => {
    const add = rng.int(1, 6);
    const mul = rng.int(2, 3);
    const addFirst = rng.bool();
    const terms = [rng.int(1, 6)];
    const m = level >= 4 ? 7 : 6;
    for (let i = 1; i < m; i++) {
      const doAdd = (i % 2 === 1) === addFirst;
      terms.push(doAdd ? terms[i - 1]! + add : terms[i - 1]! * mul);
    }
    const last = terms[m - 1]!;
    const nextIsAdd = (m % 2 === 1) === addFirst;
    const next = nextIsAdd ? last + add : last * mul;
    const [o1, o2] = addFirst ? [`+${add}`, `×${mul}`] : [`×${mul}`, `+${add}`];
    return {
      terms,
      next,
      method: 'The operation between neighbours may alternate.',
      steps: [
        step(`The steps alternate: ${o1}, ${o2}, ${o1}, ${o2}, …`, {
          kind: 'expr',
          input: { expr: addFirst ? `${terms[0]} + ${add}` : `${terms[0]} * ${mul}` },
          expected: terms[1],
        }),
        finalStep(
          `The next step is ${nextIsAdd ? `+${add}` : `×${mul}`}: ${next}.`,
          nextIsAdd ? `${last} + ${add}` : `${last} * ${mul}`,
          next,
        ),
      ],
    };
  }),
  seqTemplate('alt-add-sub', [2, 3], (rng) => {
    const up = rng.int(5, 12);
    const down = rng.int(1, up - 1);
    const terms = [rng.int(1, 20)];
    for (let i = 1; i < 7; i++) terms.push(i % 2 === 1 ? terms[i - 1]! + up : terms[i - 1]! - down);
    const last = terms[6]!;
    return {
      terms,
      next: last + up,
      method: 'The step between neighbours may alternate.',
      steps: [
        step(`The steps alternate: +${up}, −${down}, +${up}, −${down}, …`, {
          kind: 'differences',
          input: terms,
          expected: range(6).map((i) => (i % 2 === 0 ? up : -down)),
        }),
        finalStep(`The next step is +${up}: ${last} + ${up} = ${last + up}.`, `${last} + ${up}`, last + up),
      ],
    };
  }),
  seqTemplate('alt-mul-div', [4, 5], (rng) => {
    const div = rng.int(2, 3);
    const mul = div === 2 ? rng.pick([3, 5, 6]) : rng.pick([2, 4, 5]);
    const terms = [rng.int(1, 3) * div ** 4];
    for (let i = 1; i < 7; i++) {
      const prev = terms[i - 1]!;
      if (i % 2 === 1) terms.push(prev * mul);
      else {
        if (prev % div !== 0) retry('not divisible');
        terms.push(prev / div);
      }
    }
    const last = terms[6]!;
    return {
      terms,
      next: last * mul,
      method: 'Look for alternating multiply and divide steps.',
      steps: [
        step(`The steps alternate: ×${mul}, ÷${div}, ×${mul}, ÷${div}, …`, {
          kind: 'ratios',
          input: terms,
          expected: range(6).map((i) => (i % 2 === 0 ? mul : 1 / div)),
        }),
        finalStep(`The next step is ×${mul}: ${last} × ${mul} = ${last * mul}.`, `${last} * ${mul}`, last * mul),
      ],
    };
  }),
  seqTemplate('interleave-arith', [3, 4], (rng) => {
    const [a, d1] = [rng.int(1, 20), nonZero(rng, -6, 8)];
    const [b, d2] = [rng.int(1, 40), nonZero(rng, -6, 8)];
    if (d1 === d2) retry('same steps');
    const terms = range(7).map((i) => (i % 2 === 0 ? a + (i / 2) * d1 : b + ((i - 1) / 2) * d2));
    const odd = [terms[1]!, terms[3]!, terms[5]!];
    const next = b + 3 * d2;
    return {
      terms,
      next,
      method: 'Look at every second term separately.',
      steps: [
        step(`The 1st, 3rd, 5th, 7th terms go up by ${d1} each time.`, {
          kind: 'differences',
          input: [terms[0]!, terms[2]!, terms[4]!, terms[6]!],
          expected: [d1, d1, d1],
        }),
        step(`The 2nd, 4th, 6th terms (${odd.join(', ')}) change by ${d2} each time.`, {
          kind: 'differences',
          input: odd,
          expected: [d2, d2],
        }),
        finalStep(`The next term is the 8th, in the second series: ${odd[2]} + (${d2}) = ${next}.`, `${odd[2]} + (${d2})`, next),
      ],
    };
  }),
  seqTemplate('interleave-arith-geo', [4, 5], (rng) => {
    const [a, d] = [rng.int(1, 20), rng.int(2, 7)];
    const [b, r] = [rng.int(1, 4), rng.int(2, 3)];
    const terms = range(7).map((i) => (i % 2 === 0 ? a + (i / 2) * d : b * r ** ((i - 1) / 2)));
    const odd = [terms[1]!, terms[3]!, terms[5]!];
    const next = b * r ** 3;
    return {
      terms,
      next,
      method: 'Look at every second term separately.',
      steps: [
        step(`The 1st, 3rd, 5th, 7th terms go up by ${d}.`, {
          kind: 'differences',
          input: [terms[0]!, terms[2]!, terms[4]!, terms[6]!],
          expected: [d, d, d],
        }),
        step(`The 2nd, 4th, 6th terms (${odd.join(', ')}) are multiplied by ${r} each time.`, {
          kind: 'ratios',
          input: odd,
          expected: [r, r],
        }),
        finalStep(`The next term is the 8th, in the second series: ${odd[2]} × ${r} = ${next}.`, `${odd[2]} * ${r}`, next),
      ],
    };
  }),
  seqTemplate('ratio-arith', [4, 5], (rng) => {
    const k = rng.int(1, 2);
    const terms = [rng.int(1, 3)];
    for (let i = 1; i < 5; i++) terms.push(terms[i - 1]! * (i + k));
    const last = terms[4]!;
    const factor = 5 + k;
    return {
      terms,
      next: last * factor,
      method: 'Divide each term by the one before it and look at the results.',
      steps: [
        step(`The multipliers are ${range(4).map((i) => i + 1 + k).join(', ')}: they go up by one.`, {
          kind: 'ratios',
          input: terms,
          expected: range(4).map((i) => i + 1 + k),
        }),
        finalStep(`So the next multiplier is ${factor}: ${last} × ${factor} = ${last * factor}.`, `${last} * ${factor}`, last * factor),
      ],
    };
  }),
  seqTemplate('digit-sum', [4, 5], (rng) => {
    const terms = [rng.int(10, 60)];
    const ds = (n: number) => String(n).split('').reduce((s, c) => s + Number(c), 0);
    for (let i = 1; i < 5; i++) terms.push(terms[i - 1]! + ds(terms[i - 1]!));
    const last = terms[4]!;
    const s = ds(last);
    return {
      terms,
      next: last + s,
      method: 'Compare each step with the digits of the previous term.',
      steps: [
        step(`Each term adds the sum of the previous term's digits, e.g. ${terms[0]} + ${ds(terms[0]!)} = ${terms[1]}.`, {
          kind: 'digit-sum',
          input: terms[0],
          expected: ds(terms[0]!),
        }),
        step(`The digits of ${last} add up to ${s}.`, { kind: 'digit-sum', input: last, expected: s }),
        finalStep(`So the next term is ${last} + ${s} = ${last + s}.`, `${last} + ${s}`, last + s),
      ],
    };
  }),
  seqTemplate('primes', [2, 3, 4], (rng, level) => {
    const PR = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83];
    const start = rng.int(level === 2 ? 0 : 3, level === 2 ? 4 : 12);
    const c = level === 4 ? rng.pick([1, 2, -1]) : 0;
    const primes = PR.slice(start, start + 5);
    const nextPrime = PR[start + 5]!;
    const terms = primes.map((p) => p + c);
    const steps: ExplanationStep[] = [
      step(
        c === 0 ? `These are consecutive prime numbers.` : `Subtracting ${c} from each term gives consecutive primes: ${primes.join(', ')}.`,
        { kind: 'all-prime', input: primes, expected: true },
      ),
      step(`The next prime after ${primes[4]} is ${nextPrime}.`, { kind: 'next-prime', input: primes[4], expected: nextPrime }),
    ];
    if (c !== 0) steps.push(finalStep(`Adding ${c} back gives ${nextPrime + c}.`, `${nextPrime} + (${c})`, nextPrime + c));
    return { terms, next: nextPrime + c, method: 'Check whether the terms are prime numbers.', steps };
  }),
  seqTemplate('diff-fibonacci', [5], (rng) => {
    const d = [rng.int(1, 4), rng.int(1, 4)];
    for (let i = 2; i < 6; i++) d.push(d[i - 1]! + d[i - 2]!);
    const terms = [rng.int(1, 10)];
    for (let i = 0; i < 6; i++) terms.push(terms[i]! + d[i]!);
    const nd = d[4]! + d[5]!;
    const last = terms[6]!;
    return {
      terms,
      next: last + nd,
      method: 'Look at the differences and how they relate to each other.',
      steps: [
        step(`The differences are ${d.join(', ')}: each is the sum of the two before it.`, {
          kind: 'differences',
          input: terms,
          expected: d,
        }),
        step(`So the next difference is ${d[4]} + ${d[5]} = ${nd}.`, { kind: 'expr', input: { expr: `${d[4]} + ${d[5]}` }, expected: nd }),
        finalStep(`So the next term is ${last} + ${nd} = ${last + nd}.`, `${last} + ${nd}`, last + nd),
      ],
    };
  }),
];

// ---------- Function pairs ----------
function pairTemplate(
  id: string,
  levels: Level[],
  build: (rng: Rng, level: Level) => { xs: number[]; query: number; f: (x: number) => number; rule: string; check: (xs: number[], ys: number[]) => ExplanationStep; final: (q: number, y: number) => ExplanationStep },
): Template {
  return {
    id,
    category: CAT,
    subtype: 'function-pair',
    levels,
    generate(rng, level) {
      const b = build(rng, level);
      const ys = b.xs.map(b.f);
      const y = b.f(b.query);
      if (new Set(b.xs).size !== b.xs.length || b.xs.includes(b.query)) retry('repeated input');
      const pairs = b.xs.map((x, i) => `${x} → ${ys[i]}`).join(',  ');
      return {
        category: CAT,
        subtype: 'function-pair',
        template: id,
        difficulty: level,
        question: `The same rule turns each number on the left into the number on the right: ${pairs}. What does ${b.query} become?`,
        options: makeOptions(rng, String(y), [y + 1, y - 1, y + 2, y + 10, y - 10, b.query + (ys[0]! - b.xs[0]!), y * 2].filter((v) => v !== y).map(String)),
        correctAnswer: String(y),
        explanation: [b.check(b.xs, ys), b.final(b.query, y)],
        solvingMethod: b.rule,
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'pair', examples: b.xs.map((x, i) => [x, ys[i]]), query: b.query },
      };
    },
  };
}

const twoDigitNoZero = (rng: Rng) => rng.int(1, 9) * 10 + rng.int(1, 9);

const PAIRS: Template[] = [
  pairTemplate('pair-linear', [1, 2, 3], (rng, level) => {
    const a = rng.int(2, level === 1 ? 3 : 6);
    const b = nonZero(rng, -5, 9);
    const xs = rng.sample(range(12).map((i) => i + 1), 3);
    const bs = b > 0 ? `+ ${b}` : `− ${-b}`;
    return {
      xs,
      query: rng.int(13, 20),
      f: (x) => a * x + b,
      rule: 'Try "multiply, then add" and test it on every pair.',
      check: (x, y) => step(`Each output is the input × ${a} ${bs}.`, { kind: 'map', input: { values: x, expr: `x*${a} + (${b})` }, expected: y }),
      final: (q, y) => finalStep(`So ${q} becomes ${q} × ${a} ${bs} = ${y}.`, `${q}*${a} + (${b})`, y),
    };
  }),
  pairTemplate('pair-square', [2, 3, 4], (rng) => {
    const c = nonZero(rng, -6, 9);
    const xs = rng.sample(range(10).map((i) => i + 2), 4);
    const cs = c > 0 ? `+ ${c}` : `− ${-c}`;
    return {
      xs,
      query: rng.int(12, 15),
      f: (x) => x * x + c,
      rule: 'Compare the outputs with the squares of the inputs.',
      check: (x, y) => step(`Each output is the input squared ${cs}.`, { kind: 'map', input: { values: x, expr: `x^2 + (${c})` }, expected: y }),
      final: (q, y) => finalStep(`So ${q} becomes ${q}² ${cs} = ${y}.`, `${q}^2 + (${c})`, y),
    };
  }),
  pairTemplate('pair-digit-sum', [2, 3], (rng) => {
    const xs = [rng.int(100, 999), rng.int(100, 999), rng.int(100, 999)];
    const ds = (n: number) => String(n).split('').reduce((s, c) => s + Number(c), 0);
    return {
      xs,
      query: rng.int(100, 999),
      f: ds,
      rule: 'Look at the digits of each input.',
      check: (x, y) => step(`Each output is the sum of the input's digits, e.g. ${x[0]} → ${y[0]}.`, { kind: 'digit-sum', input: x[0], expected: y[0] }),
      final: (q, y) => step(`The digits of ${q} add up to ${y}.`, { kind: 'digit-sum', input: q, expected: y }),
    };
  }),
  pairTemplate('pair-digit-reverse', [2, 3], (rng) => {
    const xs = [twoDigitNoZero(rng), twoDigitNoZero(rng), twoDigitNoZero(rng)];
    const rev = (n: number) => Number(String(n).split('').reverse().join(''));
    if (xs.some((x) => rev(x) === x)) retry('palindrome');
    const q = twoDigitNoZero(rng);
    if (rev(q) === q) retry('palindrome query');
    return {
      xs,
      query: q,
      f: rev,
      rule: 'Look at the order of the digits.',
      check: (x, y) => step(`Each output has the input's digits reversed, e.g. ${x[0]} → ${y[0]}.`, { kind: 'digit-reverse', input: x[0], expected: y[0] }),
      final: (qq, y) => step(`Reversing ${qq} gives ${y}.`, { kind: 'digit-reverse', input: qq, expected: y }),
    };
  }),
  pairTemplate('pair-digit-product', [3, 4], (rng) => {
    const mk = () => rng.int(2, 9) * 10 + rng.int(2, 9);
    const xs = [mk(), mk(), mk()];
    const dp = (n: number) => String(n).split('').reduce((s, c) => s * Number(c), 1);
    return {
      xs,
      query: mk(),
      f: dp,
      rule: 'Look at the digits of each input.',
      check: (x, y) => step(`Each output is the product of the input's digits, e.g. ${x[0]} → ${y[0]}.`, { kind: 'digit-product', input: x[0], expected: y[0] }),
      final: (q, y) => step(`The digits of ${q} multiply to ${y}.`, { kind: 'digit-product', input: q, expected: y }),
    };
  }),
];

// ---------- Number grids ----------
function gridTemplate(id: string, levels: Level[], op: { f: (a: number, b: number) => number; expr: string; text: string; max: number }): Template {
  return {
    id,
    category: CAT,
    subtype: 'number-grid',
    levels,
    generate(rng, level) {
      const rows = range(3).map(() => [rng.int(2, op.max), rng.int(2, op.max)] as [number, number]);
      const vals = rows.map(([a, b]) => op.f(a, b));
      const answer = vals[2]!;
      const [a3, b3] = rows[2]!;
      const shown = rows.map(([a, b], i) => (i < 2 ? `${a}, ${b}, ${vals[i]}` : `${a}, ${b}, ?`)).join('   |   ');
      const sub = (e: string, a: number, b: number) => e.replace(/a/g, `(${a})`).replace(/b/g, `(${b})`);
      return {
        category: CAT,
        subtype: 'number-grid',
        template: id,
        difficulty: level,
        question: `In each row, the third number is made from the first two by the same rule. ${shown}. What is the missing number?`,
        options: makeOptions(rng, String(answer), [answer + 1, answer - 1, a3 + b3, a3 * b3, a3 - b3, 2 * (a3 + b3), answer + a3].filter((v) => v !== answer).map(String)),
        correctAnswer: String(answer),
        explanation: [
          step(`In the first row: ${op.text.replace('a', String(rows[0]![0])).replace('b', String(rows[0]![1]))} = ${vals[0]}.`, {
            kind: 'expr',
            input: { expr: sub(op.expr, rows[0]![0], rows[0]![1]) },
            expected: vals[0],
          }),
          step(`The second row agrees: ${op.text.replace('a', String(rows[1]![0])).replace('b', String(rows[1]![1]))} = ${vals[1]}.`, {
            kind: 'expr',
            input: { expr: sub(op.expr, rows[1]![0], rows[1]![1]) },
            expected: vals[1],
          }),
          finalStep(`So the missing number is ${op.text.replace('a', String(a3)).replace('b', String(b3))} = ${answer}.`, sub(op.expr, a3, b3), answer),
        ],
        solvingMethod: 'Find one rule that works for both complete rows.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'grid', rows: rows.map(([a, b], i) => [a, b, i < 2 ? vals[i]! : null]) },
      };
    },
  };
}

const GRIDS: Template[] = [
  gridTemplate('grid-sum', [1, 2], { f: (a, b) => a + b, expr: 'a+b', text: 'a + b', max: 30 }),
  gridTemplate('grid-product', [2, 3], { f: (a, b) => a * b, expr: 'a*b', text: 'a × b', max: 12 }),
  gridTemplate('grid-double-sum', [3, 4], { f: (a, b) => 2 * (a + b), expr: '2*(a+b)', text: '2 × (a + b)', max: 20 }),
  gridTemplate('grid-square-plus', [4, 5], { f: (a, b) => a * a + b, expr: 'a^2+b', text: 'a² + b', max: 12 }),
];

// ---------- Odd one out ----------
function oddTemplate(id: string, levels: Level[], build: (rng: Rng) => { members: number[]; odd: number; why: string; check: ExplanationStep }): Template {
  return {
    id,
    category: CAT,
    subtype: 'odd-one-out',
    levels,
    generate(rng, level) {
      const b = build(rng);
      const numbers = rng.shuffle([...b.members, b.odd]);
      if (new Set(numbers).size !== numbers.length) retry('duplicate numbers');
      const options = numbers.map(String);
      return {
        category: CAT,
        subtype: 'odd-one-out',
        template: id,
        difficulty: level,
        question: `Which number does not belong with the others? ${numbers.join(', ')}`,
        options,
        correctAnswer: String(b.odd),
        explanation: [b.check, step(`${b.odd} ${b.why}`, { kind: 'expr', input: { expr: String(b.odd) }, expected: b.odd })],
        solvingMethod: 'Look for a property that all but one of the numbers share.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'odd', numbers },
      };
    },
  };
}

const PRIMES = [11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73];

const ODDS: Template[] = [
  oddTemplate('odd-prime', [2, 3], (rng) => {
    const members = rng.sample(PRIMES, 4);
    const odd = rng.pick([21, 27, 33, 39, 49, 51, 57, 63, 69, 77]);
    return {
      members,
      odd,
      why: 'is the only number that is not prime.',
      check: step(`${[...members].sort((a, b) => a - b).join(', ')} are all prime.`, { kind: 'all-prime', input: members, expected: true }),
    };
  }),
  oddTemplate('odd-square', [1, 2], (rng) => {
    const bases = rng.sample(range(10).map((i) => i + 3), 4);
    const members = bases.map((b) => b * b);
    const near = rng.pick(members);
    const odd = near + rng.pick([-2, -1, 1, 2]);
    return {
      members,
      odd,
      why: 'is the only number that is not a perfect square.',
      check: step(`${members.join(', ')} are the squares of ${bases.join(', ')}.`, { kind: 'map', input: { values: bases, expr: 'x^2' }, expected: members }),
    };
  }),
  oddTemplate('odd-multiple', [2, 3, 4], (rng) => {
    const k = rng.int(6, 9);
    const ms = rng.sample(range(10).map((i) => (i + 3) * k), 4);
    const odd = rng.pick(ms) + rng.pick([1, 2, -1]);
    return {
      members: ms,
      odd,
      why: `is the only number that is not a multiple of ${k}.`,
      check: step(`${ms.join(', ')} are all multiples of ${k}.`, {
        kind: 'map',
        input: { values: ms.map((m) => m / k), expr: `x*${k}` },
        expected: ms,
      }),
    };
  }),
  oddTemplate('odd-digit-sum', [4, 5], (rng) => {
    const s = rng.int(10, 14);
    const pool = range(900)
      .map((i) => i + 100)
      .filter((n) => String(n).split('').reduce((a, c) => a + Number(c), 0) === s);
    const members = rng.sample(pool, 4);
    const odd = rng.pick(members) + rng.pick([1, 2, 10]);
    const sums = members.map((m) => String(m).split('').reduce((a, c) => a + Number(c), 0));
    return {
      members,
      odd,
      why: `is the only number whose digits do not add up to ${s}.`,
      check: step(`The digits of ${members[0]} add up to ${s}, and the same holds for ${members.slice(1).join(', ')}.`, {
        kind: 'digit-sum',
        input: members[0],
        expected: sums[0],
      }),
    };
  }),
];

export const NUMERICAL_TEMPLATES: Template[] = [...SEQUENCES, ...PAIRS, ...GRIDS, ...ODDS];
