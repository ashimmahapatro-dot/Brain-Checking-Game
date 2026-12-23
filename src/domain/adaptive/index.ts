// Adaptive engine (PLAN.md §8). Deterministic and pure: the caller passes the
// answer history, the stored level state, the config and the current time.
import { creditOf, median, snap } from '@/domain/scoring';
import { LEVEL_NAMES, type AnswerRecord, type Level, type LevelStateRecord } from '@/domain/types';

export const WINDOW_CAP = 8;
export const MIN_ITEMS = 6;
export const MIN_ANSWERED_FOR_UP = 4;
export const UP_ACCURACY = 0.8;
export const DOWN_ACCURACY = 0.4;
export const FAST_RATIO = 0.5;
export const FAST_MAX_ACCURACY = 0.6;
export const SLOW_RATIO = 1.5;
export const UP_MAX_RATIO = 1.2;
export const ESCAPE_WINDOWS = 2;
export const START_LEVEL_NO_ASSESSMENT: Level = 2;
/** Tolerance for threshold comparisons, so 0.8 computed as 0.7999999999 still counts as 0.8. */
const EPS = 1e-9;

export type RuleId =
  | 'insufficient'
  | 'down-accuracy'
  | 'down-streak'
  | 'fast-inaccurate'
  | 'slow-accurate'
  | 'up'
  | 'stay'
  // outcomes of a matched rule that the bounds turn into a stay or a floor drop
  | 'at-floor'
  | 'floor-escape'
  | 'at-min'
  | 'at-max';

export type Action = 'relax-timers' | 'tip-slow-down' | 'extra-practice';

export interface Metrics {
  /** Presented items in the level window. */
  presented: number;
  answered: number;
  correct: number;
  /** Chance-corrected accuracy over the window (null when empty). */
  accuracy: number | null;
  /** Median t/T_ref over answered items (null when none answered). */
  timeRatio: number | null;
  /** Wrong or timed-out among the last 4. */
  missesInLast4: number;
}

export interface Decision {
  decision: 'up' | 'down' | 'stay';
  ruleId: RuleId;
  metrics: Metrics;
  reason: string;
  actions: Action[];
  /** The level state after this decision (the caller stores it). */
  next: LevelStateRecord;
}

export interface AdaptiveConfig {
  /** Reference time (ms) for an answer's subtype and level. */
  tRefMs(answer: AnswerRecord): number;
}

/** Initial state for a category: the assessment baseline (with floor baseline − 1), or level 2 with no floor. */
export function initialState(category: LevelStateRecord['category'], baseline: Level | null, now: number): LevelStateRecord {
  if (baseline === null) return { category, level: START_LEVEL_NO_ASSESSMENT, changedAt: now, floorDownWindows: 0 };
  return { category, level: baseline, floor: Math.max(1, baseline - 1) as Level, changedAt: now, floorDownWindows: 0 };
}

/** Answers at the current level since the last level change (window start), the most recent 8. Review answers never count. */
export function levelWindow(history: AnswerRecord[], state: LevelStateRecord): AnswerRecord[] {
  return history
    .filter((a) => !a.review && a.category === state.category && a.level === state.level && a.timestamp > state.changedAt)
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-WINDOW_CAP);
}

export function windowMetrics(window: AnswerRecord[], config: AdaptiveConfig): Metrics {
  const answered = window.filter((a) => a.outcome === 'correct' || a.outcome === 'wrong');
  const sumC = snap(window.reduce((s, a) => s + creditOf(a.outcome, a.optionsCount), 0));
  return {
    presented: window.length,
    answered: answered.length,
    correct: window.filter((a) => a.outcome === 'correct').length,
    accuracy: window.length ? Math.max(0, sumC / window.length) : null,
    timeRatio: answered.length ? median(answered.map((a) => a.responseMs / config.tRefMs(a))) : null,
    missesInLast4: window.slice(-4).filter((a) => a.outcome === 'wrong' || a.outcome === 'timeout').length,
  };
}

const f2 = (x: number | null) => (x === null ? '—' : x.toFixed(2));
const f1 = (x: number | null) => (x === null ? '—' : x.toFixed(1));
const summary = (m: Metrics) => `${m.correct} of ${m.presented} correct (chance-corrected ${f2(m.accuracy)}), median time ${f1(m.timeRatio)}× target`;

export function decide(history: AnswerRecord[], state: LevelStateRecord, config: AdaptiveConfig, now: number): Decision {
  const window = levelWindow(history, state);
  const m = windowMetrics(window, config);
  const stay = (ruleId: RuleId, reason: string, actions: Action[] = [], next: LevelStateRecord = state): Decision => ({ decision: 'stay', ruleId, metrics: m, reason, actions, next });
  const move = (decision: 'up' | 'down', ruleId: RuleId, level: Level, reason: string, extra: Partial<LevelStateRecord> = {}): Decision => ({
    decision,
    ruleId,
    metrics: m,
    reason,
    actions: [],
    next: { ...state, ...extra, level, changedAt: now, floorDownWindows: 0 },
  });

  // 1. not enough evidence
  if (m.presented < MIN_ITEMS) return stay('insufficient', `${m.presented} of ${MIN_ITEMS} answers needed at this level.`);

  const A = m.accuracy!;
  const last3 = window.slice(-3);
  // 2–3. step-down conditions
  const downRule: RuleId | null = A <= DOWN_ACCURACY + EPS ? 'down-accuracy' : last3.length === 3 && last3.every((a) => a.outcome === 'wrong' || a.outcome === 'timeout') ? 'down-streak' : null;
  if (downRule) {
    const why = downRule === 'down-accuracy' ? summary(m) : `the last 3 were wrong or timed out; ${summary(m)}`;
    if (state.level === 1) return stay('at-min', `Already at ${LEVEL_NAMES[1]}: ${why}.`, [], { ...state, floorDownWindows: 0 });
    const target = (state.level - 1) as Level;
    if (state.floor !== undefined && target < state.floor) {
      const strikes = state.floorDownWindows + 1;
      if (strikes >= ESCAPE_WINDOWS && state.floor > 1) {
        const floor = (state.floor - 1) as Level;
        return move('down', 'floor-escape', target, `Moved down to ${LEVEL_NAMES[target]}: ${why}. This held for ${ESCAPE_WINDOWS} full windows at your floor, so the floor dropped to ${LEVEL_NAMES[floor]}.`, { floor });
      }
      // blocked: start a fresh window so the next strike is judged on new answers
      return stay('at-floor', `At your floor, ${LEVEL_NAMES[state.level]}, based on your assessment: ${why}.`, [], { ...state, changedAt: now, floorDownWindows: strikes });
    }
    return move('down', downRule, target, `Moved down to ${LEVEL_NAMES[target]}: ${why}.`);
  }

  // From here the window is full and no step down applies, so a floor strike run ends.
  const held = { ...state, floorDownWindows: 0 };
  const r = m.timeRatio;
  // 4. fast but inaccurate
  if (r !== null && r < FAST_RATIO - EPS && A < FAST_MAX_ACCURACY - EPS) return stay('fast-inaccurate', `Answers are fast but often wrong: ${summary(m)}. Slow down a little.`, ['relax-timers', 'tip-slow-down'], held);
  // 5. accurate but slow
  if (A >= UP_ACCURACY - EPS && r !== null && r > SLOW_RATIO + EPS) return stay('slow-accurate', `Accurate but slow: ${summary(m)}. More practice at this level first.`, ['extra-practice'], held);
  // 6. step up
  if (A >= UP_ACCURACY - EPS && m.answered >= MIN_ANSWERED_FOR_UP && r !== null && r <= UP_MAX_RATIO + EPS && m.missesInLast4 <= 1) {
    if (state.level === 5) return stay('at-max', `Already at ${LEVEL_NAMES[5]}: ${summary(m)}.`, [], held);
    const target = (state.level + 1) as Level;
    return move('up', 'up', target, `Moved up to ${LEVEL_NAMES[target]}: ${summary(m)}.`);
  }
  // 7. default
  return stay('stay', `Staying at ${LEVEL_NAMES[state.level]}: ${summary(m)}.`, [], held);
}

// ---------- selection and repeat limits ----------

export const RECENT_ANSWERS = 20;
export const RECENT_MIN = 5;
export const NEUTRAL_PRIOR = 0.5;

/** Chance-corrected accuracy over the category's last 20 answers at any level; 0.5 with fewer than 5. */
export function recentAccuracy(categoryAnswers: AnswerRecord[]): number {
  const last = [...categoryAnswers].sort((a, b) => a.timestamp - b.timestamp).slice(-RECENT_ANSWERS);
  if (last.length < RECENT_MIN) return NEUTRAL_PRIOR;
  return Math.max(0, snap(last.reduce((s, a) => s + creditOf(a.outcome, a.optionsCount), 0)) / last.length);
}

/** weight = 1 + 2(1 − recentA) + 0.5·min(days, 3) − 0.5·(times already in workout), at least 0.25. Never practised → days = 3. */
export function selectionWeight(recentA: number, daysSincePractised: number | null, timesInWorkout: number): number {
  const days = daysSincePractised === null ? 3 : Math.min(Math.max(daysSincePractised, 0), 3);
  return Math.max(0.25, 1 + 2 * (1 - recentA) + 0.5 * days - 0.5 * timesInWorkout);
}

/** At most 30 % of one workout from one category (at least 1 item). */
export const maxPerCategory = (workoutSize: number): number => Math.max(1, Math.floor(0.3 * workoutSize));

export const REPEAT_ITEMS = 50;
export const REPEAT_DAYS = 7;
const DAY = 86_400_000;

/**
 * May this puzzle be shown now? Not within the last 50 shown puzzles, and not
 * within 7 days (both must hold, so the longer of the two applies), and its
 * structure not already in this session.
 */
export function eligible(puzzle: { id: string; signature: string }, shown: { puzzleId: string; timestamp: number }[], sessionSignatures: Set<string>, now: number): boolean {
  if (sessionSignatures.has(puzzle.signature)) return false;
  const recent = [...shown].sort((a, b) => a.timestamp - b.timestamp).slice(-REPEAT_ITEMS);
  if (recent.some((s) => s.puzzleId === puzzle.id)) return false;
  return !shown.some((s) => s.puzzleId === puzzle.id && now - s.timestamp < REPEAT_DAYS * DAY);
}

/**
 * Choose from a pool: the first eligible puzzle; if none is eligible, the
 * least-recently-seen one not yet used this session, flagged as reused.
 */
export function pickFromPool<P extends { id: string; signature: string }>(pool: P[], shown: { puzzleId: string; timestamp: number }[], sessionSignatures: Set<string>, now: number): { puzzle: P; reused: boolean } | null {
  const ok = pool.find((p) => eligible(p, shown, sessionSignatures, now));
  if (ok) return { puzzle: ok, reused: false };
  const lastSeen = (p: P) => Math.max(-Infinity, ...shown.filter((s) => s.puzzleId === p.id).map((s) => s.timestamp));
  const candidates = pool.filter((p) => !sessionSignatures.has(p.signature));
  if (candidates.length === 0) return null;
  const puzzle = candidates.reduce((best, p) => (lastSeen(p) < lastSeen(best) ? p : best));
  return { puzzle, reused: true };
}
