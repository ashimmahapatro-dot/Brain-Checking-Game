import Link from 'next/link';
import { StorageStatus } from '@/components/StorageStatus';

// Welcome screen. Progress (history, streaks, recommendations) is on /dashboard/.
export default function Home() {
  return (
    <main className="page">
      <h1 className="text-3xl font-bold tracking-tight">BRAINFORGE</h1>
      <p className="text-[var(--muted)]">
        Personal brain training. Scores reflect performance on practised tasks, not IQ.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/assessment/" className="card hover-card">
          <span className="block font-semibold">Assessment</span>
          <span className="text-sm text-[var(--muted)]">50 puzzles that set a starting level for each category.</span>
        </Link>
        <Link href="/workout/" className="card hover-card">
          <span className="block font-semibold">Daily workout</span>
          <span className="text-sm text-[var(--muted)]">10–20 minutes across categories, adapted to your level.</span>
        </Link>
        <Link href="/practice/" className="card hover-card">
          <span className="block font-semibold">Focused practice</span>
          <span className="text-sm text-[var(--muted)]">One category at your current level.</span>
        </Link>
        <Link href="/dashboard/" className="card hover-card">
          <span className="block font-semibold">Your progress</span>
          <span className="text-sm text-[var(--muted)]">Totals, streaks, recommendations and achievements.</span>
        </Link>
      </div>
      <StorageStatus />
    </main>
  );
}
