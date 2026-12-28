// Phase 7 insights: streak day boundaries, every achievement condition,
// recommendation reasons vs their data, dashboard totals and the stored records.
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, isPerfectSession, levelsReached, masteryAccuracy, metAchievements } from '@/domain/achievements';
import { categoryAccuracy, lastSessions, levelSeries, periodKey, scoreHistory, scoreSeries, timeRatioSeries, totals } from '@/domain/analytics';
import { accuracyOf, recommend, weeklySummary } from '@/domain/recommendations';
import { scoreRecord } from '@/domain/session';
import { addDays, countedDays, daysThisWeek, streakOf } from '@/domain/streaks';
import type { AnswerOutcome, AnswerRecord, CategoryId, Level, SessionRecord } from '@/domain/types';
import { memoryRepository } from '@/persistence/repository';
import { updateProgress } from '@/lib/insights';

const DAY = 86_400_000;
const T0 = new Date(2026, 5, 10, 12, 0, 0).getTime(); // local noon, 10 June 2026

let seq = 0;
function ans(p: Partial<AnswerRecord> & { outcome?: AnswerOutcome } = {}): AnswerRecord {
  seq += 1;
  return {
    id: p.id ?? `s#${String(seq).padStart(5, '0')}`,
    sessionId: 's',
    puzzleId: `p${seq}`,
    signature: `sig${seq}`,
    category: 'logical',
    subtype: 'sub',
    level: 3,
    outcome: 'correct',
    optionsCount: 4,
    responseMs: 10_000,
    timestamp: T0 + seq,
    ...p,
  };
}
const many = (n: number, p: Partial<AnswerRecord> = {}) => Array.from({ length: n }, () => ans(p));

function sess(p: Partial<SessionRecord> = {}): SessionRecord {
  return { id: `x${++seq}`, kind: 'workout', status: 'complete', startedAt: T0, endedAt: T0, itemIds: [], position: 0, decisions: [], ...p };
}
const localAt = (y: number, m: number, d: number, h = 12, min = 0, s = 0, ms = 0) => new Date(y, m - 1, d, h, min, s, ms).getTime();

// ---------- streaks ----------

describe('streaks: day boundaries', () => {
  it('calendar arithmetic crosses month, year, leap day and DST dates', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09'); // US DST start
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30'); // EU DST start
    expect(addDays('2026-11-01', -1)).toBe('2026-10-31');
  });

  it('a day is the local date of completion: 23:59:59.999 and 00:00:00.000 are different days', () => {
    const late = sess({ endedAt: localAt(2026, 6, 10, 23, 59, 59, 999) });
    const early = sess({ endedAt: localAt(2026, 6, 11, 0, 0, 0, 0) });
    expect(countedDays([late, early])).toEqual(['2026-06-10', '2026-06-11']);
    expect(streakOf(countedDays([late, early]), '2026-06-11')).toEqual({ current: 2, longest: 2, lastDate: '2026-06-11' });
  });

  it('the completion date counts, not the start date', () => {
    const s = sess({ startedAt: localAt(2026, 6, 10, 23, 50), endedAt: localAt(2026, 6, 11, 0, 5) });
    expect(countedDays([s])).toEqual(['2026-06-11']);
  });

  it('only completed workouts and practice sessions count', () => {
    const days = countedDays([
      sess({ kind: 'assessment', endedAt: localAt(2026, 6, 1) }),
      sess({ status: 'incomplete', endedAt: localAt(2026, 6, 2) }),
      sess({ status: 'in-progress', endedAt: undefined }),
      sess({ kind: 'practice', endedAt: localAt(2026, 6, 3) }),
      sess({ kind: 'workout', endedAt: localAt(2026, 6, 4) }),
    ]);
    expect(days).toEqual(['2026-06-03', '2026-06-04']);
  });

  it('current streak ends today or yesterday; longest is kept (grace rule S2)', () => {
    // 1 June 2026 is a Monday; 4 June is that week's rest day, so it bridges the run.
    const d = ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-05', '2026-06-06'];
    expect(streakOf(d, '2026-06-06')).toMatchObject({ current: 5, longest: 5 });
    expect(streakOf(d, '2026-06-07')).toMatchObject({ current: 5, longest: 5 }); // yesterday still counts
    expect(streakOf(d, '2026-06-08')).toMatchObject({ current: 0, longest: 5 }); // 7 June missed, rest day already used
    expect(streakOf([], '2026-06-08')).toEqual({ current: 0, longest: 0 });
  });

  describe('forgiving streak', () => {
    // 28 December 2026 is a Monday.
    it('one rest day bridges', () => {
      expect(streakOf(['2026-12-28', '2026-12-29', '2026-12-31'], '2026-12-31')).toMatchObject({ current: 3, longest: 3 });
    });
    it('a second rest day in one week breaks', () => {
      expect(streakOf(['2026-12-28', '2026-12-30', '2027-01-01'], '2027-01-01')).toMatchObject({ current: 1, longest: 2 });
    });
    it('rest days in different weeks both bridge', () => {
      expect(streakOf(['2027-01-02', '2027-01-04', '2027-01-06'], '2027-01-06').current).toBe(3);
    });
    it('two missed days in a row break', () => {
      expect(streakOf(['2027-01-02', '2027-01-05'], '2027-01-05').current).toBe(1);
    });
    it('today pending after a rest day', () => {
      expect(streakOf(['2026-12-28', '2026-12-29'], '2026-12-31').current).toBe(2);
      expect(streakOf(['2026-12-28', '2026-12-29'], '2027-01-01').current).toBe(0);
      expect(streakOf(['2026-12-28', '2026-12-30'], '2027-01-01').current).toBe(0);
    });
  });

  it('daysThisWeek counts Monday to today only', () => {
    expect(daysThisWeek(['2026-12-27', '2026-12-28', '2026-12-30', '2026-12-30'], '2026-12-30')).toBe(2);
    expect(daysThisWeek(['2026-12-28', '2027-01-04'], '2027-01-03')).toBe(1);
  });

  it('a run across month and year ends counts continuously', () => {
    expect(streakOf(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01').current).toBe(3);
    expect(streakOf(['2026-02-27', '2026-02-28', '2026-03-01'], '2026-03-01').current).toBe(3);
  });

  it('two sessions on one day count once, and a clock moved backwards never double-counts', () => {
    const a = sess({ endedAt: localAt(2026, 6, 10, 9) });
    const b = sess({ endedAt: localAt(2026, 6, 10, 18) });
    expect(countedDays([a, b])).toEqual(['2026-06-10']);
    // Clock set back a day: a session "completed" on the 9th after one on the 10th.
    const back = sess({ endedAt: localAt(2026, 6, 9, 8) });
    const days = countedDays([a, b, back]);
    expect(days).toEqual(['2026-06-09', '2026-06-10']);
    // "Today" is now the 9th, before the newest counted day: the run is kept, not doubled.
    expect(streakOf(days, '2026-06-09')).toMatchObject({ current: 2, longest: 2 });
    expect(streakOf([...days, ...days], '2026-06-10')).toMatchObject({ current: 2, longest: 2 });
  });
});

// ---------- achievements ----------

describe('achievements: every condition', () => {
  const ids = (answers: AnswerRecord[], sessions: SessionRecord[] = [], currentStreak = 0) => metAchievements({ answers, sessions, currentStreak });

  it('every defined achievement is evaluated', () => {
    expect(ACHIEVEMENTS.map((a) => a.id).sort()).toEqual(
      ['expert-challenger', 'first-puzzle', 'logic-master', 'memory-champion', 'perfect-accuracy', 'puzzles-10', 'puzzles-100', 'spatial-thinker', 'streak-30', 'streak-7'].sort(),
    );
  });

  it('nothing is met with no data', () => {
    expect(ids([]).size).toBe(0);
  });

  it('First Puzzle: one answered item; a skip or timeout alone does not count', () => {
    expect(ids([ans({ outcome: 'skip' }), ans({ outcome: 'timeout' })]).has('first-puzzle')).toBe(false);
    expect(ids([ans({ outcome: 'wrong' })]).has('first-puzzle')).toBe(true);
  });

  it('10 / 100 Puzzles exclude skips and timeouts', () => {
    const nine = [...many(9, { outcome: 'wrong' }), ...many(5, { outcome: 'skip' }), ...many(5, { outcome: 'timeout' })];
    expect(ids(nine).has('puzzles-10')).toBe(false);
    expect(ids([...nine, ans()]).has('puzzles-10')).toBe(true);
    expect(ids(many(99)).has('puzzles-100')).toBe(false);
    expect(ids(many(100)).has('puzzles-100')).toBe(true);
  });

  it('7-Day / 30-Day Streak use the current streak', () => {
    expect(ids([], [], 6).has('streak-7')).toBe(false);
    expect(ids([], [], 7).has('streak-7')).toBe(true);
    expect(ids([], [], 29).has('streak-30')).toBe(false);
    expect(ids([], [], 30)).toEqual(new Set(['streak-7', 'streak-30']));
  });

  it('Perfect Accuracy: a complete session of ≥ 10 items, all correct', () => {
    const mk = (n: number, outcomes: AnswerOutcome[], status: SessionRecord['status'] = 'complete') => {
      const s = sess({ status, itemIds: Array.from({ length: n }, (_, i) => `i${i}`) });
      const xs = outcomes.map((o) => ans({ sessionId: s.id, outcome: o }));
      return { s, xs };
    };
    const ok = mk(10, Array(10).fill('correct'));
    expect(isPerfectSession(ok.s, ok.xs)).toBe(true);
    expect(ids(ok.xs, [ok.s]).has('perfect-accuracy')).toBe(true);
    const nine = mk(9, Array(9).fill('correct'));
    expect(isPerfectSession(nine.s, nine.xs)).toBe(false);
    for (const bad of ['wrong', 'skip', 'timeout'] as const) {
      const one = mk(10, [...Array(9).fill('correct'), bad]);
      expect(isPerfectSession(one.s, one.xs)).toBe(false);
    }
    const open = mk(10, Array(10).fill('correct'), 'incomplete');
    expect(isPerfectSession(open.s, open.xs)).toBe(false);
  });

  const masteryCases: [string, CategoryId][] = [
    ['logic-master', 'logical'],
    ['memory-champion', 'memory'],
    ['spatial-thinker', 'spatial'],
  ];
  for (const [id, cat] of masteryCases) {
    it(`${id}: last 20 answers at level ≥ 4 in ${cat} with chance-corrected A ≥ 0.80`, () => {
      // 17 correct + 3 wrong (4 options): (17 − 1) / 20 = 0.80 exactly → met.
      const at080 = [...many(17, { category: cat, level: 4 }), ...many(3, { category: cat, level: 5, outcome: 'wrong' })];
      expect(masteryAccuracy(at080, cat)).toBeCloseTo(0.8, 12);
      expect(ids(at080).has(id)).toBe(true);
      // 16 correct + 4 wrong: (16 − 4/3) / 20 = 0.733 → not met.
      const below = [...many(16, { category: cat, level: 4 }), ...many(4, { category: cat, level: 4, outcome: 'wrong' })];
      expect(ids(below).has(id)).toBe(false);
      // 19 qualifying answers: not enough, whatever the accuracy.
      expect(ids(many(19, { category: cat, level: 5 })).has(id)).toBe(false);
      // Level-3 answers and other categories are ignored.
      expect(ids([...many(19, { category: cat, level: 4 }), ...many(10, { category: cat, level: 3 }), ...many(10, { category: 'verbal', level: 5 })]).has(id)).toBe(false);
      // Only the LAST 20 count: older wrong answers then 20 correct → met; 20 correct then 5 wrong → not.
      expect(ids([...many(10, { category: cat, level: 4, outcome: 'wrong' }), ...many(20, { category: cat, level: 4 })]).has(id)).toBe(true);
      expect(ids([...many(20, { category: cat, level: 4 }), ...many(5, { category: cat, level: 4, outcome: 'wrong' })]).has(id)).toBe(false);
    });
  }

  it('Expert Challenger: 10 correct answers at Expert level, any category', () => {
    const nine = [...many(5, { level: 5, category: 'math' }), ...many(4, { level: 5, category: 'verbal' }), ...many(5, { level: 5, outcome: 'wrong' }), ...many(5, { level: 4 })];
    expect(ids(nine).has('expert-challenger')).toBe(false);
    expect(ids([...nine, ans({ level: 5, category: 'speed' })]).has('expert-challenger')).toBe(true);
  });
});

// ---------- recommendations ----------

describe('recommendations: reasons match the data', () => {
  const now = T0 + 1000 * DAY;
  // n answers in a category, `correct` of them correct and the rest wrong (4 options), within the window.
  const cat = (category: CategoryId, n: number, correct: number, extra: Partial<AnswerRecord> = {}) =>
    Array.from({ length: n }, (_, i) => ans({ category, outcome: i < correct ? 'correct' : 'wrong', timestamp: now - DAY - i, ...extra }));

  it('no answers → no recommendations', () => {
    expect(recommend({ answers: [], sessions: [], levels: {}, now })).toEqual([]);
  });

  it('weak and strong use chance-corrected A vs the mean, with the numbers in the reason', () => {
    const answers = [
      ...cat('spatial', 20, 11), // (11 − 9/3)/20 = 0.40
      ...cat('logical', 20, 17), // (17 − 1)/20 = 0.80
      ...cat('verbal', 20, 20), // 1.00
    ];
    const mean = (0.4 + 0.8 + 1.0) / 3; // 0.733
    const recs = recommend({ answers, sessions: [], levels: { spatial: 2, verbal: 5 }, now });
    const weak = recs.find((r) => r.id === 'weak-spatial')!;
    expect(weak.text).toBe(`Spatial reasoning 40 % vs your average ${Math.round(mean * 100)} % → practise Spatial reasoning at Easy. Daily workouts already choose weaker categories more often.`);
    expect(weak.reason).toContain('11 of 20 correct, 40 %');
    expect(weak.reason).toContain('mean of 3 categories');
    const strong = recs.find((r) => r.id === 'strong-verbal')!;
    expect(strong.text).toContain('Verbal reasoning 100 % vs your average 73 %');
    expect(strong.text).toContain('at Expert');
    expect(recs.some((r) => r.id === 'weak-logical' || r.id === 'strong-logical')).toBe(false); // 0.80 is within 15 points
    // Each stated percentage recomputes from the raw answers.
    expect(Math.round(accuracyOf(answers.filter((a) => a.category === 'spatial')).accuracy * 100)).toBe(40);
  });

  it('the 15-point threshold is inclusive and needs ≥ 10 answers per category', () => {
    // Free entry (no chance penalty): A = 0.55 and 0.85, mean 0.70, both gaps exactly 15 points → both count.
    const exact = [...cat('math', 20, 11, { optionsCount: 0 }), ...cat('critical', 20, 17, { optionsCount: 0 })];
    expect(accuracyOf(exact.filter((a) => a.category === 'math')).accuracy).toBeCloseTo(0.55, 12);
    const recs = recommend({ answers: exact, sessions: [], levels: {}, now });
    expect(recs.map((r) => r.id)).toEqual(expect.arrayContaining(['weak-math', 'strong-critical']));
    // One more correct math answer (0.60 vs mean 0.725): 12.5 points → neither.
    const near = [...cat('math', 20, 12, { optionsCount: 0 }), ...cat('critical', 20, 17, { optionsCount: 0 })];
    expect(recommend({ answers: near, sessions: [], levels: {}, now }).some((r) => r.kind === 'weak' || r.kind === 'strong')).toBe(false);
    // Nine answers: not eligible, reported as insufficient with the exact count missing.
    const r2 = recommend({ answers: [...cat('math', 9, 0), ...cat('critical', 10, 10)], sessions: [], levels: {}, now });
    expect(r2.some((r) => r.id === 'weak-math')).toBe(false);
    expect(r2.find((r) => r.id === 'insufficient-math')!.text).toBe('Not enough data yet: 1 more puzzle in Mathematical reasoning.');
    expect(r2.find((r) => r.id === 'insufficient-verbal')!.text).toBe('Not enough data yet: 10 more puzzles in Verbal reasoning.');
  });

  it('only the last 30 days count', () => {
    const old = cat('spatial', 20, 0, { timestamp: now - 31 * DAY });
    const recs = recommend({ answers: [...old, ...cat('logical', 10, 10), ...cat('verbal', 10, 10)], sessions: [], levels: {}, now });
    expect(recs.some((r) => r.id === 'weak-spatial')).toBe(false);
    expect(recs.find((r) => r.id === 'insufficient-spatial')!.reason).toContain('0 puzzles in Spatial reasoning in the last 30 days');
  });

  it('exercise: the lowest-accuracy subtype of a weak category, at the current level', () => {
    const answers = [
      ...cat('spatial', 6, 6, { subtype: 'rotation' }),
      ...cat('spatial', 6, 0, { subtype: 'cube-net' }),
      ...cat('spatial', 2, 0, { subtype: 'tiny' }), // fewer than 3: ignored
      ...cat('verbal', 14, 14),
    ];
    const recs = recommend({ answers, sessions: [], levels: { spatial: 3 }, now });
    const ex = recs.find((r) => r.id === 'exercise-spatial')!;
    expect(ex.text).toBe('Exercise: Spatial reasoning, "cube-net" puzzles at Intermediate (your current level).');
    expect(ex.reason).toContain('0 of 6 correct, chance-corrected 0 %');
    expect(ex.reason).toContain('next lowest: "rotation" 100 %');
  });

  it('weekly summary compares the last 7 days with the 7 before', () => {
    const thisWeek = cat('logical', 10, 10, { timestamp: now - DAY, responseMs: 60_000 });
    const lastWeek = cat('logical', 10, 7, { timestamp: now - 8 * DAY, responseMs: 60_000 });
    const sessions = [sess({ kind: 'workout', endedAt: now - DAY }), sess({ kind: 'practice', endedAt: now - DAY })];
    const w = weeklySummary([...thisWeek, ...lastWeek], sessions, now)!;
    expect(w.text).toBe(
      'This week: 10 puzzles, 100 % accuracy, 10 min, 1 workout. Last week: 10 puzzles, 60 %, 10 min, 0 workouts. Up: Logical reasoning +40. Down: none.',
    );
    expect(weeklySummary([], [], now)).toBeNull();
  });
});

// ---------- analytics ----------

describe('dashboard totals and series', () => {
  it('totals come straight from the answers', () => {
    const xs = [ans({ outcome: 'correct', level: 1 }), ans({ outcome: 'wrong' }), ans({ outcome: 'skip' }), ans({ outcome: 'timeout', responseMs: 60_000 })];
    const entries = scoreHistory(xs, () => 60);
    const t = totals(entries);
    expect(t.puzzles).toBe(4);
    expect(t.answered).toBe(2);
    expect(t.rawAccuracy).toBe(0.25);
    expect(t.accuracy).toBeCloseTo((1 - 1 / 3) / 4, 8);
    expect(t.practiceMs).toBe(10_000 * 3 + 60_000);
    // Points equal the sum of per-answer points as scored at save time.
    const expected = xs.reduce((s, a) => s + scoreRecord(a, 60_000, 30_000).points, 0);
    expect(t.points).toBeCloseTo(expected, 9);
    expect(t.strongest).toBeNull(); // needs two categories with ≥ 10 answers
  });

  it('empty data gives zero totals, not placeholders', () => {
    expect(totals([])).toEqual({ puzzles: 0, answered: 0, accuracy: 0, rawAccuracy: 0, practiceMs: 0, points: 0, strongest: null, weakest: null });
    expect(scoreSeries([], 'day')).toEqual([]);
  });

  it('strongest and weakest need ≥ 10 answers each', () => {
    const xs = [...many(10, { category: 'math' }), ...many(10, { category: 'verbal', outcome: 'wrong' }), ...many(9, { category: 'speed', outcome: 'wrong' })];
    const t = totals(scoreHistory(xs, () => 60));
    expect(t.strongest!.category).toBe('math');
    expect(t.weakest!.category).toBe('verbal');
    expect(categoryAccuracy(xs).find((c) => c.category === 'speed')!.n).toBe(9);
  });

  it('T_ref switches to the own median after 20 correct answers of a subtype and level', () => {
    const xs = Array.from({ length: 22 }, (_, i) => ans({ responseMs: 4000, timestamp: T0 + i }));
    const e = scoreHistory(xs, () => 60);
    expect(e[19]!.tRefMs).toBe(30_000);
    expect(e[20]!.tRefMs).toBe(4000);
  });

  it('series bucket by local day, Monday-start week and month', () => {
    expect(periodKey('2026-06-10', 'week')).toBe('2026-06-08'); // Wednesday → Monday
    expect(periodKey('2026-06-14', 'week')).toBe('2026-06-08'); // Sunday → previous Monday
    expect(periodKey('2026-06-15', 'week')).toBe('2026-06-15');
    expect(periodKey('2026-06-10', 'month')).toBe('2026-06');
    const xs = [ans({ timestamp: localAt(2026, 6, 10, 9) }), ans({ timestamp: localAt(2026, 6, 11, 9) }), ans({ timestamp: localAt(2026, 7, 1, 9) })];
    const e = scoreHistory(xs, () => 60);
    expect(scoreSeries(e, 'day').map((p) => p.key)).toEqual(['2026-06-10', '2026-06-11', '2026-07-01']);
    expect(scoreSeries(e, 'month').map((p) => [p.key, p.n])).toEqual([
      ['2026-06', 2],
      ['2026-07', 1],
    ]);
    expect(timeRatioSeries(e).map((p) => p.value)).toEqual([10_000 / 30_000, 10_000 / 30_000, 10_000 / 30_000]);
  });

  it('level series keeps the level after each recorded decision', () => {
    const d = (at: number, level?: Level) => ({ category: 'logical' as const, decision: 'stay' as const, ruleId: 'r', reason: '', at, ...(level ? { level } : {}) });
    const s = sess({ decisions: [d(1, 2), d(2, 2), d(3, 3), d(4), d(5, 2)] });
    expect(levelSeries([s]).logical).toEqual([
      { at: 1, level: 2 },
      { at: 3, level: 3 },
      { at: 5, level: 2 },
    ]);
  });

  it('last sessions: newest first, at most 7', () => {
    const ss = Array.from({ length: 9 }, (_, i) => sess({ startedAt: T0 + i }));
    expect(lastSessions(ss).map((s) => s.startedAt)).toEqual([8, 7, 6, 5, 4, 3, 2].map((i) => T0 + i));
  });
});

// ---------- stored records ----------

describe('updateProgress stores derived records', () => {
  it('writes streak, unlocks achievements once and replaces stale recommendations', async () => {
    const repo = memoryRepository();
    const now = localAt(2026, 6, 12, 20);
    const s1 = sess({ id: 'w1', itemIds: Array.from({ length: 10 }, (_, i) => `i${i}`), endedAt: localAt(2026, 6, 11, 20) });
    const s2 = sess({ id: 'w2', kind: 'practice', endedAt: localAt(2026, 6, 12, 19) });
    await repo.putMany('sessions', [s1, s2]);
    await repo.putMany('answers', many(10, { sessionId: 'w1', timestamp: localAt(2026, 6, 11, 19) }));
    await repo.put('recommendations', { id: 'stale', kind: 'weak', text: 'old', reason: 'old', createdAt: 1 });

    const p = await updateProgress(repo, now);
    expect(p.streak).toEqual({ current: 2, longest: 2, lastDate: '2026-06-12' });
    expect(await repo.get('streaks', 'daily')).toEqual({ id: 'daily', current: 2, longest: 2, lastDate: '2026-06-12' });
    expect(p.unlocked.sort()).toEqual(['first-puzzle', 'perfect-accuracy', 'puzzles-10']);
    expect(await repo.get('recommendations', 'stale')).toBeUndefined();
    expect((await repo.getAll('recommendations')).every((r) => r.createdAt === now)).toBe(true);

    // A second call unlocks nothing new and keeps the first unlock time.
    const again = await updateProgress(repo, now + 1000);
    expect(again.unlocked).toEqual([]);
    expect((await repo.get('achievements', 'first-puzzle'))!.unlockedAt).toBe(now);
  });

  it('empty data stores an empty streak and nothing else', async () => {
    const repo = memoryRepository();
    const p = await updateProgress(repo, T0);
    expect(p.streak).toEqual({ current: 0, longest: 0 });
    expect(await repo.count('achievements')).toBe(0);
    expect(await repo.count('recommendations')).toBe(0);
  });
});

describe('levels reached (S2)', () => {
  const memAnswer = { id: 'm1', sessionId: 's', puzzleId: 'p', signature: 'g', category: 'memory', subtype: 't', level: 3, outcome: 'correct', optionsCount: 4, responseMs: 1000, timestamp: 1 } as AnswerRecord;
  const session = (level: Level): SessionRecord => ({
    id: `s${level}`, kind: 'practice', status: 'complete', startedAt: 1, itemIds: [], position: 0,
    decisions: [{ category: 'memory', decision: 'up', ruleId: 'r', reason: 'x', at: level, level }],
  });

  it('keeps the highest level ever reached; categories without answers are left out', () => {
    expect(levelsReached([memAnswer], [session(4)], { memory: 3, logical: 5 })).toEqual([{ category: 'memory', level: 4 }]);
  });
  it('uses the current level when no decision is recorded, and 2 when there is none', () => {
    expect(levelsReached([memAnswer], [], { memory: 3 })).toEqual([{ category: 'memory', level: 3 }]);
    expect(levelsReached([memAnswer], [], {})).toEqual([{ category: 'memory', level: 2 }]);
  });
});
