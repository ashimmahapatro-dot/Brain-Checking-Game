# Smart review (Phase S1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Missed puzzles come back on a 1-, 3- and 7-day schedule in mixed review sessions, and every practice, workout and review puzzle says in one short line why it was picked.

**Architecture:** The review schedule is derived purely from the stored answers (no new store, no schema change). It is a new pure module beside the existing mistakes notebook. Labels come from a pure `whyLabel` function, computed when the session screen opens and passed down to the puzzle player. The UI reuses `.card`, `.badge` and `.btn-primary`. Two radius tokens and a `data-tone` badge variant are added to `globals.css`.

**Tech Stack:** Next.js 16 static export, React 19, TypeScript strict, IndexedDB (idb), Vitest, Playwright 1.62 (`page.clock`).

**Spec:** `docs/superpowers/plans/2026-12-28-smart-features-plan.md` (Phase S1 and "Design system"), evidence in `reports/Smart features for BRAINFORGE.md`.

**Decisions for the user to confirm:**
- The overview said a puzzle "retires after two correct reviews in a row". To use all three intervals (1, 3, 7 days), this plan retires it after three correct checks, at about 1, 3 and 7 days. Retiring after two would mean dropping the 7-day check.
- Font-size tokens and the range bar move to S2, where the insights need them.

## Global Constraints
- "Budget: ₹0. No exceptions without my explicit approval." No new dependency in S1.
- "Local processing and algorithms only." No network calls.
- "No IQ number and no claim of a valid or standardised IQ score." Labels describe puzzles and practice only, never ability ("smarter", "brain").
- "Never commit, push or deploy without explicit permission." Commits stay on the worktree branch `smart-features`. Merging, pushing and deploying wait for the user's go-ahead.
- "Do not remove any original feature." Review sessions still never change a level (`review: true`), and the "Resume review (x of y)" label stays.
- Work happens in a worktree created with superpowers:using-git-worktrees (native `EnterWorktree`, base `ed72454` or later `main`), branch `smart-features`. Run a baseline of `npx tsc --noEmit`, `npx eslint .`, `npx vitest run` and `npm run test:e2e` before Task 1.
- Style: single quotes, long lines (~150 characters), no Prettier run on existing files.
- Dates: local calendar days as `YYYY-MM-DD`, via `localDate` (`@/domain/session`) and `addDays` (`@/domain/streaks`). Unit tests build timestamps with `new Date(2026, 11, 28, 10).getTime()` (local), never UTC literals.
- Copy (exact text):
  - Card title, items due: `Due for review: N`
  - Card title, nothing due: `Nothing due today. Next review: 29 Dec`
  - Card help line: `Missed puzzles come back after 1, 3 and 7 days. Reviews don't change your level.`
  - Button: `Review mistakes`
  - Labels: as given in Task 2.

## Review Focus
1. A missed puzzle answered correctly again before its review day (say the same day, in normal practice) does not advance or clear. It stays due on its review day. Test in Task 1: `early correct answer does not count`.
2. A wrong answer at any review step sends the puzzle back to step 1, due the next day. Test in Task 1: `wrong at a later step restarts at 1 day`.
3. A user away for weeks: every overdue puzzle is due, the most overdue come first, the session is capped at 10, and the next interval counts from the day it was answered, not the old due day. Tests in Task 1: `late review counts from the day answered`, `most overdue first`.
4. Answers stored out of time order (clock changes, imports) give the same schedule as sorted ones. Test in Task 1: `input order does not matter`.
5. Old data where the earlier rule had "cleared" a mistake with a correct answer the same day: that puzzle reappears, due the next day. This is intended and covered by Review Focus 1's test. Task 6 records it in DEVELOPMENT_STATUS as a visible behaviour change.

---

### Task 1: Review schedule rules (pure)

**Files:**
- Create: `src/domain/mistakes/schedule.ts`
- Test: `tests/unit/reviewSchedule.test.ts`

**Interfaces:**
- Consumes: `AnswerRecord`, `CategoryId` (`@/domain/types`), `localDate` (`@/domain/session`), `addDays` (`@/domain/streaks`), `REVIEW_SIZE` (`@/domain/mistakes`).
- Produces:
  - `export const REVIEW_INTERVALS = [1, 3, 7] as const;`
  - `export interface ReviewEntry { puzzleId: string; category: CategoryId; step: 0 | 1 | 2; dueDay: string; lastWrongDay: string; }` (step 0 means the first check is next)
  - `export function reviewQueue(answers: AnswerRecord[]): ReviewEntry[]` (active entries only)
  - `export function dueEntries(queue: ReviewEntry[], today: string): ReviewEntry[]`
  - `export function nextReviewDay(queue: ReviewEntry[]): string | undefined` (the earliest `dueDay`)
  - `export function mixedReviewItems(due: ReviewEntry[], inBank: (id: string) => boolean, size?: number): string[]`
  - `export function shortDay(day: string): string` (`'2026-12-29'` gives `'29 Dec'`, formatted in UTC so the time zone never shifts it)

Rules, per puzzle, walking real answers in timestamp order. Skips and `assess-` ids are ignored, as in `mistakeList`.
- **Wrong or timeout:** step 0, `dueDay = addDays(day, 1)`, `lastWrongDay = day`, active.
- **Correct while active and `day >= dueDay`:** step + 1. Step 3 retires the puzzle (inactive). Otherwise `dueDay = addDays(day, REVIEW_INTERVALS[step])`.
- **Correct while active and early, or while inactive:** no change.

`mixedReviewItems` keeps the puzzles still in the bank and sorts them by `dueDay` ascending, then `lastWrongDay` ascending. It then takes categories round-robin in that order, so neighbouring puzzles differ in category whenever possible, and caps the result at `size` (default `REVIEW_SIZE` = 10).

- [ ] **Step 1: Write the failing tests** (`w`/`c`/`t`/`s` helpers as in `tests/unit/mistakes.test.ts`; `D(n)` = local 10:00 on 28 Dec 2026 + n days):
  - `a wrong answer is due the next day`: `reviewQueue([w('p1', D(0))])` gives `[{ puzzleId:'p1', category:'pattern', step:0, dueDay:'2026-12-29', lastWrongDay:'2026-12-28' }]`
  - `correct on the due day moves to 3 days`: `[w D0, c D1]` gives step 1, dueDay `'2027-01-01'`
  - `then 7 days`: `[w D0, c D1, c D4]` gives step 2, dueDay `'2027-01-11'`
  - `third correct check retires it`: `[w D0, c D1, c D4, c D11]` gives `[]`
  - `early correct answer does not count`: `[w D0, c D0]` gives step 0, dueDay `'2026-12-29'`
  - `wrong at a later step restarts at 1 day`: `[w D0, c D1, t D4]` gives step 0, dueDay `'2027-01-02'`
  - `late review counts from the day answered`: `[w D0, c D20]` gives step 1, dueDay = addDays(day of D20, 3)
  - `input order does not matter`: a shuffled copy of the previous test's input gives an equal result
  - `skips and assessment items are ignored`: `[s('p1', D0)]` and `[w('assess-A-1', D0)]` both give `[]`
  - `dueEntries keeps entries due on or before today`: for dueDays `'2026-12-29'` and `'2026-12-30'`, today `'2026-12-29'` gives only the first
  - `nextReviewDay is the earliest due day`; it returns `undefined` for an empty queue
  - `most overdue first`: `mixedReviewItems` with dueDays 27, 28, 29 Dec gives those ids in that order
  - `categories are interleaved`: due entries A1, A2, B1 (same dueDay; A1 and A2 in pattern, B1 in memory) give `['A1','B1','A2']`
  - `capped at 10 and only puzzles still in the bank`
  - `shortDay('2026-12-29') === '29 Dec'`
- [ ] **Step 2: Run** `npx vitest run tests/unit/reviewSchedule.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the Produces list in `src/domain/mistakes/schedule.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npx vitest run`: all pass.
- [ ] **Step 5: Commit** `feat: spaced review schedule (1, 3, 7 days)`.

### Task 2: "Why this puzzle" labels (pure)

**Files:**
- Modify: `src/domain/recommendations/index.ts` (one new export)
- Create: `src/domain/why/index.ts`
- Test: `tests/unit/why.test.ts`

**Interfaces:**
- Consumes: `ReviewEntry` (Task 1); the existing recommendation constants `WINDOW_DAYS`, `MIN_ANSWERS`, `GAP` and `byCategory`.
- Produces:
  - `export function weakCategories(answers: AnswerRecord[], now: number): Set<CategoryId>`: categories that would get the existing "at least 15 points below" recommendation, using the same rule and the same 30-day window
  - `export type WhyInput = { kind: 'workout' | 'practice' | 'review'; difficulty: Level; currentLevel: Level; seenBefore: boolean; weak: boolean; review?: ReviewEntry; today: string }`
  - `export function whyLabel(i: WhyInput): string`

Exact copy:
- review: `Review ${step + 1} of 3 · missed ${ago}`, where `ago` is `today`, `yesterday` or `${n} days ago`, from `lastWrongDay` to `today`
- otherwise the level part:
  - difficulty < currentLevel: `Warm-up: below your level`
  - equal: `At your level`
  - greater: `Stretch: above your level`
- then add `' · seen before'` when `seenBefore`
- and put `'Weaker area · '` in front when `weak && kind === 'workout'` (practice is already one chosen category)

- [ ] **Step 1: Write the failing tests:**
  - `weakCategories agrees with recommendations`: on a fixture where the existing `recommend({ answers, sessions, levels, now })` output has a "15 points below" item for pattern, `weakCategories` returns `{pattern}`, and it returns an empty set below `MIN_ANSWERS`
  - one test per copy case above, with exact strings. For example, `whyLabel({kind:'workout', difficulty:3, currentLevel:2, seenBefore:true, weak:true, today:'2026-12-28'})` gives `'Weaker area · Stretch: above your level · seen before'`, and a review with step 1 and `lastWrongDay` `'2026-12-25'` gives `'Review 2 of 3 · missed 3 days ago'`
- [ ] **Step 2: Run** `npx vitest run tests/unit/why.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both exports.
- [ ] **Step 4: Run** it again. Expected: PASS. Then `npx vitest run`: all pass.
- [ ] **Step 5: Commit** `feat: why-this-puzzle labels`.

### Task 3: Design tokens for the new UI

**Files:**
- Modify: `src/app/globals.css`
- Test: `tests/e2e/smartReview.spec.ts` (new)

**Interfaces:**
- Produces:
  - tokens `--radius-sm: 0.6rem` and `--radius-lg: 0.9rem`; `.card` uses `--radius-lg`, and `.btn-primary`, `.btn-secondary` and `.input` use `--radius-sm` (same values as today, so nothing changes visually)
  - `.badge[data-tone='good' | 'warn' | 'neutral']`, coloured by `--good`, `--danger` and `--muted` respectively (text and border colour), with the existing badge size

- [ ] **Step 1: Write the failing test** `tokens: card radius unchanged and badge tones use theme colours`. On `/practice/`:
  - `getComputedStyle(.card).borderTopLeftRadius === '14.4px'`
  - the CSS variable `--radius-lg` resolves to `0.9rem`
  - a `.badge` injected with `data-tone="good"` has `color` equal to the resolved `--good`
- [ ] **Step 2: Run** `npx playwright test tests/e2e/smartReview.spec.ts --project=chromium` after `npm run build:e2e`. Expected: FAIL on the token and tone assertions.
- [ ] **Step 3: Implement** the Produces list.
- [ ] **Step 4: Run** it again. Expected: PASS. Then `npx playwright test --project=chromium`: all pass. This shows the other screens are unchanged.
- [ ] **Step 5: Commit** `style: radius tokens and badge tones`.

### Task 4: Due-today card and spaced, mixed review sessions (checkpoint S1a)

**Files:**
- Modify: `src/components/screens/TrainingScreen.tsx` (card, `startReviewFlow`, intro data)
- Modify: `tests/e2e/feedback.spec.ts` (the Task 7 "review mistakes" test now uses the clock)
- Test: `tests/e2e/smartReview.spec.ts`

**Interfaces:**
- Consumes: `reviewQueue`, `dueEntries`, `nextReviewDay`, `mixedReviewItems` and `shortDay` (Task 1); `.badge[data-tone]` (Task 3).
- Produces:
  - the intro view field `review: { due: number; next?: string }`, which replaces `mistakes: number`
  - the card (`data-testid="review-mistakes"`, a `.card`):
    - **due > 0:** title `Due for review: N` and the button `Review mistakes`
    - **due = 0 with a next day:** `Nothing due today. Next review: <shortDay>` and no button
    - **nothing due and no next day:** no card
    - always the help line from Global Constraints
  - Both counts include only puzzles still in the bank (the existing `reviewableMistakes` loads the banks).
  - `startReviewFlow` builds `itemIds` from `mixedReviewItems(dueEntries(reviewQueue(answers), today), inBank)` and throws `'No mistakes to review.'` when the list is empty.

- [ ] **Step 1: Write the failing e2e test** `spaced review: 1, 3, 7 days then retired`. It uses `page.clock.setFixedTime` before each `goto`, starting at 2026-12-28 10:00 local:
  - **Day 0:** practice, answer 2 wrong. `/practice/`: the card says `Nothing due today. Next review: 29 Dec` and has no button.
  - **Day 1:** the card says `Due for review: 2`. Review both correct. Progress reads `Review · 1 of 2`. Levels are unchanged. The card then says `Next review: 1 Jan`.
  - **Day 4:** review both correct. The card says `Next review: 11 Jan`.
  - **Day 11:** review both correct. The card is gone.
  - Second test, `a wrong answer in review restarts at 1 day`: on day 1, answer one wrong. The card then says `Next review: 30 Dec`.
  - Rewrite the existing `review mistakes: wrong answers come back and clear` test to the same clocked pattern, keeping its checks on level changes and recent sessions.
- [ ] **Step 2: Run** `npm run build:e2e`, then `npx playwright test tests/e2e/smartReview.spec.ts tests/e2e/feedback.spec.ts --project=chromium`. Expected: FAIL (the card still says `Mistakes to review`).
- [ ] **Step 3: Implement** the Produces list in `TrainingScreen.tsx`.
- [ ] **Step 4: Run** it again. Expected: PASS. Then `npx playwright test --project=chromium --project=mobile`: all pass.
- [ ] **Step 5: Commit** `feat: due-today review card with spaced, mixed sessions`.
- [ ] **Checkpoint S1a:** stop. Show the user a screenshot of the card on day 0 and day 1 and wait.

### Task 5: Show the labels in practice, workouts and reviews (checkpoint S1b)

**Files:**
- Modify: `src/components/puzzle/PuzzlePlayer.tsx` (prop `why?: string`, rendered as `<p className="badge" data-tone="neutral" data-testid="why-label">` above the stimulus, inside the article)
- Modify: `src/components/session/SessionRunner.tsx` (prop `whyFor?: (puzzleId: string) => string | undefined`, passed to the player for the current item; never for assessments)
- Modify: `src/components/screens/TrainingScreen.tsx` (builds `whyFor` when a session starts or resumes, from the levels, answers, `weakCategories`, `reviewQueue` and the local date)
- Test: `tests/e2e/smartReview.spec.ts`

**Interfaces:**
- Consumes: `whyLabel`, `WhyInput` and `weakCategories` (Task 2); `reviewQueue` (Task 1).
- Produces: nothing new for later tasks.

`seenBefore` is true when any earlier answer has this `puzzleId`. `currentLevel` is the category's level when the session opens, defaulting to 2 as in `levelOf`.

- [ ] **Step 1: Write the failing e2e tests:**
  - `practice puzzles say why they were picked`: start pattern practice. `why-label` matches `/^(Warm-up: below your level|At your level|Stretch: above your level)( · seen before)?$/`.
  - `review puzzles say which check it is`: using Task 4's day-1 setup, the first item's label is `Review 1 of 3 · missed yesterday`.
  - `assessment shows no label`: the first assessment item has a `why-label` count of 0.
- [ ] **Step 2: Run** `npm run build:e2e`, then `npx playwright test tests/e2e/smartReview.spec.ts --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement** the three file changes.
- [ ] **Step 4: Run** it again. Expected: PASS. Then `npx playwright test --project=chromium --project=mobile`: all pass.
- [ ] **Step 5: Commit** `feat: show why each puzzle was picked`.
- [ ] **Checkpoint S1b:** stop. Send the user screenshots of a workout label and a review label, and wait.

### Task 6: Record and check

**Files:**
- Modify: `DEVELOPMENT_STATUS.md` (feature rows with status `tested`, the behaviour change from Review Focus 5, and the check results)

- [ ] **Step 1:** Run the full check: `npx tsc --noEmit`, `npx eslint .`, `npx vitest run`, `npm run test:e2e`. Expected: 0 errors, all unit tests pass, all e2e tests pass except the 1 known skip. The perf heap check is known to be borderline; report its number either way.
- [ ] **Step 2:** Update `DEVELOPMENT_STATUS.md` and commit `docs: record smart review (S1)`.
- [ ] **Step 3:** Final whole-branch code review (executing-plans), then one fix pass.
- [ ] **Step 4:** Only after the user's go-ahead: merge `smart-features` into `main` without a merge request, `git push`, `gh run watch` the Pages run, then run `tests/e2e/pages.spec.ts` against the live site with a temporary config, deleting the config afterwards.
