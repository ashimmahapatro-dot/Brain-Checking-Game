import { describe, expect, it } from 'vitest';
import { chimeNotes, effectPrefsOf, isMilestone, MISTAKE_NOTES, runAfter } from '@/domain/feedback';
import { V1_VALIDATORS } from '@/persistence/schema';

const validSession = {
  id: 'practice-1',
  kind: 'practice',
  status: 'in-progress',
  startedAt: 1,
  itemIds: ['pattern-1'],
  position: 0,
  decisions: [],
};
const basePrefs = { key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false } as const;

describe('runAfter', () => {
  it('adds one for a correct answer', () => expect(runAfter(2, 'correct')).toBe(3));
  it('resets on anything else', () => {
    for (const o of ['wrong', 'timeout', 'skip'] as const) expect(runAfter(4, o)).toBe(0);
  });
});

describe('notes', () => {
  it('mistake tone falls from A4 to F4', () => expect(MISTAKE_NOTES).toEqual([440, 349.23]));
  it('first chime is C5 + E5', () => {
    expect(chimeNotes(0)).toEqual([523.25, 659.25]);
    expect(chimeNotes(1)).toEqual([523.25, 659.25]);
  });
  it('each extra correct answer raises the chime a semitone', () => {
    expect(chimeNotes(2)[0]).toBeCloseTo(523.25 * 2 ** (1 / 12), 2);
    expect(chimeNotes(2)[1]).toBeCloseTo(659.25 * 2 ** (1 / 12), 2);
  });
  it('stops rising after 12 semitones', () => {
    expect(chimeNotes(13)).toEqual(chimeNotes(40));
    expect(chimeNotes(13)[0]).toBeCloseTo(1046.5, 1);
  });
});

describe('isMilestone', () => {
  it('fires at 5 and 10 in a row', () => {
    expect(isMilestone(5, false, 16)).toBe(true);
    expect(isMilestone(10, false, 16)).toBe(true);
    expect(isMilestone(6, false, 16)).toBe(false);
  });
  it('fires on a perfect session', () => expect(isMilestone(4, true, 4)).toBe(true));
  it('not on a finished session with mistakes', () => expect(isMilestone(3, true, 10)).toBe(false));
});

describe('effectPrefsOf', () => {
  it('everything on when nothing is saved', () => expect(effectPrefsOf(undefined, false)).toEqual({ sound: true, vibration: true, motion: true }));
  it('follows saved switches; reducedMotion turns animations off', () =>
    expect(effectPrefsOf({ ...basePrefs, reducedMotion: true, sound: false }, false)).toEqual({ sound: false, vibration: true, motion: false }));
  it('OS reduced motion turns animations off', () => expect(effectPrefsOf(basePrefs, true).motion).toBe(false));
});

describe('schema accepts the new optional fields (old backups stay valid)', () => {
  it('prefs without sound/vibration are valid', () => expect(V1_VALIDATORS.prefs!(basePrefs)).toBe(true));
  it('prefs with boolean sound/vibration are valid', () => expect(V1_VALIDATORS.prefs!({ ...basePrefs, sound: false, vibration: true })).toBe(true));
  it('prefs with a non-boolean sound are rejected', () => expect(V1_VALIDATORS.prefs!({ ...basePrefs, sound: 'x' })).toBe(false));
  it('prefs with a non-boolean vibration are rejected', () => expect(V1_VALIDATORS.prefs!({ ...basePrefs, vibration: 1 })).toBe(false));
  it('a review session is valid', () => expect(V1_VALIDATORS.sessions!({ ...validSession, review: true })).toBe(true));
  it('a session without review is valid', () => expect(V1_VALIDATORS.sessions!(validSession)).toBe(true));
  it('review must be true when present', () => expect(V1_VALIDATORS.sessions!({ ...validSession, review: 'yes' })).toBe(false));
});
