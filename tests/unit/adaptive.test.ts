import { describe, expect, it } from 'vitest';
import {
  decide,
  eligible,
  initialState,
  levelWindow,
  maxPerCategory,
  pickFromPool,
  recentAccuracy,
  selectionWeight,
  type AdaptiveConfig,
} from '@/domain/adaptive';
import type { AnswerOutcome, AnswerRecord, Level, LevelStateRecord } from '@/domain/types';

const T_REF = 10_000;
const config: AdaptiveConfig = { tRefMs: () => T_REF };
const DAY = 86_400_000;

interface Spec {
  o: AnswerOutcome;
  /** time ratio t/T_ref (default 1.0) */
  r?: number;
  /** options count (default 4; 0 = free entry) */
  k?: number;
}
const C = (r = 1): Spec => ({ o: 'correct', r });
const W = (k = 4, r = 1): Spec => ({ o: 'wrong', r, k });
const S: Spec = { o: 'skip' };
const T: Spec = { o: 'timeout' };

let clock = 1_000;
/** Answers in `category` at `level`, after `after`, one second apart. */
function answers(specs: Spec[], level: Level, after = clock, category: AnswerRecord['category'] = 'logical'): AnswerRecord[] {
  return specs.map((s, i) => {
    const ts = after + (i + 1) * 1000;
    clock = Math.max(clock, ts);
    return {
      id: `a${ts}`,
      sessionId: 's',
      puzzleId: `p${ts}`,
      signature: 'sig',
      category,
      subtype: 'x',
      level,
      outcome: s.o,
      optionsCount: s.k ?? 4,
      responseMs: s.o === 'timeout' ? 60_000 : s.o === 'skip' ? 0 : (s.r ?? 1) * T_REF,
      timestamp: ts,
    };
  });
}
const state = (level: Level, floor?: Level, changedAt = 0, floorDownWindows = 0): LevelStateRecord => ({ category: 'logical', level, changedAt, floorDownWindows, ...(floor ? { floor } : {}) });
const run = (specs: Spec[], st: LevelStateRecord) => {
  const h = answers(specs, st.level, st.changedAt);
  return decide(h, st, config, clock + 1);
};
const rep = <X,>(n: number, x: X): X[] => Array(n).fill(x);

describe('rule 1: minimum evidence', () => {
  it('stays with fewer than 6 presented items, whatever they are', () => {
    for (let n = 0; n < 6; n++) {
      expect(run(rep(n, C()), state(3)).ruleId).toBe('insufficient');
      expect(run(rep(n, W()), state(3)).ruleId).toBe('insufficient');
    }
    expect(run(rep(4, C()), state(3)).reason).toBe('4 of 6 answers needed at this level.');
  });

  it('one answer never changes the level: 5 → 6 items is the first possible change', () => {
    expect(run(rep(5, C()), state(3)).decision).toBe('stay');
    expect(run(rep(6, C()), state(3)).decision).toBe('up');
  });

  it('the window holds only this level, since the last change, capped at 8', () => {
    const st = state(3, undefined, 50_000);
    const old = answers(rep(5, W()), 3, 10_000); // before the change
    const other = answers(rep(5, W()), 2, 60_000); // other level
    const otherCat = answers(rep(5, W()), 3, 70_000, 'numerical');
    const cur = answers([...rep(4, W()), ...rep(8, C())], 3, 80_000);
    const w = levelWindow([...old, ...other, ...otherCat, ...cur], st);
    expect(w).toHaveLength(8);
    expect(w.every((a) => a.outcome === 'correct')).toBe(true);
  });
});

describe('rule 2: down-accuracy (A ≤ 0.40)', () => {
  it('A exactly 0.40 steps down', () => {
    // 3 right + 3 wrong with 6 options: (3 − 0.6) / 6 = 0.40
    const d = run([C(), W(6), C(), W(6), C(), W(6)], state(3));
    expect(d.metrics.accuracy).toBeCloseTo(0.4, 9);
    expect(d.decision).toBe('down');
    expect(d.ruleId).toBe('down-accuracy');
    expect(d.next.level).toBe(2);
  });

  it('A just above 0.40 does not', () => {
    // free entry: 3 right + 4 wrong = 3/7 = 0.43, and the last 3 are not all wrong
    const d = run([W(0), W(0), W(0), C(), W(0), C(), C()], state(3));
    expect(d.metrics.accuracy).toBeCloseTo(3 / 7, 9);
    expect(d.decision).toBe('stay');
  });

  it('skips count as presented items with c = 0', () => {
    const d = run([C(), C(), S, S, S, S], state(3)); // 2/6 = 0.33
    expect(d.ruleId).toBe('down-accuracy');
  });
});

describe('rule 3: down-streak', () => {
  it('the last 3 wrong or timed out steps down even when A > 0.40', () => {
    const d = run([C(), C(), C(), C(), C(), W(), T, W()], state(3)); // (5 − 2/3)/8 = 0.54
    expect(d.metrics.accuracy).toBeGreaterThan(0.4);
    expect(d.ruleId).toBe('down-streak');
    expect(d.decision).toBe('down');
  });

  it('a skip breaks the streak', () => {
    const d = run([C(), C(), C(), C(), C(), W(), S, W()], state(3));
    expect(d.ruleId).not.toBe('down-streak');
  });
});

describe('rule 4: fast-inaccurate', () => {
  it('time ratio < 0.5 and A < 0.60 → stay, relax timers, slow-down tip', () => {
    // control: fast, but A = (5 − 2/3)/7 = 0.62 is not "inaccurate"
    const d = run([C(0.3), C(0.3), C(0.3), C(0.3), W(4, 0.3), W(4, 0.3), C(0.3)], state(3));
    expect(d.ruleId).not.toBe('fast-inaccurate');
    // fast, and 0.40 < A < 0.60
    const e = run([C(0.3), C(0.3), C(0.3), C(0.3), W(4, 0.3), W(4, 0.3), C(0.3), W(4, 0.3)], state(3)); // (5 − 1)/8 = 0.5
    expect(d.metrics.accuracy).toBeGreaterThanOrEqual(0.6);
    expect(e.metrics.accuracy).toBeCloseTo(0.5, 9);
    expect(e.ruleId).toBe('fast-inaccurate');
    expect(e.decision).toBe('stay');
    expect(e.actions).toEqual(['relax-timers', 'tip-slow-down']);
  });

  it('time ratio exactly 0.5 is not "fast"', () => {
    const e = run([C(0.5), C(0.5), C(0.5), C(0.5), W(4, 0.5), W(4, 0.5), C(0.5), W(4, 0.5)], state(3));
    expect(e.ruleId).toBe('stay');
  });
});

describe('rule 5: slow-accurate', () => {
  it('A ≥ 0.80 and time ratio > 1.5 → stay with extra practice', () => {
    const d = run(rep(6, C(1.6)), state(3));
    expect(d.ruleId).toBe('slow-accurate');
    expect(d.actions).toEqual(['extra-practice']);
  });

  it('time ratio exactly 1.5 is not "slow" (but too slow to step up)', () => {
    expect(run(rep(6, C(1.5)), state(3)).ruleId).toBe('stay');
  });
});

describe('rule 6: up', () => {
  it('A exactly 0.80 with time ratio exactly 1.2 steps up', () => {
    // 5 right + 1 wrong with 6 options: (5 − 0.2)/6 = 0.80
    const d = run([C(1.2), C(1.2), W(6, 1.2), C(1.2), C(1.2), C(1.2)], state(3));
    expect(d.metrics.accuracy).toBeCloseTo(0.8, 9);
    expect(d.decision).toBe('up');
    expect(d.next.level).toBe(4);
    expect(d.reason).toBe('Moved up to Advanced: 5 of 6 correct (chance-corrected 0.80), median time 1.2× target.');
  });

  it('A just below 0.80 does not', () => {
    expect(run([C(), C(), W(), C(), C(), C()], state(3)).decision).toBe('stay'); // 0.78
  });

  it('time ratio above 1.2 does not', () => {
    expect(run(rep(6, C(1.25)), state(3)).decision).toBe('stay');
  });

  it('never goes above Expert', () => {
    const d = run(rep(8, C()), state(5));
    expect(d.ruleId).toBe('at-max');
    expect(d.next.level).toBe(5);
  });

  it('cannot fire with fewer than 4 answered or 2+ misses in the last 4 (enforced, and implied by A ≥ 0.80)', () => {
    // with ≤3 answered in ≥6 items, A ≤ 0.5; with 2 misses in a window ≤ 8, A ≤ 0.75
    expect(run([C(), C(), C(), S, S, S], state(3)).decision).not.toBe('up');
    expect(run([C(), C(), C(), C(), C(), C(), W(0), T], state(3)).decision).not.toBe('up');
  });

  it('resets the window: 6 new items are needed before the next change', () => {
    const st = state(2);
    const first = answers(rep(6, C()), 2, 0);
    const d1 = decide(first, st, config, clock + 1);
    expect(d1.next.level).toBe(3);
    const more = answers(rep(5, C()), 3, d1.next.changedAt);
    expect(decide([...first, ...more], d1.next, config, clock + 1).ruleId).toBe('insufficient');
    const sixth = answers([C()], 3, clock);
    expect(decide([...first, ...more, ...sixth], d1.next, config, clock + 1).decision).toBe('up');
  });
});

describe('rule 7 and conflicts', () => {
  it('otherwise stays, quoting the metrics', () => {
    const d = run([C(), C(), W(), C(), W(), C(), C()], state(3));
    expect(d.ruleId).toBe('stay');
    expect(d.reason).toMatch(/^Staying at Intermediate: 5 of 7 correct \(chance-corrected 0\.62\), median time 1\.0× target\.$/);
  });

  it('every mixed window of 6–8 items obeys the rule order (down beats hold beats up)', () => {
    const kinds: Spec[] = [C(), W(), S, T, C(0.3), C(1.7)];
    let checked = 0;
    for (const len of [6, 7]) {
      const total = kinds.length ** len;
      for (let code = 0; code < total; code++) {
        const specs: Spec[] = [];
        for (let i = 0, x = code; i < len; i++, x = Math.floor(x / kinds.length)) specs.push(kinds[x % kinds.length]!);
        const d = run(specs, state(3));
        const A = d.metrics.accuracy!;
        const last3 = specs.slice(-3).every((s) => s.o === 'wrong' || s.o === 'timeout');
        const down = A <= 0.4 + 1e-9 || last3;
        if (down) expect(d.decision, JSON.stringify(specs)).toBe('down');
        if (d.decision === 'up') {
          expect(down).toBe(false);
          expect(A).toBeGreaterThanOrEqual(0.8 - 1e-9);
          expect(d.metrics.answered).toBeGreaterThanOrEqual(4);
          expect(d.metrics.missesInLast4).toBeLessThanOrEqual(1);
          expect(d.metrics.timeRatio!).toBeLessThanOrEqual(1.2 + 1e-9);
        }
        if (d.ruleId === 'fast-inaccurate' || d.ruleId === 'slow-accurate') expect(down).toBe(false);
        checked++;
      }
    }
    expect(checked).toBe(6 ** 6 + 6 ** 7);
  }, 120_000);

  it('is pure: same inputs give the same output and inputs are not mutated', () => {
    const st = Object.freeze(state(3));
    const h = answers(rep(6, C()), 3, 0).map((a) => Object.freeze(a));
    Object.freeze(h);
    const a = decide(h, st, config, 99_999_999);
    const b = decide(h, st, config, 99_999_999);
    expect(a).toEqual(b);
  });
});

describe('assessment floor and escape valve', () => {
  it('baseline sets the start level and a floor one below; no assessment starts at Easy with no floor', () => {
    expect(initialState('logical', 3, 5)).toEqual({ category: 'logical', level: 3, floor: 2, changedAt: 5, floorDownWindows: 0 });
    expect(initialState('logical', 1, 5).floor).toBe(1);
    expect(initialState('logical', null, 5)).toEqual({ category: 'logical', level: 2, changedAt: 5, floorDownWindows: 0 });
  });

  it('steps down to the floor but not below it', () => {
    const d = run(rep(6, W()), state(3, 2));
    expect(d.decision).toBe('down');
    expect(d.next.level).toBe(2);
    const e = run(rep(6, W()), state(2, 2));
    expect(e.decision).toBe('stay');
    expect(e.ruleId).toBe('at-floor');
    expect(e.reason).toMatch(/^At your floor, Easy, based on your assessment/);
    expect(e.next.floorDownWindows).toBe(1);
    expect(e.next.changedAt).toBeGreaterThan(0); // a fresh window starts
  });

  it('no floor: steps down to Beginner and no further', () => {
    expect(run(rep(6, W()), state(2)).next.level).toBe(1);
    expect(run(rep(6, W()), state(1)).ruleId).toBe('at-min');
  });

  it('escape valve: the down condition for 2 consecutive full windows (≥12 items) drops the floor', () => {
    const st0 = state(2, 2);
    const w1 = answers(rep(6, W()), 2, 0);
    const d1 = decide(w1, st0, config, clock + 1);
    expect(d1.ruleId).toBe('at-floor');
    // the first window's answers no longer count; 5 new bad answers are not enough
    const w2a = answers(rep(5, W()), 2, d1.next.changedAt);
    expect(decide([...w1, ...w2a], d1.next, config, clock + 1).ruleId).toBe('insufficient');
    const w2b = answers([W()], 2, clock);
    const d2 = decide([...w1, ...w2a, ...w2b], d1.next, config, clock + 1);
    expect(d2.ruleId).toBe('floor-escape');
    expect(d2.decision).toBe('down');
    expect(d2.next).toMatchObject({ level: 1, floor: 1, floorDownWindows: 0 });
    expect(d2.reason).toMatch(/floor dropped to Beginner/);
    expect(w1.length + w2a.length + w2b.length).toBeGreaterThanOrEqual(12);
  });

  it('a good full window in between resets the count (windows must be consecutive)', () => {
    const d1 = run(rep(6, W()), state(2, 2));
    expect(d1.next.floorDownWindows).toBe(1);
    const d2 = run([C(), C(), W(), C(), C(), C(), W(), C()], d1.next);
    expect(d2.next.floorDownWindows).toBe(0);
    const d3 = run(rep(6, W()), { ...d2.next, changedAt: clock });
    expect(d3.ruleId).toBe('at-floor');
    expect(d3.next.floorDownWindows).toBe(1);
  });

  it('an insufficient window keeps the count', () => {
    const d = run(rep(3, W()), state(2, 2, 0, 1));
    expect(d.ruleId).toBe('insufficient');
    expect(d.next.floorDownWindows).toBe(1);
  });
});

describe('selection weight and recent accuracy', () => {
  it('recent accuracy: last 20 answers, chance-corrected; 0.5 with fewer than 5', () => {
    expect(recentAccuracy(answers(rep(4, C()), 3))).toBe(0.5);
    expect(recentAccuracy(answers(rep(5, C()), 3))).toBe(1);
    expect(recentAccuracy([...answers(rep(30, W()), 3), ...answers(rep(20, C()), 1)])).toBe(1);
    expect(recentAccuracy(answers([C(), W(), W(), W(), S, S], 3))).toBe(0); // 1 − 3·⅓ = 0
    expect(recentAccuracy(answers([W(), W(), W(), W(), W(), W()], 3))).toBe(0); // clamped at 0
  });

  it('weight = 1 + 2(1 − A) + 0.5·min(days, 3) − 0.5·times, floor 0.25', () => {
    expect(selectionWeight(0.5, null, 0)).toBe(3.5); // never practised
    expect(selectionWeight(1, 0, 0)).toBe(1);
    expect(selectionWeight(0, 10, 0)).toBe(4.5);
    expect(selectionWeight(1, 0, 1)).toBe(0.5);
    expect(selectionWeight(1, 0, 5)).toBe(0.25);
  });

  it('caps a category at 30 % of a workout', () => {
    expect(maxPerCategory(10)).toBe(3);
    expect(maxPerCategory(12)).toBe(3);
    expect(maxPerCategory(2)).toBe(1);
  });
});

describe('repeat limits', () => {
  const now = 100 * DAY;
  const p = { id: 'x', signature: 'sig-x' };
  const fillers = (n: number, at: number) => Array.from({ length: n }, (_, i) => ({ puzzleId: `f${i}`, timestamp: at + i }));

  it('blocks a puzzle within the last 50 shown, even if older than 7 days', () => {
    const shown = [{ puzzleId: 'x', timestamp: now - 30 * DAY }, ...fillers(49, now - 20 * DAY)];
    expect(eligible(p, shown, new Set(), now)).toBe(false);
    expect(eligible(p, [...shown, ...fillers(1, now - DAY)].map((s, i) => (i === shown.length ? { ...s, puzzleId: 'g' } : s)), new Set(), now)).toBe(true);
  });

  it('blocks a puzzle seen within 7 days, even if 50+ puzzles ago', () => {
    const shown = [{ puzzleId: 'x', timestamp: now - 6 * DAY }, ...fillers(80, now - 5 * DAY)];
    expect(eligible(p, shown, new Set(), now)).toBe(false);
    const later = [{ puzzleId: 'x', timestamp: now - 8 * DAY }, ...fillers(80, now - 5 * DAY)];
    expect(eligible(p, later, new Set(), now)).toBe(true);
  });

  it('never repeats a structure signature within one session', () => {
    expect(eligible(p, [], new Set(['sig-x']), now)).toBe(false);
  });

  it('when the pool runs out, reuses the least-recently-seen item and flags it', () => {
    const pool = [
      { id: 'a', signature: 'sa' },
      { id: 'b', signature: 'sb' },
    ];
    const shown = [
      { puzzleId: 'b', timestamp: now - 2 * DAY },
      { puzzleId: 'a', timestamp: now - DAY },
    ];
    expect(pickFromPool(pool, shown, new Set(), now)).toEqual({ puzzle: pool[1], reused: true });
    expect(pickFromPool(pool, [], new Set(), now)).toEqual({ puzzle: pool[0], reused: false });
    expect(pickFromPool(pool, shown, new Set(['sa', 'sb']), now)).toBeNull();
  });
});
