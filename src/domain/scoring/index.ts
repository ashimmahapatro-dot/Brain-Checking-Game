// Scoring (PLAN.md §6). Pure functions: no clock, no randomness, no storage.
// Scores describe performance on practised tasks. They are not IQ.
import type { AnswerOutcome, Level } from '@/domain/types';

/** Difficulty weight w = 1.5^(level − 1). */
export const weightOf = (level: Level): number => 1.5 ** (level - 1);
export const W_MAX = weightOf(5); // 5.0625
export const TOO_FAST_MS = 300;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** Sums of credits are exact fractions; snap away float residue (5 − 15·⅓ must be 0, not 1.7e-17). */
export const snap = (x: number): number => Math.round(x * 1e9) / 1e9;

/**
 * Chance-corrected credit: correct 1; wrong −1/(k−1) for k options
 * (0 for free-entry, k < 2); skip or timeout 0. Random guessing averages 0.
 */
export function creditOf(outcome: AnswerOutcome, optionsCount: number): number {
  if (outcome === 'correct') return 1;
  if (outcome === 'wrong') return optionsCount >= 2 ? -1 / (optionsCount - 1) : 0;
  return 0;
}

/** Response time clamped to [0, limit]. Non-finite times count as the full limit. */
export function clampTime(timeMs: number, limitMs: number): number {
  if (!Number.isFinite(timeMs)) return limitMs;
  return clamp(timeMs, 0, limitMs);
}

/** Speed factor s = clamp(1 − t/T_ref, 0, 1). */
export function speedFactor(timeMs: number, tRefMs: number): number {
  if (!(tRefMs > 0)) throw new RangeError('T_ref must be positive');
  return clamp(1 - timeMs / tRefMs, 0, 1);
}

export interface AnswerInput {
  outcome: AnswerOutcome;
  level: Level;
  /** Number of options; 0 for free entry. */
  optionsCount: number;
  timeMs: number;
  timeLimitMs: number;
  tRefMs: number;
}

export interface ScoredAnswer {
  outcome: AnswerOutcome;
  credit: number;
  weight: number;
  /** Clamped response time. */
  timeMs: number;
  /** Speed factor; meaningful for correct answers (0 otherwise). */
  speed: number;
  points: number;
  /** Answered in under 300 ms: possibly an accidental tap. Still scored. */
  tooFast: boolean;
}

export function scoreAnswer(a: AnswerInput): ScoredAnswer {
  const weight = weightOf(a.level);
  const timeMs = a.outcome === 'timeout' ? a.timeLimitMs : clampTime(a.timeMs, a.timeLimitMs);
  const credit = creditOf(a.outcome, a.optionsCount);
  const speed = a.outcome === 'correct' ? speedFactor(timeMs, a.tRefMs) : 0;
  let points = 0;
  if (a.outcome === 'correct') points = 100 * weight * (1 + 0.25 * speed);
  else if (a.outcome === 'wrong') points = a.optionsCount >= 2 ? (-100 * weight) / (a.optionsCount - 1) : 0;
  const answered = a.outcome === 'correct' || a.outcome === 'wrong';
  return { outcome: a.outcome, credit, weight, timeMs, speed, points, tooFast: answered && timeMs < TOO_FAST_MS };
}

export interface Components {
  /** Presented items (skips and timeouts included). */
  n: number;
  /** Chance-corrected accuracy, ≥ 0. */
  accuracy: number;
  /** Plain correct / N, shown labelled; never used for decisions. */
  rawAccuracy: number;
  /** Difficulty-adjusted performance in [0, 1]. */
  difficulty: number;
  /** Speed, ≤ accuracy; 0 with no correct answers. */
  speed: number;
}

/** Components over a set of presented items. Returns null when nothing was presented. */
export function components(answers: ScoredAnswer[]): Components | null {
  const n = answers.length;
  if (n === 0) return null;
  const sumC = snap(answers.reduce((s, a) => s + a.credit, 0));
  const sumCW = snap(answers.reduce((s, a) => s + a.credit * a.weight, 0));
  const correct = answers.filter((a) => a.outcome === 'correct');
  const accuracy = Math.max(0, sumC / n);
  const meanS = correct.length ? correct.reduce((s, a) => s + a.speed, 0) / correct.length : 0;
  return {
    n,
    accuracy,
    rawAccuracy: correct.length / n,
    difficulty: clamp(sumCW / (n * W_MAX), 0, 1),
    speed: correct.length ? accuracy * meanS : 0,
  };
}

export const QUALIFYING_ITEMS = 5;
export const CONSISTENCY_SESSIONS = 10;
export const MIN_CONSISTENCY_SESSIONS = 3;

/**
 * Consistency C = mean(a) × (1 − 2σ(a)), clamped to [0, 1], over the last ≤10
 * qualifying sessions (≥5 presented items), oldest first. Null (undefined) with
 * fewer than 3 qualifying sessions.
 */
export function consistency(sessions: { presented: number; accuracy: number }[]): number | null {
  const a = sessions
    .filter((s) => s.presented >= QUALIFYING_ITEMS)
    .slice(-CONSISTENCY_SESSIONS)
    .map((s) => clamp(s.accuracy, 0, 1));
  if (a.length < MIN_CONSISTENCY_SESSIONS) return null;
  const mean = a.reduce((s, x) => s + x, 0) / a.length;
  const sigma = Math.sqrt(a.reduce((s, x) => s + (x - mean) ** 2, 0) / a.length);
  return clamp(mean * (1 - 2 * sigma), 0, 1);
}

export const WEIGHTS = { difficulty: 0.4, accuracy: 0.3, speed: 0.15, consistency: 0.15 } as const;

/**
 * Overall performance score, 0–1000 (unrounded). Null when nothing was presented.
 * With consistency undefined, its weight is shared out proportionally (÷ 0.85).
 */
export function overall(c: Components | null, consistencyValue: number | null): number | null {
  if (!c) return null;
  const base = WEIGHTS.difficulty * c.difficulty + WEIGHTS.accuracy * c.accuracy + WEIGHTS.speed * c.speed;
  if (consistencyValue === null) return (1000 * base) / (1 - WEIGHTS.consistency);
  return 1000 * (base + WEIGHTS.consistency * clamp(consistencyValue, 0, 1));
}

/** Display form: a whole number, or "—" when there is no score. */
export const formatScore = (score: number | null): string => (score === null ? '—' : String(Math.round(score)));

/**
 * Reference time for a subtype and level: the design estimate until there are
 * ≥20 of the player's own correct answers, then their median.
 */
export const TUNING_MIN_ANSWERS = 20;
export function referenceTime(designMs: number, ownCorrectTimesMs: number[]): { ms: number; source: 'design-estimate' | 'own-median' } {
  const xs = ownCorrectTimesMs.filter((x) => Number.isFinite(x) && x > 0);
  if (xs.length < TUNING_MIN_ANSWERS) return { ms: designMs, source: 'design-estimate' };
  return { ms: median(xs), source: 'own-median' };
}

export function median(xs: number[]): number {
  if (xs.length === 0) throw new RangeError('median of nothing');
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

// ---------- assessment (PLAN.md §7) ----------

/** Category score 0–100 = 100 × max(0, Σc·w) / Σw over the category's items. */
export function categoryScore(answers: ScoredAnswer[]): number | null {
  if (answers.length === 0) return null;
  const sw = answers.reduce((s, a) => s + a.weight, 0);
  return (100 * Math.max(0, snap(answers.reduce((s, a) => s + a.credit * a.weight, 0)))) / sw;
}

/** Round to nearest, with exact halves going down. */
export const roundHalfDown = (x: number): number => Math.ceil(x - 0.5);

/** Baseline level = clamp(round_half_down(Σc), 1, 5) over the category's 5 credits. */
export function baselineLevel(credits: number[]): Level {
  const sum = credits.reduce((s, c) => s + c, 0);
  // round away tiny float error (e.g. 2.4999999) before the half-down rule
  return clamp(roundHalfDown(snap(sum)), 1, 5) as Level;
}
