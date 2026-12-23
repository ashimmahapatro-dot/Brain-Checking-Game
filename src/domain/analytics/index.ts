// Dashboard totals and chart series (PLAN.md §10). Pure functions over stored
// records. Every number shown comes from here; there are no placeholder values.
import { components, median, overall, referenceTime, type ScoredAnswer } from '@/domain/scoring';
import { DEFAULT_TIME_LIMIT_S, localDate, scoreRecord } from '@/domain/session';
import { addDays } from '@/domain/streaks';
import { CATEGORY_IDS, type AnswerRecord, type CategoryId, type Level, type SessionRecord } from '@/domain/types';
import { accuracyOf, MIN_ANSWERS } from '@/domain/recommendations';

/** Time limit (seconds) of a puzzle by id, when known. */
export type TimeLimitLookup = (puzzleId: string) => number | undefined;

export interface ScoredEntry {
  answer: AnswerRecord;
  scored: ScoredAnswer;
  tRefMs: number;
}

const chrono = (a: AnswerRecord, b: AnswerRecord) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Scores every answer as it was scored when saved: T_ref is the design
 * estimate (half the time limit) until 20 earlier correct answers of the same
 * subtype and level exist, then their median (PLAN.md §6).
 */
export function scoreHistory(answers: AnswerRecord[], limitOf: TimeLimitLookup): ScoredEntry[] {
  const own = new Map<string, number[]>();
  return [...answers].sort(chrono).map((a) => {
    const limitMs = (limitOf(a.puzzleId) ?? DEFAULT_TIME_LIMIT_S) * 1000;
    const key = `${a.subtype}|${a.level}`;
    const times = own.get(key) ?? [];
    const tRefMs = referenceTime(limitMs / 2, times).ms;
    if (a.outcome === 'correct') own.set(key, [...times, a.responseMs]);
    return { answer: a, scored: scoreRecord(a, limitMs, tRefMs), tRefMs };
  });
}

export interface CategoryLine {
  category: CategoryId;
  n: number;
  accuracy: number;
}

export interface Totals {
  puzzles: number;
  answered: number;
  accuracy: number;
  rawAccuracy: number;
  practiceMs: number;
  points: number;
  /** Strongest / weakest need ≥ 10 answers each and at least two such categories. */
  strongest: CategoryLine | null;
  weakest: CategoryLine | null;
}

export function totals(entries: ScoredEntry[]): Totals {
  const answers = entries.map((e) => e.answer);
  const acc = accuracyOf(answers);
  const lines = categoryAccuracy(answers).filter((l) => l.n >= MIN_ANSWERS);
  const sorted = [...lines].sort((a, b) => b.accuracy - a.accuracy || (a.category < b.category ? -1 : 1));
  return {
    puzzles: answers.length,
    answered: answers.filter((a) => a.outcome === 'correct' || a.outcome === 'wrong').length,
    accuracy: acc.accuracy,
    rawAccuracy: answers.length ? acc.correct / answers.length : 0,
    practiceMs: answers.reduce((s, a) => s + a.responseMs, 0),
    points: entries.reduce((s, e) => s + e.scored.points, 0),
    strongest: sorted.length >= 2 ? sorted[0]! : null,
    weakest: sorted.length >= 2 ? sorted[sorted.length - 1]! : null,
  };
}

export function categoryAccuracy(answers: AnswerRecord[]): CategoryLine[] {
  return CATEGORY_IDS.map((c) => {
    const xs = answers.filter((a) => a.category === c);
    return { category: c, n: xs.length, accuracy: accuracyOf(xs).accuracy };
  });
}

/** The newest sessions (in progress included), newest first. */
export function lastSessions(sessions: SessionRecord[], n = 7): SessionRecord[] {
  return [...sessions].sort((a, b) => b.startedAt - a.startedAt || (a.id < b.id ? 1 : -1)).slice(0, n);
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

export interface Point {
  key: string;
  value: number;
  n: number;
}

/** Overall score (§6.3, without the consistency term) per day / week / month. */
export function scoreSeries(entries: ScoredEntry[], period: Period): Point[] {
  const groups = new Map<string, ScoredAnswer[]>();
  for (const e of entries) {
    const k = periodKey(localDate(e.answer.timestamp), period);
    groups.set(k, [...(groups.get(k) ?? []), e.scored]);
  }
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, xs]) => ({ key, value: overall(components(xs), null) ?? 0, n: xs.length }));
}

/** Median response-time ratio (time ÷ T_ref) of correct answers per day. */
export function timeRatioSeries(entries: ScoredEntry[]): Point[] {
  const groups = new Map<string, number[]>();
  for (const e of entries) {
    if (e.answer.outcome !== 'correct') continue;
    const k = localDate(e.answer.timestamp);
    groups.set(k, [...(groups.get(k) ?? []), e.scored.timeMs / e.tRefMs]);
  }
  return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, xs]) => ({ key, value: median(xs), n: xs.length }));
}

/** Level after each recorded adaptive decision, per category (records from Phase 7 on carry the level). */
export function levelSeries(sessions: SessionRecord[]): Partial<Record<CategoryId, { at: number; level: Level }[]>> {
  const out: Partial<Record<CategoryId, { at: number; level: Level }[]>> = {};
  const all = sessions.flatMap((s) => s.decisions).filter((d) => d.level !== undefined).sort((a, b) => a.at - b.at);
  for (const d of all) {
    const xs = (out[d.category] ??= []);
    if (xs.length === 0 || xs[xs.length - 1]!.level !== d.level) xs.push({ at: d.at, level: d.level! });
  }
  return out;
}
