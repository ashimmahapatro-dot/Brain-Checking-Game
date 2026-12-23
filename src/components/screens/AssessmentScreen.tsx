'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  assessmentItemIds,
  assessmentResults,
  ASSESSMENT_ITEMS,
  expiredAssessments,
  isResumable,
  nextForm,
  type AssessmentForms,
  type AssessmentResult,
} from '@/domain/assessment';
import { newSessionId } from '@/domain/session';
import type { Puzzle, SessionRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';
import { applyBaselines, resumePosition, sessionAnswers } from '@/lib/flow';
import { loadAssessmentForms } from '@/lib/bankClient';
import { updateProgress } from '@/lib/insights';
import { SessionRunner } from '@/components/session/SessionRunner';
import { AssessmentResults } from '@/components/session/Results';
import { useRepository } from '@/components/session/useRepository';
import { StorageNotice } from './StorageNotice';

type View =
  | { v: 'loading' }
  | { v: 'error'; message: string }
  | { v: 'intro'; resumable: SessionRecord | null; form: string }
  | { v: 'running'; session: SessionRecord; resumedAt?: number }
  | { v: 'results'; result: AssessmentResult; previous: AssessmentResult | null; form?: string };

function allPuzzles(forms: AssessmentForms): Map<string, Puzzle> {
  return new Map(Object.values(forms.items).flat().map((p) => [p.id, p]));
}

async function resultFor(repo: Repository, s: SessionRecord, puzzles: Map<string, Puzzle>): Promise<AssessmentResult> {
  const answers = await sessionAnswers(repo, s.id);
  const history = (await repo.getAll('answers')).filter((a) => a.timestamp < s.startedAt);
  return assessmentResults(answers, puzzles, s.status === 'complete', history);
}

export function AssessmentScreen() {
  const repoState = useRepository();
  const [view, setView] = useState<View>({ v: 'loading' });
  const [forms, setForms] = useState<AssessmentForms | null>(null);
  const repo = repoState.status === 'ready' || repoState.status === 'memory' ? repoState.repo : null;

  const refresh = useCallback(async (r: Repository) => {
    try {
      // The intro shows at once; the puzzle file (about 290 KB) loads in parallel and enables Start / Resume.
      loadAssessmentForms().then(setForms, (e: unknown) => setView({ v: 'error', message: e instanceof Error ? e.message : String(e) }));
      const now = Date.now();
      const sessions = await r.getAll('sessions');
      for (const s of expiredAssessments(sessions, now)) await r.put('sessions', { ...s, status: 'incomplete', endedAt: s.endedAt ?? now });
      const open = sessions.find((s) => isResumable(s, now)) ?? null;
      setView({ v: 'intro', resumable: open, form: open?.form ?? nextForm(sessions) });
    } catch (e) {
      setView({ v: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    // Loading saved sessions from IndexedDB is an external-system sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (repo) void refresh(repo);
  }, [repo, refresh]);

  if (repoState.status === 'loading' || view.v === 'loading') return <p>Loading…</p>;
  if (repoState.status === 'blocked') return <StorageNotice message={repoState.message} />;
  if (view.v === 'error') return <p role="alert">{view.message}</p>;
  const r = repo!;
  const puzzles = forms ? allPuzzles(forms) : new Map<string, Puzzle>();

  const start = async () => {
    const sessions = await r.getAll('sessions');
    const form = nextForm(sessions);
    const now = Date.now();
    const s: SessionRecord = {
      id: newSessionId('assessment', now, Math.random()),
      kind: 'assessment',
      status: 'in-progress',
      startedAt: now,
      form,
      itemIds: assessmentItemIds(forms!, form),
      position: 0,
      decisions: [],
    };
    await r.put('sessions', s);
    setView({ v: 'running', session: s });
  };

  const resume = async (s: SessionRecord) => {
    const fixed = await resumePosition(r, s);
    if (fixed.status === 'complete') return complete(fixed);
    setView({ v: 'running', session: fixed, resumedAt: Date.now() });
  };

  const abandon = async (s: SessionRecord) => {
    const ended: SessionRecord = { ...s, status: 'incomplete', endedAt: Date.now() };
    await r.put('sessions', ended);
    setView({ v: 'results', result: await resultFor(r, ended, puzzles), previous: null, form: ended.form });
  };

  async function complete(s: SessionRecord) {
    await applyBaselines(r, s, puzzles, Date.now());
    await updateProgress(r, Date.now());
    const previousSession = (await r.getAll('sessions'))
      .filter((x) => x.kind === 'assessment' && x.status === 'complete' && x.id !== s.id && x.startedAt < s.startedAt)
      .sort((a, b) => b.startedAt - a.startedAt)[0];
    setView({
      v: 'results',
      result: await resultFor(r, s, puzzles),
      previous: previousSession ? await resultFor(r, previousSession, puzzles) : null,
      form: s.form,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {repoState.status === 'memory' && <StorageNotice message={repoState.message} />}
      {view.v === 'intro' && (
        <section className="card flex flex-col gap-3" data-testid="assessment-intro">
          <h2 className="text-xl font-semibold">Starting assessment</h2>
          <p>
            {ASSESSMENT_ITEMS} puzzles: one per category at each of five levels, easiest first. Each has a fixed time limit, and there are no hints. It takes
            roughly 20–25 minutes, with an optional pause half-way. Your answers are saved as you go.
          </p>
          <p className="text-sm text-[var(--muted)]">
            The result sets a starting level for each category. It measures performance on these tasks only; it is not an IQ test.
          </p>
          {view.resumable ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={!forms} onClick={() => void resume(view.resumable!)}>
                Resume assessment ({view.resumable.position} of {view.resumable.itemIds.length} done)
              </button>
              <button type="button" className="btn-secondary" disabled={!forms} onClick={() => void abandon(view.resumable!)}>
                Stop and see partial results
              </button>
            </div>
          ) : (
            <button type="button" className="btn-primary self-start" disabled={!forms} onClick={() => void start()}>
              Start assessment (form {view.form})
            </button>
          )}
        </section>
      )}
      {view.v === 'running' && (
        <SessionRunner repo={r} session={view.session} puzzles={puzzles} resumedAt={view.resumedAt} timed onComplete={(s) => void complete(s)} />
      )}
      {view.v === 'results' && <AssessmentResults result={view.result} previous={view.previous} form={view.form} />}
    </div>
  );
}
