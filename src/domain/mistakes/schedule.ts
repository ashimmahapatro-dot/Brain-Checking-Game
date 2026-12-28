// Spaced review of missed puzzles (smart features S1). Derived purely from the
// stored answers: a wrong or timed-out answer puts a puzzle on the schedule,
// due the next local day; a correct answer on or after its due day moves it on
// to 3, then 7 days, and the third correct check retires it. An early correct
// answer changes nothing; a later mistake starts it again at 1 day. Skips and
// assessment items are ignored, as in the mistakes notebook.
import { REVIEW_SIZE } from '@/domain/mistakes';
import { localDate } from '@/domain/session';
import { addDays } from '@/domain/streaks';
import type { AnswerRecord, CategoryId } from '@/domain/types';

export const REVIEW_INTERVALS = [1, 3, 7] as const;

export interface ReviewEntry {
  puzzleId: string;
  category: CategoryId;
  /** Correct checks passed so far: 0 means the first (1-day) check is next. */
  step: 0 | 1 | 2;
  /** Local day (YYYY-MM-DD) from which the puzzle is due. */
  dueDay: string;
  /** Local day of the most recent wrong or timed-out answer. */
  lastWrongDay: string;
}

/** Puzzles still on the review schedule, in no particular order. */
export function reviewQueue(answers: AnswerRecord[]): ReviewEntry[] {
  const real = answers.filter((a) => a.outcome !== 'skip' && !a.puzzleId.startsWith('assess-')).sort((a, b) => a.timestamp - b.timestamp);
  const active = new Map<string, ReviewEntry>();
  for (const a of real) {
    const day = localDate(a.timestamp);
    if (a.outcome !== 'correct') {
      active.set(a.puzzleId, { puzzleId: a.puzzleId, category: a.category, step: 0, dueDay: addDays(day, REVIEW_INTERVALS[0]), lastWrongDay: day });
      continue;
    }
    const e = active.get(a.puzzleId);
    if (!e || day < e.dueDay) continue;
    const step = e.step + 1;
    if (step >= REVIEW_INTERVALS.length) active.delete(a.puzzleId);
    else active.set(a.puzzleId, { ...e, step: step as 1 | 2, dueDay: addDays(day, REVIEW_INTERVALS[step]!) });
  }
  return [...active.values()];
}

export function dueEntries(queue: ReviewEntry[], today: string): ReviewEntry[] {
  return queue.filter((e) => e.dueDay <= today);
}

export function nextReviewDay(queue: ReviewEntry[]): string | undefined {
  return queue.reduce<string | undefined>((min, e) => (min === undefined || e.dueDay < min ? e.dueDay : min), undefined);
}

/** One review session: most overdue first (then the oldest mistake), categories taken in turn, capped. */
export function mixedReviewItems(due: ReviewEntry[], inBank: (id: string) => boolean, size = REVIEW_SIZE): string[] {
  const sorted = due
    .filter((e) => inBank(e.puzzleId))
    .sort((a, b) => a.dueDay.localeCompare(b.dueDay) || a.lastWrongDay.localeCompare(b.lastWrongDay) || a.puzzleId.localeCompare(b.puzzleId));
  const byCat = new Map<CategoryId, ReviewEntry[]>();
  for (const e of sorted) byCat.set(e.category, [...(byCat.get(e.category) ?? []), e]);
  const out: string[] = [];
  while (out.length < size && byCat.size > 0) {
    for (const [cat, list] of byCat) {
      const next = list.shift();
      if (next && out.length < size) out.push(next.puzzleId);
      if (list.length === 0) byCat.delete(cat);
    }
  }
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-29' → '29 Dec' (no time zone involved). */
export function shortDay(day: string): string {
  const [, m, d] = day.split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? ''}`;
}
