// Streaks (PLAN.md §10). Pure: days are local calendar dates (YYYY-MM-DD).
// A day counts when a daily workout or a focused practice session was
// completed on it. Days are a set, so a clock moving backwards (or a session
// completed twice on one date) never counts a day twice.
import { localDate } from '@/domain/session';
import type { SessionRecord } from '@/domain/types';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Calendar arithmetic on YYYY-MM-DD strings (UTC maths, so DST never shifts a day). */
export function addDays(date: string, n: number): string {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`Not a date: ${date}`);
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n);
  return new Date(t).toISOString().slice(0, 10);
}

/** Local dates on which a workout or practice session was completed, sorted, unique. */
export function countedDays(sessions: SessionRecord[]): string[] {
  const days = new Set<string>();
  for (const s of sessions) {
    if ((s.kind === 'workout' || s.kind === 'practice') && s.status === 'complete' && s.endedAt !== undefined) days.add(localDate(s.endedAt));
  }
  return [...days].sort();
}

export interface Streak {
  current: number;
  longest: number;
  lastDate?: string;
}

/**
 * Current streak: consecutive counted days ending today or yesterday.
 * If the newest counted day is after `today` (the clock was moved back), the
 * run ending on that day is kept rather than dropped. Longest: the maximum run ever.
 */
export function streakOf(days: string[], today: string): Streak {
  const sorted = [...new Set(days)].sort();
  if (sorted.length === 0) return { current: 0, longest: 0 };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = addDays(sorted[i - 1]!, 1) === sorted[i] ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const last = sorted[sorted.length - 1]!;
  const live = last >= addDays(today, -1);
  return { current: live ? run : 0, longest, lastDate: last };
}
