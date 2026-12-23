import { describe, expect, it } from 'vitest';
import type { EffectPrefs } from '@/domain/feedback';
import { playFeedback, playNotes, unlockAudio, vibrate, type ToneContext } from '@/lib/feedbackFx';

/** Records what a real AudioContext would be asked to play. */
function fakeCtx(state: 'running' | 'suspended' = 'running') {
  const rec = { freqs: [] as number[], maxGain: 0, resumed: 0, started: 0 };
  const param = (track: boolean) => ({
    value: 0,
    setValueAtTime(v: number) {
      if (track) rec.maxGain = Math.max(rec.maxGain, v);
      return this;
    },
    linearRampToValueAtTime(v: number) {
      if (track) rec.maxGain = Math.max(rec.maxGain, v);
      return this;
    },
    exponentialRampToValueAtTime(v: number) {
      if (track) rec.maxGain = Math.max(rec.maxGain, v);
      return this;
    },
  });
  const ctx: ToneContext = {
    currentTime: 0,
    state,
    destination: {},
    resume: async () => {
      rec.resumed++;
    },
    createOscillator: () => {
      const frequency = param(false);
      return {
        type: 'sine',
        frequency,
        connect: (n: unknown) => n,
        start: () => {
          rec.freqs.push(frequency.value);
          rec.started++;
        },
        stop: () => {},
      };
    },
    createGain: () => ({ gain: param(true), connect: (n: unknown) => n }),
  };
  return { ctx, rec };
}

const ON: EffectPrefs = { sound: true, vibration: true, motion: true };

describe('playNotes', () => {
  it('plays each note in order at a quiet volume', () => {
    const { ctx, rec } = fakeCtx();
    expect(playNotes([440, 349.23], () => ctx)).toBe(true);
    expect(rec.freqs).toEqual([440, 349.23]);
    expect(rec.maxGain).toBeGreaterThan(0);
    expect(rec.maxGain).toBeLessThanOrEqual(0.1);
  });
  it('wakes a suspended context', () => {
    const { ctx, rec } = fakeCtx('suspended');
    playNotes([440], () => ctx);
    expect(rec.resumed).toBe(1);
  });
  it('returns false without audio support', () => expect(playNotes([440], () => null)).toBe(false));
  it('returns false instead of throwing when audio fails', () => {
    const broken = { ...fakeCtx().ctx, createOscillator: () => { throw new Error('blocked'); } };
    expect(playNotes([440], () => broken)).toBe(false);
  });
});

describe('vibrate', () => {
  it('vibrates 60 ms only when switched on', () => {
    const calls: number[] = [];
    const nav = { vibrate: (ms: number) => (calls.push(ms), true) };
    vibrate(ON, nav);
    vibrate({ ...ON, vibration: false }, nav);
    expect(calls).toEqual([60]);
  });
  it('does nothing where vibration is unsupported', () => expect(() => vibrate(ON, {})).not.toThrow());
});

describe('playFeedback', () => {
  const run = (outcome: 'correct' | 'wrong' | 'timeout' | 'skip', n: number, p: EffectPrefs) => {
    const { ctx, rec } = fakeCtx();
    const vib: number[] = [];
    playFeedback(outcome, n, p, { getCtx: () => ctx, nav: { vibrate: (ms: number) => (vib.push(ms), true) } });
    return { freqs: rec.freqs, vib };
  };
  it('wrong: mistake tone and a vibration', () => expect(run('wrong', 0, ON)).toEqual({ freqs: [440, 349.23], vib: [60] }));
  it('timeout counts as a mistake', () => expect(run('timeout', 0, ON)).toEqual({ freqs: [440, 349.23], vib: [60] }));
  it('correct: chime for the run, no vibration', () => expect(run('correct', 1, ON)).toEqual({ freqs: [523.25, 659.25], vib: [] }));
  it('skip: nothing', () => expect(run('skip', 0, ON)).toEqual({ freqs: [], vib: [] }));
  it('sound off still vibrates on a mistake', () => expect(run('wrong', 0, { ...ON, sound: false })).toEqual({ freqs: [], vib: [60] }));
});

describe('unlockAudio (iOS Safari needs audio started inside the tap)', () => {
  it('creates the context and resumes it when suspended', () => {
    const { ctx, rec } = fakeCtx('suspended');
    let made = 0;
    expect(unlockAudio(() => (made++, ctx))).toBe(true);
    expect(made).toBe(1);
    expect(rec.resumed).toBe(1);
  });
  it("also resumes iOS's 'interrupted' state", () => {
    const { ctx, rec } = fakeCtx();
    (ctx as { state: string }).state = 'interrupted';
    unlockAudio(() => ctx);
    playNotes([440], () => ctx);
    expect(rec.resumed).toBe(2);
  });
  it('returns false without audio support', () => expect(unlockAudio(() => null)).toBe(false));
});
