# Smart Insights (S2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Honest trend insights per category, a streak that forgives one rest day a week, an optional weekly goal, and "level reached" badges, all worked out on the device from stored answers.

**Architecture:** Two pure domain modules carry the logic. `src/domain/trends` is new and does the Wilson interval maths and per-category trends. `src/domain/streaks` gains the grace rule and the weekly count. Dashboard, Analytics and Settings only display what these return. Nothing new is stored except one optional preference (`weeklyGoal`). Streaks, trends and badges are recomputed from answers and sessions every time, as today, so old data needs no migration.

**Tech Stack:** Next.js 16 static export, React 19, TypeScript strict, Tailwind 4, IndexedDB (idb), Vitest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/plans/2026-12-28-smart-features-plan.md`: the "Phase S2: Honest insights" section, plus the "Design system" section (gap 3, the range bar). Evidence is in `reports/Smart features for BRAINFORGE.md`.

## Global Constraints

- ₹0: no new dependency, service or backend. Everything runs locally from IndexedDB.
- No IQ number, no "smarter / brain age / protects your brain" wording, no diagnosis. Insights describe "these puzzle types" only.
- No points-style rewards, leaderboards, or loss-aversion text ("you'll lose your streak"). The existing Points stat stays as it is; no original feature is removed.
- Every insight shows n and a range, and is text, never colour alone. Badge tones use the S1 `data-tone` values `good`, `warn` and `neutral`.
- Wilson score interval, z = 1.96. Percentages are shown whole-numbered, written "90 %" (a space before %, as the dashboard does today).
- Trend windows are fixed at 20: the last 20 eligible answers at one level against the 20 before them, so 40 eligible answers are needed. Eligible means outcome `correct`, `wrong` or `timeout`, and not `review: true`. Skips are left out, and a timeout counts as not correct.
- The comparison level is the level of the category's newest eligible answer.
- Streak rest day: at most one missed calendar day per Monday–Sunday week bridges a run. Two missed days in a row always break it. The streak length counts practised days only.
- The weekly goal is optional and off by default: `weeklyGoal?: 3 | 4 | 5 | 6 | 7` in prefs, where missing means off.
- Run in a worktree from `main` at `326e334`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No merge or push without the user's go-ahead.
- Before any Next.js-specific code, read the relevant page in `node_modules/next/dist/docs/` (AGENTS.md).

**Decision for you to confirm (deviates from the spec's fixed list):** the spec lists four insight texts, none of which fits a clear drop in accuracy. Calling a drop "steady" would be untrue, so this plan adds a fifth neutral line, "Fewer correct than before in X", with tone `warn`. If you'd rather show nothing for a drop, Task 1 maps `lower` to no line, and Task 2 hides it.

## Review Focus

1. **A user who just moved up a level** in a category with hundreds of older answers: it must say "Not enough data yet … N of 40 answers at <new level>", never compare across levels. *(test in Task 1)*
2. **Skips, review answers and timeouts:** skips and `review: true` answers are left out, and timeouts count as not correct. A session of skips must not create a trend. *(test in Task 1)*
3. **Rest days near a week boundary:** a rest day on Sunday and another on the next Tuesday are in different weeks, so both bridge. Two rest days in one week break the run at the second. Sunday and Monday both missed is a two-day gap and breaks. *(tests in Task 3)*
4. **Today not practised yet:** yesterday missed, the day before practised, rest allowance unused. The streak still shows, and it only drops to 0 when the allowance is gone or two days are missed. *(tests in Task 3)*
5. **An older backup imported:** a backup with no `weeklyGoal` and a stored streak record imports fine, the streak is recomputed with the grace rule, and an invalid `weeklyGoal` (for example 9) is rejected by the validator. *(test in Task 4)*

---

### Task 1: Trend maths

**Files:**
- Create: `src/domain/trends/index.ts`
- Test: `tests/unit/trends.test.ts`

**Interfaces:**
- Consumes: `AnswerRecord`, `CategoryId`, `Level`, `CATEGORY_IDS`, `CATEGORY_NAMES`, `LEVEL_NAMES` from `@/domain/types`, and `median` from `@/domain/scoring`.
- Produces:
  - `TREND_WINDOW = 20`
  - `wilson(k: number, n: number, z = 1.96): { low: number; high: number }`, with low ≥ 0, high ≤ 1, and `{ low: 0, high: 1 }` when n = 0
  - `interface WindowStats { n: number; correct: number; accuracy: number; low: number; high: number; medianCorrectMs: number | null }`. `medianCorrectMs` is null when the window has fewer than 5 correct answers.
  - `type TrendKind = 'improving' | 'slower-more-accurate' | 'steady' | 'lower' | 'not-enough-data'`
  - `interface Trend { category: CategoryId; level: Level | null; kind: TrendKind; have: number; recent?: WindowStats; previous?: WindowStats }`. `level` is null when the category has no eligible answers; `have` is the eligible count at `level`.
  - `trendOf(answers: AnswerRecord[], category: CategoryId): Trend`
  - `trends(answers: AnswerRecord[]): Trend[]`, one per category in `CATEGORY_IDS` order
  - `trendTone(kind: TrendKind): 'good' | 'warn' | 'neutral'`: improving and slower-more-accurate give good, lower gives warn, the rest neutral
  - `trendTitle(t: Trend): string` and `trendDetail(t: Trend): string`, the exact copy below

**Rules for `trendOf`:**
- Sort the eligible answers by timestamp, then id.
- Keep those at `level`.
- `recent` is the last 20 and `previous` the 20 before them.
- With fewer than 40, the kind is `not-enough-data`, and no windows are returned.
- Otherwise:
  - `up` = `recent.low > previous.high`
  - `down` = `recent.high < previous.low`
  - `slower` = both medians are non-null and `recent.medianCorrectMs > previous.medianCorrectMs × 1.1`
  - the kind is `up && slower` → `slower-more-accurate`; else `up` → `improving`; else `down` → `lower`; else `steady`.

**Exact copy.** `name` = `CATEGORY_NAMES[c]` and `L` = `LEVEL_NAMES[level]`.
- `trendTitle`:
  - improving: `Improving at ${name}`
  - slower-more-accurate: `Slower but more accurate in ${name}`
  - steady: `Steady in ${name}`
  - lower: `Fewer correct than before in ${name}`
  - not-enough-data: `Not enough data yet for ${name}: ${have} of 40 answers at ${L}`. With no eligible answers, it ends after the name: `Not enough data yet for ${name}`.
- `trendDetail`:
  - with windows: `Last 20 at ${L}: ${p(recent)} % correct (range ${lo}–${hi} %). 20 before: ${p(previous)} % (range ${lo}–${hi} %).`
  - for slower-more-accurate, also: ` Median time of correct answers: ${s(recent)} s, was ${s(previous)} s.`, with seconds to one decimal
  - not-enough-data: `Trends compare your last 20 answers with the 20 before, at one level.`

- [ ] **Step 1: Write the failing tests** in `tests/unit/trends.test.ts`. Build answers with a local helper `ans(i, outcome, opts?)` from `makeAnswer` in `../fixtures/seed`, setting category `pattern`, level 2, `timestamp = BASE + i * 60_000` and `responseMs` from opts.
  - `wilson`:
    - `wilson(18, 20)` ≈ `{ low: 0.6990, high: 0.9721 }` (4 dp)
    - `wilson(8, 20)` ≈ `{ low: 0.2188, high: 0.6134 }`
    - `wilson(0, 20).low === 0`
    - `wilson(20, 20).high === 1`
    - `wilson(0, 0)` equals `{ low: 0, high: 1 }`
  - `improving`: 20 answers with 8 correct, then 20 with 18 correct (correct ones at 5000 ms in both) → kind `improving`, `have` 40, `recent.correct` 18.
    - `trendTitle` = `Improving at Pattern recognition`
    - `trendDetail` = `Last 20 at Easy: 90 % correct (range 70–97 %). 20 before: 40 % (range 22–61 %).`
  - `slower-more-accurate`: the same counts with recent correct answers at 9500 ms and earlier ones at 7000 ms → that kind. The detail ends ` Median time of correct answers: 9.5 s, was 7.0 s.`
  - `steady`: 10 correct then 12 correct → `steady`, title `Steady in Pattern recognition`.
  - `lower`: 18 then 8 → `lower`, `trendTone` `warn`.
  - `not enough at one level` (Review Focus 1): 60 answers at level 2, then 10 at level 3 → `level` 3, `have` 10, kind `not-enough-data`, title `Not enough data yet for Pattern recognition: 10 of 40 answers at Intermediate`.
  - `skips, reviews and timeouts` (Review Focus 2):
    - 40 eligible answers plus 30 skips interleaved → `have` 40.
    - Adding `review: true` correct answers changes no counts.
    - A window of 20 timeouts has `correct` 0.
  - `order does not matter`: the improving fixture reversed gives the same result.
  - `trends` returns 10 entries in `CATEGORY_IDS` order. Categories with no answers have `level` null and title `Not enough data yet for <name>`.

- [ ] **Step 2: Run `npx vitest run tests/unit/trends.test.ts`.** Expected: FAIL, module `@/domain/trends` not found.
- [ ] **Step 3: Implement `src/domain/trends/index.ts`** as specified. Use the Wilson formula: centre `(p + z²/2n)/(1 + z²/n)`, half-width `z·√(p(1−p)/n + z²/4n²)/(1 + z²/n)`, clamped to [0, 1]. Percentages use `Math.round(x * 100)`.
- [ ] **Step 4: Run the same command, then `npx tsc --noEmit` and `npx eslint src tests`.** Expected: all pass.
- [ ] **Step 5: Commit** `feat: per-category trends with Wilson ranges`.

### Task 2: Trends on screen (range bar, Analytics, Dashboard)

**Files:**
- Create: `src/components/charts/RangeBar.tsx`
- Modify: `src/components/screens/AnalyticsScreen.tsx`, `src/components/screens/DashboardScreen.tsx`, `tests/e2e/helpers.ts`
- Test: `tests/e2e/smartInsights.spec.ts`

**Interfaces:**
- Consumes: Task 1's `trends`, `trendTitle`, `trendDetail` and `trendTone`.
- Produces:
  - `RangeBar({ label, value, low, high, n }: { label: string; value: number; low: number; high: number; n: number })`. It is an SVG 0–100 % track using `var(--grid)`, the interval as a bar in `var(--accent)` at reduced opacity, and the value as a tick. It has `role="img"` and `aria-label` = `${label}: ${v} % (range ${lo}–${hi} %, ${n} answers)`.
  - `putRecords(page: Page, store: string, records: object[]): Promise<void>` in `tests/e2e/helpers.ts`, which writes into the app's IndexedDB like `readStore`.

**Screens:**
- **Analytics:** a new `<section className="card …" data-testid="trends-all">` with heading `Trends by category`. It has one `<div data-testid="trend" data-category={c} data-kind={kind}>` per category, containing:
  - `<span className="badge" data-tone={trendTone(kind)}>` holding the title
  - the detail as a muted `<p>`
  - when the windows exist, two RangeBars, labelled `${name}, 20 before` and `${name}, last 20`

  Place it after the existing category-accuracy chart.
- **Dashboard:** a new `<section className="card …" data-testid="trends">` with heading `Trends`, placed after Recommendations.
  - It shows up to 3 trends whose kind is not `not-enough-data`, ordered improving, slower-more-accurate, lower, steady, then by `CATEGORY_IDS` order.
  - Each shows the badge with the title, and the detail.
  - When none qualify, it shows `No trends yet: a category needs 40 answers at one level.`
  - It always ends with a link `All trends` to `/analytics/`, and the muted line `Trends describe these puzzle types only.`
- **Empty states:** both screens already show their empty states with no answers. Keep them unchanged.

- [ ] **Step 1: Write the failing tests** in `tests/e2e/smartInsights.spec.ts`, with `failOnPageErrors()`. Seed after a first `page.goto('/dashboard/')`, so the database exists, by calling `putRecords(page, 'answers', …)` with 40 `pattern` level-2 answers: 8 of the first 20 correct and 18 of the last 20 correct, `optionsCount` 4, any puzzle ids.
  - `dashboard shows an improving trend with its range`:
    - reload `/dashboard/`
    - `trends` contains `Improving at Pattern recognition` and `Last 20 at Easy: 90 % correct (range 70–97 %). 20 before: 40 % (range 22–61 %).`
    - its badge has `data-tone="good"`
    - the `All trends` link points to `/analytics/`
  - `analytics lists every category with range bars`:
    - on `/analytics/`, `[data-testid="trend"]` count is 10
    - the pattern one has `data-kind="improving"`
    - it has an `img` named `Pattern recognition, last 20: 90 % (range 70–97 %, 20 answers)`
    - the `logical` one contains `Not enough data yet for Logical reasoning`
  - `no trends yet below 40 answers`: seed 39 answers.
    - the dashboard `trends` contains `No trends yet: a category needs 40 answers at one level.`
    - Analytics pattern contains `39 of 40 answers at Easy`
- [ ] **Step 2: Run `npm run build:e2e`, then `npx playwright test tests/e2e/smartInsights.spec.ts --project=chromium`.** Expected: FAIL, test id `trends` not found.
- [ ] **Step 3: Implement** RangeBar, the two sections and `putRecords`.
- [ ] **Step 4: Rebuild and run the spec on `--project=chromium --project=mobile`.** Expected: PASS. Then `npx tsc --noEmit` and `npx eslint .`.
- [ ] **Step 5: Commit** `feat: trends on dashboard and analytics with range bars`.

### Task 3: Forgiving streak and "Welcome back"

**Files:**
- Modify: `src/domain/streaks/index.ts`, `src/components/screens/DashboardScreen.tsx`, `tests/unit/insights.test.ts`
- Test: `tests/unit/insights.test.ts` (new `describe('forgiving streak')`), `tests/e2e/smartInsights.spec.ts`

**Interfaces:**
- Consumes: the Monday week key from `periodKey(date, 'week')`. `@/domain/analytics` already imports `addDays` from `@/domain/streaks`, so move `periodKey` (and its `Period` type) into `@/domain/streaks` and re-export both from `@/domain/analytics`. That avoids an import cycle and leaves its callers unchanged.
- Produces: `streakOf(days, today)` keeps its signature and `Streak` shape. Only the rule changes, as below.

**Grace rule:**
- Walk the sorted unique days, keeping the current run and the set of weeks whose rest day it has used.
- For each pair of neighbouring days:
  - no gap: run + 1
  - a one-day gap: the missed day `r` bridges when `periodKey(r)` is not in the set; add it and run + 1. Otherwise start a new run of 1 with an empty set.
  - a gap of two days or more: start a new run of 1.
- `longest` is the maximum run.
- **Live when:**
  - the last day ≥ `addDays(today, -1)` (this keeps today's clock-moved-back case), or
  - the last day = `addDays(today, -2)` and the week of `addDays(today, -1)` is not in the final run's set.
- The current streak is the run when live, else 0.

- [ ] **Step 1: Write the failing unit tests.** 2026-12-28 is a Monday.
  - `one rest day bridges`: `streakOf(['2026-12-28','2026-12-29','2026-12-31'], '2026-12-31')` → `{ current: 3, longest: 3 }`.
  - `a second rest day in one week breaks` (Review Focus 3): `['2026-12-28','2026-12-30','2027-01-01']` on `'2027-01-01'` → current 1, longest 2.
  - `rest days in different weeks both bridge` (Review Focus 3): `['2027-01-02','2027-01-04','2027-01-06']` on `'2027-01-06'` → current 3.
  - `two missed days in a row break` (Review Focus 3): `['2027-01-02','2027-01-05']` on `'2027-01-05'` → current 1.
  - `today pending after a rest day` (Review Focus 4):
    - `['2026-12-28','2026-12-29']` on `'2026-12-31'` → current 2
    - the same on `'2027-01-01'` → 0
    - `['2026-12-28','2026-12-30']` on `'2027-01-01'` → 0, because that week's rest day is already used
  - Rewrite the existing test `current streak ends today or yesterday; a missed day resets it; longest is kept`. Its days are `2026-06-01..03, 05, 06`, and 1 June 2026 is a Monday, so 4 June is a rest day that bridges the run.
    - Rename it `current streak ends today or yesterday; longest is kept (grace rule S2)`.
    - Expect `{ current: 5, longest: 5 }` on `06-06` and on `06-07`.
    - Expect `{ current: 0, longest: 5 }` on `06-08`, because that week's rest day is used.
    - Ledger it as a ruling (a deliberate behaviour change).
- [ ] **Step 2: Run `npx vitest run tests/unit/insights.test.ts`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement the grace rule in `streakOf`.** Update its doc comment. `countedDays` and `addDays` stay unchanged.
- [ ] **Step 4: Add "Welcome back" on the Dashboard.** The current-streak `Stat` gets `note` = `Welcome back. Any session today starts a new streak.` when `current === 0 && longest > 0`, and no note otherwise. The longest-streak stat is unchanged. Add the e2e test `welcome back after a break, rest day forgiven` to `smartInsights.spec.ts`:
  - seed one answer, plus two complete `practice` sessions ended 2026-12-28 and 2026-12-29 at 10:00 local (`kind`, `status: 'complete'`, `startedAt`, `endedAt`, `itemIds: []`, `position: 0`, `decisions: []`)
  - `page.clock.setFixedTime(new Date(2026, 11, 31, 10))` → `stat-current-streak-value` is `2 d` and the note is absent
  - with the time at `new Date(2027, 0, 1, 10)` → `0 d`, with the note text above
- [ ] **Step 5: Run the unit file and the e2e spec (chromium), then tsc and eslint.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: forgiving streak with one rest day a week`.

### Task 4: Optional weekly goal

**Files:**
- Create: `src/components/screens/GoalSettings.tsx`
- Modify: `src/domain/types.ts` (`PrefsRecord.weeklyGoal?: 3 | 4 | 5 | 6 | 7`), `src/persistence/schema.ts` (prefs validator), `src/domain/streaks/index.ts`, `src/components/screens/SettingsScreen.tsx`, `src/components/screens/DashboardScreen.tsx`
- Test: `tests/unit/insights.test.ts`, `tests/unit/exportImport.test.ts`, `tests/e2e/smartInsights.spec.ts`

**Interfaces:**
- Produces:
  - `daysThisWeek(days: string[], today: string): number`: the unique counted days in today's Monday–Sunday week, up to and including today
  - `GoalSettings({ repo }: { repo: Repository })`: a card with heading `Weekly goal`, a `<select aria-label="Weekly goal">` with options `Off`, `3 days`, `4 days`, `5 days`, `6 days` and `7 days`, and the muted line `Counts days with a finished workout or practice session, Monday to Sunday.`
    - Saving follows `FeedbackSettings`' read-modify-put of `prefs`.
    - `Off` removes the field.
    - It sits in Settings, after `FeedbackSettings`.
- **Dashboard:** when `weeklyGoal` is set, a `Stat` with id `week-goal`, label `This week` and value `${done} of ${goal} d`. The note is `Goal met this week` when done ≥ goal, else none. The stat is hidden when the goal is off.

- [ ] **Step 1: Write the failing tests.**
  - Unit: `daysThisWeek(['2026-12-27','2026-12-28','2026-12-30'], '2026-12-30')` → 2, because 12-27 is the previous Sunday.
  - Validator (Review Focus 5), in `exportImport.test.ts`:
    - a prefs record with `weeklyGoal: 4` is valid
    - with `weeklyGoal: 9` it is invalid
    - without the field it is valid
    - a `seedData()` backup that has a stored `streaks` record imports unchanged
  - E2E `weekly goal shows progress`:
    - on `/settings/` choose `4 days`
    - seed one answer and complete sessions ended 2026-12-28 and 2026-12-29
    - with the clock at 2026-12-30 10:00, `stat-week-goal-value` is `2 of 4 d`
    - choose `Off` → the stat is gone
- [ ] **Step 2: Run the unit tests and the e2e test (chromium).** Expected: FAIL.
- [ ] **Step 3: Implement** the type, the validator clause `(r.weeklyGoal === undefined || [3, 4, 5, 6, 7].includes(r.weeklyGoal as number))`, `daysThisWeek`, `GoalSettings` and the stat. The dashboard loader already reads `prefs`; pass `weeklyGoal` through with `lastExportAt`.
- [ ] **Step 4: Run them again, then tsc and eslint.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: optional weekly goal`.

### Task 5: Level-reached badges

**Files:**
- Modify: `src/domain/achievements/index.ts`, `src/components/screens/DashboardScreen.tsx`
- Test: `tests/unit/insights.test.ts`, `tests/e2e/smartInsights.spec.ts`

**Interfaces:**
- Produces: `levelsReached(answers: AnswerRecord[], sessions: SessionRecord[], levels: Partial<Record<CategoryId, Level>>): { category: CategoryId; level: Level }[]`. It covers categories with at least one answer, in `CATEGORY_IDS` order, with `level` = the maximum of `levels[c] ?? 2` and every `decision.level` recorded for `c` in `sessions`. A later drop never lowers it.
- **Dashboard:** inside the existing Achievements card, after the list, add `<h3>Levels reached</h3>` and `<ul data-testid="levels-reached">`. Each item is `<li data-category={c}>` with a `<span className="badge" data-tone="good">` reading `Reached ${LEVEL_NAMES[level]} in ${CATEGORY_NAMES[c]}`. The achievement count `(n of 10)` is unchanged; these badges are not achievements.

- [ ] **Step 1: Write the failing tests.**
  - Unit `levelsReached keeps the highest level`: memory answers, current level 3, and a session decision with `level: 4` for memory → `[{ category: 'memory', level: 4 }]`. A category with a level but no answers is absent.
  - E2E `dashboard shows levels reached`: seed one memory answer and a `levels` record `{ category: 'memory', level: 4, changedAt: 0, floorDownWindows: 0 }` → `levels-reached` contains `Reached Advanced in Memory`.
- [ ] **Step 2: Run them.** Expected: FAIL, `levelsReached` not exported.
- [ ] **Step 3: Implement** it, plus the list.
- [ ] **Step 4: Run them, then tsc and eslint.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: level-reached badges`.

### Task 6: Checkpoint S2, status and full check

- [ ] **Step 1: Checkpoint S2.** Take phone-sized screenshots of the Dashboard (trends, streak, weekly goal, levels reached) and of the Analytics trends, from the seeded data in Task 2. Send them to the user and **stop until they reply.** They can also check against their own data after deploy.
- [ ] **Step 2: Full check.** Run `npx tsc --noEmit`, `npx eslint .`, `npx vitest run` and `npm run test:e2e`. Expected: all pass, with the one known skip and perf heap growth under 20 %.
- [ ] **Step 3: Update `DEVELOPMENT_STATUS.md`** with an "S2" section in the same format as the S1 one: the checks with their numbers, the behaviour change (streaks forgive one rest day a week, so current and longest can rise on old data, and the streak achievements can unlock from that), and the feature rows (tested). Commit `docs: record smart insights S2`.
- [ ] **Step 4:** Run the final whole-branch review, then one fix pass. Merge into `main`, push and test the live site **only on the user's go-ahead.**
