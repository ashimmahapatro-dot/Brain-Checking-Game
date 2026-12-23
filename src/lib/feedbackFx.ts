// Answer feedback side effects: short tones made by the browser (Web Audio, no
// sound files) and a vibration on mistakes. Every function here fails silently:
// a blocked or missing audio/vibration API must never break a puzzle.
import { chimeNotes, MISTAKE_NOTES, type EffectPrefs } from '@/domain/feedback';
import type { AnswerOutcome } from '@/domain/types';

interface Param {
  value: number;
  setValueAtTime(v: number, t: number): unknown;
  linearRampToValueAtTime(v: number, t: number): unknown;
  exponentialRampToValueAtTime(v: number, t: number): unknown;
}

/** The part of AudioContext this module uses (lets tests pass a fake). */
export interface ToneContext {
  currentTime: number;
  state: string;
  destination: unknown;
  resume(): Promise<unknown>;
  createOscillator(): { type: string; frequency: Param; connect(n: unknown): unknown; start(t: number): void; stop(t: number): void };
  createGain(): { gain: Param; connect(n: unknown): unknown };
}

interface Nav {
  vibrate?: (ms: number) => boolean;
}

const NOTE_S = 0.12;
const PEAK = 0.08;
const VIBRATE_MS = 60;

let shared: ToneContext | null | undefined;

/** One AudioContext for the whole app, created on first use (after a tap). */
function defaultCtx(): ToneContext | null {
  if (shared !== undefined) return shared;
  try {
    const Ctor = (globalThis as { AudioContext?: new () => ToneContext }).AudioContext;
    shared = Ctor ? new Ctor() : null;
  } catch {
    shared = null;
  }
  return shared;
}

const needsResume = (state: string) => state === 'suspended' || state === 'interrupted';

/**
 * Creates or wakes the audio context. Call it synchronously inside the tap that
 * submits an answer: iOS Safari only lets audio start from a user gesture, and
 * the tone itself plays later, after the answer is saved.
 */
export function unlockAudio(getCtx: () => ToneContext | null = defaultCtx): boolean {
  try {
    const ctx = getCtx();
    if (!ctx) return false;
    if (needsResume(ctx.state)) void ctx.resume().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/** Plays the notes back to back with a soft envelope. False when audio is unavailable or fails. */
export function playNotes(notes: readonly number[], getCtx: () => ToneContext | null = defaultCtx): boolean {
  try {
    const ctx = getCtx();
    if (!ctx) return false;
    if (needsResume(ctx.state)) void ctx.resume().catch(() => {});
    const t0 = ctx.currentTime + 0.01;
    notes.forEach((freq, i) => {
      const start = t0 + i * NOTE_S;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(PEAK, start + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_S);
      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + NOTE_S);
    });
    return true;
  } catch {
    return false;
  }
}

const defaultNav = (): Nav => (typeof navigator === 'undefined' ? {} : (navigator as Nav));

/** A short vibration (Android), only when switched on. */
export function vibrate(p: EffectPrefs, nav: Nav = defaultNav()): void {
  if (!p.vibration || typeof nav.vibrate !== 'function') return;
  try {
    nav.vibrate.call(nav, VIBRATE_MS);
  } catch {
    // Unsupported or blocked: ignore.
  }
}

/** Effects for one answer: mistake tone + vibration, success chime for the run, nothing for a skip. */
export function playFeedback(
  outcome: AnswerOutcome,
  run: number,
  p: EffectPrefs,
  deps: { getCtx?: () => ToneContext | null; nav?: Nav } = {},
): void {
  if (outcome === 'wrong' || outcome === 'timeout') {
    if (p.sound) playNotes(MISTAKE_NOTES, deps.getCtx);
    vibrate(p, deps.nav);
  } else if (outcome === 'correct' && p.sound) {
    playNotes(chimeNotes(run), deps.getCtx);
  }
}
