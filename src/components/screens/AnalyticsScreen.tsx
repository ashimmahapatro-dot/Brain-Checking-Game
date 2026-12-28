'use client';
// Analytics charts (PLAN.md §10), drawn as plain SVG: no chart dependency.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { categoryAccuracy, levelSeries, scoreHistory, scoreSeries, timeRatioSeries, type Period, type Point, type ScoredEntry } from '@/domain/analytics';
import { pct } from '@/domain/recommendations';
import { trendDetail, trends, trendTitle, trendTone } from '@/domain/trends';
import { RangeBar } from '@/components/charts/RangeBar';
import { localDate } from '@/domain/session';
import { CATEGORY_IDS, CATEGORY_NAMES, LEVEL_NAMES, type CategoryId, type Level, type SessionRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';
import { timeLimitsFor } from '@/lib/bankClient';
import { useRepository } from '@/components/session/useRepository';
import { StorageNotice } from './StorageNotice';

type View = { v: 'loading' } | { v: 'error'; message: string } | { v: 'ready'; entries: ScoredEntry[]; sessions: SessionRecord[]; levels: Partial<Record<CategoryId, Level>> };

async function loadAnalytics(repo: Repository): Promise<View> {
  const [answers, sessions, levelRecs] = await Promise.all([repo.getAll('answers'), repo.getAll('sessions'), repo.getAll('levels')]);
  const levels = Object.fromEntries(levelRecs.map((l) => [l.category, l.level])) as Partial<Record<CategoryId, Level>>;
  return { v: 'ready', entries: scoreHistory(answers, await timeLimitsFor(answers)), sessions, levels };
}

const W = 320;
const H = 140;
const PAD = 28;

function LineChart({ id, title, points, yMax, yLabel }: { id: string; title: string; points: Point[]; yMax: number; yLabel: (v: number) => string }) {
  if (points.length === 0) return null;
  const x = (i: number) => PAD + (points.length === 1 ? (W - 2 * PAD) / 2 : (i * (W - 2 * PAD)) / (points.length - 1));
  const y = (v: number) => H - PAD - (Math.min(v, yMax) / yMax) * (H - 2 * PAD);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return (
    <figure className="card flex flex-col gap-1" data-testid={`chart-${id}`} data-points={points.length}>
      <figcaption className="font-semibold">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${points.map((p) => `${p.key} ${yLabel(p.value)}`).join(', ')}`} className="w-full">
        <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="var(--grid)" />
        <line x1={PAD} y1={PAD} x2={PAD} y2={H - PAD} stroke="var(--grid)" />
        <text x={2} y={PAD + 4} fontSize="9" fill="var(--muted)">
          {yLabel(yMax)}
        </text>
        <text x={2} y={H - PAD} fontSize="9" fill="var(--muted)">
          {yLabel(0)}
        </text>
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2" />
        {points.map((p, i) => (
          <circle key={p.key} cx={x(i)} cy={y(p.value)} r="3" fill="var(--accent)">
            <title>{`${p.key}: ${yLabel(p.value)} (${p.n} items)`}</title>
          </circle>
        ))}
        <text x={PAD} y={H - 8} fontSize="9" fill="var(--muted)">
          {points[0]!.key}
        </text>
        {points.length > 1 && (
          <text x={W - PAD} y={H - 8} fontSize="9" fill="var(--muted)" textAnchor="end">
            {points[points.length - 1]!.key}
          </text>
        )}
      </svg>
    </figure>
  );
}

export function AnalyticsScreen() {
  const state = useRepository();
  const [view, setView] = useState<View>({ v: 'loading' });
  const [period, setPeriod] = useState<Period>('day');
  const [cat, setCat] = useState<CategoryId>('logical');
  const repo = state.status === 'ready' || state.status === 'memory' ? state.repo : null;

  useEffect(() => {
    if (!repo) return;
    let live = true;
    loadAnalytics(repo).then(
      (v) => live && setView(v),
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

  if (view.entries.length === 0) {
    return (
      <section className="card flex flex-col gap-3" data-testid="analytics-empty">
        <p>No results yet, so there is nothing to chart.</p>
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

  const scores = scoreSeries(view.entries, period);
  const ratios = timeRatioSeries(view.entries);
  const byCat = categoryAccuracy(view.entries.map((e) => e.answer));
  const trendList = trends(view.entries.map((e) => e.answer), view.levels);
  const levels = levelSeries(view.sessions)[cat] ?? [];
  const levelPoints: Point[] = levels.map((l) => ({ key: localDate(l.at), value: l.level, n: 1 }));

  return (
    <div className="flex flex-col gap-4" data-testid="analytics">
      <p className="text-sm text-[var(--muted)]">
        Scores here use the §6 formula without the consistency part, so they can differ slightly from a session&apos;s results screen. They describe
        these practised tasks only; they are not an IQ score.
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Score period">
        {(['day', 'week', 'month'] as const).map((p) => (
          <button key={p} type="button" role="radio" aria-checked={period === p} className={period === p ? 'btn-primary' : 'btn-secondary'} onClick={() => setPeriod(p)}>
            {p === 'day' ? 'Daily' : p === 'week' ? 'Weekly' : 'Monthly'}
          </button>
        ))}
      </div>
      <LineChart id="score" title={`Overall score (${period === 'day' ? 'per day' : period === 'week' ? 'per week, Monday start' : 'per month'})`} points={scores} yMax={1000} yLabel={(v) => String(Math.round(v))} />

      <figure className="card flex flex-col gap-2" data-testid="chart-category-accuracy">
        <figcaption className="font-semibold">Accuracy by category (chance-corrected, all time)</figcaption>
        <ul className="flex flex-col gap-1">
          {byCat.map((c) => (
            <li key={c.category} className="flex items-center gap-2 text-sm" data-category={c.category}>
              <span className="w-40 shrink-0">{CATEGORY_NAMES[c.category]}</span>
              {c.n ? (
                <>
                  <span className="h-3 flex-1 rounded bg-[var(--surface-2)]" aria-hidden>
                    <span className="block h-3 rounded bg-[var(--accent)]" style={{ width: `${Math.round(c.accuracy * 100)}%` }} />
                  </span>
                  <span className="w-20 text-right">
                    {pct(c.accuracy)} ({c.n})
                  </span>
                </>
              ) : (
                <span className="text-[var(--muted)]">no answers</span>
              )}
            </li>
          ))}
        </ul>
      </figure>

      <section className="card flex flex-col gap-3" data-testid="trends-all">
        <h2 className="font-semibold">Trends by category</h2>
        <p className="text-xs text-[var(--muted)]">Your last 20 answers at one level against the 20 before. A change is shown only when the ranges do not overlap. Trends describe these puzzle types only.</p>
        {trendList.map((t) => {
          const name = CATEGORY_NAMES[t.category];
          return (
            <div key={t.category} className="flex flex-col gap-1" data-testid="trend" data-category={t.category} data-kind={t.kind}>
              <span className="badge self-start" data-tone={trendTone(t.kind)}>
                {trendTitle(t)}
              </span>
              <p className="text-xs text-[var(--muted)]">{trendDetail(t)}</p>
              {t.previous && t.recent && (
                <>
                  <RangeBar label={`${name}, 20 before`} value={t.previous.accuracy} low={t.previous.low} high={t.previous.high} n={t.previous.n} />
                  <RangeBar label={`${name}, last 20`} value={t.recent.accuracy} low={t.recent.low} high={t.recent.high} n={t.recent.n} />
                </>
              )}
            </div>
          );
        })}
      </section>

      <div className="card flex flex-col gap-2">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Level over time for
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value as CategoryId)}>
            {CATEGORY_IDS.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_NAMES[c]}
              </option>
            ))}
          </select>
        </label>
        {levelPoints.length ? (
          <LineChart id="level" title={`Level: ${CATEGORY_NAMES[cat]}`} points={levelPoints} yMax={5} yLabel={(v) => (v >= 1 ? LEVEL_NAMES[Math.round(v) as 1] : '')} />
        ) : (
          <p className="text-sm text-[var(--muted)]">No level changes recorded for this category yet.</p>
        )}
      </div>

      {ratios.length > 0 && <LineChart id="time-ratio" title="Response time ÷ target time (median of correct answers per day; lower is faster)" points={ratios} yMax={2} yLabel={(v) => `${v.toFixed(1)}×`} />}
    </div>
  );
}
