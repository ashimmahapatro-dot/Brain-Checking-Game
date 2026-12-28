// Trend insights (smart features S2). Pure: per category, the last 20
// eligible answers at the current level are compared with the 20 before them.
// A change is reported only when the Wilson ranges do not overlap, and every
// line carries its counts and ranges. These describe the puzzle types only.
import { median } from '@/domain/scoring';
import { CATEGORY_IDS, CATEGORY_NAMES, LEVEL_NAMES, type AnswerRecord, type CategoryId, type Level } from '@/domain/types';

export const TREND_WINDOW = 20;
const NEEDED = 2 * TREND_WINDOW;
/** Fewest correct answers in a window for a median time to be shown. */
const MIN_CORRECT_FOR_TIME = 5;
/** Recent correct answers must take this much longer to count as slower. */
const SLOWER_BY = 1.1;

/** Wilson score interval for k successes out of n (z = 1.96 by default). */
export function wilson(k: number, n: number, z = 1.96): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const d = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export interface WindowStats {
  n: number;
  correct: number;
  accuracy: number;
  low: number;
  high: number;
  /** Median time of correct answers; null with fewer than 5 correct. */
  medianCorrectMs: number | null;
}

export type TrendKind = 'improving' | 'slower-more-accurate' | 'steady' | 'lower' | 'not-enough-data';

export interface Trend {
  category: CategoryId;
  /** Level of the newest eligible answer; null when there is none. */
  level: Level | null;
  kind: TrendKind;
  /** Eligible answers at `level`. */
  have: number;
  recent?: WindowStats;
  previous?: WindowStats;
}

/**
 * Counted answers: skips, review answers and assessment answers are left out
 * (an assessment walks every level, so it says nothing about practice at one);
 * a timeout is not correct.
 */
const eligible = (a: AnswerRecord) => a.outcome !== 'skip' && !a.review && !a.puzzleId.startsWith('assess-');
const chrono = (a: AnswerRecord, b: AnswerRecord) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function windowStats(xs: AnswerRecord[]): WindowStats {
  const correct = xs.filter((a) => a.outcome === 'correct');
  const { low, high } = wilson(correct.length, xs.length);
  return {
    n: xs.length,
    correct: correct.length,
    accuracy: xs.length ? correct.length / xs.length : 0,
    low,
    high,
    medianCorrectMs: correct.length >= MIN_CORRECT_FOR_TIME ? median(correct.map((a) => a.responseMs)) : null,
  };
}

/**
 * `currentLevel` is the category's stored level; without one, the level of the
 * newest eligible answer is used.
 */
export function trendOf(answers: AnswerRecord[], category: CategoryId, currentLevel?: Level): Trend {
  const own = answers.filter((a) => a.category === category && eligible(a)).sort(chrono);
  if (own.length === 0) return { category, level: currentLevel ?? null, kind: 'not-enough-data', have: 0 };
  const level = currentLevel ?? own[own.length - 1]!.level;
  const atLevel = own.filter((a) => a.level === level);
  if (atLevel.length < NEEDED) return { category, level, kind: 'not-enough-data', have: atLevel.length };
  const recent = windowStats(atLevel.slice(-TREND_WINDOW));
  const previous = windowStats(atLevel.slice(-NEEDED, -TREND_WINDOW));
  const up = recent.low > previous.high;
  const down = recent.high < previous.low;
  const slower = recent.medianCorrectMs !== null && previous.medianCorrectMs !== null && recent.medianCorrectMs > previous.medianCorrectMs * SLOWER_BY;
  const kind: TrendKind = up && slower ? 'slower-more-accurate' : up ? 'improving' : down ? 'lower' : 'steady';
  return { category, level, kind, have: atLevel.length, recent, previous };
}

export function trends(answers: AnswerRecord[], levels: Partial<Record<CategoryId, Level>> = {}): Trend[] {
  return CATEGORY_IDS.map((c) => trendOf(answers, c, levels[c]));
}

export function trendTone(kind: TrendKind): 'good' | 'warn' | 'neutral' {
  return kind === 'improving' || kind === 'slower-more-accurate' ? 'good' : kind === 'lower' ? 'warn' : 'neutral';
}

export function trendTitle(t: Trend): string {
  const name = CATEGORY_NAMES[t.category];
  switch (t.kind) {
    case 'improving':
      return `Improving at ${name}`;
    case 'slower-more-accurate':
      return `Slower but more accurate in ${name}`;
    case 'steady':
      return `Steady in ${name}`;
    case 'lower':
      return `Fewer correct than before in ${name}`;
    case 'not-enough-data':
      return t.level === null ? `Not enough data yet for ${name}` : `Not enough data yet for ${name}: ${t.have} of ${NEEDED} answers at ${LEVEL_NAMES[t.level]}`;
  }
}

const pct = (x: number) => Math.round(x * 100);
const range = (w: WindowStats) => `range ${pct(w.low)}–${pct(w.high)} %`;
const secs = (ms: number | null) => ((ms ?? 0) / 1000).toFixed(1);

export function trendDetail(t: Trend): string {
  if (!t.recent || !t.previous || t.level === null) return `Trends compare your last ${TREND_WINDOW} answers with the ${TREND_WINDOW} before, at one level.`;
  const base =
    `Last ${TREND_WINDOW} at ${LEVEL_NAMES[t.level]}: ${pct(t.recent.accuracy)} % correct (${range(t.recent)}). ` +
    `${TREND_WINDOW} before: ${pct(t.previous.accuracy)} % (${range(t.previous)}).`;
  if (t.kind !== 'slower-more-accurate') return base;
  return `${base} Median time of correct answers: ${secs(t.recent.medianCorrectMs)} s, was ${secs(t.previous.medianCorrectMs)} s.`;
}
