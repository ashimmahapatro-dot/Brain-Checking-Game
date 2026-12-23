import { describe, expect, it } from 'vitest';
import { createRng } from '@/domain/puzzles/rng';
import {
  baselineLevel,
  categoryScore,
  clampTime,
  components,
  consistency,
  creditOf,
  formatScore,
  overall,
  referenceTime,
  scoreAnswer,
  W_MAX,
  weightOf,
  type ScoredAnswer,
} from '@/domain/scoring';
import type { AnswerOutcome, Level } from '@/domain/types';

const T_REF = 10_000;
const LIMIT = 60_000;
/** A scored answer with speed factor s (time = (1 − s)·T_ref). */
const ans = (outcome: AnswerOutcome, level: Level, s = 0, k = 4): ScoredAnswer =>
  scoreAnswer({ outcome, level, optionsCount: k, timeMs: outcome === 'correct' ? (1 - s) * T_REF : 5000, timeLimitMs: LIMIT, tRefMs: T_REF });
const many = (n: number, make: () => ScoredAnswer) => Array.from({ length: n }, make);
const history = (...accs: number[]) => accs.map((accuracy) => ({ presented: 20, accuracy }));

describe('per-answer scoring (§6.1)', () => {
  it('uses w = 1.5^(level−1)', () => {
    expect([1, 2, 3, 4, 5].map((l) => weightOf(l as Level))).toEqual([1, 1.5, 2.25, 3.375, 5.0625]);
    expect(W_MAX).toBe(5.0625);
  });

  it('gives credit 1 / −1/(k−1) / 0, and 0 for a wrong free-entry answer', () => {
    expect(creditOf('correct', 4)).toBe(1);
    expect(creditOf('wrong', 4)).toBeCloseTo(-1 / 3, 12);
    expect(creditOf('wrong', 2)).toBe(-1);
    expect(creditOf('wrong', 0)).toBe(0);
    expect(creditOf('skip', 4)).toBe(0);
    expect(creditOf('timeout', 4)).toBe(0);
  });

  it('matches the points check: level 3 fast 281, slow 225, wrong −75', () => {
    expect(Math.round(ans('correct', 3, 1).points)).toBe(281);
    expect(ans('correct', 3, 0).points).toBe(225);
    expect(ans('wrong', 3).points).toBe(-75);
    expect(ans('skip', 3).points).toBe(0);
    expect(ans('timeout', 3).points).toBe(0);
  });

  it('never lets speed outweigh correctness', () => {
    for (const level of [1, 2, 3, 4, 5] as Level[]) {
      for (const k of [2, 3, 4, 5, 6]) {
        const slowRight = ans('correct', level, 0, k).points;
        const fastRight = ans('correct', level, 1, k).points;
        const wrong = ans('wrong', level, 0, k).points;
        expect(fastRight - slowRight).toBeLessThanOrEqual(0.25 * 100 * weightOf(level) + 1e-9);
        expect(slowRight - wrong).toBeGreaterThanOrEqual(100 * weightOf(level));
      }
    }
  });
});

describe('extreme times', () => {
  const at = (timeMs: number, outcome: AnswerOutcome = 'correct') => scoreAnswer({ outcome, level: 3, optionsCount: 4, timeMs, timeLimitMs: LIMIT, tRefMs: T_REF });

  it('clamps negative, huge and non-finite times to [0, limit]', () => {
    expect(at(-5000).timeMs).toBe(0);
    expect(at(10 ** 12).timeMs).toBe(LIMIT);
    expect(at(Number.POSITIVE_INFINITY).timeMs).toBe(LIMIT);
    expect(at(Number.NaN).timeMs).toBe(LIMIT);
    expect(clampTime(-1, 100)).toBe(0);
  });

  it('bounds the speed factor to [0, 1] and points to 125·w', () => {
    for (const t of [-1e9, 0, 1, 299, 5000, T_REF, 2 * T_REF, LIMIT, 1e15, Number.NaN]) {
      const a = at(t);
      expect(a.speed).toBeGreaterThanOrEqual(0);
      expect(a.speed).toBeLessThanOrEqual(1);
      expect(a.points).toBeGreaterThanOrEqual(225);
      expect(a.points).toBeLessThanOrEqual(281.25);
      expect(Number.isFinite(a.points)).toBe(true);
    }
  });

  it('flags answers under 300 ms but still scores them', () => {
    expect(at(299).tooFast).toBe(true);
    expect(at(299).points).toBeGreaterThan(0);
    expect(at(300).tooFast).toBe(false);
    expect(at(0, 'wrong').tooFast).toBe(true);
    expect(at(0, 'skip').tooFast).toBe(false); // a skip is not an answer
  });

  it('records a timeout as hitting the limit with no credit', () => {
    const a = at(5, 'timeout');
    expect(a.timeMs).toBe(LIMIT);
    expect(a.credit).toBe(0);
    expect(a.points).toBe(0);
  });

  it('rejects a non-positive reference time', () => {
    expect(() => scoreAnswer({ outcome: 'correct', level: 1, optionsCount: 4, timeMs: 1, timeLimitMs: 10, tRefMs: 0 })).toThrow(RangeError);
  });
});

describe('§6.3 table', () => {
  it('no answers → no score ("—"), never 0', () => {
    expect(components([])).toBeNull();
    expect(overall(components([]), 0.9)).toBeNull();
    expect(formatScore(overall(components([]), null))).toBe('—');
  });

  it('all correct → A = 1, D = mean(w)/w₅, S = mean(s), score > 0', () => {
    const answers = ([1, 2, 3, 4, 5] as Level[]).map((l, i) => ans('correct', l, [0.2, 0.4, 0.6, 0.8, 1][i]));
    const c = components(answers)!;
    expect(c.accuracy).toBe(1);
    expect(c.difficulty).toBeCloseTo(13.1875 / 5 / 5.0625, 12);
    expect(c.speed).toBeCloseTo(0.6, 12);
    expect(overall(c, 0.5)).toBeGreaterThan(0);
  });

  it('all incorrect with an all-incorrect history → 0', () => {
    const c = components(many(20, () => ans('wrong', 3)))!;
    expect([c.accuracy, c.difficulty, c.speed]).toEqual([0, 0, 0]);
    const C = consistency(history(0, 0, 0, 0))!;
    expect(C).toBe(0);
    expect(overall(c, C)).toBe(0);
  });

  it('no correct (wrong + skips/timeouts) → 0 + 0.15·C', () => {
    const c = components([...many(5, () => ans('wrong', 2)), ...many(5, () => ans('skip', 2)), ...many(5, () => ans('timeout', 2))])!;
    expect([c.accuracy, c.difficulty, c.speed]).toEqual([0, 0, 0]);
    expect(overall(c, 0.6)).toBeCloseTo(90, 9);
  });

  it('only one session / insufficient history → C undefined and reweighted', () => {
    expect(consistency([])).toBeNull();
    expect(consistency(history(0.9))).toBeNull();
    expect(consistency(history(0.9, 0.8))).toBeNull();
    expect(consistency(history(0.9, 0.8, 0.7))).not.toBeNull();
    const c = components(many(10, () => ans('correct', 1, 0)))!;
    expect(overall(c, null)).toBeCloseTo((1000 * (0.4 * c.difficulty + 0.3 * c.accuracy + 0.15 * c.speed)) / 0.85, 9);
  });

  it('skips and timeouts count in N with c = 0, and a session still qualifies at ≥5 presented', () => {
    const c = components([ans('correct', 1), ans('skip', 1), ans('skip', 1), ans('timeout', 1)])!;
    expect(c.n).toBe(4);
    expect(c.accuracy).toBe(0.25);
    expect(c.rawAccuracy).toBe(0.25);
    // qualifying: 5 presented (even if all skipped) counts; 4 does not
    expect(consistency([{ presented: 5, accuracy: 0 }, { presented: 5, accuracy: 0 }, { presented: 5, accuracy: 0 }])).toBe(0);
    expect(consistency([{ presented: 4, accuracy: 1 }, { presented: 5, accuracy: 1 }, { presented: 5, accuracy: 1 }])).toBeNull();
  });

  it('consistency: all 0 → 0, all 1 → 1, alternating → 0, only the last 10 count', () => {
    expect(consistency(history(0, 0, 0))).toBe(0);
    expect(consistency(history(1, 1, 1))).toBe(1);
    expect(consistency(history(0, 1, 0, 1))).toBe(0);
    expect(consistency(history(0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1))).toBe(1);
  });

  it('speed is never above accuracy and is 0 when guessing nets nothing', () => {
    const c = components([...many(5, () => ans('correct', 1, 1)), ...many(15, () => ans('wrong', 1))])!;
    expect(c.accuracy).toBe(0);
    expect(c.speed).toBe(0);
  });
});

describe('§6.4 worked examples (exact values)', () => {
  it('1: level 3 all correct, s = 0.5, history 0.90/0.95/1/0.90/1 → 683', () => {
    const c = components(many(20, () => ans('correct', 3, 0.5)))!;
    expect(c.accuracy).toBe(1);
    expect(c.difficulty).toBeCloseTo(0.444, 3);
    expect(c.speed).toBe(0.5);
    const C = consistency(history(0.9, 0.95, 1, 0.9, 1))!;
    expect(C).toBeCloseTo(0.865, 3);
    expect(Math.round(overall(c, C)!)).toBe(683);
  });

  it('2: level 3 all wrong, history all 0 → 0', () => {
    const c = components(many(20, () => ans('wrong', 3)))!;
    expect(overall(c, consistency(history(0, 0, 0, 0)))).toBe(0);
  });

  it('3: level 1 random guessing, 5 right 15 wrong → Σc = 0 → 0', () => {
    const c = components([...many(5, () => ans('correct', 1, 1)), ...many(15, () => ans('wrong', 1))])!;
    expect(c.accuracy).toBe(0);
    expect(c.difficulty).toBe(0);
    expect(c.speed).toBe(0);
    expect(overall(c, consistency(history(0, 0.02, 0)))).toBeLessThan(5);
    expect(overall(c, null)).toBe(0);
  });

  it('4a: accurate but slow (18 right s = 0.1, 2 wrong) → 502', () => {
    const c = components([...many(18, () => ans('correct', 3, 0.1)), ...many(2, () => ans('wrong', 3))])!;
    expect(c.accuracy).toBeCloseTo(0.867, 3);
    expect(c.difficulty).toBeCloseTo(0.385, 3);
    expect(c.speed).toBeCloseTo(0.087, 3);
    expect(Math.round(overall(c, null)!)).toBe(502);
  });

  it('4b: fast but sloppy (12 right s = 1, 8 wrong) → 345, below 4a', () => {
    const c = components([...many(12, () => ans('correct', 3, 1)), ...many(8, () => ans('wrong', 3))])!;
    expect(c.accuracy).toBeCloseTo(0.467, 3);
    expect(c.difficulty).toBeCloseTo(0.207, 3);
    expect(c.speed).toBeCloseTo(0.467, 3);
    expect(Math.round(overall(c, null)!)).toBe(345);
  });

  it('5: level 2, 10 right (s = 0.5) and 10 skipped → 290', () => {
    const c = components([...many(10, () => ans('correct', 2, 0.5)), ...many(10, () => ans('skip', 2))])!;
    expect(c.accuracy).toBe(0.5);
    expect(c.difficulty).toBeCloseTo(0.148, 3);
    expect(c.speed).toBe(0.25);
    expect(Math.round(overall(c, null)!)).toBe(290);
  });

  it('§7: a perfect 50-item assessment with mean s = 0.5 scores 686', () => {
    const c = components(([1, 2, 3, 4, 5] as Level[]).flatMap((l) => many(10, () => ans('correct', l, 0.5))))!;
    expect(Math.round(overall(c, null)!)).toBe(686);
  });
});

describe('guessing simulation', () => {
  it('10,000 random guesses average chance-corrected accuracy ≈ 0 (|A| < 0.03) for k = 2…6', () => {
    const rng = createRng(20261222);
    for (const k of [2, 3, 4, 5, 6]) {
      let sum = 0;
      for (let i = 0; i < 10_000; i++) sum += creditOf(rng.next() < 1 / k ? 'correct' : 'wrong', k);
      expect(Math.abs(sum / 10_000), `k = ${k}`).toBeLessThan(0.03);
    }
  });

  it('guessing scores about the same as skipping', () => {
    const rng = createRng(7);
    const guesses = many(10_000, () => ans(rng.next() < 0.25 ? 'correct' : 'wrong', 3));
    const skips = many(10_000, () => ans('skip', 3));
    expect(components(guesses)!.accuracy).toBeLessThan(0.03);
    expect(components(skips)!.accuracy).toBe(0);
  });
});

describe('reference time tuning', () => {
  it('uses the design estimate until 20 own correct answers, then their median', () => {
    expect(referenceTime(9000, Array(19).fill(4000))).toEqual({ ms: 9000, source: 'design-estimate' });
    expect(referenceTime(9000, [...Array(10).fill(4000), ...Array(10).fill(6000)])).toEqual({ ms: 5000, source: 'own-median' });
    expect(referenceTime(9000, [...Array(19).fill(4000), Number.NaN, -3])).toEqual({ ms: 9000, source: 'design-estimate' });
  });
});

describe('assessment scoring (§7)', () => {
  const cat = (outcomes: AnswerOutcome[]) => outcomes.map((o, i) => ans(o, (i + 1) as Level));

  it('category score: perfect 100, all wrong 0', () => {
    expect(categoryScore(cat(['correct', 'correct', 'correct', 'correct', 'correct']))).toBeCloseTo(100, 9);
    expect(categoryScore(cat(['wrong', 'wrong', 'wrong', 'wrong', 'wrong']))).toBe(0);
    expect(categoryScore([])).toBeNull();
  });

  it('baseline level = clamp(round_half_down(Σc), 1, 5)', () => {
    const c = (right: number, wrong: number, k = 4) => [...Array(right).fill(1), ...Array(wrong).fill(creditOf('wrong', k))];
    expect(baselineLevel(c(5, 0))).toBe(5);
    expect(baselineLevel(c(4, 1))).toBe(4); // 3.67
    expect(baselineLevel(c(3, 2))).toBe(2); // 2.33
    expect(baselineLevel(c(2, 3))).toBe(1);
    expect(baselineLevel(c(0, 5))).toBe(1);
    expect(baselineLevel([1, 1, 0.5, 0, 0])).toBe(2); // exactly 2.5 rounds down
    expect(baselineLevel([1, 1, 1, 0.5, 0])).toBe(3); // exactly 3.5 rounds down
  });
});
