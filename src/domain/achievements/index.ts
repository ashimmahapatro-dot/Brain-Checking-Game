// Achievements (PLAN.md §10). Each has one exact condition, evaluated from
// stored data only. No timers, no loss-aversion messages, no expiring rewards.
import { creditOf, snap } from '@/domain/scoring';
import { CATEGORY_IDS, type AnswerRecord, type CategoryId, type Level, type SessionRecord } from '@/domain/types';

export interface AchievementDef {
  id: string;
  title: string;
  condition: string;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first-puzzle', title: 'First Puzzle', condition: 'Answer 1 puzzle (skips and timeouts do not count).' },
  { id: 'puzzles-10', title: '10 Puzzles', condition: 'Answer 10 puzzles (skips and timeouts do not count).' },
  { id: 'puzzles-100', title: '100 Puzzles', condition: 'Answer 100 puzzles (skips and timeouts do not count).' },
  { id: 'streak-7', title: '7-Day Streak', condition: 'Reach a current streak of 7 days.' },
  { id: 'streak-30', title: '30-Day Streak', condition: 'Reach a current streak of 30 days.' },
  { id: 'perfect-accuracy', title: 'Perfect Accuracy', condition: 'Complete a session of at least 10 items with every item correct (no skips or timeouts).' },
  { id: 'logic-master', title: 'Logic Master', condition: 'Logical reasoning: your last 20 answers at Advanced or Expert have chance-corrected accuracy of at least 0.80.' },
  { id: 'memory-champion', title: 'Memory Champion', condition: 'Memory: your last 20 answers at Advanced or Expert have chance-corrected accuracy of at least 0.80.' },
  { id: 'spatial-thinker', title: 'Spatial Thinker', condition: 'Spatial reasoning: your last 20 answers at Advanced or Expert have chance-corrected accuracy of at least 0.80.' },
  { id: 'expert-challenger', title: 'Expert Challenger', condition: 'Answer 10 puzzles correctly at Expert level (any category).' },
];

export const MASTERY_ITEMS = 20;
export const MASTERY_LEVEL = 4;
export const MASTERY_ACCURACY = 0.8;

const isAnswered = (a: AnswerRecord) => a.outcome === 'correct' || a.outcome === 'wrong';
const chrono = (a: AnswerRecord, b: AnswerRecord) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Chance-corrected accuracy of the category's last 20 answers at level ≥ 4, or null with fewer than 20. */
export function masteryAccuracy(answers: AnswerRecord[], category: CategoryId): number | null {
  const xs = answers.filter((a) => a.category === category && a.level >= MASTERY_LEVEL).sort(chrono).slice(-MASTERY_ITEMS);
  if (xs.length < MASTERY_ITEMS) return null;
  return Math.max(0, snap(xs.reduce((s, a) => s + creditOf(a.outcome, a.optionsCount), 0)) / xs.length);
}

/** A complete session with ≥ 10 items, all of them answered correctly. */
export function isPerfectSession(session: SessionRecord, answers: AnswerRecord[]): boolean {
  if (session.status !== 'complete') return false;
  const own = answers.filter((a) => a.sessionId === session.id);
  return own.length >= 10 && own.length === session.itemIds.length && own.every((a) => a.outcome === 'correct');
}

export interface AchievementInput {
  answers: AnswerRecord[];
  sessions: SessionRecord[];
  currentStreak: number;
}

/** Ids of every achievement whose condition holds now. */
export function metAchievements({ answers, sessions, currentStreak }: AchievementInput): Set<string> {
  const met = new Set<string>();
  const answered = answers.filter(isAnswered).length;
  if (answered >= 1) met.add('first-puzzle');
  if (answered >= 10) met.add('puzzles-10');
  if (answered >= 100) met.add('puzzles-100');
  if (currentStreak >= 7) met.add('streak-7');
  if (currentStreak >= 30) met.add('streak-30');
  if (sessions.some((s) => isPerfectSession(s, answers))) met.add('perfect-accuracy');
  const mastery: [string, CategoryId][] = [
    ['logic-master', 'logical'],
    ['memory-champion', 'memory'],
    ['spatial-thinker', 'spatial'],
  ];
  for (const [id, cat] of mastery) {
    const acc = masteryAccuracy(answers, cat);
    if (acc !== null && acc >= MASTERY_ACCURACY) met.add(id);
  }
  if (answers.filter((a) => a.level === 5 && a.outcome === 'correct').length >= 10) met.add('expert-challenger');
  return met;
}

/**
 * Highest level reached per category (smart features S2): the current level or
 * any level recorded by an adaptive decision, whichever is higher, so a later
 * drop never lowers it. Only categories with at least one answer, in order.
 */
export function levelsReached(answers: AnswerRecord[], sessions: SessionRecord[], levels: Partial<Record<CategoryId, Level>>): { category: CategoryId; level: Level }[] {
  const answered = new Set(answers.map((a) => a.category));
  const decisions = sessions.flatMap((s) => s.decisions);
  return CATEGORY_IDS.filter((c) => answered.has(c)).map((c) => {
    const recorded = decisions.filter((d) => d.category === c && d.level !== undefined).map((d) => d.level!);
    return { category: c, level: Math.max(levels[c] ?? 2, ...recorded) as Level };
  });
}
