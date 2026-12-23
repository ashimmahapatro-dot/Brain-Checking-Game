// Math problem-solving generators. Each picks "nice" givens, states the problem
// in words and records the arithmetic of the explanation as checkable expressions.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import { MATH_SUBTYPE, type MathKind, type MathSpec } from './formats/math';
import { evaluate } from '@/domain/validation/expr';
import type { Rng } from './rng';

const CAT = 'math' as const;

interface Made {
  p: Record<string, number>;
  question: string;
  answer: number | string;
  distractors: (number | string)[];
  /** [text, expression whose value the step claims] — the last one must equal the answer */
  steps: [string, string?][];
  unit?: string;
  method: string;
  fraction?: [number, number];
}
interface Kind {
  kind: MathKind;
  levels: Level[];
  make(rng: Rng, level: Level): Made;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const isInt = (x: number) => Number.isInteger(x);
const need = (cond: boolean, why: string) => {
  if (!cond) retry(why);
};
// The generator states each step's value with the shared safe evaluator (no eval);
// the validator recomputes it and checks that the final step equals the answer.
const evalJs = (expr: string): number => evaluate(expr);

const KINDS: Kind[] = [
  {
    kind: 'percent-of',
    levels: [1, 2],
    make(rng) {
      const pct = rng.pick([5, 10, 15, 20, 25, 30, 40, 50, 75]);
      const n = rng.int(2, 30) * 20;
      const ans = (pct * n) / 100;
      need(isInt(ans), 'not whole');
      return {
        p: { pct, n },
        question: `What is ${pct}% of ${n}?`,
        answer: ans,
        distractors: [ans + 10, ans - 5, (pct * n) / 10, n - ans, ans * 2],
        steps: [[`${pct}% means ${pct} out of every 100.`], [`${pct} × ${n} ÷ 100 = ${ans}.`, `${pct}*${n}/100`]],
        method: 'Multiply by the percentage, then divide by 100.',
      };
    },
  },
  {
    kind: 'percent-change',
    levels: [2, 3],
    make(rng) {
      const old = rng.int(2, 20) * 20;
      const pct = rng.pick([10, 15, 20, 25, 30, 40, 50]) * (rng.bool() ? 1 : -1);
      const now = old + (old * pct) / 100;
      need(isInt(now) && now > 0, 'not whole');
      const ans = Math.abs(pct);
      return {
        p: { old, now },
        question: `A price changes from ₹${old} to ₹${now}. By what percentage did it ${pct > 0 ? 'rise' : 'fall'}?`,
        answer: ans,
        unit: '%',
        distractors: [Math.round((Math.abs(now - old) * 100) / now), ans + 5, ans - 5, Math.abs(now - old)],
        steps: [[`The change is ${Math.abs(now - old)}.`, `${Math.abs(now - old)}`], [`As a share of the original price: ${Math.abs(now - old)} ÷ ${old} × 100 = ${ans}%.`, `${Math.abs(now - old)}*100/${old}`]],
        method: 'Divide the change by the ORIGINAL value, not the new one.',
      };
    },
  },
  {
    kind: 'reverse-percent',
    levels: [3, 4],
    make(rng) {
      const orig = rng.int(4, 40) * 10;
      const pct = rng.pick([10, 20, 25, 50]);
      const after = (orig * (100 + pct)) / 100;
      need(isInt(after), 'not whole');
      return {
        p: { after, pct },
        question: `After a ${pct}% increase, a bill is ₹${after}. What was it before the increase?`,
        answer: orig,
        distractors: [after - (after * pct) / 100, after - pct, orig + 10, orig - 10],
        steps: [[`The new bill is ${100 + pct}% of the original.`], [`Original = ${after} × 100 ÷ ${100 + pct} = ${orig}.`, `${after}*100/${100 + pct}`]],
        method: 'Divide by (100 + increase)%, not subtract the percentage of the new amount.',
      };
    },
  },
  {
    kind: 'successive-percent',
    levels: [4, 5],
    make(rng) {
      const price = rng.int(2, 20) * 100;
      const up = rng.pick([10, 20, 25, 50]);
      const down = rng.pick([10, 20, 25, 50]);
      const fin = (price * (100 + up) * (100 - down)) / 10000;
      need(isInt(fin), 'not whole');
      return {
        p: { price, up, down },
        question: `A ₹${price} item is marked up by ${up}%, then the new price is reduced by ${down}%. What is the final price?`,
        answer: fin,
        distractors: [price + (price * (up - down)) / 100, price, fin + 10, (price * (100 + up)) / 100],
        steps: [
          [`After the ${up}% rise: ${price} × ${100 + up} ÷ 100 = ${(price * (100 + up)) / 100}.`, `${price}*${100 + up}/100`],
          [`After the ${down}% cut: ${(price * (100 + up)) / 100} × ${100 - down} ÷ 100 = ${fin}.`, `${price}*${100 + up}*${100 - down}/10000`],
        ],
        method: 'Apply each percentage to the price at that moment; percentages do not simply add.',
      };
    },
  },
  {
    kind: 'ratio-share',
    levels: [1, 2, 3],
    make(rng, level) {
      const a = rng.int(1, 5);
      const b = rng.int(1, 5);
      need(a !== b && gcd(a, b) === 1, 'ratio not in lowest terms');
      const unit = rng.int(2, 15) * (level >= 3 ? 7 : 10);
      const total = unit * (a + b);
      const ans = unit * a;
      return {
        p: { total, a, b },
        question: `₹${total} is shared between Asha and Ben in the ratio ${a} : ${b}. How much does Asha get?`,
        answer: ans,
        distractors: [unit * b, total / 2, ans + unit, total - unit],
        steps: [[`There are ${a} + ${b} = ${a + b} equal parts.`, `${a}+${b}`], [`One part is ${total} ÷ ${a + b} = ${unit}.`, `${total}/${a + b}`], [`Asha gets ${a} parts: ${ans}.`, `${total}/${a + b}*${a}`]],
        method: 'Add the ratio numbers to find the number of parts, find one part, then multiply.',
      };
    },
  },
  {
    kind: 'ratio-scale',
    levels: [1, 2],
    make(rng) {
      const base = rng.pick([2, 4, 5, 6]);
      const per = rng.int(2, 9) * 25;
      const servings = rng.pick([3, 8, 10, 12, 15]);
      need(servings !== base, 'same servings');
      const ans = (per * servings) / base;
      need(isInt(ans), 'not whole');
      return {
        p: { base, amount: per, servings },
        question: `A recipe for ${base} people uses ${per} g of flour. How much flour is needed for ${servings} people?`,
        answer: ans,
        unit: 'g',
        distractors: [per + (servings - base) * 10, per * servings, ans + 25, ans - 25],
        steps: [[`For one person: ${per} ÷ ${base}.`], [`For ${servings} people: ${per} × ${servings} ÷ ${base} = ${ans}.`, `${per}*${servings}/${base}`]],
        method: 'Scale to one serving first, then up to the new number.',
      };
    },
  },
  {
    kind: 'inverse-proportion',
    levels: [2, 3, 4],
    make(rng) {
      const w1 = rng.int(3, 12);
      const d1 = rng.int(4, 20);
      const w2 = rng.int(2, 15);
      need(w2 !== w1 && isInt((w1 * d1) / w2), 'not whole');
      const ans = (w1 * d1) / w2;
      return {
        p: { w1, d1, w2 },
        question: `${w1} workers can paint a building in ${d1} days. Working at the same rate, how many days would ${w2} workers take?`,
        answer: ans,
        unit: 'days',
        distractors: [(d1 * w2) / w1, d1 + (w1 - w2), ans + 1, ans - 1].map((x) => Math.round(x)),
        steps: [[`The job takes ${w1} × ${d1} = ${w1 * d1} worker-days.`, `${w1}*${d1}`], [`${w1 * d1} ÷ ${w2} = ${ans} days.`, `${w1}*${d1}/${w2}`]],
        method: 'More workers means fewer days: multiply to get the total work, then divide.',
      };
    },
  },
  {
    kind: 'travel-time',
    levels: [1, 2],
    make(rng) {
      const speed = rng.pick([30, 40, 45, 60, 80, 90]);
      const minutes = rng.pick([20, 30, 40, 45, 60, 80, 90, 100, 120]);
      const dist = (speed * minutes) / 60;
      need(isInt(dist), 'not whole');
      return {
        p: { dist, speed },
        question: `A bus travels ${dist} km at a steady ${speed} km/h. How many minutes does the journey take?`,
        answer: minutes,
        unit: 'minutes',
        distractors: [minutes + 10, minutes - 10, Math.round((dist / speed) * 100), dist],
        steps: [[`Time = distance ÷ speed = ${dist} ÷ ${speed} hours.`], [`In minutes: ${dist} × 60 ÷ ${speed} = ${minutes}.`, `${dist}*60/${speed}`]],
        method: 'Time = distance ÷ speed; convert hours to minutes at the end.',
      };
    },
  },
  {
    kind: 'average-speed',
    levels: [4, 5],
    make(rng) {
      const [v1, v2] = rng.pick([
        [30, 60],
        [40, 60],
        [60, 90],
        [20, 30],
        [12, 24],
        [45, 90],
        [60, 120],
        [36, 45],
      ] as [number, number][]);
      const d = rng.pick([60, 90, 120, 180]);
      const ans = (2 * v1 * v2) / (v1 + v2);
      need(isInt(ans), 'not whole');
      return {
        p: { d, v1, v2 },
        question: `A cyclist rides ${d} km out at ${v1} km/h and the same ${d} km back at ${v2} km/h. What is the average speed for the whole trip?`,
        answer: ans,
        unit: 'km/h',
        distractors: [(v1 + v2) / 2, ans + 2, ans - 2, v2 - v1],
        steps: [
          [`Total time = ${d}/${v1} + ${d}/${v2} hours; total distance = ${2 * d} km.`, `${d}/${v1}+${d}/${v2}`],
          [`Average speed = ${2 * d} ÷ (${d}/${v1} + ${d}/${v2}) = ${ans} km/h.`, `2*${v1}*${v2}/(${v1}+${v2})`],
        ],
        method: 'Average speed is total distance ÷ total time, not the mean of the two speeds.',
      };
    },
  },
  {
    kind: 'work-together',
    levels: [3, 4, 5],
    make(rng) {
      const a = rng.int(2, 12);
      const b = rng.int(2, 12);
      need(a < b, 'order');
      const minutes = (60 * a * b) / (a + b);
      need(isInt(minutes), 'not whole minutes');
      return {
        p: { a, b },
        question: `One pipe fills a tank in ${a} hours; another fills it in ${b} hours. Working together, how many minutes do they take?`,
        answer: minutes,
        unit: 'minutes',
        distractors: [((a + b) / 2) * 60, a * 60, minutes + 12, Math.round(minutes * 0.8)],
        steps: [
          [`Each hour they fill 1/${a} + 1/${b} of the tank.`, `1/${a}+1/${b}`],
          [`Time = 1 ÷ (1/${a} + 1/${b}) hours = ${minutes} minutes.`, `60*${a}*${b}/(${a}+${b})`],
        ],
        method: 'Add the rates (fractions of the job per hour), then invert.',
      };
    },
  },
  {
    kind: 'meeting-time',
    levels: [3, 4],
    make(rng) {
      const v1 = rng.int(4, 12) * 5;
      const v2 = rng.int(4, 12) * 5;
      const minutes = rng.pick([30, 45, 60, 90, 120, 150]);
      const d = ((v1 + v2) * minutes) / 60;
      need(isInt(d), 'not whole');
      return {
        p: { d, v1, v2 },
        question: `Two trains start ${d} km apart and travel towards each other at ${v1} km/h and ${v2} km/h. After how many minutes do they meet?`,
        answer: minutes,
        unit: 'minutes',
        distractors: [Math.round((d * 60) / Math.abs(v1 - v2 || 1)), minutes + 15, minutes - 15, Math.round((d * 60) / Math.max(v1, v2))],
        steps: [[`They close the gap at ${v1} + ${v2} = ${v1 + v2} km/h.`, `${v1}+${v2}`], [`Time = ${d} × 60 ÷ ${v1 + v2} = ${minutes} minutes.`, `${d}*60/(${v1}+${v2})`]],
        method: 'Moving towards each other, add the speeds.',
      };
    },
  },
  {
    kind: 'age-ratio',
    levels: [4, 5],
    make(rng) {
      const k = rng.int(3, 5);
      const m = rng.int(2, k - 1);
      const y = rng.int(2, 15);
      const b = (y * (m - 1)) / (k - m);
      need(isInt(b) && b > 0 && b < 40, 'not a sensible age');
      return {
        p: { k, m, y },
        question: `A mother is ${k} times as old as her son. In ${y} years she will be ${m} times as old as him. How old is the son now?`,
        answer: b,
        unit: 'years',
        distractors: [b + y, b * 2, b + 1, Math.max(1, b - 2)],
        steps: [
          [`Let the son be s: ${k}s + ${y} = ${m}(s + ${y}).`],
          [`So ${k - m}s = ${y * (m - 1)} and s = ${b}.`, `${y}*(${m}-1)/(${k}-${m})`],
        ],
        method: 'Write both ages in terms of one unknown, add the years to both, then solve.',
      };
    },
  },
  {
    kind: 'age-sum',
    levels: [2, 3],
    make(rng) {
      const a = rng.int(10, 60);
      const d = rng.int(2, 20);
      const b = a - d;
      need(b > 0, 'negative age');
      return {
        p: { sum: a + b, diff: d },
        question: `Ravi and Mina's ages add up to ${a + b}. Ravi is ${d} years older. How old is Ravi?`,
        answer: a,
        unit: 'years',
        distractors: [b, (a + b) / 2, a + d, a - 1].map((x) => Math.round(x)),
        steps: [[`Remove the difference: ${a + b} − ${d} = ${2 * b}, which is twice Mina's age.`, `${a + b}-${d}`], [`Ravi = (${a + b} + ${d}) ÷ 2 = ${a}.`, `(${a + b}+${d})/2`]],
        method: 'Sum plus difference, halved, gives the larger number.',
      };
    },
  },
  {
    kind: 'profit-percent',
    levels: [2, 3],
    make(rng) {
      const cost = rng.int(4, 40) * 25;
      const pct = rng.pick([10, 20, 25, 40, 50]);
      const sell = cost + (cost * pct) / 100;
      need(isInt(sell), 'not whole');
      return {
        p: { cost, sell },
        question: `A shop buys a lamp for ₹${cost} and sells it for ₹${sell}. What is the profit as a percentage of the cost?`,
        answer: pct,
        unit: '%',
        distractors: [Math.round(((sell - cost) * 100) / sell), pct + 5, pct - 5, sell - cost],
        steps: [[`Profit = ${sell} − ${cost} = ${sell - cost}.`, `${sell}-${cost}`], [`${sell - cost} ÷ ${cost} × 100 = ${pct}%.`, `(${sell}-${cost})*100/${cost}`]],
        method: 'Profit percentage is measured against the cost price.',
      };
    },
  },
  {
    kind: 'simple-interest',
    levels: [2, 3],
    make(rng) {
      const pr = rng.int(2, 50) * 100;
      const r = rng.pick([4, 5, 6, 8, 10]);
      const t = rng.int(2, 6);
      const ans = (pr * r * t) / 100;
      return {
        p: { principal: pr, rate: r, years: t },
        question: `₹${pr} is invested at ${r}% simple interest per year. How much interest is earned in ${t} years?`,
        answer: ans,
        distractors: [(pr * r) / 100, pr + ans, ans + (pr * r) / 100, (pr * r * (t - 1)) / 100],
        steps: [[`Each year earns ${pr} × ${r} ÷ 100 = ${(pr * r) / 100}.`, `${pr}*${r}/100`], [`Over ${t} years: ${ans}.`, `${pr}*${r}*${t}/100`]],
        method: 'Simple interest = principal × rate × years ÷ 100.',
      };
    },
  },
  {
    kind: 'compound-interest',
    levels: [4, 5],
    make(rng) {
      const pr = rng.int(1, 20) * 1000;
      const r = rng.pick([5, 10, 20]);
      const amount = (pr * (100 + r) * (100 + r)) / 10000;
      need(isInt(amount), 'not whole');
      return {
        p: { principal: pr, rate: r, years: 2 },
        question: `₹${pr} is invested at ${r}% per year, compounded yearly. What is the total after 2 years?`,
        answer: amount,
        distractors: [pr + (2 * pr * r) / 100, amount - pr, amount + 100, (pr * (100 + r)) / 100],
        steps: [[`After year 1: ${pr} × ${100 + r} ÷ 100 = ${(pr * (100 + r)) / 100}.`, `${pr}*${100 + r}/100`], [`After year 2: ${(pr * (100 + r)) / 100} × ${100 + r} ÷ 100 = ${amount}.`, `${pr}*${100 + r}*${100 + r}/10000`]],
        method: 'Each year the interest is earned on the new total, so it grows faster than simple interest.',
      };
    },
  },
  {
    kind: 'mixture',
    levels: [4, 5],
    make(rng) {
      const v1 = rng.int(1, 6) * 10;
      const v2 = rng.int(1, 6) * 10;
      const c1 = rng.int(1, 9) * 10;
      const c2 = rng.int(1, 9) * 10;
      need(c1 !== c2, 'same strength');
      const ans = (v1 * c1 + v2 * c2) / (v1 + v2);
      need(isInt(ans), 'not whole');
      return {
        p: { v1, c1, v2, c2 },
        question: `${v1} litres of ${c1}% juice is mixed with ${v2} litres of ${c2}% juice. What percentage of the mixture is juice?`,
        answer: ans,
        unit: '%',
        distractors: [(c1 + c2) / 2, ans + 5, ans - 5, c1 + c2].filter((x) => x !== ans),
        steps: [
          [`Pure juice: ${v1} × ${c1}% + ${v2} × ${c2}% = ${(v1 * c1 + v2 * c2) / 100} litres.`, `(${v1}*${c1}+${v2}*${c2})/100`],
          [`Out of ${v1 + v2} litres: ${ans}%.`, `(${v1}*${c1}+${v2}*${c2})/(${v1}+${v2})`],
        ],
        method: 'Find the amount of pure juice in each part, add, then divide by the total volume.',
      };
    },
  },
  {
    kind: 'average-missing',
    levels: [2, 3, 4],
    make(rng, level) {
      const n = level + 2;
      const vals = [...Array(n - 1)].map(() => rng.int(40, 95));
      const mean = rng.int(60, 85);
      const x = mean * n - vals.reduce((a, b) => a + b, 0);
      need(x >= 0 && x <= 100, 'score out of range');
      return {
        p: { mean, n, ...Object.fromEntries(vals.map((v, i) => [`s${i + 1}`, v])) },
        question: `A student's first ${n - 1} test scores are ${vals.join(', ')}. What score is needed on test ${n} for an average of exactly ${mean}?`,
        answer: x,
        distractors: [mean, x + n, x - n, Math.round(vals.reduce((a, b) => a + b, 0) / (n - 1))],
        steps: [[`The total needed is ${mean} × ${n} = ${mean * n}.`, `${mean}*${n}`], [`${mean * n} − (${vals.join(' + ')}) = ${x}.`, `${mean}*${n}-(${vals.join('+')})`]],
        method: 'Average × count gives the total required; subtract what is already there.',
      };
    },
  },
  {
    kind: 'average-new',
    levels: [3, 4],
    make(rng) {
      const n = rng.int(4, 9);
      const mean = rng.int(20, 60);
      const added = rng.int(10, 99);
      const ans = (n * mean + added) / (n + 1);
      need(isInt(ans) && ans !== mean, 'not whole');
      return {
        p: { n, mean, added },
        question: `The average of ${n} numbers is ${mean}. When one more number, ${added}, is added, what is the new average?`,
        answer: ans,
        distractors: [(mean + added) / 2, ans + 1, ans - 1, mean].map((x) => Math.round(x)),
        steps: [[`The old total is ${n} × ${mean} = ${n * mean}.`, `${n}*${mean}`], [`New average = (${n * mean} + ${added}) ÷ ${n + 1} = ${ans}.`, `(${n}*${mean}+${added})/(${n}+1)`]],
        method: 'Work with totals, not averages.',
      };
    },
  },
  {
    kind: 'sum-difference',
    levels: [1, 2],
    make(rng) {
      const big = rng.int(10, 90);
      const small = rng.int(1, big - 1);
      return {
        p: { sum: big + small, diff: big - small },
        question: `Two numbers add up to ${big + small} and differ by ${big - small}. What is the larger number?`,
        answer: big,
        distractors: [small, (big + small) / 2, big + 1, big - small].map((x) => Math.round(x)),
        steps: [[`Larger = (sum + difference) ÷ 2 = (${big + small} + ${big - small}) ÷ 2 = ${big}.`, `(${big + small}+${big - small})/2`]],
        method: 'Adding the sum and the difference gives twice the larger number.',
      };
    },
  },
  {
    kind: 'consecutive-sum',
    levels: [2, 3, 4],
    make(rng, level) {
      const k = level + 1;
      const first = rng.int(3, 60);
      const sum = (k * (2 * first + k - 1)) / 2;
      return {
        p: { k, sum },
        question: `${k} consecutive whole numbers add up to ${sum}. What is the smallest of them?`,
        answer: first,
        distractors: [first + 1, first - 1, Math.round(sum / k), first + k - 1],
        steps: [[`The middle of the run is the average: ${sum} ÷ ${k} = ${sum / k}.`, `${sum}/${k}`], [`The smallest is ${sum / k} − ${(k - 1) / 2} = ${first}.`, `${sum}/${k}-(${k}-1)/2`]],
        method: 'For consecutive numbers the average sits in the middle.',
      };
    },
  },
  {
    kind: 'digit-reversal',
    levels: [4, 5],
    make(rng) {
      const t = rng.int(1, 8);
      const u = rng.int(t + 1, 9);
      const n = 10 * t + u;
      return {
        p: { digitSum: t + u, increase: 9 * (u - t) },
        question: `The digits of a two-digit number add up to ${t + u}. Reversing its digits makes the number ${9 * (u - t)} larger. What is the number?`,
        answer: n,
        distractors: [10 * u + t, n + 9, n - 9, n + 1],
        steps: [[`Reversing changes the number by 9 × (difference of digits), so the digits differ by ${9 * (u - t)} ÷ 9 = ${u - t}.`, `${9 * (u - t)}/9`], [`Digits ${t} and ${u}: the tens digit is the smaller one, giving ${n}.`, `10*${t}+${u}`]],
        method: 'Use the digit sum and digit difference together; the smaller digit is in the tens place if reversing increases it.',
      };
    },
  },
  {
    kind: 'handshakes',
    levels: [2, 3],
    make(rng) {
      const n = rng.int(4, 15);
      const ans = (n * (n - 1)) / 2;
      return {
        p: { n },
        question: `At a meeting, each of ${n} people shakes hands once with every other person. How many handshakes are there?`,
        answer: ans,
        distractors: [n * (n - 1), n * n, ans + n, ans - 1],
        steps: [[`Each person shakes ${n - 1} hands, but every handshake is counted twice.`], [`${n} × ${n - 1} ÷ 2 = ${ans}.`, `${n}*(${n}-1)/2`]],
        method: 'Count from one person, multiply, then halve to remove double counting.',
      };
    },
  },
  {
    kind: 'arrangements',
    levels: [3, 4],
    make(rng, level) {
      const n = rng.int(4, 7);
      const r = level === 3 ? n : rng.int(2, n - 1);
      let ans = 1;
      for (let i = 0; i < r; i++) ans *= n - i;
      const expr = [...Array(r).keys()].map((i) => n - i).join('*');
      return {
        p: { n, r },
        question: r === n ? `In how many different orders can ${n} different books be arranged on a shelf?` : `${n} runners race. In how many ways can the gold, silver and other medals for the top ${r} places be awarded?`,
        answer: ans,
        distractors: [ans / (r === n ? n : r), n * r, ans * 2, ans - n].map((x) => Math.round(x)).filter((x) => x > 0),
        steps: [[`There are ${n} choices for the first place, ${n - 1} for the next, and so on (${r} places).`], [`${expr.replace(/\*/g, ' × ')} = ${ans}.`, expr]],
        method: 'Multiply the number of choices left at each step.',
      };
    },
  },
  {
    kind: 'probability-one',
    levels: [2, 3],
    make(rng) {
      const r = rng.int(1, 9);
      const b = rng.int(1, 9);
      const g = rng.int(1, 9);
      const total = r + b + g;
      const k = gcd(r, total);
      return {
        p: { red: r, blue: b, green: g },
        question: `A bag holds ${r} red, ${b} blue and ${g} green marbles. One is picked at random. What is the probability that it is red? (Simplest fraction.)`,
        answer: `${r / k}/${total / k}`,
        fraction: [r, total],
        distractors: [`${r}/${b + g}`, `1/3`, `${b}/${total}`, `${g}/${total}`, `${r + 1}/${total}`, `${Math.max(1, r - 1)}/${total}`, `${b + g}/${total}`],
        steps: [[`There are ${total} marbles and ${r} are red.`, `${r}+${b}+${g}`]],
        method: 'Favourable outcomes ÷ all outcomes, then simplify.',
      };
    },
  },
  {
    kind: 'probability-two',
    levels: [4, 5],
    make(rng) {
      const r = rng.int(2, 7);
      const b = rng.int(2, 7);
      const total = r + b;
      const num = r * (r - 1);
      const den = total * (total - 1);
      const k = gcd(num, den);
      const wrongK = gcd(r * r, total * total);
      return {
        p: { red: r, blue: b },
        question: `A box holds ${r} red and ${b} blue counters. Two are taken out at random, without putting the first back. What is the probability that both are red? (Simplest fraction.)`,
        answer: `${num / k}/${den / k}`,
        fraction: [num, den],
        distractors: [`${(r * r) / wrongK}/${(total * total) / wrongK}`, `${r}/${total}`, `${r - 1}/${total - 1}`, `${r * (r - 1)}/${total * total}`, `${r - 1}/${total}`, `${b}/${total}`, `${r * b}/${total * (total - 1)}`],
        steps: [[`First red: ${r}/${total}. Then ${r - 1} red remain out of ${total - 1}.`], [`Multiply: ${r}/${total} × ${r - 1}/${total - 1}.`, `${r}*(${r}-1)`]],
        method: 'Without replacement, the second draw has one fewer of everything.',
      };
    },
  },
  {
    kind: 'rectangle-area',
    levels: [1, 2, 3],
    make(rng) {
      const l = rng.int(4, 30);
      const w = rng.int(2, l - 1);
      const per = 2 * (l + w);
      return {
        p: { perimeter: per, length: l },
        question: `A rectangle has a perimeter of ${per} cm and a length of ${l} cm. What is its area?`,
        answer: l * w,
        unit: 'cm²',
        distractors: [l * (per / 2), per * l, l * w + l, (l + w) * 2],
        steps: [[`Length + width = ${per} ÷ 2 = ${per / 2}, so the width is ${w}.`, `${per}/2-${l}`], [`Area = ${l} × ${w} = ${l * w}.`, `${l}*(${per}/2-${l})`]],
        method: 'Half the perimeter is length + width.',
      };
    },
  },
  {
    kind: 'lcm-meet',
    levels: [3, 4],
    make(rng) {
      const a = rng.int(4, 20);
      const b = rng.int(4, 20);
      need(a !== b && a % b !== 0 && b % a !== 0, 'one divides the other');
      const g = gcd(a, b);
      const l = (a * b) / g;
      need(l <= 180, 'too long');
      return {
        p: { a, b },
        question: `Two buses leave the station together. One leaves every ${a} minutes, the other every ${b} minutes. After how many minutes do they next leave together?`,
        answer: l,
        unit: 'minutes',
        distractors: [a * b, a + b, l + g, Math.max(a, b) * 2].filter((x) => x !== l),
        steps: [[`The highest common factor of ${a} and ${b} is ${g}.`, `gcd:${a},${b}`], [`Least common multiple = ${a} × ${b} ÷ ${g} = ${l}.`, `${a}*${b}/${g}`]],
        method: 'Find the least common multiple of the two intervals.',
      };
    },
  },
  {
    kind: 'gcd-tiles',
    levels: [3, 4, 5],
    make(rng) {
      const g = rng.int(3, 25);
      const x = rng.int(2, 9);
      const y = rng.int(2, 9);
      need(x !== y && gcd(x, y) === 1, 'not coprime');
      const a = g * x;
      const b = g * y;
      return {
        p: { a, b },
        question: `A floor measures ${a} cm by ${b} cm. What is the side of the largest square tile that covers it exactly, with no cutting?`,
        answer: g,
        unit: 'cm',
        distractors: [g * 2, Math.max(1, Math.floor(g / 2)), g + 1, Math.min(a, b)].filter((v) => v !== g),
        steps: [[`The tile side must divide both ${a} and ${b}; the largest such number is their highest common factor, ${g}.`, `gcd:${a},${b}`]],
        method: 'Find the highest common factor of the two sides.',
      };
    },
  },
  {
    kind: 'clock-angle',
    levels: [4, 5],
    make(rng) {
      const h = rng.int(1, 12);
      const m = rng.int(0, 5) * 10;
      const raw = Math.abs(30 * (h % 12) - 5.5 * m);
      const ans = Math.min(raw, 360 - raw);
      need(ans !== 0 && ans !== 180, 'trivial angle');
      return {
        p: { h, m },
        question: `What is the smaller angle between the hour and minute hands of a clock at ${h}:${String(m).padStart(2, '0')}?`,
        answer: ans,
        unit: '°',
        distractors: [Math.abs(30 * (h % 12) - 6 * m) % 360, 360 - ans, ans + 15, Math.abs(ans - 30), ans + 30, Math.abs(ans - 5), ans + 10].map((x) => Math.min(x, 360 - x)),
        steps: [
          [`The minute hand is at ${6 * m}°; the hour hand is at ${30 * (h % 12)} + ${m}/2 = ${30 * (h % 12) + m / 2}°.`, `30*${h % 12}+${m}/2`],
          [`The gap is ${raw}°, so the smaller angle is ${ans}°.`, ((d) => (raw <= 180 ? d : `360-(${d})`))(30 * (h % 12) + m / 2 >= 6 * m ? `(30*${h % 12}+${m}/2)-6*${m}` : `6*${m}-(30*${h % 12}+${m}/2)`)],
        ],
        method: 'The hour hand moves 0.5° per minute as well as 30° per hour.',
      };
    },
  },
];

function template(k: Kind): Template {
  return {
    id: k.kind,
    category: CAT,
    subtype: MATH_SUBTYPE[k.kind],
    levels: k.levels,
    generate(rng, level): PuzzleDraft {
      const m = k.make(rng, level);
      const answer = String(m.answer);
      // distractors must look like real answers: whole numbers, or proper fractions in lowest terms
      const tidy = (d: string): string | null => {
        if (m.fraction) {
          const mm = /^(\d+)\/(\d+)$/.exec(d);
          if (!mm) return null;
          const [nu, de] = [Number(mm[1]), Number(mm[2])];
          if (nu <= 0 || nu >= de) return null;
          const g = gcd(nu, de);
          return `${nu / g}/${de / g}`;
        }
        return /^\d+$/.test(d) && d !== '0' ? d : null;
      };
      const pool = m.distractors.map((d) => tidy(String(d))).filter((d): d is string => d !== null);
      const options = makeOptions(rng, answer, rng.shuffle(pool), level >= 4 ? 5 : 4);
      const spec: MathSpec = { kind: k.kind, p: m.p, ...(m.unit ? { unit: m.unit } : {}) };
      const steps = m.steps.map(([text, expr]) => {
        if (!expr) return step(text);
        if (expr.startsWith('gcd:')) {
          const [a, b] = expr.slice(4).split(',').map(Number) as [number, number];
          return step(text, { kind: 'gcd', input: { a, b }, expected: gcd(a, b) });
        }
        const v = evalJs(expr);
        if (!Number.isFinite(v)) retry('bad expression');
        return step(text, { kind: 'expr', input: { expr }, expected: v });
      });
      const last = steps[steps.length - 1]!;
      if (m.fraction) {
        steps.push(step(`As a fraction in simplest form: ${answer}.`, { kind: 'fraction', input: { num: m.fraction[0], den: m.fraction[1] }, expected: answer }));
      } else if (!last.check || String(last.check.expected) !== answer) {
        retry('explanation does not end at the answer');
      }
      return {
        category: CAT,
        subtype: MATH_SUBTYPE[k.kind],
        template: k.kind,
        difficulty: level,
        question: m.question,
        options,
        correctAnswer: answer,
        explanation: steps,
        solvingMethod: m.method,
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level] + 30,
        data: spec,
      };
    },
  };
}

export const MATH_TEMPLATES: Template[] = KINDS.map(template);
