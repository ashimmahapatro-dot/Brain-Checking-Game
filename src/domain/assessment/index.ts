// Assessment flow logic (PLAN.md §7): item order per form, form rotation,
// the 24-hour resume window and the results report. Pure functions.
import { components, overall, categoryScore, baselineLevel, median, type ScoredAnswer } from '@/domain/scoring';
import { scoreRecord, tRefFor, timeLimitMs } from '@/domain/session';
import { CATEGORY_IDS, LEVELS, type AnswerRecord, type CategoryId, type Level, type Puzzle, type SessionRecord } from '@/domain/types';

export const FORMS = ['A', 'B', 'C'] as const;
export type FormId = (typeof FORMS)[number];
export const ASSESSMENT_ITEMS = 50;
export const HALF = 25;
export const RESUME_WINDOW_MS = 24 * 3_600_000;
export const NORMAL_VARIATION_POINTS = 20;

export interface AssessmentForms {
  format: 'brainforge-assessment';
  version: 1;
  slots: { category: CategoryId; level: Level; template: string; subtype: string }[];
  order: Record<FormId, CategoryId[]>;
  items: Record<FormId, Puzzle[]>;
}

/** Five blocks of increasing level; within each block the form's fixed category order. */
export function assessmentItemIds(forms: AssessmentForms, form: FormId): string[] {
  const items = forms.items[form];
  const ids: string[] = [];
  for (const level of LEVELS) {
    for (const category of forms.order[form]) {
      const p = items.find((x) => x.category === category && x.difficulty === level);
      if (!p) throw new Error(`form ${form} has no item for ${category} L${level}`);
      ids.push(p.id);
    }
  }
  return ids;
}

/** Forms rotate A → B → C → A, following the most recently started assessment. */
export function nextForm(sessions: SessionRecord[]): FormId {
  const last = sessions
    .filter((s) => s.kind === 'assessment' && s.form)
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!last?.form) return 'A';
  return FORMS[(FORMS.indexOf(last.form) + 1) % FORMS.length]!;
}

export const isResumable = (s: SessionRecord, now: number): boolean =>
  s.kind === 'assessment' && s.status === 'in-progress' && now - s.startedAt <= RESUME_WINDOW_MS;

/** In-progress assessments past the resume window become incomplete. */
export const expiredAssessments = (sessions: SessionRecord[], now: number): SessionRecord[] =>
  sessions.filter((s) => s.kind === 'assessment' && s.status === 'in-progress' && !isResumable(s, now));

export interface CategoryResult {
  category: CategoryId;
  presented: number;
  score: number | null;
  accuracy: number | null;
  rawAccuracy: number | null;
  timeRatio: number | null;
  timeouts: number;
  /** Set only for a complete assessment. */
  baseline: Level | null;
}

export interface AssessmentResult {
  complete: boolean;
  presented: number;
  overall: number | null;
  accuracy: number | null;
  rawAccuracy: number | null;
  timeRatio: number | null;
  timeouts: number;
  categories: CategoryResult[];
}

interface Scored {
  answer: AnswerRecord;
  scored: ScoredAnswer;
  ratio: number;
}

function summarize(xs: Scored[]) {
  const c = components(xs.map((x) => x.scored));
  const answered = xs.filter((x) => x.answer.outcome === 'correct' || x.answer.outcome === 'wrong');
  return {
    c,
    timeRatio: answered.length ? median(answered.map((x) => x.ratio)) : null,
    timeouts: xs.filter((x) => x.answer.outcome === 'timeout').length,
  };
}

/**
 * Results of one assessment. `history` is every earlier answer (for tuned
 * reference times). Baselines are given only when the assessment is complete.
 */
export function assessmentResults(
  answers: AnswerRecord[],
  puzzles: Map<string, Puzzle>,
  complete: boolean,
  history: AnswerRecord[] = [],
): AssessmentResult {
  const scored: Scored[] = answers.map((a) => {
    const p = puzzles.get(a.puzzleId);
    const limit = p ? timeLimitMs(p) : a.responseMs || 1;
    const tRef = p ? tRefFor(p, history).ms : limit / 2;
    return { answer: a, scored: scoreRecord(a, limit, tRef), ratio: a.responseMs / tRef };
  });
  const all = summarize(scored);
  const categories = CATEGORY_IDS.map((category): CategoryResult => {
    const xs = scored.filter((x) => x.answer.category === category);
    const s = summarize(xs);
    return {
      category,
      presented: xs.length,
      score: categoryScore(xs.map((x) => x.scored)),
      accuracy: s.c?.accuracy ?? null,
      rawAccuracy: s.c?.rawAccuracy ?? null,
      timeRatio: s.timeRatio,
      timeouts: s.timeouts,
      baseline: complete && xs.length === LEVELS.length ? baselineLevel(xs.map((x) => x.scored.credit)) : null,
    };
  });
  return {
    complete,
    presented: answers.length,
    overall: overall(all.c, null),
    accuracy: all.c?.accuracy ?? null,
    rawAccuracy: all.c?.rawAccuracy ?? null,
    timeRatio: all.timeRatio,
    timeouts: all.timeouts,
    categories,
  };
}

/** Category comparison with the previous complete assessment. */
export function compareScores(current: number | null, previous: number | null): 'within normal variation' | 'higher' | 'lower' | null {
  if (current === null || previous === null) return null;
  const d = current - previous;
  if (Math.abs(d) < NORMAL_VARIATION_POINTS) return 'within normal variation';
  return d > 0 ? 'higher' : 'lower';
}
