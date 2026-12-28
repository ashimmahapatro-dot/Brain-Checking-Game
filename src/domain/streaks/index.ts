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

export type Period = 'day' | 'week' | 'month';

/** Bucket key for a local date: the day, the Monday of its week, or YYYY-MM. */
export function periodKey(date: string, period: Period): string {
  if (period === 'day') return date;
  if (period === 'month') return date.slice(0, 7);
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** Local dates on which a workout or practice session was completed, sorted, unique. */
export function countedDays(sessions: SessionRecord[]): string[] {
  const days = new Set<string>();
  for (const s of sessions) {
    if ((s.kind === 'workout' || s.kind === 'practice') && s.status === 'complete' && s.endedAt !== undefined) days.add(localDate(s.endedAt));
  }
  return [...days].sort();
}

/** Counted days in today's Monday–Sunday week, up to and including today. */
export function daysThisWeek(days: string[], today: string): number {
  const monday = periodKey(today, 'week');
  return new Set(days.filter((d) => d >= monday && d <= today)).size;
}

export interface Streak {
  current: number;
  longest: number;
  lastDate?: string;
}

/**
 * Current streak, with one rest day a week (smart features S2): a single
 * missed day bridges a run when no other missed day of that Monday–Sunday
 * week already did; two missed days in a row always break it. The length
 * counts practised days only. The run is live when it ends today or
 * yesterday, or the day before yesterday when yesterday can still be that
 * week's rest day. If the newest counted day is after `today` (the clock was
 * moved back), the run ending on that day is kept. Longest: the maximum run ever.
 */
export function streakOf(days: string[], today: string): Streak {
  const sorted = [...new Set(days)].sort();
  if (sorted.length === 0) return { current: 0, longest: 0 };
  let longest = 1;
  let run = 1;
  let rested = new Set<string>();
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const day = sorted[i]!;
    if (addDays(prev, 1) === day) {
      run++;
    } else if (addDays(prev, 2) === day && !rested.has(periodKey(addDays(prev, 1), 'week'))) {
      rested.add(periodKey(addDays(prev, 1), 'week'));
      run++;
    } else {
      run = 1;
      rested = new Set();
    }
    longest = Math.max(longest, run);
  }
  const last = sorted[sorted.length - 1]!;
  const yesterday = addDays(today, -1);
  const live = last >= yesterday || (last === addDays(today, -2) && !rested.has(periodKey(yesterday, 'week')));
  return { current: live ? run : 0, longest, lastDate: last };
}
