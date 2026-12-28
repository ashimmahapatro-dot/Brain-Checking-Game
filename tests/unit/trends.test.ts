import { describe, expect, it } from 'vitest';
import { trendDetail, trendOf, trends, trendTitle, trendTone, wilson } from '@/domain/trends';
import { CATEGORY_IDS, type AnswerOutcome, type AnswerRecord, type Level } from '@/domain/types';
import { makeAnswer } from '../fixtures/seed';

const BASE = 1_800_000_000_000;

function ans(i: number, outcome: AnswerOutcome, opts: { ms?: number; level?: Level; review?: true } = {}): AnswerRecord {
  return {
    ...makeAnswer(i),
    id: `t${String(i).padStart(4, '0')}`,
    category: 'pattern',
    level: opts.level ?? 2,
    outcome,
    responseMs: opts.ms ?? 5000,
    timestamp: BASE + i * 60_000,
    ...(opts.review ? { review: true as const } : {}),
  };
}

/** `n` answers starting at index `from`, the first `correct` of them correct. */
function block(from: number, n: number, correct: number, ms = 5000, level: Level = 2): AnswerRecord[] {
  return Array.from({ length: n }, (_, j) => ans(from + j, j < correct ? 'correct' : 'wrong', { ms, level }));
}

const improving = () => [...block(0, 20, 8), ...block(20, 20, 18)];

describe('wilson', () => {
  it('matches the Wilson score interval (z = 1.96)', () => {
    const a = wilson(18, 20);
    expect(a.low).toBeCloseTo(0.699, 4);
    expect(a.high).toBeCloseTo(0.9721, 4);
    const b = wilson(8, 20);
    expect(b.low).toBeCloseTo(0.2188, 4);
    expect(b.high).toBeCloseTo(0.6134, 4);
  });
  it('stays inside 0..1 at the ends and with no data', () => {
    expect(wilson(0, 20).low).toBe(0);
    expect(wilson(20, 20).high).toBe(1);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });
});

describe('trendOf', () => {
  it('improving when the ranges do not overlap', () => {
    const t = trendOf(improving(), 'pattern');
    expect(t).toMatchObject({ kind: 'improving', have: 40, level: 2 });
    expect(t.recent?.correct).toBe(18);
    expect(trendTitle(t)).toBe('Improving at Pattern recognition');
    expect(trendDetail(t)).toBe('Last 20 at Easy: 90 % correct (range 70–97 %). 20 before: 40 % (range 22–61 %).');
    expect(trendTone(t.kind)).toBe('good');
  });

  it('slower but more accurate when correct answers also take over 10 % longer', () => {
    const t = trendOf([...block(0, 20, 8, 7000), ...block(20, 20, 18, 9500)], 'pattern');
    expect(t.kind).toBe('slower-more-accurate');
    expect(trendTitle(t)).toBe('Slower but more accurate in Pattern recognition');
    expect(trendDetail(t).endsWith(' Median time of correct answers: 9.5 s, was 7.0 s.')).toBe(true);
    expect(trendTone(t.kind)).toBe('good');
  });

  it('steady when the ranges overlap', () => {
    const t = trendOf([...block(0, 20, 10), ...block(20, 20, 12)], 'pattern');
    expect(t.kind).toBe('steady');
    expect(trendTitle(t)).toBe('Steady in Pattern recognition');
    expect(trendTone(t.kind)).toBe('neutral');
  });

  it('lower when the recent range is clearly below', () => {
    const t = trendOf([...block(0, 20, 18), ...block(20, 20, 8)], 'pattern');
    expect(t.kind).toBe('lower');
    expect(trendTitle(t)).toBe('Fewer correct than before in Pattern recognition');
    expect(trendTone(t.kind)).toBe('warn');
  });

  it('compares within the current level only', () => {
    const t = trendOf([...block(0, 60, 30), ...block(60, 10, 5, 5000, 3)], 'pattern');
    expect(t).toMatchObject({ level: 3, have: 10, kind: 'not-enough-data' });
    expect(t.recent).toBeUndefined();
    expect(trendTitle(t)).toBe('Not enough data yet for Pattern recognition: 10 of 40 answers at Intermediate');
    expect(trendDetail(t)).toBe('Trends compare your last 20 answers with the 20 before, at one level.');
    expect(trendTone(t.kind)).toBe('neutral');
  });

  it('leaves out skips and review answers; timeouts count as not correct', () => {
    const skips = Array.from({ length: 30 }, (_, j) => ans(100 + j * 2, 'skip'));
    const reviews = Array.from({ length: 10 }, (_, j) => ans(200 + j, 'correct', { review: true }));
    const t = trendOf([...improving(), ...skips, ...reviews], 'pattern');
    expect(t).toMatchObject({ kind: 'improving', have: 40 });
    expect(t.recent?.correct).toBe(18);
    const timeouts = Array.from({ length: 20 }, (_, j) => ans(20 + j, 'timeout'));
    const u = trendOf([...block(0, 20, 8), ...timeouts], 'pattern');
    expect(u.recent).toMatchObject({ n: 20, correct: 0 });
    expect(u.recent?.medianCorrectMs).toBeNull();
  });

  it('an assessment after practice does not reset the trend (review fix)', () => {
    const practice = [...block(0, 20, 8, 5000, 3), ...block(20, 20, 18, 5000, 3)];
    // An assessment ends each category on its Expert item.
    const assessment = [1, 2, 3, 4, 5].map((lv, j) => ({ ...ans(100 + j, 'wrong', { level: lv as Level }), puzzleId: `assess-B-pattern-L${lv}` }));
    const t = trendOf([...practice, ...assessment], 'pattern', 3);
    expect(t).toMatchObject({ kind: 'improving', level: 3, have: 40 });
    expect(trendOf([...practice, ...assessment], 'pattern')).toMatchObject({ kind: 'improving', level: 3 });
  });

  it('uses the stored current level: just moved up means 0 of 40 at the new level (review fix)', () => {
    const t = trendOf(improving(), 'pattern', 3);
    expect(t).toMatchObject({ level: 3, have: 0, kind: 'not-enough-data' });
    expect(trendTitle(t)).toBe('Not enough data yet for Pattern recognition: 0 of 40 answers at Intermediate');
    expect(trends(improving(), { pattern: 3 }).find((x) => x.category === 'pattern')).toMatchObject({ level: 3, have: 0 });
  });

  it('does not depend on the order answers are stored in', () => {
    expect(trendOf([...improving()].reverse(), 'pattern')).toEqual(trendOf(improving(), 'pattern'));
  });
});

describe('trends', () => {
  it('one entry per category, in order; empty categories have no level', () => {
    const all = trends(improving());
    expect(all.map((t) => t.category)).toEqual([...CATEGORY_IDS]);
    const logical = all.find((t) => t.category === 'logical')!;
    expect(logical).toMatchObject({ level: null, have: 0, kind: 'not-enough-data' });
    expect(trendTitle(logical)).toBe('Not enough data yet for Logical reasoning');
  });
});
