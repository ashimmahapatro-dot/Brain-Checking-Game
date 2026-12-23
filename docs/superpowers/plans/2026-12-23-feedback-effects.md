# Mistake & Success Feedback Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each answer a gentle sound, vibration and animation (a softer "uh-oh" for mistakes, a rising chime with an "in a row" ladder for successes), and add a Mistakes notebook that replays past mistakes.

**Architecture:**
- Pure rules (run counting, note pitches, milestones, effect preferences, the mistake list) live in `src/domain/feedback` and `src/domain/mistakes`. They are unit-tested in Node.
- Side effects (Web Audio tones, `navigator.vibrate`) live in one small module, `src/lib/feedbackFx.ts`. It never throws.
- `SessionRunner` counts the run and passes it to `PuzzlePlayer` in `Feedback`. `PuzzlePlayer` plays the effects once, when it shows feedback.
- Review sessions are ordinary practice sessions flagged `review: true`. `saveAnswer` skips level decisions for them.

**Tech Stack:**
- Next.js 16 static export, React 19, TypeScript strict (`noUncheckedIndexedAccess`), IndexedDB via `idb`
- Vitest (node env, fake-indexeddb), Playwright (chromium + mobile projects)
- Web Audio API, Vibration API, CSS animations. **No new dependencies.**

**Spec:** The plan I gave you in chat on 2026-12-23 (sections A–G), with the defaults in G: sound on, vibration on, milestone burst on, review answers count as practice, no expiry. Summary:
- **A. Mistakes:** a falling two-note tone on wrong/timeout (not skip); the picked option shakes red and the correct one glows; a short Android vibration; a Mistakes notebook (a "Review mistakes" card in Practice that replays wrong or timed-out puzzles until they are answered correctly; reviews don't change level).
- **B. Successes:** a rising two-note chime whose pitch climbs with each correct answer in a row; an "N in a row" badge; a check-mark pop; a short burst at 5 and 10 in a row and on a perfect session.
- **C. Settings:** a "Feedback" section with Sounds, Vibration and Animations switches. Animations also off under OS reduced motion. Text and colour remain; honest wording only.

## Workflow (skills, as you asked)

- **Before Task 1:** use `superpowers:brainstorming` for one short pass to confirm the "unique" ideas (in-a-row ladder, burst, Mistakes notebook) and the defaults in G. Change this plan if you change anything.
- **Tasks 1–8:** use `superpowers:executing-plans`, task by task, writing each test first. Stop at checkpoints F1, F2 and F3 for your check.
- **Any failing test or unexpected behaviour:** use `superpowers:systematic-debugging`. Find the root cause and write a failing test before any fix.
- **After Task 7, before pushing:** use `superpowers:requesting-code-review`. One independent reviewer checks the whole change. Fix critical and important findings, then run Task 8.
- No merge/pull request at any point. Commits go to `main` only after your go-ahead.

## Global Constraints

- Budget ₹0: no new npm dependency, no audio/image files, no network calls; everything works offline.
- No IQ number or claim; encouragement copy is limited to `"N in a row"` and the existing outcome text.
- Effects never run in the assessment (`showFeedback` is false there; `effects` is not passed).
- Preference fields are optional (`sound?`, `vibration?`); missing means **on**. "Animations" maps to the existing `reducedMotion` field (Animations on ⇔ `reducedMotion === false`).
- `SessionRecord.review?: true` is optional; old data and backups stay valid. No DB version bump.
- Lint rules: `react-hooks/purity` (clock/random/side effects only in event paths or module-level actions); `react-hooks/set-state-in-effect` uses the existing disable-comment pattern.
- Read `node_modules/next/dist/docs/` before writing any Next-specific code (AGENTS.md).
- Never commit, push or deploy without the user's go-ahead. Commit to `main` directly (no pull/merge request) once approved.
- Stop for the user's check after Tasks 4, 5 and 7 (the three parts of the chat plan, F1–F3).

## Review Focus

1. **Reload mid-session.** The run counter restarts at 0 and no sound plays on page load. Test is in Task 4.
2. **Audio unavailable or blocked** (no `AudioContext`, a suspended context, a constructor that throws). Answering still works with no page error. Tests are in Task 2 (unit) and Task 4 (e2e with `AudioContext` deleted).
3. **Double tap on Submit for a wrong answer.** Exactly one tone and one vibration. Test is in Task 4.
4. **A notebook puzzle no longer in the bank** (bank updated). It is left out of the review; if none remain, the card is hidden. Test is in Task 6.
5. **Importing an old backup** (no `sound`/`vibration`/`review` fields) still validates, and effects default to on. Test is in Task 1.

---

### Task 1: Feedback rules, preference and session fields

**Files:**
- Create: `src/domain/feedback/index.ts`
- Modify: `src/domain/types.ts` (`PrefsRecord`, `SessionRecord`)
- Modify: `src/persistence/schema.ts` (`V1_VALIDATORS.prefs`, `V1_VALIDATORS.sessions`)
- Test: `tests/unit/feedback.test.ts`

**Interfaces:**
- Produces (in `src/domain/feedback/index.ts`):
  - `export interface EffectPrefs { sound: boolean; vibration: boolean; motion: boolean }`
  - `export function effectPrefsOf(prefs: PrefsRecord | undefined, osReducedMotion: boolean): EffectPrefs`
  - `export function runAfter(run: number, outcome: AnswerOutcome): number`: `correct` gives `run + 1`; anything else gives `0`.
  - `export const MISTAKE_NOTES: readonly [number, number] = [440, 349.23]`
  - `export function chimeNotes(run: number): [number, number]`: base `[523.25, 659.25]` for `run <= 1`. Each extra step raises both notes by one semitone (×2^(1/12)), capped at 12 semitones (`run >= 13`).
  - `export function isMilestone(run: number, sessionDone: boolean, total: number): boolean`: true for `run === 5 || run === 10`, or `sessionDone && run === total`.
- Produces (types):
  - `PrefsRecord` gains `sound?: boolean; vibration?: boolean`
  - `SessionRecord` gains `review?: true`

- [ ] **Step 1: Write the failing tests** in `tests/unit/feedback.test.ts`:
```ts
expect(runAfter(2, 'correct')).toBe(3);
for (const o of ['wrong', 'timeout', 'skip'] as const) expect(runAfter(4, o)).toBe(0);
expect(chimeNotes(1)).toEqual([523.25, 659.25]);
expect(chimeNotes(2)[0]).toBeCloseTo(523.25 * 2 ** (1 / 12), 2);
expect(chimeNotes(13)).toEqual(chimeNotes(40));
expect(chimeNotes(13)[0]).toBeCloseTo(1046.5, 1);
expect(isMilestone(5, false, 16)).toBe(true);
expect(isMilestone(10, false, 16)).toBe(true);
expect(isMilestone(6, false, 16)).toBe(false);
expect(isMilestone(4, true, 4)).toBe(true);   // perfect session
expect(isMilestone(3, true, 10)).toBe(false);
expect(effectPrefsOf(undefined, false)).toEqual({ sound: true, vibration: true, motion: true });
expect(effectPrefsOf({ key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: true, sound: false }, false))
  .toEqual({ sound: false, vibration: true, motion: false });
expect(effectPrefsOf({ key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false }, true).motion).toBe(false);
// schema (Review Focus 5)
expect(V1_VALIDATORS.prefs({ key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false })).toBe(true);
expect(V1_VALIDATORS.prefs({ key: 'prefs', theme: 'system', workoutMinutes: 15, reducedMotion: false, sound: 'x' })).toBe(false);
expect(V1_VALIDATORS.sessions({ ...validSession, review: true })).toBe(true);
expect(V1_VALIDATORS.sessions({ ...validSession, review: 'yes' })).toBe(false);
```
(`validSession` is a minimal valid practice session literal in the test file.)

- [ ] **Step 2: Run and confirm it fails.** Run `npx vitest run tests/unit/feedback.test.ts`. Expected: FAIL, cannot resolve `@/domain/feedback`.
- [ ] **Step 3: Implement** the domain module, the two type additions, and the validator clauses `(r.sound === undefined || typeof r.sound === 'boolean')`, the same for `vibration`, and `(r.review === undefined || r.review === true)`.
- [ ] **Step 4: Run and confirm it passes.** Run `npx vitest run`. Expected: all pass (previous 244 plus the new tests).
- [ ] **Step 5: Commit** `feat: feedback rules and optional preference/session fields`.

### Task 2: Sound and vibration module

**Files:**
- Create: `src/lib/feedbackFx.ts`
- Test: `tests/unit/feedbackFx.test.ts`

**Interfaces:**
- Consumes: `EffectPrefs`, `MISTAKE_NOTES`, `chimeNotes` (Task 1)
- Produces:
  - `export interface ToneContext` (the minimal subset of `AudioContext` used: `currentTime`, `state`, `resume()`, `createOscillator()`, `createGain()`, `destination`)
  - `export function playNotes(notes: readonly number[], getCtx?: () => ToneContext | null): boolean`: returns false (and never throws) when there is no context or any audio call throws.
  - `export function vibrate(p: EffectPrefs, nav?: { vibrate?: (ms: number) => boolean }): void`: 60 ms, only when `p.vibration`.
  - `export function playFeedback(outcome: AnswerOutcome, run: number, p: EffectPrefs): void`:
    - wrong/timeout: `MISTAKE_NOTES` plus `vibrate`
    - correct: `chimeNotes(run)`
    - skip: nothing
    - nothing at all when `!p.sound`, apart from vibration on mistakes

Tone shape (decided):
- triangle oscillator per note, each 0.12 s, notes back-to-back
- gain envelope: 0 → 0.08 over 10 ms, then exponential decay to 0.0001 at the note's end
- one shared context created lazily on first use; `resume()` it if `state === 'suspended'`

- [ ] **Step 1: Write the failing tests.** A fake `ToneContext` records each oscillator's `frequency.value` and the max gain ramp value. Cases:
```ts
expect(playNotes([440, 349.23], () => fake)).toBe(true);
expect(fake.freqs).toEqual([440, 349.23]);
expect(fake.maxGain).toBeLessThanOrEqual(0.1);
expect(playNotes([440], () => null)).toBe(false);
expect(playNotes([440], () => throwingCtx)).toBe(false);   // Review Focus 2
const calls: number[] = [];
vibrate({ sound: true, vibration: true, motion: true }, { vibrate: (ms) => (calls.push(ms), true) });
vibrate({ sound: true, vibration: false, motion: true }, { vibrate: (ms) => (calls.push(ms), true) });
expect(calls).toEqual([60]);
expect(() => vibrate({ sound: true, vibration: true, motion: true }, {})).not.toThrow();
```
- [ ] **Step 2: Run and confirm it fails.** Run `npx vitest run tests/unit/feedbackFx.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/lib/feedbackFx.ts`. Its default `getCtx` uses `globalThis.AudioContext`, returns `null` when it is undefined, and wraps the constructor in try/catch. It is a `'use client'`-free plain module.
- [ ] **Step 4: Run and confirm it passes.** Run `npx vitest run`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: Web Audio tones and vibration for answer feedback`.

### Task 3: Feedback section in Settings

**Files:**
- Modify: `src/components/screens/SettingsScreen.tsx`
- Test: `tests/e2e/feedback.spec.ts` (new; runs in the chromium + mobile projects)

**Interfaces:**
- Consumes: `effectPrefsOf` (Task 1), `playNotes`, `chimeNotes(1)` (Tasks 1–2)
- Produces, in the DOM:
  - a section `data-testid="feedback-settings"` with checkboxes labelled exactly `Sounds`, `Vibration` and `Animations`, and a button `Test sound`
  - each change writes `prefs` immediately (Animations writes `reducedMotion: !checked`)

- [ ] **Step 1: Write the failing e2e test** `settings: feedback switches persist`:
  - visit `/settings/`, uncheck `Sounds` and `Animations`, reload
  - expect both unchecked
  - `readStore(page, 'prefs')[0]` matches `{ sound: false, reducedMotion: true }`
  - `Vibration` still checked
- [ ] **Step 2: Run and confirm it fails.** Run `npm run build:e2e` (or `node scripts/build-e2e.mjs`), then `npx playwright test feedback.spec.ts --project=chromium`. Expected: FAIL, no "Sounds" checkbox.
- [ ] **Step 3: Implement** the section, placed above "Backup and restore". It loads prefs with the existing default literal at `SettingsScreen.tsx:44` and saves with `repo.put('prefs', {...})`.
- [ ] **Step 4: Run and confirm it passes.** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: feedback switches in Settings`.

### Task 4: Play tones and vibration on answers (checkpoint F1)

**Files:**
- Modify: `src/components/puzzle/PuzzlePlayer.tsx` (`Feedback` gets `run?: number; milestone?: boolean`; new prop `effects?: EffectPrefs`; call `playFeedback(fb.outcome, fb.run ?? 0, effects)` right after `setFeedback(fb)` in `save()`, only when `effects` is set)
- Modify: `src/components/session/SessionRunner.tsx` (new prop `effects?: EffectPrefs`; `runRef = useRef(0)`; in `onSubmit`: `run = runAfter(runRef.current, outcome)`, `milestone = isMilestone(run, res.session.status === 'complete', s.itemIds.length)`; pass `effects` through)
- Modify: `src/components/screens/TrainingScreen.tsx` (`runView` reads prefs and adds `effects: effectPrefsOf(prefs, matchMedia('(prefers-reduced-motion: reduce)').matches)` to the `running` view; pass it to `SessionRunner`)
- Test: `tests/e2e/feedback.spec.ts`

**Interfaces:**
- Consumes: `runAfter`, `isMilestone`, `effectPrefsOf` (Task 1); `playFeedback` (Task 2)
- Produces: the `Feedback.run` and `Feedback.milestone` fields that Task 5 renders. `AssessmentScreen` passes no `effects`, so the assessment stays silent.

- [ ] **Step 1: Write the failing e2e tests.** `page.addInitScript` installs a fake `AudioContext` that pushes each note group's frequencies to `window.__tones` (one entry per `playNotes` call), and a `navigator.vibrate` stub counting into `window.__vib`.
  - `practice: wrong → mistake tone + vibration; correct → chime rising with the run`:
    - pattern practice, `answer(page,'wrong')`: last tone `[440, 349.23]`, `__vib === 1`
    - Next, then `answer(page,'correct')`: last tone `[523.25, 659.25]`
    - Next, then `answer(page,'correct')`: last tone `[0] > 523.25`
    - `answer(page,'skip')` adds no tone
  - `double submit plays once` (Review Focus 3): `answer(page,'wrong',{double:true})` gives `__tones.length === 1`, `__vib === 1`.
  - `sounds off is silent`: set Sounds off in Settings, then a wrong answer gives `__tones` empty and `__vib === 1`.
  - `reload mid-session restarts the run and plays nothing on load` (Review Focus 1):
    - 2 correct, then reload, then resume
    - `__tones` is empty before answering
    - the next correct answer plays `[523.25, 659.25]`
  - `no AudioContext: answering still works` (Review Focus 2): the init script deletes `window.AudioContext`. A wrong answer still shows `feedback`, and `failOnPageErrors` passes.
  - `assessment stays silent`: start the assessment, answer 1 wrong, `__tones` is empty.
- [ ] **Step 2: Run and confirm it fails.** Run `npx playwright test feedback.spec.ts --project=chromium`. Expected: FAIL, `__tones` is empty.
- [ ] **Step 3: Implement** the three modifications above.
- [ ] **Step 4: Run and confirm it passes.** Run `npx tsc --noEmit && npx eslint . && npx vitest run`, then `npm run test:e2e`. Expected: everything passes (only the known skip).
- [ ] **Step 5: Commit** `feat: answer tones, vibration and in-a-row counter`. **Stop and show the user (F1).**

### Task 5: Shake, pop, run badge and milestone burst (checkpoint F2)

**Files:**
- Create: `src/components/puzzle/Burst.tsx`. It is CSS-only: 16 `<span>` pieces, each with `--a` (angle) and `--c` (an accent colour token), in an `aria-hidden` wrapper `data-testid="burst"`, animated about 900 ms. No JS timers.
- Modify: `src/components/puzzle/PuzzlePlayer.tsx`:
  - `<article data-motion={effects?.motion ? 'on' : 'off'}>`
  - each option gets `data-fx`: `'shake'` on the wrong pick, `'pop'` on a correct pick, `'glow'` on the correct answer after a mistake
  - for free-entry puzzles, the same `data-fx` goes on the `#free-answer` input
  - the feedback line shows `<span className="badge" data-testid="run-badge">{run} in a row</span>` when `run >= 2`
  - renders `<Burst />` when `milestone && effects?.motion`
- Modify: `src/app/globals.css`. Add keyframes `fx-shake` (300 ms), `fx-pop` (250 ms, with a `✓` via `::after`), `fx-glow` (600 ms) and `burst`. They apply only under `[data-motion='on'] [data-fx=…]`. The existing `prefers-reduced-motion` block stays.
- Test: `tests/e2e/feedback.spec.ts`

**Interfaces:**
- Consumes: `Feedback.run`, `Feedback.milestone`, `EffectPrefs.motion` (Task 4)

- [ ] **Step 1: Write the failing e2e tests.**
  - `wrong pick shakes, answer glows; correct pick pops`: check the `data-fx` values on `[data-option]` after `answer(page,'wrong')` and after `answer(page,'correct')`.
  - `run badge`: after 2 correct answers, `run-badge` has text `2 in a row`; a wrong answer next gives no badge.
  - `burst at 5 in a row`: 5 correct answers give `burst` visible on the 5th only (not the 4th).
  - `animations off`: Settings Animations unchecked gives article `data-motion="off"`, and 5 correct answers give no `burst` element. The `data-fx` attributes remain (colour state), with no animation.
- [ ] **Step 2: Run and confirm it fails.** Same e2e command. Expected: FAIL, no `data-fx`.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run and confirm it passes.** Full check as in Task 4. Then take a screenshot in the browser pane of a wrong and a correct feedback state (proof for the user).
- [ ] **Step 5: Commit** `feat: shake, pop, run badge and milestone burst`. **Stop and show the user (F2).**

### Task 6: Mistakes notebook rules and review sessions

**Files:**
- Create: `src/domain/mistakes/index.ts`
- Modify: `src/lib/flow.ts`. In `saveAnswer`, when `session.review`, skip the whole `levels` / `decide` block (no level write, no `decisions` entry).
- Test: `tests/unit/mistakes.test.ts`

**Interfaces:**
- Produces:
  - `export interface MistakeEntry { puzzleId: string; category: CategoryId; lastWrongAt: number; times: number }`
  - `export function mistakeList(answers: AnswerRecord[]): MistakeEntry[]`:
    - looks only at `correct | wrong | timeout` answers, ordered by `timestamp`
    - a puzzle is listed when its latest such answer is `wrong` or `timeout`
    - `skip` is ignored
    - ids starting with `assess-` are excluded
    - `times` counts all its wrong and timeout answers
    - newest `lastWrongAt` comes first
  - `export const REVIEW_SIZE = 10`
  - `export function reviewItems(list: MistakeEntry[], inBank: (id: string) => boolean, size = REVIEW_SIZE): string[]`

- [ ] **Step 1: Write the failing tests** (use `makeAnswer` from `tests/fixtures/seed` for records):
```ts
expect(mistakeList([w('p1', 1)])).toEqual([{ puzzleId: 'p1', category: 'pattern', lastWrongAt: 1, times: 1 }]);
expect(mistakeList([w('p1', 1), c('p1', 2)])).toEqual([]);
expect(mistakeList([c('p1', 1), w('p1', 2)]).map((e) => e.puzzleId)).toEqual(['p1']);
expect(mistakeList([t('p1', 1)])).toHaveLength(1);                      // timeout counts
expect(mistakeList([s('p1', 1)])).toEqual([]);                          // skip alone is not a mistake
expect(mistakeList([w('p1', 1), s('p1', 2)])).toHaveLength(1);          // skip doesn't clear
expect(mistakeList([w('assess-A-1', 1)])).toEqual([]);
expect(mistakeList([w('p1', 1), w('p2', 5)]).map((e) => e.puzzleId)).toEqual(['p2', 'p1']);
expect(reviewItems(mistakeList([w('p1', 1), w('gone', 2)]), (id) => id !== 'gone')).toEqual(['p1']);  // Review Focus 4
expect(reviewItems(list12, () => true)).toHaveLength(10);
// saveAnswer with { ...practiceSession, review: true } on fake-indexeddb:
//   levels store unchanged, returned session.decisions empty, answer stored.
```
- [ ] **Step 2: Run and confirm it fails.** Run `npx vitest run tests/unit/mistakes.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the domain module and the `flow.ts` guard.
- [ ] **Step 4: Run and confirm it passes.** Run `npx vitest run`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: mistakes notebook rules; review answers don't change level`.

### Task 7: Review mistakes in Practice (checkpoint F3)

**Files:**
- Modify: `src/components/screens/TrainingScreen.tsx`:
  - the practice `intro` view gains `mistakes: number`, computed in `refresh` with `mistakeList(await r.getAll('answers')).length`
  - new module-level `startReviewFlow(r)`:
    - closes open practice sessions exactly as `startPracticeFlow` does
    - loads banks for the listed categories
    - `itemIds = reviewItems(list, (id) => all.has(id))`, and throws `No mistakes to review.` if empty
    - saves `{ kind: 'practice', review: true, … }` with no `category`
  - a card `data-testid="review-mistakes"` above the category grid, shown when `mistakes > 0`:
    - text `Mistakes to review: {n}`
    - button `Review mistakes`
  - a resume button for an open review shows `Resume review (x of y)`
- Modify: `src/components/session/SessionRunner.tsx`: the header label becomes `'Review'` when `session.review`.
- Modify: `src/components/screens/DashboardScreen.tsx`: in the recent-sessions label (find the expression using `CATEGORY_NAMES[` for practice), show `Review mistakes` when `session.review`.
- Test: `tests/e2e/feedback.spec.ts`

**Interfaces:**
- Consumes: `mistakeList`, `reviewItems` (Task 6); `SessionRecord.review` (Task 1)

- [ ] **Step 1: Write the failing e2e test** `review mistakes: wrong answers come back and clear`:
  1. Pattern practice: answer the first 2 wrong.
  2. Store the levels with `readStore(page,'levels')`, then `goto('/practice/')`: `review-mistakes` contains `Mistakes to review: 2`.
  3. Click `Review mistakes`: `progress` has text `Review · 1 of 2`, and the 2 puzzle ids match the ones answered wrong.
  4. Answer both correct: session results appear, and `levels` is unchanged.
  5. `goto('/practice/')`: there is no `review-mistakes`.
  6. `/dashboard/` recent sessions contain `Review mistakes`.
- [ ] **Step 2: Run and confirm it fails.** Same e2e command. Expected: FAIL, no `review-mistakes`.
- [ ] **Step 3: Implement** the three modifications.
- [ ] **Step 4: Run and confirm it passes.** Full check as in Task 4.
- [ ] **Step 5: Commit** `feat: review mistakes from Practice`. **Stop and show the user (F3).**

### Task 8: Ship and record

**Files:**
- Modify: `DEVELOPMENT_STATUS.md` (a new feature row per item, status `tested`, plus the latest check results)

- [ ] **Step 1:** Run the full check: `npx tsc --noEmit`, `npx eslint .`, `npx vitest run`, `npm run test:e2e`. Expected: 0 errors, all unit tests pass, all e2e tests pass except the 1 known skip.
- [ ] **Step 2:** Update `DEVELOPMENT_STATUS.md` and commit `docs: record feedback effects`.
- [ ] **Step 3:** After the user's go-ahead, run `git push` (main; no merge request). Watch the Pages run with `gh run watch`. Expected: success, with no warnings.
- [ ] **Step 4:** Run `tests/e2e/pages.spec.ts` against `https://ashimmahapatro-dot.github.io`, using the same temporary config approach as before. Expected: PASS. Then hear the tone once on the live site in the browser pane (manual note for the user).
