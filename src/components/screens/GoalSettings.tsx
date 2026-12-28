'use client';
// Settings → Weekly goal (smart features S2): optional, off by default. Saved at
// once; "Off" removes the preference.
import { useEffect, useState } from 'react';
import type { PrefsRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';

const DEFAULT_PREFS: PrefsRecord = { key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false };
const GOALS = [3, 4, 5, 6, 7] as const;
type Goal = (typeof GOALS)[number];

/** The preferences with the weekly goal set, or removed when `goal` is undefined. */
function withGoal(prefs: PrefsRecord, goal: Goal | undefined): PrefsRecord {
  const next = { ...prefs };
  if (goal === undefined) delete next.weeklyGoal;
  else next.weeklyGoal = goal;
  return next;
}

export function GoalSettings({ repo }: { repo: Repository }) {
  const [prefs, setPrefs] = useState<PrefsRecord | null>(null);

  useEffect(() => {
    let live = true;
    void repo.get('prefs', 'prefs').then((p) => live && setPrefs(p ?? DEFAULT_PREFS));
    return () => {
      live = false;
    };
  }, [repo]);

  if (!prefs) return null;
  return (
    <section className="card flex flex-col gap-3" data-testid="goal-settings">
      <h2 className="text-xl font-semibold">Weekly goal</h2>
      <select
        className="input self-start"
        aria-label="Weekly goal"
        value={prefs.weeklyGoal ?? ''}
        onChange={(e) => {
          const goal = e.target.value ? (Number(e.target.value) as Goal) : undefined;
          // Show the change at once, then save it on top of the latest stored preferences.
          setPrefs((p) => (p ? withGoal(p, goal) : p));
          void repo.get('prefs', 'prefs').then((cur) => repo.put('prefs', withGoal(cur ?? DEFAULT_PREFS, goal)));
        }}
      >
        <option value="">Off</option>
        {GOALS.map((g) => (
          <option key={g} value={g}>
            {g} days
          </option>
        ))}
      </select>
      <p className="text-sm text-[var(--muted)]">Counts days with a finished workout or practice session, Monday to Sunday.</p>
    </section>
  );
}
