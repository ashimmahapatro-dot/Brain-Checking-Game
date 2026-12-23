'use client';
// Results screens for an assessment and for a workout or practice session.
import { compareScores, type AssessmentResult } from '@/domain/assessment';
import { formatScore, type ScoredAnswer } from '@/domain/scoring';
import { CATEGORY_NAMES, LEVEL_NAMES, type AnswerRecord, type CategoryId, type SessionRecord } from '@/domain/types';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)} %`);
const ratio = (x: number | null) => (x === null ? '—' : `${x.toFixed(2)}×`);
const PROMINENT: CategoryId[] = ['logical', 'numerical', 'memory', 'spatial', 'attention'];

export const HONESTY_NOTE = 'Scores reflect performance on these practised tasks only. They are not an IQ score and say nothing about general intelligence.';

export function AssessmentResults({ result, previous, form }: { result: AssessmentResult; previous?: AssessmentResult | null; form?: string }) {
  const ordered = [...PROMINENT, ...result.categories.map((c) => c.category).filter((c) => !PROMINENT.includes(c))];
  const byCat = new Map(result.categories.map((c) => [c.category, c]));
  const prevCat = new Map((previous?.categories ?? []).map((c) => [c.category, c]));
  return (
    <section className="flex flex-col gap-4" data-testid="assessment-results" data-complete={result.complete ? '1' : '0'}>
      <div className="card flex flex-col gap-2">
        <h2 className="text-xl font-semibold">{result.complete ? 'Assessment results' : 'Partial results (incomplete assessment)'}</h2>
        {!result.complete && <p className="text-[var(--danger)]">This assessment was not finished, so no starting levels were set and it is left out of comparisons.</p>}
        <p className="text-3xl font-bold" data-testid="overall-score">
          {formatScore(result.overall)}
          <span className="ml-2 text-base font-normal text-[var(--muted)]">performance score</span>
        </p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <dt className="text-[var(--muted)]">Items</dt>
          <dd>{result.presented}</dd>
          <dt className="text-[var(--muted)]">Accuracy (guess-corrected)</dt>
          <dd>{pct(result.accuracy)}</dd>
          <dt className="text-[var(--muted)]">Raw accuracy</dt>
          <dd>{pct(result.rawAccuracy)}</dd>
          <dt className="text-[var(--muted)]">Median time vs target</dt>
          <dd>{ratio(result.timeRatio)}</dd>
          <dt className="text-[var(--muted)]">Timeouts</dt>
          <dd>{result.timeouts}</dd>
          {form && (
            <>
              <dt className="text-[var(--muted)]">Form</dt>
              <dd>{form}</dd>
            </>
          )}
        </dl>
        <p className="text-sm text-[var(--muted)]">{HONESTY_NOTE}</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm" data-testid="category-table">
          <thead>
            <tr className="text-left text-[var(--muted)]">
              <th className="py-1 pr-2">Category</th>
              <th className="px-2">Score</th>
              <th className="px-2">Accuracy</th>
              <th className="px-2">Time</th>
              <th className="px-2">Timeouts</th>
              <th className="px-2">Start level</th>
              {previous && <th className="px-2">vs last</th>}
            </tr>
          </thead>
          <tbody>
            {ordered.map((c) => {
              const r = byCat.get(c)!;
              const prev = prevCat.get(c);
              return (
                <tr key={c} className="border-t border-[var(--grid)]" data-category={c}>
                  <td className={`py-1 pr-2 ${PROMINENT.includes(c) ? 'font-semibold' : ''}`}>{CATEGORY_NAMES[c]}</td>
                  <td className="px-2">{r.score === null ? '—' : Math.round(r.score)}</td>
                  <td className="px-2">
                    {pct(r.accuracy)} <span className="text-[var(--muted)]">({pct(r.rawAccuracy)} raw)</span>
                  </td>
                  <td className="px-2">{ratio(r.timeRatio)}</td>
                  <td className="px-2">{r.timeouts}</td>
                  <td className="px-2" data-testid={`baseline-${c}`}>
                    {r.baseline === null ? '—' : LEVEL_NAMES[r.baseline]}
                  </td>
                  {previous && <td className="px-2">{compareScores(r.score, prev?.score ?? null) ?? '—'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {previous && <p className="mt-2 text-xs text-[var(--muted)]">A change under 20 points (one item) is within normal variation. Scores tend to rise with practice on the same kinds of task.</p>}
      </div>
    </section>
  );
}

const OUTCOME_LABEL = { correct: 'Correct', wrong: 'Wrong', skip: 'Skipped', timeout: 'Timed out' } as const;

export function SessionResults({ session, score, answers, scored }: { session: SessionRecord; score: number | null; answers: AnswerRecord[]; scored: ScoredAnswer[] }) {
  const count = (o: AnswerRecord['outcome']) => answers.filter((a) => a.outcome === o).length;
  const moves = session.decisions.filter((d) => d.decision !== 'stay');
  return (
    <section className="flex flex-col gap-4" data-testid="session-results" data-status={session.status}>
      <div className="card flex flex-col gap-2">
        <h2 className="text-xl font-semibold">{session.kind === 'workout' ? 'Workout complete' : 'Practice complete'}</h2>
        <p className="text-3xl font-bold" data-testid="session-score">
          {formatScore(score)}
          <span className="ml-2 text-base font-normal text-[var(--muted)]">performance score</span>
        </p>
        <p className="text-sm">
          {count('correct')} correct · {count('wrong')} wrong · {count('skip')} skipped · {count('timeout')} timed out · {answers.length} items
        </p>
        <p className="text-sm text-[var(--muted)]">{HONESTY_NOTE}</p>
      </div>
      {moves.length > 0 && (
        <div className="card">
          <h3 className="mb-1 font-semibold">Level changes</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {moves.map((d, i) => (
              <li key={i}>
                {CATEGORY_NAMES[d.category]}: {d.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[var(--muted)]">
              <th className="py-1 pr-2">#</th>
              <th className="px-2">Category</th>
              <th className="px-2">Level</th>
              <th className="px-2">Result</th>
              <th className="px-2">Points</th>
            </tr>
          </thead>
          <tbody>
            {answers.map((a, i) => (
              <tr key={a.id} className="border-t border-[var(--grid)]">
                <td className="py-1 pr-2">{i + 1}</td>
                <td className="px-2">{CATEGORY_NAMES[a.category]}</td>
                <td className="px-2">{LEVEL_NAMES[a.level]}</td>
                <td className="px-2">{OUTCOME_LABEL[a.outcome]}</td>
                <td className="px-2">{Math.round(scored[i]?.points ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
