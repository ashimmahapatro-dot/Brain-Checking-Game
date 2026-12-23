import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'How scoring works · BRAINFORGE' };

// Plain-words version of PLAN.md §6, §8 and §10. Keep in step with src/domain/scoring.
export default function ScoringPage() {
  return (
    <main className="page">
      <h1 className="page-title">How scoring works</h1>
      <section className="card flex flex-col gap-2" data-testid="scoring-honesty">
        <p>
          Every score in BRAINFORGE describes how you did on these practised puzzle types. It is <strong>not an IQ score</strong>, it is not a
          standardised test, and it says nothing about general intelligence or any medical condition.
        </p>
      </section>
      <section className="card flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Each answer</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Harder levels are worth more: the weight is 1, 1.5, 2.25, 3.375 and 5.06 from Beginner to Expert.</li>
          <li>
            A correct answer earns 100 × weight points, plus up to 25 % more if you were faster than the target time. A wrong answer with k options
            costs 100 × weight ÷ (k − 1), so random guessing averages zero. Typed answers lose nothing when wrong. Skips and timeouts score 0.
          </li>
          <li>The target time starts as an estimate (half the time limit) and becomes your own median once you have 20 correct answers of that type and level.</li>
          <li>Answers under 0.3 s are flagged as possible accidental taps, but still count.</li>
        </ul>
      </section>
      <section className="card flex flex-col gap-2">
        <h2 className="text-lg font-semibold">A session score (0–1000)</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Accuracy (chance-corrected)</strong>: your credits ÷ items shown, never below 0. A plain “correct” percentage is also shown, labelled
            as raw.
          </li>
          <li>
            <strong>Difficulty</strong>: credits weighted by level, compared with perfect Expert play.
          </li>
          <li>
            <strong>Speed</strong>: accuracy × how fast your correct answers were, so speed can never be worth more than accuracy.
          </li>
          <li>
            <strong>Consistency</strong>: from your last 10 sessions of 5+ items; high only when results are both good and steady. It needs 3 such
            sessions; until then its share is spread over the other parts.
          </li>
          <li>Overall = 1000 × (40 % difficulty + 30 % accuracy + 15 % speed + 15 % consistency). With nothing answered there is no score (“—”), not 0.</li>
        </ul>
      </section>
      <section className="card flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Levels, streaks and recommendations</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Each category moves up or down one level from your recent answers at that level; the reason is shown after every answer.</li>
          <li>A streak day is a local calendar day on which you completed a daily workout or a focused practice session. A day never counts twice.</li>
          <li>
            Recommendations use only the last 30 days and categories with at least 10 puzzles; each one shows the numbers it came from. They are
            suggestions for practice, not a diagnosis.
          </li>
        </ul>
      </section>
    </main>
  );
}
