// Recommendations (PLAN.md §10). Rule-based over stored answers; every one
// states its reason with the numbers it was computed from. Nothing here is
// diagnostic, and nothing refers to IQ.
import { creditOf, snap } from '@/domain/scoring';
import { DAY_MS } from '@/domain/session';
import { CATEGORY_IDS, CATEGORY_NAMES, LEVEL_NAMES, type AnswerRecord, type CategoryId, type Level, type RecommendationRecord, type SessionRecord } from '@/domain/types';

export const WINDOW_DAYS = 30;
export const MIN_ANSWERS = 10;
/** Weak / strong threshold: 15 percentage points from the mean across categories. */
export const GAP = 0.15;
export const MIN_SUBTYPE_ANSWERS = 3;

export type Recommendation = Omit<RecommendationRecord, 'createdAt'>;

export interface Accuracy {
  /** Presented items (skips and timeouts included). */
  n: number;
  /** Chance-corrected accuracy, ≥ 0. */
  accuracy: number;
  correct: number;
}

export function accuracyOf(xs: AnswerRecord[]): Accuracy {
  const n = xs.length;
  const sum = snap(xs.reduce((s, a) => s + creditOf(a.outcome, a.optionsCount), 0));
  return { n, accuracy: n ? Math.max(0, sum / n) : 0, correct: xs.filter((a) => a.outcome === 'correct').length };
}

export const pct = (x: number): string => `${Math.round(x * 100)} %`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function byCategory(answers: AnswerRecord[]): Map<CategoryId, Accuracy> {
  const m = new Map<CategoryId, Accuracy>();
  for (const c of CATEGORY_IDS) {
    const xs = answers.filter((a) => a.category === c);
    if (xs.length) m.set(c, accuracyOf(xs));
  }
  return m;
}

export interface RecommendationInput {
  answers: AnswerRecord[];
  sessions: SessionRecord[];
  levels: Partial<Record<CategoryId, Level>>;
  now: number;
}

/** Categories that get the "at least 15 points below your average" recommendation (same window, minimum and gap). */
export function weakCategories(answers: AnswerRecord[], now: number): Set<CategoryId> {
  const recent = answers.filter((a) => a.timestamp > now - WINDOW_DAYS * DAY_MS && a.timestamp <= now);
  const eligible = [...byCategory(recent)].filter(([, s]) => s.n >= MIN_ANSWERS);
  if (eligible.length < 2) return new Set();
  const mean = eligible.reduce((s, [, x]) => s + x.accuracy, 0) / eligible.length;
  return new Set(eligible.filter(([, s]) => s.accuracy <= mean - GAP + 1e-9).map(([c]) => c));
}

export function recommend({ answers, sessions, levels, now }: RecommendationInput): Recommendation[] {
  if (answers.length === 0) return [];
  const recent = answers.filter((a) => a.timestamp > now - WINDOW_DAYS * DAY_MS && a.timestamp <= now);
  const stats = byCategory(recent);
  const eligible = [...stats].filter(([, s]) => s.n >= MIN_ANSWERS);
  const out: Recommendation[] = [];
  const levelName = (c: CategoryId) => LEVEL_NAMES[levels[c] ?? 2];

  const weak: CategoryId[] = [];
  if (eligible.length >= 2) {
    const mean = eligible.reduce((s, [, x]) => s + x.accuracy, 0) / eligible.length;
    const basis = `chance-corrected accuracy over the last ${WINDOW_DAYS} days; your average is the mean of ${eligible.length} categories with at least ${MIN_ANSWERS} puzzles`;
    for (const [c, s] of eligible) {
      const name = CATEGORY_NAMES[c];
      if (s.accuracy <= mean - GAP + 1e-9) {
        weak.push(c);
        out.push({
          id: `weak-${c}`,
          kind: 'weak',
          category: c,
          text: `${name} ${pct(s.accuracy)} vs your average ${pct(mean)} → practise ${name} at ${levelName(c)}. Daily workouts already choose weaker categories more often.`,
          reason: `${name}: ${s.correct} of ${s.n} correct, ${pct(s.accuracy)} ${basis} (${pct(mean)}), at least 15 points below it.`,
        });
      } else if (s.accuracy >= mean + GAP - 1e-9) {
        out.push({
          id: `strong-${c}`,
          kind: 'strong',
          category: c,
          text: `${name} ${pct(s.accuracy)} vs your average ${pct(mean)} → a strength. Keep practising at ${levelName(c)}; the level rises when the adaptive rules are met.`,
          reason: `${name}: ${s.correct} of ${s.n} correct, ${pct(s.accuracy)} ${basis} (${pct(mean)}), at least 15 points above it.`,
        });
      }
    }
  }

  // Exercises: the lowest-accuracy subtype in each weak category (or in the lowest category when none is weak).
  const targets = weak.length ? weak : eligible.length ? [[...eligible].sort((a, b) => a[1].accuracy - b[1].accuracy)[0]![0]] : [];
  for (const c of targets) {
    const xs = recent.filter((a) => a.category === c);
    const subs = [...new Set(xs.map((a) => a.subtype))]
      .map((st) => ({ st, ...accuracyOf(xs.filter((a) => a.subtype === st)) }))
      .filter((s) => s.n >= MIN_SUBTYPE_ANSWERS)
      .sort((a, b) => a.accuracy - b.accuracy || (a.st < b.st ? -1 : 1));
    const low = subs[0];
    if (!low) continue;
    out.push({
      id: `exercise-${c}`,
      kind: 'exercise',
      category: c,
      text: `Exercise: ${CATEGORY_NAMES[c]}, "${low.st}" puzzles at ${levelName(c)} (your current level).`,
      reason: `"${low.st}" is your lowest subtype in ${CATEGORY_NAMES[c]} over the last ${WINDOW_DAYS} days: ${low.correct} of ${low.n} correct, chance-corrected ${pct(low.accuracy)}${
        subs.length > 1 ? ` (next lowest: "${subs[1]!.st}" ${pct(subs[1]!.accuracy)})` : ''
      }.`,
    });
  }

  for (const c of CATEGORY_IDS) {
    const n = stats.get(c)?.n ?? 0;
    if (n >= MIN_ANSWERS) continue;
    out.push({
      id: `insufficient-${c}`,
      kind: 'insufficient',
      category: c,
      text: `Not enough data yet: ${plural(MIN_ANSWERS - n, 'more puzzle')} in ${CATEGORY_NAMES[c]}.`,
      reason: `${plural(n, 'puzzle')} in ${CATEGORY_NAMES[c]} in the last ${WINDOW_DAYS} days; recommendations need ${MIN_ANSWERS}.`,
    });
  }

  const weekly = weeklySummary(answers, sessions, now);
  if (weekly) out.push(weekly);
  return out;
}

export interface WeekStats {
  puzzles: number;
  accuracy: number;
  timeMs: number;
  workouts: number;
}

function weekStats(answers: AnswerRecord[], sessions: SessionRecord[], from: number, to: number): WeekStats & { cats: Map<CategoryId, Accuracy> } {
  const xs = answers.filter((a) => a.timestamp > from && a.timestamp <= to);
  return {
    puzzles: xs.length,
    accuracy: accuracyOf(xs).accuracy,
    timeMs: xs.reduce((s, a) => s + a.responseMs, 0),
    workouts: sessions.filter((s) => s.kind === 'workout' && s.status === 'complete' && s.endedAt !== undefined && s.endedAt > from && s.endedAt <= to).length,
    cats: byCategory(xs),
  };
}

const minutes = (ms: number) => `${Math.round(ms / 60000)} min`;

/** The last 7 days vs the 7 days before. Categories compared only with ≥10 answers in both weeks. */
export function weeklySummary(answers: AnswerRecord[], sessions: SessionRecord[], now: number): Recommendation | null {
  const thisW = weekStats(answers, sessions, now - 7 * DAY_MS, now);
  const lastW = weekStats(answers, sessions, now - 14 * DAY_MS, now - 7 * DAY_MS);
  if (thisW.puzzles === 0 && lastW.puzzles === 0) return null;
  const up: string[] = [];
  const down: string[] = [];
  for (const c of CATEGORY_IDS) {
    const a = thisW.cats.get(c);
    const b = lastW.cats.get(c);
    if (!a || !b || a.n < MIN_ANSWERS || b.n < MIN_ANSWERS) continue;
    const d = Math.round(a.accuracy * 100) - Math.round(b.accuracy * 100);
    if (d > 0) up.push(`${CATEGORY_NAMES[c]} +${d}`);
    else if (d < 0) down.push(`${CATEGORY_NAMES[c]} ${d}`);
  }
  const cats = up.length || down.length ? ` Up: ${up.join(', ') || 'none'}. Down: ${down.join(', ') || 'none'}.` : ' No category had 10 puzzles in both weeks to compare.';
  return {
    id: 'weekly',
    kind: 'weekly',
    text: `This week: ${thisW.puzzles} puzzles, ${pct(thisW.accuracy)} accuracy, ${minutes(thisW.timeMs)}, ${plural(thisW.workouts, 'workout')}. Last week: ${lastW.puzzles} puzzles, ${pct(lastW.accuracy)}, ${minutes(lastW.timeMs)}, ${plural(lastW.workouts, 'workout')}.${cats}`,
    reason: 'Last 7 days vs the 7 days before; accuracy is chance-corrected; category changes are in percentage points.',
  };
}
