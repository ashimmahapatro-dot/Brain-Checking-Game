'use client';
// One puzzle: optional study phase, answer phase with timer and skip, then
// feedback. A single-submit guard locks the choice on the first submit, skip
// or timeout, so double taps and a late timer cannot record a second answer.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { EffectPrefs } from '@/domain/feedback';
import { isFreeEntry, judge, timeLimitMs } from '@/domain/session';
import { LEVEL_NAMES, type AnswerOutcome, type Level, type Puzzle } from '@/domain/types';
import { playFeedback, unlockAudio } from '@/lib/feedbackFx';
import { Burst } from './Burst';
import { hasStudy, optionVisual, promptOf, Stimulus, Study } from './Stimulus';

export interface Feedback {
  outcome: AnswerOutcome;
  points: number;
  level: Level;
  /** Adaptive decision text, when one was made. */
  reason?: string;
  moved?: 'up' | 'down';
  /** Correct answers in a row, this one included. */
  run?: number;
  /** 5 or 10 in a row, or a session finished with every answer correct. */
  milestone?: boolean;
}

interface Props {
  puzzle: Puzzle;
  timed: boolean;
  resumed?: boolean;
  showFeedback: boolean;
  header?: ReactNode;
  /** One line on why this puzzle was picked (never shown in an assessment). */
  why?: string;
  /** Tones, vibration and animations for the answer; absent = none (the assessment). */
  effects?: EffectPrefs;
  /** Persists the answer. Rejects when saving failed. */
  onSubmit(outcome: AnswerOutcome, responseMs: number): Promise<Feedback>;
  onNext(): void;
}

type Phase = 'study' | 'answer' | 'saving' | 'feedback';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

type Fx = 'shake' | 'pop' | 'glow';

/** Animation hooks for the feedback state: the wrong pick shakes, a correct pick pops, the answer glows after a mistake. */
function fxFor(outcome: AnswerOutcome | undefined, isPick: boolean, isAnswer: boolean): Fx | undefined {
  if (outcome === 'correct') return isPick ? 'pop' : undefined;
  if (outcome === 'wrong' || outcome === 'timeout') return isPick && !isAnswer ? 'shake' : isAnswer ? 'glow' : undefined;
  return undefined;
}

const OUTCOME_TEXT: Record<AnswerOutcome, string> = { correct: 'Correct', wrong: 'Not quite', skip: 'Skipped', timeout: "Time's up" };

export function PuzzlePlayer({ puzzle, timed, resumed, showFeedback, header, why, effects, onSubmit, onNext }: Props) {
  const [phase, setPhase] = useState<Phase>(hasStudy(puzzle) ? 'study' : 'answer');
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [remaining, setRemaining] = useState(timeLimitMs(puzzle));
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);
  const started = useRef(0);
  const pending = useRef<{ outcome: AnswerOutcome; ms: number } | null>(null);
  const free = isFreeEntry(puzzle);
  const limit = timeLimitMs(puzzle);

  const save = useCallback(async () => {
    const p = pending.current;
    if (!p) return;
    setPhase('saving');
    setError(null);
    try {
      const fb = await onSubmit(p.outcome, p.ms);
      if (showFeedback) {
        setFeedback(fb);
        setPhase('feedback');
        // Once per answer: the single-submit guard means save() runs once per puzzle.
        if (effects) playFeedback(fb.outcome, fb.run ?? 0, effects);
      } else onNext();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your answer.');
    }
  }, [onSubmit, onNext, showFeedback, effects]);

  const submit = useCallback(
    (kind: 'answer' | 'skip' | 'timeout', response?: string) => {
      if (submitted.current) return;
      submitted.current = true;
      // Start audio inside the tap (iOS); a timeout has no tap, so it relies on an earlier one.
      if (effects?.sound && kind !== 'timeout') unlockAudio();
      const ms = performance.now() - started.current;
      const outcome: AnswerOutcome = kind === 'skip' ? 'skip' : kind === 'timeout' ? 'timeout' : judge(puzzle, response ?? '');
      pending.current = { outcome, ms };
      void save();
    },
    [puzzle, save, effects],
  );

  const beginAnswer = useCallback(() => {
    started.current = performance.now();
    setRemaining(limit);
    setPhase('answer');
  }, [limit]);

  useEffect(() => {
    if (phase === 'answer' && started.current === 0) started.current = performance.now();
  }, [phase]);

  useEffect(() => {
    if (phase !== 'answer' || !timed) return;
    const id = setInterval(() => {
      const left = limit - (performance.now() - started.current);
      setRemaining(left);
      if (left <= 0) submit('timeout');
    }, 200);
    return () => clearInterval(id);
  }, [phase, timed, limit, submit]);

  const locked = phase !== 'answer';
  const answerText = (opt: string, i: number) => optionVisual(puzzle, opt, i) ?? opt;
  const outcome = phase === 'feedback' ? feedback?.outcome : undefined;

  return (
    <article className="card flex flex-col gap-4" data-testid="puzzle" data-puzzle-id={puzzle.id} data-phase={phase} data-motion={effects?.motion ? 'on' : 'off'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--muted)]">
        <div>{header}</div>
        <div className="flex items-center gap-2">
          {resumed && <span className="badge" data-testid="resumed">Resumed</span>}
          <span className="badge">{LEVEL_NAMES[puzzle.difficulty]}</span>
          {timed && phase === 'answer' && (
            <span className="badge tabular-nums" data-testid="timer" aria-label={`Time left ${fmt(remaining)}`}>
              {fmt(remaining)}
            </span>
          )}
        </div>
      </div>
      {why && (
        <p className="badge self-start" data-tone="neutral" data-testid="why-label">
          {why}
        </p>
      )}
      {timed && phase === 'answer' && (
        <div className="h-1 overflow-hidden rounded bg-[var(--surface-2)]" aria-hidden>
          <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.max(0, (100 * remaining) / limit)}%` }} />
        </div>
      )}

      {phase === 'study' ? (
        <Study puzzle={puzzle} onDone={beginAnswer} />
      ) : (
        <>
          <h2 className="text-lg font-semibold leading-snug" data-testid="question">
            {promptOf(puzzle)}
          </h2>
          <Stimulus puzzle={puzzle} />
          {free ? (
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) submit('answer', text);
              }}
            >
              <label className="sr-only" htmlFor="free-answer">
                Your answer
              </label>
              <input
                id="free-answer"
                className="input flex-1"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={text}
                data-fx={outcome === 'timeout' ? undefined : fxFor(outcome, true, outcome === 'correct')}
                disabled={locked}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your answer, separated by spaces"
              />
              <button type="submit" className="btn-primary" disabled={locked || !text.trim()}>
                Submit
              </button>
            </form>
          ) : (
            <>
              <div role="radiogroup" aria-label="Answer options" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {puzzle.options!.map((opt, i) => {
                  const visual = optionVisual(puzzle, opt, i);
                  const isAnswer = phase === 'feedback' && opt === puzzle.correctAnswer;
                  const isWrongPick = phase === 'feedback' && opt === selected && opt !== puzzle.correctAnswer;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="radio"
                      aria-checked={selected === opt}
                      aria-label={visual ? `Option ${i + 1}` : undefined}
                      data-option={opt}
                      data-state={isAnswer ? 'answer' : isWrongPick ? 'wrong' : selected === opt ? 'selected' : undefined}
                      data-fx={fxFor(outcome, opt === selected, opt === puzzle.correctAnswer)}
                      disabled={locked}
                      className="option"
                      onClick={() => setSelected(opt)}
                    >
                      <span className="option-key" aria-hidden>
                        {String.fromCharCode(65 + i)}
                      </span>
                      <span className="flex-1">{visual ?? opt}</span>
                    </button>
                  );
                })}
              </div>
              {phase === 'answer' && (
                <button type="button" className="btn-primary" disabled={selected === null} onClick={() => submit('answer', selected ?? '')}>
                  Submit
                </button>
              )}
            </>
          )}
          {phase === 'answer' && (
            <button type="button" className="btn-secondary self-start" onClick={() => submit('skip')}>
              Skip
            </button>
          )}
        </>
      )}

      {phase === 'saving' && !error && <p className="text-sm text-[var(--muted)]">Saving…</p>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[var(--danger)]">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={() => void save()}>
            Retry saving
          </button>
        </div>
      )}

      {phase === 'feedback' && feedback && (
        <section className="relative flex flex-col gap-3 border-t border-[var(--grid)] pt-3" data-testid="feedback" data-outcome={feedback.outcome} aria-live="polite">
          <p className="text-lg font-semibold" data-good={feedback.outcome === 'correct' ? '1' : undefined}>
            {OUTCOME_TEXT[feedback.outcome]} · {feedback.points >= 0 ? '+' : ''}
            {Math.round(feedback.points)} points · {LEVEL_NAMES[feedback.level]}
            {(feedback.run ?? 0) >= 2 && (
              <>
                {' '}
                <span className="badge align-middle" data-testid="run-badge">
                  {feedback.run} in a row
                </span>
              </>
            )}
          </p>
          {feedback.milestone && effects?.motion && <Burst />}
          {feedback.outcome !== 'correct' && (
            <div className="flex flex-wrap items-center gap-2">
              <span>Answer:</span>
              <strong>{free ? puzzle.correctAnswer : answerText(puzzle.correctAnswer, puzzle.options!.indexOf(puzzle.correctAnswer))}</strong>
            </div>
          )}
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {puzzle.explanation.map((s, i) => (
              <li key={i}>{s.text}</li>
            ))}
          </ol>
          <p className="text-sm text-[var(--muted)]">Method: {puzzle.solvingMethod}</p>
          {feedback.reason && (
            <p className="text-sm" data-testid="decision">
              {feedback.moved === 'up' ? 'Level up. ' : feedback.moved === 'down' ? 'Level down. ' : ''}
              {feedback.reason}
            </p>
          )}
          <button type="button" className="btn-primary self-start" onClick={onNext} autoFocus>
            Next
          </button>
        </section>
      )}
    </article>
  );
}
