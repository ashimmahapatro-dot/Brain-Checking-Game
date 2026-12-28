import { describe, expect, it } from 'vitest';
import { dueEntries, mixedReviewItems, nextReviewDay, REVIEW_INTERVALS, reviewQueue, shortDay, type ReviewEntry } from '@/domain/mistakes/schedule';
import { addDays } from '@/domain/streaks';
import { localDate } from '@/domain/session';
import type { AnswerOutcome, AnswerRecord, CategoryId } from '@/domain/types';
import { makeAnswer } from '../fixtures/seed';

let n = 0;
const rec =
  (outcome: AnswerOutcome) =>
  (puzzleId: string, timestamp: number, category: CategoryId = 'pattern'): AnswerRecord => ({
    ...makeAnswer(++n),
    id: `r${n}`,
    puzzleId,
    category,
    outcome,
    timestamp,
  });
const w = rec('wrong');
const c = rec('correct');
const t = rec('timeout');
const s = rec('skip');
/** Local 10:00 on 28 Dec 2026, plus n days. */
const D = (d: number): number => new Date(2026, 11, 28 + d, 10).getTime();

const entry = (puzzleId: string, dueDay: string, category: CategoryId = 'pattern', lastWrongDay = '2026-12-20'): ReviewEntry => ({
  puzzleId,
  category,
  step: 0,
  dueDay,
  lastWrongDay,
});

describe('reviewQueue', () => {
  it('uses 1, 3 and 7 days', () => expect(REVIEW_INTERVALS).toEqual([1, 3, 7]));
  it('a wrong answer is due the next day', () =>
    expect(reviewQueue([w('p1', D(0))])).toEqual([{ puzzleId: 'p1', category: 'pattern', step: 0, dueDay: '2026-12-29', lastWrongDay: '2026-12-28' }]));
  it('correct on the due day moves to 3 days', () =>
    expect(reviewQueue([w('p1', D(0)), c('p1', D(1))])).toMatchObject([{ step: 1, dueDay: '2027-01-01' }]));
  it('then 7 days', () => expect(reviewQueue([w('p1', D(0)), c('p1', D(1)), c('p1', D(4))])).toMatchObject([{ step: 2, dueDay: '2027-01-08' }]));
  it('third correct check retires it', () => expect(reviewQueue([w('p1', D(0)), c('p1', D(1)), c('p1', D(4)), c('p1', D(11))])).toEqual([]));
  it('early correct answer does not count', () =>
    expect(reviewQueue([w('p1', D(0)), c('p1', D(0))])).toMatchObject([{ step: 0, dueDay: '2026-12-29' }]));
  it('wrong at a later step restarts at 1 day', () =>
    expect(reviewQueue([w('p1', D(0)), c('p1', D(1)), t('p1', D(4))])).toMatchObject([{ step: 0, dueDay: '2027-01-02', lastWrongDay: '2027-01-01' }]));
  it('late review counts from the day answered', () =>
    expect(reviewQueue([w('p1', D(0)), c('p1', D(20))])).toMatchObject([{ step: 1, dueDay: addDays(localDate(D(20)), 3) }]));
  it('input order does not matter', () => {
    const xs = [w('p1', D(0)), c('p1', D(1)), w('p2', D(2)), c('p1', D(20)), t('p2', D(3))];
    expect(reviewQueue([...xs].reverse())).toEqual(reviewQueue(xs));
    expect(reviewQueue([xs[3]!, xs[0]!, xs[4]!, xs[1]!, xs[2]!])).toEqual(reviewQueue(xs));
  });
  it('skips and assessment items are ignored', () => {
    expect(reviewQueue([s('p1', D(0))])).toEqual([]);
    expect(reviewQueue([w('assess-A-1', D(0))])).toEqual([]);
    expect(reviewQueue([w('p1', D(0)), s('p1', D(1))])).toMatchObject([{ step: 0, dueDay: '2026-12-29' }]);
  });
  it('a correct answer to a puzzle never missed adds nothing', () => expect(reviewQueue([c('p1', D(0))])).toEqual([]));
});

describe('due and next day', () => {
  it('dueEntries keeps entries due on or before today', () =>
    expect(dueEntries([entry('a', '2026-12-29'), entry('b', '2026-12-30'), entry('c', '2026-12-01')], '2026-12-29').map((e) => e.puzzleId)).toEqual(['a', 'c']));
  it('nextReviewDay is the earliest due day', () => {
    expect(nextReviewDay([entry('a', '2026-12-30'), entry('b', '2026-12-29')])).toBe('2026-12-29');
    expect(nextReviewDay([])).toBeUndefined();
  });
  it('shortDay formats a day', () => {
    expect(shortDay('2026-12-29')).toBe('29 Dec');
    expect(shortDay('2027-01-01')).toBe('1 Jan');
  });
});

describe('mixedReviewItems', () => {
  const all = () => true;
  it('most overdue first', () =>
    expect(mixedReviewItems([entry('c', '2026-12-29'), entry('a', '2026-12-27'), entry('b', '2026-12-28')], all)).toEqual(['a', 'b', 'c']));
  it('older mistake first on the same due day', () =>
    expect(mixedReviewItems([entry('new', '2026-12-29', 'pattern', '2026-12-28'), entry('old', '2026-12-29', 'pattern', '2026-12-10')], all)).toEqual([
      'old',
      'new',
    ]));
  it('categories are interleaved', () =>
    expect(mixedReviewItems([entry('A1', '2026-12-29', 'pattern'), entry('A2', '2026-12-29', 'pattern'), entry('B1', '2026-12-29', 'memory')], all)).toEqual([
      'A1',
      'B1',
      'A2',
    ]));
  it('capped at 10 and only puzzles still in the bank', () => {
    const due = Array.from({ length: 14 }, (_, i) => entry(`q${i}`, addDays('2026-12-01', i)));
    const out = mixedReviewItems(due, (id) => id !== 'q0');
    expect(out).toHaveLength(10);
    expect(out[0]).toBe('q1');
    expect(mixedReviewItems(due, all, 3)).toEqual(['q0', 'q1', 'q2']);
  });
});
