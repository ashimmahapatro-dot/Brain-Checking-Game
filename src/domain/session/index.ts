// Pure helpers shared by the assessment, workout and practice flows:
// judging a response, timing, reference times and per-answer scoring.
import { referenceTime, scoreAnswer, type ScoredAnswer } from '@/domain/scoring';
import type { AnswerOutcome, AnswerRecord, Puzzle } from '@/domain/types';

export const DEFAULT_TIME_LIMIT_S = 60;
export const DAY_MS = 86_400_000;

export const isFreeEntry = (p: Puzzle): boolean => !p.options || p.options.length === 0;
export const optionsCountOf = (p: Puzzle): number => p.options?.length ?? 0;
export const timeLimitMs = (p: Puzzle): number => (p.timeLimit ?? DEFAULT_TIME_LIMIT_S) * 1000;

/** Free-entry answers compare without case, extra spaces or commas. */
export const normalizeFree = (s: string): string =>
  s.trim().toLowerCase().split(/[\s,]+/).filter(Boolean).join(' ');

export function judge(p: Puzzle, response: string): 'correct' | 'wrong' {
  if (isFreeEntry(p)) return normalizeFree(response) === normalizeFree(p.correctAnswer) ? 'correct' : 'wrong';
  return response === p.correctAnswer ? 'correct' : 'wrong';
}

/**
 * Design estimate of T_ref (PLAN §6): half the item's time limit. It is
 * labelled as an estimate and replaced by the player's own median once there
 * are ≥20 correct answers of that subtype and level.
 */
export const designTRefMs = (p: Puzzle): number => timeLimitMs(p) / 2;

export function tRefFor(
  p: Pick<Puzzle, 'subtype' | 'difficulty'> & { timeLimit?: number },
  history: AnswerRecord[],
): { ms: number; source: 'design-estimate' | 'own-median' } {
  const own = history
    .filter((a) => a.outcome === 'correct' && a.subtype === p.subtype && a.level === p.difficulty)
    .map((a) => a.responseMs);
  return referenceTime(((p.timeLimit ?? DEFAULT_TIME_LIMIT_S) * 1000) / 2, own);
}

/** Answer ids are deterministic per (session, position), so a repeated save overwrites instead of duplicating. */
export const answerId = (sessionId: string, position: number): string => `${sessionId}#${String(position).padStart(3, '0')}`;

export function makeAnswer(
  sessionId: string,
  position: number,
  p: Puzzle,
  outcome: AnswerOutcome,
  responseMs: number,
  timestamp: number,
): AnswerRecord {
  const limit = timeLimitMs(p);
  const ms = outcome === 'timeout' ? limit : Math.max(0, Math.min(Math.round(responseMs), limit));
  return {
    id: answerId(sessionId, position),
    sessionId,
    puzzleId: p.id,
    signature: p.signature,
    category: p.category,
    subtype: p.subtype,
    level: p.difficulty,
    outcome,
    optionsCount: optionsCountOf(p),
    responseMs: ms,
    timestamp,
  };
}

/** Scores a stored answer with the reference time that applied to it. */
export function scoreRecord(a: AnswerRecord, timeLimitMsValue: number, tRefMs: number): ScoredAnswer {
  return scoreAnswer({
    outcome: a.outcome,
    level: a.level,
    optionsCount: a.optionsCount,
    timeMs: a.responseMs,
    timeLimitMs: timeLimitMsValue,
    tRefMs,
  });
}

/** Local calendar date YYYY-MM-DD in the device time zone. */
export function localDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const newSessionId = (kind: string, now: number, salt: number): string =>
  `${kind}-${now.toString(36)}-${Math.floor(salt * 1e9).toString(36)}`;
