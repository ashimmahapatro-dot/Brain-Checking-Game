'use client';
// Dashboard (PLAN.md §10): totals, streaks, today's workout, recent sessions,
// recommendations with their reasons, and achievements. With no answers yet it
// shows an explicit empty state, never placeholder numbers.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, levelsReached } from '@/domain/achievements';
import { lastSessions, scoreHistory, totals, type Totals } from '@/domain/analytics';
import { accuracyOf, pct } from '@/domain/recommendations';
import { formatScore } from '@/domain/scoring';
import { trendDetail, trends, trendTitle, trendTone, type TrendKind } from '@/domain/trends';
import { localDate } from '@/domain/session';
import { countedDays, daysThisWeek } from '@/domain/streaks';
import { CATEGORY_NAMES, LEVEL_NAMES, type SessionRecord, type WorkoutRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';
import { timeLimitsFor } from '@/lib/bankClient';
import { updateProgress, type Progress } from '@/lib/insights';
import { useRepository } from '@/components/session/useRepository';
import { StorageNotice } from './StorageNotice';

interface Data {
  progress: Progress;
  totals: Totals;
  recent: { session: SessionRecord; answered: number; accuracy: number; workout: WorkoutRecord | undefined }[];
  lastExportAt: number | null;
  weeklyGoal: number | null;
  now: number;
}

const BACKUP_REMINDER_DAYS = 7;
const DASHBOARD_TRENDS = 3;
const TREND_ORDER: TrendKind[] = ['improving', 'slower-more-accurate', 'lower', 'steady'];

type View = { v: 'loading' } | { v: 'error'; message: string } | { v: 'ready'; data: Data };

const KIND_NAME: Record<SessionRecord['kind'], string> = { assessment: 'Assessment', workout: 'Workout', practice: 'Practice' };
const STATUS_NAME: Record<SessionRecord['status'], string> = { 'in-progress': 'in progress', complete: 'complete', incomplete: 'incomplete' };

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

async function loadDashboard(repo: Repository): Promise<Data> {
  const progress = await updateProgress(repo, Date.now());
  const limits = await timeLimitsFor(progress.answers);
  const entries = scoreHistory(progress.answers, limits);
  const workouts = new Map((await repo.getAll('workouts')).map((w) => [w.sessionId, w]));
  const recent = lastSessions(progress.sessions).map((s) => {
    const own = progress.answers.filter((a) => a.sessionId === s.id);
    return { session: s, answered: own.length, accuracy: accuracyOf(own).accuracy, workout: workouts.get(s.id) };
  });
  const prefs = await repo.get('prefs', 'prefs');
  return { progress, totals: totals(entries), recent, lastExportAt: prefs?.lastExportAt ?? null, weeklyGoal: prefs?.weeklyGoal ?? null, now: Date.now() };
}

function Stat({ id, label, value, note }: { id: string; label: string; value: string; note?: string }) {
  return (
    <div className="card flex flex-col gap-1" data-testid={`stat-${id}`}>
      <span className="text-xs text-[var(--muted)]">{label}</span>
      <span className="text-2xl font-bold" data-testid={`stat-${id}-value`}>
        {value}
      </span>
      {note && <span className="text-xs text-[var(--muted)]">{note}</span>}
    </div>
  );
}

export function DashboardScreen() {
  const state = useRepository();
  const [view, setView] = useState<View>({ v: 'loading' });
  const repo = state.status === 'ready' || state.status === 'memory' ? state.repo : null;

  useEffect(() => {
    if (!repo) return;
    let live = true;
    loadDashboard(repo).then(
      (data) => live && setView({ v: 'ready', data }),
      (e: unknown) => live && setView({ v: 'error', message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [repo]);

  if (state.status === 'loading' || (repo && view.v === 'loading')) return <p>Loading…</p>;
  if (state.status === 'blocked') return <StorageNotice message={state.message} />;
  if (view.v === 'error') return <p role="alert">{view.message}</p>;
  if (view.v !== 'ready') return null;
  const { progress, totals: t, recent, lastExportAt, weeklyGoal, now } = view.data;

  if (progress.answers.length === 0) {
    return (
      <section className="card flex flex-col gap-3" data-testid="dashboard-empty">
        {state.status === 'memory' && <StorageNotice message={state.message} />}
        <h2 className="text-xl font-semibold">No results yet</h2>
        <p>Your dashboard fills in once you have answered some puzzles. Start with the assessment to set your starting levels, or go straight to a workout.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/assessment/" className="btn-primary">
            Start assessment
          </Link>
          <Link href="/workout/" className="btn-secondary">
            Start workout
          </Link>
        </div>
      </section>
    );
  }

  const today = progress.today;
  const reached = levelsReached(progress.answers, progress.sessions, progress.levels);
  const weekDone = daysThisWeek(countedDays(progress.sessions), localDate(now));
  const unlocked = new Map(progress.achievements.map((a) => [a.id, a.unlockedAt]));
  const recs = progress.recommendations;
  const main = recs.filter((r) => r.kind !== 'insufficient');
  const insufficient = recs.filter((r) => r.kind === 'insufficient');
  // trends() is in category order, and sort is stable, so ties keep that order.
  const shownTrends = trends(progress.answers, progress.levels)
    .filter((x) => x.kind !== 'not-enough-data')
    .sort((a, b) => TREND_ORDER.indexOf(a.kind) - TREND_ORDER.indexOf(b.kind))
    .slice(0, DASHBOARD_TRENDS);

  return (
    <div className="flex flex-col gap-4" data-testid="dashboard">
      {state.status === 'memory' && <StorageNotice message={state.message} />}
      {state.status === 'ready' && (lastExportAt === null || now - lastExportAt > BACKUP_REMINDER_DAYS * 86_400_000) && (
        <section className="card flex flex-wrap items-center gap-3" data-testid="backup-reminder">
          <span className="flex-1 text-sm">
            {lastExportAt === null ? 'You have not downloaded a backup yet.' : `Your last backup was on ${localDate(lastExportAt)}.`} Your data lives only in this browser; a downloaded backup is the only copy that survives clearing it.
          </span>
          <Link href="/settings/" className="btn-secondary">
            Back up now
          </Link>
        </section>
      )}
      <section className="card flex flex-wrap items-center gap-3" data-testid="today-workout" data-state={today ? (today.completed ? 'complete' : 'started') : 'none'}>
        <span className="flex-1">
          {today
            ? today.completed
              ? `Today's workout is complete (score ${formatScore(today.score)}).`
              : "Today's workout is started but not finished."
            : 'No workout yet today.'}
        </span>
        {!today?.completed && (
          <Link href="/workout/" className="btn-primary">
            {today ? 'Resume workout' : 'Start workout'}
          </Link>
        )}
      </section>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat id="puzzles" label="Puzzles" value={String(t.puzzles)} note={`${t.answered} answered, ${t.puzzles - t.answered} skipped or timed out`} />
        <Stat id="accuracy" label="Accuracy (chance-corrected)" value={pct(t.accuracy)} />
        <Stat id="raw-accuracy" label="Correct (raw)" value={pct(t.rawAccuracy)} />
        <Stat id="time" label="Practice time" value={formatDuration(t.practiceMs)} />
        <Stat
          id="current-streak"
          label="Current streak"
          value={`${progress.streak.current} d`}
          note={progress.streak.current === 0 && progress.streak.longest > 0 ? 'Welcome back. Any session today starts a new streak.' : undefined}
        />
        <Stat id="longest-streak" label="Longest streak" value={`${progress.streak.longest} d`} />
        {weeklyGoal !== null && (
          <Stat
            id="week-goal"
            label="This week"
            value={`${weekDone} of ${weeklyGoal} d`}
            note={weekDone >= weeklyGoal ? 'Goal met this week' : undefined}
          />
        )}
        <Stat id="points" label="Points" value={String(Math.round(t.points))} />
        <Stat
          id="strongest"
          label="Strongest category"
          value={t.strongest ? CATEGORY_NAMES[t.strongest.category] : '—'}
          note={t.strongest ? pct(t.strongest.accuracy) : 'Needs 10 answers in at least two categories'}
        />
        <Stat
          id="weakest"
          label="Weakest category"
          value={t.weakest ? CATEGORY_NAMES[t.weakest.category] : '—'}
          note={t.weakest ? pct(t.weakest.accuracy) : 'Needs 10 answers in at least two categories'}
        />
      </section>

      <section className="card flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Last {recent.length === 1 ? 'session' : `${recent.length} sessions`}</h2>
        <ul className="flex flex-col gap-1" data-testid="recent-sessions">
          {recent.map(({ session: s, answered, accuracy, workout }) => (
            <li key={s.id} className="flex flex-wrap gap-x-3 text-sm" data-session-kind={s.kind} data-status={s.status}>
              <span className="font-medium">{s.review ? 'Review mistakes' : `${KIND_NAME[s.kind]}${s.category ? ` · ${CATEGORY_NAMES[s.category]}` : ''}`}</span>
              <span>{localDate(s.startedAt)}</span>
              <span>
                {answered} of {s.itemIds.length} items, {STATUS_NAME[s.status]}
              </span>
              <span>accuracy {pct(accuracy)}</span>
              {workout && workout.score !== null && <span>score {formatScore(workout.score)}</span>}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-4">
          <Link href="/analytics/" className="text-[var(--accent)] underline">
            Charts and trends
          </Link>
          <Link href="/scoring/" className="text-[var(--accent)] underline">
            How scoring works
          </Link>
        </div>
      </section>

      <section className="card flex flex-col gap-2" data-testid="recommendations">
        <h2 className="text-lg font-semibold">Recommendations</h2>
        <p className="text-xs text-[var(--muted)]">Rule-based suggestions from your last 30 days. They describe practice results only and are not a diagnosis of anything.</p>
        <ul className="flex flex-col gap-2">
          {main.map((r) => (
            <li key={r.id} data-rec={r.id} data-kind={r.kind}>
              <p>{r.text}</p>
              <p className="text-xs text-[var(--muted)]" data-testid="rec-reason">
                Why: {r.reason}
              </p>
            </li>
          ))}
        </ul>
        {insufficient.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm">Categories without enough data ({insufficient.length})</summary>
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              {insufficient.map((r) => (
                <li key={r.id} data-rec={r.id} data-kind={r.kind}>
                  {r.text}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card flex flex-col gap-2" data-testid="trends">
        <h2 className="text-lg font-semibold">Trends</h2>
        {shownTrends.length ? (
          <ul className="flex flex-col gap-2">
            {shownTrends.map((x) => (
              <li key={x.category} data-category={x.category} data-kind={x.kind} className="flex flex-col gap-1">
                <span className="badge self-start" data-tone={trendTone(x.kind)}>
                  {trendTitle(x)}
                </span>
                <span className="text-xs text-[var(--muted)]">{trendDetail(x)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">No trends yet: a category needs 40 answers at one level.</p>
        )}
        <p className="text-xs text-[var(--muted)]">Trends describe these puzzle types only.</p>
        <Link href="/analytics/" className="self-start text-sm underline">
          All trends
        </Link>
      </section>

      <section className="card flex flex-col gap-2" data-testid="achievements">
        <h2 className="text-lg font-semibold">
          Achievements ({unlocked.size} of {ACHIEVEMENTS.length})
        </h2>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {ACHIEVEMENTS.map((a) => {
            const at = unlocked.get(a.id);
            return (
              <li key={a.id} data-achievement={a.id} data-unlocked={at ? '1' : '0'} className={`rounded-lg border p-2 ${at ? 'border-[var(--good)]' : 'border-[var(--grid)] text-[var(--muted)]'}`}>
                <p className="font-medium">
                  {at ? '★ ' : ''}
                  {a.title}
                </p>
                <p className="text-xs text-[var(--muted)]">{a.condition}</p>
                {at && <p className="text-xs">Unlocked {localDate(at)}</p>}
              </li>
            );
          })}
        </ul>
        <h3 className="font-semibold">Levels reached</h3>
        <ul className="flex flex-wrap gap-2" data-testid="levels-reached">
          {reached.map((r) => (
            <li key={r.category} data-category={r.category}>
              <span className="badge" data-tone="good">
                Reached {LEVEL_NAMES[r.level]} in {CATEGORY_NAMES[r.category]}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
