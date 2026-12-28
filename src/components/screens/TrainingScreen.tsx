'use client';
// Daily workout (mode "workout") and focused practice (mode "practice").
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { effectPrefsOf, type EffectPrefs } from '@/domain/feedback';
import { dueEntries, mixedReviewItems, nextReviewDay, reviewQueue, shortDay, type ReviewEntry } from '@/domain/mistakes/schedule';
import type { ScoredAnswer } from '@/domain/scoring';
import { localDate, newSessionId } from '@/domain/session';
import { weakCategories } from '@/domain/recommendations';
import { whyLabel } from '@/domain/why';
import { CATEGORY_IDS, CATEGORY_NAMES, LEVEL_NAMES, type AnswerRecord, type CategoryId, type PrefsRecord, type Puzzle, type SessionRecord } from '@/domain/types';
import { planPractice, planWorkout, type Levels } from '@/domain/workout';
import type { Repository } from '@/persistence/repository';
import { finishWorkout, resumePosition, sessionScore } from '@/lib/flow';
import { loadBank, loadBanks } from '@/lib/bankClient';
import { updateProgress } from '@/lib/insights';
import { SessionRunner } from '@/components/session/SessionRunner';
import { SessionResults } from '@/components/session/Results';
import { useRepository } from '@/components/session/useRepository';
import { StorageNotice } from './StorageNotice';

type Mode = 'workout' | 'practice';
type View =
  | { v: 'loading' }
  | { v: 'error'; message: string }
  | { v: 'intro'; open: SessionRecord | null; levels: Levels; minutes: 10 | 15 | 20; doneToday: SessionRecord | null; review: { due: number; next?: string } }
  | { v: 'running'; session: SessionRecord; puzzles: Map<string, Puzzle>; resumedAt?: number; effects: EffectPrefs }
  | { v: 'results'; session: SessionRecord; score: number | null; answers: AnswerRecord[]; scored: ScoredAnswer[] };

const DEFAULT_PREFS: PrefsRecord = { key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false };

async function puzzlesFor(ids: string[], categories: readonly CategoryId[]): Promise<Map<string, Puzzle>> {
  const banks = await loadBanks(categories);
  const all = new Map(Object.values(banks).flat().map((p) => [p!.id, p!] as const));
  return new Map(ids.filter((id) => all.has(id)).map((id) => [id, all.get(id)!]));
}

const categoryOfId = (id: string): CategoryId | undefined => CATEGORY_IDS.find((c) => id.startsWith(`${c}-`));

// ---------- actions (outside the component: they read the clock and write storage) ----------

async function resultsView(r: Repository, s: SessionRecord, puzzles: Map<string, Puzzle>): Promise<View> {
  const res = await sessionScore(r, s, (id) => puzzles.get(id));
  if (s.kind === 'workout') {
    const prefs = (await r.get('prefs', 'prefs')) ?? DEFAULT_PREFS;
    await finishWorkout(r, s, prefs.workoutMinutes, res.score);
  }
  await updateProgress(r, Date.now());
  return { v: 'results', session: s, ...res };
}

/**
 * "Why this puzzle" for every item of a session, worked out from answers given
 * before the session began. runView saves it on the session the first time, so a
 * label never changes on reload or resume, even after a level change.
 */
async function whyLabels(r: Repository, s: SessionRecord, puzzles: Map<string, Puzzle>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (s.kind === 'assessment') return out;
  const before = (await r.getAll('answers')).filter((a) => a.sessionId !== s.id && a.timestamp < s.startedAt);
  const levels = new Map((await r.getAll('levels')).map((l) => [l.category, l.level]));
  const seen = new Set(before.map((a) => a.puzzleId));
  const weak = weakCategories(before, s.startedAt);
  const queue = new Map(reviewQueue(before).map((e) => [e.puzzleId, e]));
  const today = localDate(s.startedAt);
  const kind = s.review ? 'review' : s.kind === 'workout' ? 'workout' : 'practice';
  for (const id of s.itemIds) {
    const p = puzzles.get(id);
    if (!p) continue;
    const review = kind === 'review' ? queue.get(id) : undefined;
    out.set(
      id,
      whyLabel({ kind: review ? 'review' : kind === 'review' ? 'practice' : kind, difficulty: p.difficulty, currentLevel: levels.get(p.category) ?? 2, seenBefore: seen.has(id), weak: weak.has(p.category), review, today }),
    );
  }
  return out;
}

async function runView(r: Repository, s: SessionRecord, resumed: boolean): Promise<View> {
  const cats = [...new Set(s.itemIds.map(categoryOfId).filter((c): c is CategoryId => !!c))];
  const puzzles = await puzzlesFor(s.itemIds, cats);
  const fixed = resumed ? await resumePosition(r, s) : s;
  if (fixed.status === 'complete') return resultsView(r, fixed, puzzles);
  const osReducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const effects = effectPrefsOf(await r.get('prefs', 'prefs'), osReducedMotion);
  let session = fixed;
  if (!session.why && session.kind !== 'assessment') {
    session = { ...session, why: Object.fromEntries(await whyLabels(r, session, puzzles)) };
    await r.put('sessions', session);
  }
  return { v: 'running', session, puzzles, resumedAt: resumed ? Date.now() : undefined, effects };
}

async function startWorkoutFlow(r: Repository, minutes: 10 | 15 | 20): Promise<SessionRecord> {
  const now = Date.now();
  const prefs = (await r.get('prefs', 'prefs')) ?? DEFAULT_PREFS;
  if (prefs.workoutMinutes !== minutes) await r.put('prefs', { ...prefs, workoutMinutes: minutes });
  const banks = await loadBanks(CATEGORY_IDS);
  const history = await r.getAll('answers');
  const levels = Object.fromEntries((await r.getAll('levels')).map((l) => [l.category, l])) as Levels;
  const plan = planWorkout({ banks, levels, history, minutes, now, seed: now % 2_147_483_647 });
  if (plan.length === 0) throw new Error('No puzzles are available for a workout.');
  const s: SessionRecord = {
    id: newSessionId('workout', now, Math.random()),
    kind: 'workout',
    status: 'in-progress',
    startedAt: now,
    itemIds: plan.map((x) => x.puzzleId),
    position: 0,
    decisions: [],
  };
  await r.put('sessions', s);
  await r.put('workouts', { date: localDate(now), sessionId: s.id, completed: false, score: null, minutes });
  return s;
}

async function startPracticeFlow(r: Repository, category: CategoryId, levels: Levels): Promise<SessionRecord> {
  const now = Date.now();
  const open = (await r.getAll('sessions')).filter((s) => s.kind === 'practice' && s.status === 'in-progress');
  for (const s of open) await r.put('sessions', { ...s, status: 'incomplete', endedAt: now });
  const bank = await loadBank(category);
  const plan = planPractice({ category, bank, levels, history: await r.getAll('answers'), now, seed: now % 2_147_483_647 });
  if (plan.length === 0) throw new Error('No puzzles are available for this category.');
  const s: SessionRecord = {
    id: newSessionId('practice', now, Math.random()),
    kind: 'practice',
    status: 'in-progress',
    startedAt: now,
    category,
    itemIds: plan.map((x) => x.puzzleId),
    position: 0,
    decisions: [],
  };
  await r.put('sessions', s);
  return s;
}

/** Puzzles on the review schedule that are still in the bank (a puzzle removed by a bank update is left out). */
async function reviewable(r: Repository): Promise<{ queue: ReviewEntry[]; puzzles: Map<string, Puzzle> }> {
  const queue = reviewQueue(await r.getAll('answers'));
  if (queue.length === 0) return { queue, puzzles: new Map() };
  const puzzles = await puzzlesFor(queue.map((e) => e.puzzleId), [...new Set(queue.map((e) => e.category))]);
  return { queue: queue.filter((e) => puzzles.has(e.puzzleId)), puzzles };
}

async function startReviewFlow(r: Repository): Promise<SessionRecord> {
  const now = Date.now();
  const open = (await r.getAll('sessions')).filter((s) => s.kind === 'practice' && s.status === 'in-progress');
  for (const s of open) await r.put('sessions', { ...s, status: 'incomplete', endedAt: now });
  const { queue, puzzles } = await reviewable(r);
  const itemIds = mixedReviewItems(dueEntries(queue, localDate(now)), (id) => puzzles.has(id));
  if (itemIds.length === 0) throw new Error('No mistakes to review.');
  const s: SessionRecord = {
    id: newSessionId('practice', now, Math.random()),
    kind: 'practice',
    review: true,
    status: 'in-progress',
    startedAt: now,
    itemIds,
    position: 0,
    decisions: [],
  };
  await r.put('sessions', s);
  return s;
}

export function TrainingScreen({ mode }: { mode: Mode }) {
  const repoState = useRepository();
  const [view, setView] = useState<View>({ v: 'loading' });
  const [timed, setTimed] = useState(true);
  const repo = repoState.status === 'ready' || repoState.status === 'memory' ? repoState.repo : null;

  const refresh = useCallback(
    async (r: Repository) => {
      try {
        const now = Date.now();
        const today = localDate(now);
        const sessions = (await r.getAll('sessions')).filter((s) => s.kind === mode);
        // Workouts resume only on the same local day; older unfinished ones become incomplete.
        for (const s of sessions) {
          if (s.status === 'in-progress' && localDate(s.startedAt) !== today) {
            await r.put('sessions', { ...s, status: 'incomplete', endedAt: now });
            if (mode === 'workout') {
              const w = await r.get('workouts', localDate(s.startedAt));
              if (w && w.sessionId === s.id) await r.put('workouts', { ...w, completed: false });
            }
          }
        }
        const open = sessions.find((s) => s.status === 'in-progress' && localDate(s.startedAt) === today) ?? null;
        const doneToday =
          mode === 'workout' ? (sessions.filter((s) => s.status === 'complete' && localDate(s.startedAt) === today).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null) : null;
        const levels = Object.fromEntries((await r.getAll('levels')).map((l) => [l.category, l])) as Levels;
        const prefs = (await r.get('prefs', 'prefs')) ?? DEFAULT_PREFS;
        const queue = mode === 'practice' ? (await reviewable(r)).queue : [];
        const review = { due: dueEntries(queue, today).length, next: nextReviewDay(queue) };
        setView({ v: 'intro', open, levels, minutes: prefs.workoutMinutes, doneToday, review });
      } catch (e) {
        setView({ v: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    },
    [mode],
  );

  useEffect(() => {
    // Loading saved sessions from IndexedDB is an external-system sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (repo) void refresh(repo);
  }, [repo, refresh]);

  if (repoState.status === 'loading' || view.v === 'loading') return <p>Loading…</p>;
  if (repoState.status === 'blocked') return <StorageNotice message={repoState.message} />;
  if (view.v === 'error') return <p role="alert">{view.message}</p>;
  const r = repo!;

  const go = (p: Promise<View>) =>
    void p.then(setView, (e: unknown) => setView({ v: 'error', message: e instanceof Error ? e.message : String(e) }));
  const showResults = (s: SessionRecord, puzzles: Map<string, Puzzle>) => go(resultsView(r, s, puzzles));
  const run = (s: SessionRecord, resumed: boolean) => go(runView(r, s, resumed));
  const startWorkout = (minutes: 10 | 15 | 20) => go(startWorkoutFlow(r, minutes).then((s) => runView(r, s, false)));
  const startPractice = (category: CategoryId, levels: Levels) => go(startPracticeFlow(r, category, levels).then((s) => runView(r, s, false)));
  const startReview = () => go(startReviewFlow(r).then((s) => runView(r, s, false)));

  const timerToggle = (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" className="h-5 w-5" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
      Use time limits
    </label>
  );

  return (
    <div className="flex flex-col gap-4">
      {repoState.status === 'memory' && <StorageNotice message={repoState.message} />}
      {view.v === 'intro' && mode === 'workout' && (
        <section className="card flex flex-col gap-3" data-testid="workout-intro">
          <h2 className="text-xl font-semibold">Daily workout</h2>
          {view.open ? (
            <>
              <p>
                You have a workout in progress from today ({view.open.position} of {view.open.itemIds.length} done).
              </p>
              {timerToggle}
              <button type="button" className="btn-primary self-start" onClick={() => void run(view.open!, true)}>
                Resume workout
              </button>
            </>
          ) : view.doneToday ? (
            <>
              <p data-testid="done-today">Today&apos;s workout is complete. Come back tomorrow for the next one, or practise a single category now.</p>
              <Link href="/practice/" className="btn-primary self-start">
                Focused practice
              </Link>
            </>
          ) : (
            <>
              <p>A mix of categories chosen from your recent results, mostly at your current level. Length:</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Workout length">
                {([10, 15, 20] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={view.minutes === m}
                    className={view.minutes === m ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => setView({ ...view, minutes: m })}
                  >
                    {m} min
                  </button>
                ))}
              </div>
              {timerToggle}
              <button type="button" className="btn-primary self-start" onClick={() => void startWorkout(view.minutes)}>
                Start workout
              </button>
            </>
          )}
        </section>
      )}
      {view.v === 'intro' && mode === 'practice' && (
        <section className="card flex flex-col gap-3" data-testid="practice-intro">
          <h2 className="text-xl font-semibold">Focused practice</h2>
          <p>Ten puzzles from one category at your current level for it.</p>
          {view.open && (
            <button type="button" className="btn-primary self-start" onClick={() => void run(view.open!, true)}>
              Resume {view.open.review ? 'review' : view.open.category ? CATEGORY_NAMES[view.open.category] : 'practice'} ({view.open.position} of{' '}
              {view.open.itemIds.length})
            </button>
          )}
          {timerToggle}
          {view.review.next !== undefined && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--grid)] p-3" data-testid="review-mistakes">
              <span>
                {view.review.due > 0 ? `Due for review: ${view.review.due}` : `Nothing due today. Next review: ${shortDay(view.review.next)}`}
                <span className="block text-sm text-[var(--muted)]">Missed puzzles come back after 1, 3 and 7 days. Reviews don&apos;t change your level.</span>
              </span>
              {view.review.due > 0 && (
                <button type="button" className="btn-primary" onClick={() => void startReview()}>
                  Review mistakes
                </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {CATEGORY_IDS.map((c) => (
              <button key={c} type="button" className="option" data-category={c} onClick={() => void startPractice(c, view.levels)}>
                <span className="flex-1 text-left">{CATEGORY_NAMES[c]}</span>
                <span className="badge">{LEVEL_NAMES[view.levels[c]?.level ?? 2]}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {view.v === 'running' && (
        <SessionRunner
          repo={r}
          session={view.session}
          puzzles={view.puzzles}
          resumedAt={view.resumedAt}
          timed={timed}
          effects={view.effects}
          whyFor={(id) => view.session.why?.[id]}
          onComplete={(s) => void showResults(s, view.puzzles)}
        />
      )}
      {view.v === 'results' && <SessionResults session={view.session} score={view.score} answers={view.answers} scored={view.scored} />}
    </div>
  );
}
