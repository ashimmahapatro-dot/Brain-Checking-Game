import { describe, expect, it } from 'vitest';
import { recommend, weakCategories } from '@/domain/recommendations';
import { whyLabel, type WhyInput } from '@/domain/why';
import type { AnswerRecord, CategoryId } from '@/domain/types';

const now = new Date(2026, 11, 28, 12).getTime();
let seq = 0;
const ans = (category: CategoryId, correct: boolean): AnswerRecord => ({
  id: `y${++seq}`,
  sessionId: 's',
  puzzleId: `p${seq}`,
  signature: `sig${seq}`,
  category,
  subtype: 'sub',
  level: 2,
  outcome: correct ? 'correct' : 'wrong',
  optionsCount: 0,
  responseMs: 5_000,
  timestamp: now - 1000 - seq,
});
const cat = (c: CategoryId, n: number, right: number) => Array.from({ length: n }, (_, i) => ans(c, i < right));

describe('weakCategories', () => {
  it('agrees with recommendations', () => {
    const answers = [...cat('pattern', 20, 8), ...cat('memory', 20, 17), ...cat('verbal', 20, 20)];
    const recWeak = recommend({ answers, sessions: [], levels: {}, now })
      .filter((r) => r.kind === 'weak')
      .map((r) => r.category);
    expect(recWeak).toEqual(['pattern']);
    expect([...weakCategories(answers, now)]).toEqual(recWeak);
  });
  it('is empty below the minimum number of answers', () =>
    expect(weakCategories([...cat('pattern', 9, 0), ...cat('memory', 9, 9)], now).size).toBe(0));
  it('ignores answers older than 30 days', () => {
    const old = [...cat('pattern', 20, 2), ...cat('memory', 20, 20)].map((a) => ({ ...a, timestamp: now - 31 * 86_400_000 }));
    expect(weakCategories(old, now).size).toBe(0);
  });
});

describe('whyLabel', () => {
  const base: WhyInput = { kind: 'practice', difficulty: 2, currentLevel: 2, seenBefore: false, weak: false, today: '2026-12-28' };
  it('at your level', () => expect(whyLabel(base)).toBe('At your level'));
  it('warm-up below', () => expect(whyLabel({ ...base, difficulty: 1 })).toBe('Warm-up: below your level'));
  it('stretch above', () => expect(whyLabel({ ...base, difficulty: 4 })).toBe('Stretch: above your level'));
  it('seen before', () => expect(whyLabel({ ...base, seenBefore: true })).toBe('At your level · seen before'));
  it('weaker area only in workouts', () => {
    expect(whyLabel({ ...base, kind: 'workout', difficulty: 3, seenBefore: true, weak: true })).toBe('Weaker area · Stretch: above your level · seen before');
    expect(whyLabel({ ...base, weak: true })).toBe('At your level');
  });
  const rev = (step: 0 | 1 | 2, lastWrongDay: string): WhyInput => ({
    ...base,
    kind: 'review',
    review: { puzzleId: 'p', category: 'pattern', step, dueDay: '2026-12-28', lastWrongDay },
  });
  it('review: which check and when it was missed', () => {
    expect(whyLabel(rev(1, '2026-12-25'))).toBe('Review 2 of 3 · missed 3 days ago');
    expect(whyLabel(rev(0, '2026-12-27'))).toBe('Review 1 of 3 · missed yesterday');
    expect(whyLabel(rev(2, '2026-12-28'))).toBe('Review 3 of 3 · missed today');
  });
  it('days ago counts calendar days across a month end', () => expect(whyLabel(rev(0, '2026-11-30'))).toBe('Review 1 of 3 · missed 28 days ago'));
});
