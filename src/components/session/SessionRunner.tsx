'use client';
// Runs a stored session item by item. Each answer is saved before the next
// item appears, so a reload resumes at the same place (the interrupted item is
// shown again with a fresh timer and flagged "resumed").
import { useCallback, useMemo, useRef, useState } from 'react';
import { HALF } from '@/domain/assessment';
import { isMilestone, runAfter, type EffectPrefs } from '@/domain/feedback';
import type { AnswerOutcome, Puzzle, SessionRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';
import { saveAnswer, type PuzzleLookup } from '@/lib/flow';
import { PuzzlePlayer, type Feedback } from '@/components/puzzle/PuzzlePlayer';

interface Props {
  repo: Repository;
  session: SessionRecord;
  puzzles: Map<string, Puzzle>;
  /** True when this page load resumed a session already in progress. */
  resumedAt?: number;
  timed: boolean;
  /** Answer effects; leave out for the assessment. */
  effects?: EffectPrefs;
  /** Why each puzzle was picked, by puzzle id (left out for assessments). */
  whyFor?: (puzzleId: string) => string | undefined;
  onComplete(session: SessionRecord): void;
}

export function SessionRunner({ repo, session: initial, puzzles, resumedAt, timed, effects, whyFor, onComplete }: Props) {
  const [session, setSession] = useState(initial);
  const [pausedAtHalf, setPausedAtHalf] = useState(false);
  const latest = useRef(initial);
  // Correct answers in a row in this page visit; a reload starts again at 0.
  const runRef = useRef(0);
  const lookup: PuzzleLookup = useMemo(() => (id) => puzzles.get(id), [puzzles]);
  const isAssessment = session.kind === 'assessment';
  const puzzle = puzzles.get(session.itemIds[session.position] ?? '');

  const onSubmit = useCallback(
    async (outcome: AnswerOutcome, ms: number): Promise<Feedback> => {
      const s = latest.current;
      const p = puzzles.get(s.itemIds[s.position]!)!;
      const res = await saveAnswer(repo, s, p, outcome, ms, Date.now(), lookup);
      latest.current = res.session;
      const run = (runRef.current = runAfter(runRef.current, outcome));
      const d = res.decision;
      return {
        outcome,
        points: res.scored.points,
        level: d?.next.level ?? p.difficulty,
        reason: d && d.ruleId !== 'insufficient' ? d.reason : undefined,
        moved: d && d.decision !== 'stay' ? d.decision : undefined,
        run,
        milestone: isMilestone(run, res.session.status === 'complete', s.itemIds.length),
      };
    },
    [repo, puzzles, lookup],
  );

  const onNext = useCallback(() => {
    const s = latest.current;
    if (s.status === 'complete') {
      onComplete(s);
      return;
    }
    setSession(s);
    if (s.kind === 'assessment' && s.position === HALF) setPausedAtHalf(true);
  }, [onComplete]);

  if (pausedAtHalf) {
    return (
      <section className="card flex flex-col gap-3" data-testid="half-pause">
        <h2 className="text-xl font-semibold">Half-way</h2>
        <p>Your answers so far are saved. Take a short break if you like, then continue with the second half.</p>
        <button type="button" className="btn-primary self-start" onClick={() => setPausedAtHalf(false)}>
          Continue
        </button>
      </section>
    );
  }
  if (!puzzle) return <p role="alert">This item could not be loaded.</p>;

  const header = (
    <span data-testid="progress">
      {isAssessment ? 'Assessment' : session.kind === 'workout' ? 'Workout' : session.review ? 'Review' : 'Practice'} · {session.position + 1} of {session.itemIds.length}
    </span>
  );
  return (
    <>
      <div className="h-1.5 overflow-hidden rounded bg-[var(--surface-2)]" aria-hidden>
        <div className="h-full bg-[var(--accent)] transition-[width]" style={{ width: `${(100 * session.position) / session.itemIds.length}%` }} />
      </div>
      <PuzzlePlayer
        key={`${session.id}:${session.position}`}
        puzzle={puzzle}
        timed={timed}
        resumed={resumedAt !== undefined && session.position === initial.position}
        showFeedback={!isAssessment}
        header={header}
        why={isAssessment ? undefined : whyFor?.(puzzle.id)}
        effects={isAssessment ? undefined : effects}
        onSubmit={onSubmit}
        onNext={onNext}
      />
    </>
  );
}
