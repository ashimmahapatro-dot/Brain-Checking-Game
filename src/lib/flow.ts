// Saves one answer and advances the session. Every step is a plain write
// keyed by deterministic ids, so repeating it after a crash or a double tap
// overwrites rather than duplicates. The session record is written last.
import { decide, initialState, type Decision } from '@/domain/adaptive';
import { assessmentResults } from '@/domain/assessment';
import { components, consistency, overall, type ScoredAnswer } from '@/domain/scoring';
import { localDate, makeAnswer, scoreRecord, tRefFor, timeLimitMs } from '@/domain/session';
import type { AnswerOutcome, AnswerRecord, CategoryId, LevelStateRecord, Puzzle, SessionRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';

export interface AnswerResult {
  session: SessionRecord;
  answer: AnswerRecord;
  scored: ScoredAnswer;
  decision: Decision | null;
  levelBefore: LevelStateRecord | null;
}

export type PuzzleLookup = (id: string) => Puzzle | undefined;

/** T_ref for a stored answer: its puzzle's design estimate, or the tuned median. */
export function tRefOfAnswer(a: AnswerRecord, lookup: PuzzleLookup, history: AnswerRecord[]): number {
  const p = lookup(a.puzzleId);
  return tRefFor({ subtype: a.subtype, difficulty: a.level, timeLimit: p?.timeLimit }, history).ms;
}

export async function saveAnswer(
  repo: Repository,
  session: SessionRecord,
  puzzle: Puzzle,
  outcome: AnswerOutcome,
  responseMs: number,
  now: number,
  lookup: PuzzleLookup,
): Promise<AnswerResult> {
  // Review answers (remembered puzzles) are left out of time references; levelWindow also ignores them.
  const history = (await repo.getAll('answers')).filter((a) => !a.review && (a.sessionId !== session.id || a.timestamp < now));
  // A retried save of the same item keeps the first answer and does not count it twice.
  const fresh = makeAnswer(session.id, session.position, puzzle, outcome, responseMs, now);
  const existing = await repo.get('answers', fresh.id);
  const answer = existing && existing.puzzleId === puzzle.id ? existing : session.review ? { ...fresh, review: true as const } : fresh;
  const scored = scoreRecord(answer, timeLimitMs(puzzle), tRefFor(puzzle, history.filter((a) => a.id !== answer.id)).ms);
  if (answer !== existing) {
    await repo.put('answers', answer);
    const stats = await repo.get('categoryStats', puzzle.category);
    await repo.put('categoryStats', {
      category: puzzle.category,
      answered: (stats?.answered ?? 0) + (answer.outcome === 'correct' || answer.outcome === 'wrong' ? 1 : 0),
      correct: (stats?.correct ?? 0) + (answer.outcome === 'correct' ? 1 : 0),
      totalMs: (stats?.totalMs ?? 0) + answer.responseMs,
      updatedAt: now,
    });
  }

  let decision: Decision | null = null;
  let levelBefore: LevelStateRecord | null = null;
  const next: SessionRecord = { ...session, position: session.position + 1, decisions: [...session.decisions] };
  // Assessment answers are scored separately; review answers (Mistakes notebook) never change a level.
  if (session.kind !== 'assessment' && !session.review) {
    const stored = await repo.get('levels', puzzle.category);
    // No record yet: start level 2 with no floor, counting this category's earlier answers.
    const state = stored ?? initialState(puzzle.category, null, 0);
    levelBefore = state;
    const all = [...history.filter((a) => a.id !== answer.id), answer];
    decision = decide(all, state, { tRefMs: (a) => tRefOfAnswer(a, lookup, all) }, now);
    if (!stored || JSON.stringify(decision.next) !== JSON.stringify(stored)) await repo.put('levels', decision.next);
    next.decisions.push({ category: puzzle.category, decision: decision.decision, ruleId: decision.ruleId, reason: decision.reason, at: now, level: decision.next.level });
  }
  if (next.position >= next.itemIds.length) {
    next.status = 'complete';
    next.endedAt = now;
  }
  await repo.put('sessions', next);
  return { session: next, answer, scored, decision, levelBefore };
}

/** Answers saved for a session, in presentation order. */
export async function sessionAnswers(repo: Repository, sessionId: string): Promise<AnswerRecord[]> {
  return (await repo.getAllByIndex('answers', 'sessionId', sessionId)).sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Position to show on resume: never behind the answers already saved. */
export async function resumePosition(repo: Repository, session: SessionRecord): Promise<SessionRecord> {
  const saved = await sessionAnswers(repo, session.id);
  if (saved.length <= session.position) return session;
  const fixed: SessionRecord = { ...session, position: Math.min(saved.length, session.itemIds.length) };
  if (fixed.position >= fixed.itemIds.length) {
    fixed.status = 'complete';
    fixed.endedAt = saved[saved.length - 1]!.timestamp;
  }
  await repo.put('sessions', fixed);
  return fixed;
}

/** After a complete assessment: each category starts at its baseline with floor baseline − 1. */
export async function applyBaselines(repo: Repository, session: SessionRecord, puzzles: Map<string, Puzzle>, now: number): Promise<void> {
  const answers = await sessionAnswers(repo, session.id);
  const history = (await repo.getAll('answers')).filter((a) => a.sessionId !== session.id);
  const result = assessmentResults(answers, puzzles, true, history);
  const levels: LevelStateRecord[] = [];
  for (const c of result.categories) if (c.baseline !== null) levels.push(initialState(c.category, c.baseline, now));
  await repo.putMany('levels', levels);
}

/** Session score (§6.3) with consistency over earlier complete workout/practice sessions. */
export async function sessionScore(
  repo: Repository,
  session: SessionRecord,
  lookup: PuzzleLookup,
): Promise<{ score: number | null; scored: ScoredAnswer[]; answers: AnswerRecord[] }> {
  const all = await repo.getAll('answers');
  const answers = all.filter((a) => a.sessionId === session.id).sort((a, b) => (a.id < b.id ? -1 : 1));
  const before = all.filter((a) => a.timestamp < session.startedAt);
  const scored = answers.map((a) => {
    const p = lookup(a.puzzleId);
    const limit = p ? timeLimitMs(p) : Math.max(1, a.responseMs);
    return scoreRecord(a, limit, tRefOfAnswer(a, lookup, before));
  });
  const sessions = (await repo.getAll('sessions')).filter(
    (s) => s.status === 'complete' && s.kind !== 'assessment' && (s.endedAt ?? 0) <= (session.endedAt ?? Infinity),
  );
  const perSession = sessions.map((s) => {
    const xs = all.filter((a) => a.sessionId === s.id);
    const c = components(xs.map((a) => scoreRecord(a, Math.max(1, a.responseMs), Math.max(1, a.responseMs))));
    return { presented: xs.length, accuracy: c?.accuracy ?? 0, endedAt: s.endedAt ?? 0 };
  });
  perSession.sort((a, b) => a.endedAt - b.endedAt);
  return { score: overall(components(scored), consistency(perSession)), scored, answers };
}

export async function finishWorkout(repo: Repository, session: SessionRecord, minutes: number, score: number | null): Promise<void> {
  await repo.put('workouts', { date: localDate(session.startedAt), sessionId: session.id, completed: session.status === 'complete', score, minutes });
}

export const categoriesOf = (ids: string[], lookup: PuzzleLookup): CategoryId[] =>
  [...new Set(ids.map((id) => lookup(id)?.category).filter((c): c is CategoryId => !!c))];
