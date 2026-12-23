'use client';
// Settings → Feedback: switches for answer tones, vibration and animations.
// Each change is saved at once. "Animations" is the existing reducedMotion
// preference, inverted.
import { useEffect, useState } from 'react';
import { chimeNotes } from '@/domain/feedback';
import type { PrefsRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';
import { playNotes } from '@/lib/feedbackFx';

const DEFAULT_PREFS: PrefsRecord = { key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false };

type Switch = 'sound' | 'vibration' | 'animations';

/** The preferences with one switch changed. */
function withSwitch(prefs: PrefsRecord, which: Switch, on: boolean): PrefsRecord {
  if (which === 'animations') return { ...prefs, reducedMotion: !on };
  return which === 'sound' ? { ...prefs, sound: on } : { ...prefs, vibration: on };
}

export function FeedbackSettings({ repo }: { repo: Repository }) {
  const [prefs, setPrefs] = useState<PrefsRecord | null>(null);

  useEffect(() => {
    let live = true;
    void repo.get('prefs', 'prefs').then((p) => live && setPrefs(p ?? DEFAULT_PREFS));
    return () => {
      live = false;
    };
  }, [repo]);

  if (!prefs) return null;
  const values: Record<Switch, boolean> = { sound: prefs.sound ?? true, vibration: prefs.vibration ?? true, animations: !prefs.reducedMotion };
  const rows: { id: Switch; label: string; help: string }[] = [
    { id: 'sound', label: 'Sounds', help: 'A soft tone after each answer.' },
    { id: 'vibration', label: 'Vibration', help: 'A short buzz on mistakes (Android phones).' },
    { id: 'animations', label: 'Animations', help: 'Shake, pop and celebration effects. Also off when your device asks for reduced motion.' },
  ];

  return (
    <section className="card flex flex-col gap-3" data-testid="feedback-settings">
      <h2 className="text-xl font-semibold">Feedback</h2>
      {rows.map((r) => (
        <label key={r.id} className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5"
            checked={values[r.id]}
            onChange={(e) => {
              // Show the change at once, then save it.
              const next = withSwitch(prefs, r.id, e.target.checked);
              setPrefs(next);
              // Save onto the latest stored copy, so fields changed elsewhere (e.g. the last backup date) are kept.
              void repo.get('prefs', 'prefs').then((cur) => repo.put('prefs', withSwitch(cur ?? DEFAULT_PREFS, r.id, e.target.checked)));
            }}
            aria-describedby={`fb-${r.id}-help`}
          />
          <span className="flex flex-col">
            <span>{r.label}</span>
            <span id={`fb-${r.id}-help`} className="text-sm text-[var(--muted)]">
              {r.help}
            </span>
          </span>
        </label>
      ))}
      <button type="button" className="btn-secondary self-start" onClick={() => playNotes(chimeNotes(1))}>
        Test sound
      </button>
    </section>
  );
}
