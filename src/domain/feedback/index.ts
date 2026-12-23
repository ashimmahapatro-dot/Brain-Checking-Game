// Pure rules for answer feedback effects: the "in a row" run, tone pitches,
// milestones and which effects are switched on. Side effects live in
// src/lib/feedbackFx.ts.
import type { AnswerOutcome, PrefsRecord } from '@/domain/types';

export interface EffectPrefs {
  sound: boolean;
  vibration: boolean;
  motion: boolean;
}

/** Missing switches mean on. Animations are off when the saved preference or the OS asks for reduced motion. */
export function effectPrefsOf(prefs: PrefsRecord | undefined, osReducedMotion: boolean): EffectPrefs {
  return {
    sound: prefs?.sound ?? true,
    vibration: prefs?.vibration ?? true,
    motion: !(prefs?.reducedMotion ?? false) && !osReducedMotion,
  };
}

/** Correct answers in a row: a correct answer extends it, anything else (wrong, timeout, skip) ends it. */
export function runAfter(run: number, outcome: AnswerOutcome): number {
  return outcome === 'correct' ? run + 1 : 0;
}

/** Mistake tone: A4 falling to F4. */
export const MISTAKE_NOTES: readonly [number, number] = [440, 349.23];

const CHIME: readonly [number, number] = [523.25, 659.25]; // C5, E5
const MAX_STEPS = 12; // one octave

/** Success chime: rises one semitone for each correct answer in a row after the first, up to an octave. */
export function chimeNotes(run: number): [number, number] {
  const steps = Math.min(MAX_STEPS, Math.max(0, run - 1));
  const f = 2 ** (steps / 12);
  return [+(CHIME[0] * f).toFixed(2), +(CHIME[1] * f).toFixed(2)];
}

/** Celebrate 5 and 10 in a row, and a session finished with every answer correct. */
export function isMilestone(run: number, sessionDone: boolean, total: number): boolean {
  return run === 5 || run === 10 || (sessionDone && total > 0 && run === total);
}
