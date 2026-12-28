# BRAINFORGE – Development Status

_Last updated: 2026-12-24 (feedback effects added after Phase 8)_

## Project overview
BRAINFORGE is a personal, non-commercial, offline-first brain-training PWA. It is a Next.js static export storing data in IndexedDB, with 10 categories, 5 levels, an assessment, adaptive difficulty, daily workouts, analytics and backup/restore. It never claims to measure IQ.
- **Spec:** `BRAINFORGE_PROMPT_OPTIMIZED.md`
- **Plan:** `PLAN.md` (revision 2, approved; §11 notes the Phase 3–8 deviations)
- **Performance:** `PERFORMANCE_REPORT.md`
- **Phone checks:** `ANDROID_CHECKLIST.md` (manual, for you)

## Current phase
**Phase 8: PWA + QA**, the last phase in the plan.
- All Phase 8 checks I can run here pass.
- **The Android / low-end checklist is manual and not done.** It needs your phone.
- **Approved by you on 2026-12-23.** All planned phases (1–8) are complete; there is no Phase 9 in the plan.

## Phase 8 acceptance checks (PLAN.md §11)
| Check | Result |
|---|---|
| Playwright offline reload | **Pass** (desktop Chrome, Pixel 7): offline reload, client navigation and direct loads; the control test without a service worker fails as expected. |
| Playwright offline workout | **Pass** (both): a full 10-minute workout played with the network off; then the dashboard (puzzles, today = complete) and every other screen load offline. |
| Installable PWA | **Pass** (both): the manifest fields are right, every icon is fetched and its pixel size checked, and Chrome's own installability check reports no errors. |
| Throttled runs | **Pass:** first loads on Slow 4G + 4× CPU (3 runs per route) and offline repeat loads at 4× CPU. |
| §12 performance report | **Done:** `PERFORMANCE_REPORT.md`. Every target is met: first-load LCP medians 1.66–2.98 s (≤ 3.0 s, **thin margin**), repeat load ≤ 0.30 s, initial JS 144–162 KB gzip, heap peak 7.6 MB with +17 % growth. |
| Firefox / WebKit smoke | **Pass:** load, save an answer, see it on the dashboard. |
| Android and low-end manual checklist | **Written, not run** (needs a real phone). |
| Unit tests, type check, lint, production build | **Pass** |

## Latest checks (all run 2026-12-23 on this machine)
| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` | 0 errors |
| Lint | `npx eslint .` | 0 errors, 0 warnings |
| Unit tests | `npx vitest run` | **244 / 244 passed**, 9 files |
| Production build | `npm run test:e2e` → `node scripts/build-e2e.mjs` | Pass. The service worker precaches 76 files (2,227 KiB). |
| Browser tests | `npx playwright test` (6 projects: chromium, mobile, migration, firefox, webkit, perf) | **26 passed, 1 skipped** (mobile-only layout test on desktop, by design) |

**Phase 8 changes**
- **New:**
  - `src/app/manifest.ts`, `public/icons/*.png`, `scripts/make-icons.mjs`
  - `tests/e2e/{pwa,smoke,perf}.spec.ts`
  - `PERFORMANCE_REPORT.md`, `ANDROID_CHECKLIST.md`, `reports/performance.json`
- **Changed:**
  - `src/app/layout.tsx` (icons, Apple web-app meta)
  - `src/pwa/register.ts` (register after `load`)
  - `src/components/StorageStatus.tsx` (persistent-storage request and message)
  - `DashboardScreen.tsx` (backup reminder)
  - `AssessmentScreen.tsx` (intro no longer waits for the forms file)
  - `playwright.config.ts` (new projects)
  - `PLAN.md` §11

## Bugs and findings in Phase 8
1. **No web manifest or icons existed,** so the app was not installable although the plan's MVP list requires it. Added.
2. **The assessment intro waited for a 288 KB file**, giving a 3.44 s first-load LCP (over target). Fixed: 2.95 s median.
3. **Measurement error in my first JS-size check:** it counted the `noModule` polyfill that modern browsers never download, giving 200.5 KB (over target). Corrected; actual 144–162 KB.
4. **Firefox smoke test hit the 30 s default timeout** while the app worked correctly (its page snapshot showed the saved answer). Timeout raised for that test.
5. **First-load LCP is close to the 3.0 s target** on the interactive screens; one single run reached 3.05 s. Reported as a risk, not hidden.

## Hosting (after Phase 8, at your request)
- **Git:** repository https://github.com/ashimmahapatro-dot/Brain-Checking-Game (public), branch `main`.
- **GitHub Pages:** https://ashimmahapatro-dot.github.io/Brain-Checking-Game/ (free). `.github/workflows/pages.yml` runs the type check, lint and unit tests, then builds with `BASE_PATH=/Brain-Checking-Game` and deploys on every push to `main`.
- **Sub-path support:** `src/lib/basePath.ts` prefixes the puzzle files, service worker, manifest and icons. The browser-test project `pages` serves that build from the sub-path and checks installability, offline play and saving. The latest run gave 27 passed, 1 skipped.

## Phase 7 record (unchanged)
**Phase 7 modules**
- **Domain (pure):**
  - `src/domain/streaks/index.ts`: date arithmetic, counted days, current / longest streak
  - `src/domain/achievements/index.ts`: the 10 definitions and conditions
  - `src/domain/recommendations/index.ts`: weak / strong / exercise / not-enough-data / weekly summary, each with its reason
  - `src/domain/analytics/index.ts`: re-scoring history, totals, strongest / weakest, last sessions, score / level / time-ratio series
- **Storage flow:** `src/lib/insights.ts` (recompute and store streak, achievements, recommendations after each session and on the dashboard); `flow.ts` now stores the level with each adaptive decision; `appRepository.ts` exposes the database for backup / restore; `bankClient.ts` loads only the banks needed for time limits
- **UI:** `DashboardScreen` (`/dashboard/`, "Progress" tab), `AnalyticsScreen` (`/analytics/`, plain SVG charts), `SettingsScreen` (backup / import / restore), `/scoring/` "How scoring works" page, Progress card on Home
- **Tests:** `tests/unit/insights.test.ts`, `tests/e2e/insights.spec.ts`, `tests/e2e/helpers.ts` (shared with `ui.spec.ts`)

## Bugs found and fixed in Phase 7
1. **Test assumptions, not app bugs:**
   - a unit fixture computed accuracy wrongly (13 of 20 is 0.533, not 0.6)
   - a precision check was tighter than the 1e-9 credit snapping
   - the browser test expected an "exercise" recommendation after 10 logical items; the app correctly gives none unless a subtype has ≥3 answers, and 10 items can spread over 6 subtypes. The test now derives the expectation from the stored answers.
2. **Wording:** "1 sessions" now reads "1 session".

## Phase 6 record (unchanged)
- **Checks:** full assessment with resume, daily workout, double-submit, skip, timeout and mobile layout all passed in Playwright.
- **Bugs fixed:** numerical-grid crash, double-counted stats on retried saves, form-builder distinctness, React purity lint, two test races, bank total corrected from 692 to 610.
**Phase 6 modules**
- **Domain (pure):**
  - `src/domain/session/index.ts`: judging (free entry normalised), time limits, design T_ref, deterministic answer ids, local dates
  - `src/domain/assessment/index.ts`: form item order, A→B→C rotation, 24 h resume window, results (category score, guess-corrected and raw accuracy, median time ratio, timeouts, baselines only when complete), "within normal variation" comparison
  - `src/domain/workout/index.ts`: workout size 12–40, category choice by selection weight (≥5 / all 10, 30 % cap), 60/25/15 level mix, repeat limits, focused practice
  - `src/domain/bank/assessment.ts`: builds the three parallel forms
- **Storage flow:** `src/lib/flow.ts` (save answer → stats → adaptive decision → session, idempotent; resume fix-up; baselines; session score with consistency; workout record), `src/persistence/appRepository.ts`
- **UI:** `src/components/puzzle/{PuzzlePlayer,Stimulus,Figure}.tsx`, `src/components/session/*`, `src/components/screens/*`, `src/components/AppNav.tsx`, routes `/assessment/`, `/workout/`, `/practice/`, new Welcome page, design tokens in `globals.css`
- **Content / scripts:** `content/bank/assessment.json` (generated), `scripts/copy-bank.mjs`, `scripts/build-bank.mjs` (`assessment` argument), `scripts/build-e2e.mjs` and `package.json` (copy banks before build/dev), `.gitignore` (`public/bank/`)
- **Tests:** `tests/unit/flows.test.ts`, `tests/unit/render.test.ts` (renders all 760 bank and form items), `tests/e2e/ui.spec.ts`

## Bugs found and fixed in Phase 6
1. **Crash on numerical number-grid puzzles:** memory and numerical puzzles both use `kind: "grid"`, and the memory renderer read a memory-only field. Found by the Playwright assessment run (page error); renderers are now scoped by category, and a unit test now renders every puzzle.
2. **Retried saves double-counted category stats.** Found by a unit test; saves are now idempotent.
3. **Assessment form builder judged distinctness by question text,** so figure and grid puzzles (same wording, different pictures) failed; it now compares the full content. It also read the puzzle before its null check.
4. **Lint (React purity):** clock and random calls sat inside the component body; the start/resume actions moved to module functions.
5. **Two Playwright test races (test code, not the app):** the helper could read the previous card's id while it was still saving, and the lock check did not allow a disabled Submit on free-entry items.
6. **Documentation error from Phase 4:** this file gave the bank total as 692. The per-category rows add up to **610**, which is what the files contain (re-counted). Corrected below. The ≥20-per-category and ≥200-distinct rules still hold (250 distinct signatures).

## Phase 5 record (unchanged)
**Phase 5 modules**
- `src/domain/scoring/index.ts` (§6, §7 scoring):
  - per-answer credit, weight, speed factor and points
  - components A / D / S, consistency C, the overall score
  - reference-time tuning (median of ≥20 own correct answers)
  - assessment category score and baseline level
- `src/domain/adaptive/index.ts` (§8):
  - `decide(history, state, config, now)` → `{decision, ruleId, metrics, reason, actions, next}`
  - initial state (baseline / floor, or level 2)
  - recent accuracy and selection weight
  - the 30 % per-category cap and repeat limits (50 items / 7 days, one signature per session, least-recently-seen reuse)

## Phase 4 record (unchanged)
**Bank (`content/bank/`)**
| Category | Puzzles | Distinct signatures | Subtypes | Puzzles per level 1/2/3/4/5 |
|---|---|---|---|---|
| logical | 31 | 31 | 6 (unchanged) | 4/6/7/7/7 |
| numerical | 67 | 30 | 4 (unchanged) | 5/16/18/17/11 |
| pattern | 27 | 24 | 4 (unchanged) | 6/5/5/6/5 |
| memory | 61 | 22 | 4 (unchanged) | 6/11/16/17/11 |
| spatial | 62 | 22 | 8 (unchanged) | 8/11/17/15/11 |
| verbal | 72 | 25 | analogy, odd-word, vocab (synonym/antonym), relation-id, letter-code, anagram, alpha-order | 9/15/19/19/10 |
| attention | 81 | 22 | find-difference, symbol-count, symbol-row, string-match, visual-scan, colour-word (Stroop), arrows (flanker), compare-strings, text-scan | 6/17/21/20/17 |
| math | 67 | 30 | percent, ratio-rate, algebra, money, average, counting/probability, geometry-time | 6/15/18/18/10 |
| critical | 68 | 22 | decision, break-even, schedule, deadlines, table, eligibility, diagnose, claim, route, budget, sets, sufficiency | 4/12/20/19/13 |
| speed | 74 | 22 | calculation, pattern, reasoning | 10/17/21/16/10 |
| **Total** | **610** (corrected in Phase 6; earlier given as 692) | **250** | | |

**How the new categories are checked (independent of the generators)**
- **Verbal:** the solver builds its own indexes from the lexicon. It rejects:
  - analogies whose first pair has two relations that pick different answers
  - anagrams that spell two category words
  - letter codes that two code families (every shift, reverse, atbash, pair swap) decode differently
- **Attention:** the solver recounts every grid, row and string. Ties, such as two rows with the most targets, are rejected.
- **Math:** answers are recomputed forward or by search: integer search for reverse problems, enumeration for probability, loops for HCF/LCM and handshakes. The solver never reuses the generator's expressions.
- **Critical thinking:** the solver uses methods different from the generator's:
  - Dijkstra for routes, where the generator enumerates paths
  - dynamic programming for the budget, where the generator enumerates subsets
  - fixed-point relaxation for schedules, and simulation for deadlines
  - algebra for break-even
  - its own evaluators for rules, claims and data-sufficiency statements
- **Speed:** each item is recomputed from its givens. Equations shown as options are parsed and checked one by one. Ambiguity (two signs fit, two options equally close) is rejected.

## Reported vs independently verified
| Item | Status |
|---|---|
| Test and build results above | Run by me in this session; output reported. **Not independently verified by you.** |
| Dashboard / charts look | Checked through Playwright assertions only; **not viewed by eye** in this phase. |
| Puzzle correctness | Machine-checked by the independent solvers. I read one sample puzzle per signature for math, critical and speed (74), plus spot checks for verbal and attention. This is not a full human review of all 610. |
| Verbal content | Its correctness depends on the lexicon's curation (one sense per word, one answer per relation). The known limits are listed in `content/lexicon/LICENSE.md`. |
| Puzzle difficulty | Set by design, **not yet measured** on people. |
| Scoring and adaptive thresholds | The formulas match the plan exactly, as tested. Whether the thresholds *feel* right (for example 6 items per level change, T_ref estimates) is **unverified** until real play. |
| Offline behaviour, migration safety | Verified in Chromium only. Firefox, WebKit and real Android are **unverified**. |
| Puzzle UI / rendering (grids, Stroop colours, figures) | Implemented; every item renders without error (unit test). Visual quality checked by eye on a few items only; **not reviewed item by item**. |

## Feature status
| Feature | Status |
|---|---|
| Project scaffold, service worker / offline shell, data model, IndexedDB layer, migration safety | implemented, tested (Phase 2). Offline and migration behaviour **verified** in Chromium only. |
| Export / validated import / restore from backup | implemented, tested (logic Phase 2; UI in Settings, Phase 7) |
| Seeded puzzle engine + runtime validation | implemented, tested |
| Independent validator: solvers, explanation checks, signatures, independence lint rule | implemented, tested |
| Generators + solvers, all 10 categories | implemented, tested |
| Frozen validated banks, all 10 categories (≥200 distinct) | implemented, tested |
| Structural duplicate (dedupe) test | implemented, tested |
| Bundled lexicon + licence | implemented, tested |
| Scoring (§6) and assessment scoring helpers (§7) | implemented, tested (Phase 5) |
| Adaptive engine, selection weights, repeat limits (§8) | implemented, tested; wired into workouts and practice (Phase 6) |
| Assessment flow (forms A/B/C, resume, results, baselines) | implemented, tested (Phase 6) |
| Daily workout and focused practice flows | implemented, tested (Phase 6) |
| Puzzle player (single-submit guard, timer, skip, feedback) and SVG renderers | implemented, tested (Phase 6) |
| Navigation (bottom tabs / side rail), themes via CSS variables | implemented, tested (mobile layout) |
| Dashboard (totals, today's workout, last 7 sessions), streaks, recommendations, achievements | implemented, tested (Phase 7) |
| Analytics charts (score by day/week/month, accuracy by category, level over time, time-ratio trend) | implemented, tested (renders from real data; Phase 7) |
| How scoring works page | implemented (static text; Phase 7) |
| PWA install (manifest, icons, installability check), persistent-storage request, backup reminder | implemented, tested (Phase 8; Chromium) |
| Offline workout, throttled runs, performance report, Firefox/WebKit smoke | implemented, tested (Phase 8) |
| Real Android / low-end device | **pending:** manual checklist for you |
| Answer tones (low two-note tone on a mistake or timeout, rising chime on correct answers in a row) and 60 ms vibration on mistakes; Web Audio, no sound files | tested (feedback effects; sound not yet heard on a real phone) |
| Settings → Feedback switches: Sounds, Vibration, Animations, plus "Test sound"; saved on the device | tested |
| Mistake shake / glow, check-mark pop, "N in a row" badge, burst at 5, 10 and a perfect session; off with Animations off or the OS reduced-motion setting | tested |
| Assessments stay silent and without effects | tested |
| Mistakes notebook: puzzles whose latest answer was wrong or timed out, until answered correctly | tested (no longer used by the app since smart review S1; kept for its tests) |
| Practice → "Review mistakes" (up to 10); review answers never change a level or a time reference | tested |
| Spaced review: a missed puzzle comes back after 1, 3 and 7 days, then retires; a wrong answer restarts it at 1 day | tested (smart review S1) |
| Practice card "Due for review: N" / "Nothing due today. Next review: <day>"; mixed sessions (most overdue first, categories in turn, up to 10) | tested (smart review S1) |
| "Why this puzzle" label on practice, workout and review puzzles (never in assessments); fixed when the session starts | tested (smart review S1) |
| Shared radius tokens (`--radius-control`, `--radius-card`) and badge tones (good / warn / neutral) | tested (smart review S1) |
| Trends per category on Dashboard and Analytics: last 20 answers at the current level vs the 20 before, Wilson ranges, range bars; "Improving" only when ranges don't overlap; also "Slower but more accurate", "Steady", "Fewer correct than before", "Not enough data yet" | tested (smart insights S2) |
| Forgiving streak: one missed day per Monday–Sunday week doesn't break it; "Welcome back" note at 0 | tested (smart insights S2) |
| Optional weekly goal (Settings, 3–7 days, off by default) and "This week: N of G d" on the Dashboard | tested (smart insights S2) |
| "Reached <level> in <category>" badges (highest level reached) | tested (smart insights S2) |

## Feedback effects (added 2026-12-24, plan `docs/superpowers/plans/2026-12-23-feedback-effects.md`)
- **Checks run 2026-12-24 on this machine:** type check and lint clean; unit tests 293/293; browser suite 55 passed, 1 skipped (the known skip); perf heap growth 17.4 % (limit 20 %).
- **Code review:** fixed (1) review answers were counted by the level window, (2) audio is now started inside the tap so iPhones play it.
- **Known minor issues (deferred):** a timeout shakes an option that was selected but not submitted; two Feedback switches tapped within milliseconds can lose one save; no browser test for the review card hiding when every notebook puzzle has left the bank; the audio context is never suspended.
- **Perf heap-growth check is borderline:** runs gave 23 %, 21 %, 13 %, 15 %, 19 %, 17 % against 20 %; end-of-workout heap stays 5.4–5.6 MB, so it is start-time noise, not a leak. Limit unchanged.
- **Not verified:** sound on a real phone, iOS Safari on a real iPhone, Android vibration.
- ₹0: no new dependencies or services.

## Smart insights S2 (added 2026-12-28, plan `docs/superpowers/plans/2026-12-28-smart-insights-s2.md`)
- **Checks run 2026-12-28 on this machine:** type check and lint clean; unit tests 370/370; browser suite 85 passed, 1 skipped (the known skip); perf heap growth 17.8 % (limit 20 %).
- **Behaviour change:** streaks now forgive one missed day a week, so on existing data the current and longest streak can rise, and the 7- and 30-day streak achievements can unlock on the first visit after the update.
- **Code review (fresh reviewer, whole branch):** 0 critical, 2 important (one cause), 7 minor. Fixed: trends took their level from the newest answer, so an assessment retest reset every category to "at Expert" and a category just moved up kept the old level's trend. Trends now use the stored current level and leave out assessment answers.
- **Known minor issues (deferred):** two settings saves within milliseconds can lose one; the level badge maximum could overflow on a huge history; trends are recomputed on every render; the weekly goal menu shows the old value after an import until the page reloads; range bars have no visible "20 before / last 20" label (screen-reader label only); level badges also show the starting level.
- **Not verified:** with your real data, or on a real phone.
- ₹0: no new dependencies or services.

## Smart review S1 (added 2026-12-28, plan `docs/superpowers/plans/2026-12-28-smart-review-s1.md`)
- **Checks run 2026-12-28 on this machine:** type check and lint clean; unit tests 349/349; browser suite 73 passed, 1 skipped (the known skip); perf heap growth 13.9 % (limit 20 %).
- **Behaviour change:** the old rule cleared a mistake as soon as it was answered correctly. Now a puzzle only counts as checked on or after its review day, so puzzles the old rule had cleared the same day come back the next day. A fresh mistake can no longer be reviewed the same day.
- **Code review (fresh reviewer, whole branch):** 0 critical, 1 important, 5 minor. Fixed the important one: labels were worked out again on every resume, so a level change mid-session could change them. They are now saved on the session the first time it opens.
- **Known minor issues (deferred):** equal answer timestamps have no tie-break; the card can say "Due for review: 25" while a session holds 10; taking categories in turn can put a less overdue puzzle ahead of a more overdue one; the old notebook helpers have no caller in the app; all answers are read again when a session opens.
- **Not verified:** on a real phone.
- ₹0: no new dependencies or services.

## Files created or changed in Phase 5
- **New:**
  - `src/domain/scoring/index.ts`, `src/domain/adaptive/index.ts`
  - `tests/unit/scoring.test.ts`, `tests/unit/adaptive.test.ts`
- **Changed:** `PLAN.md` §11 (Phase 5 deviations), this file

## Bugs found and fixed in Phase 5
1. **Float residue made guessing look slightly positive.** In example 3, 5 right and 15 wrong (k = 4) summed to 1.7e-17, not 0, which gave a non-zero speed component. Credit sums are now snapped to 1e-9.
2. **Exact thresholds could fail by a rounding hair**, for example A = 0.80 computed as 0.7999… Comparisons now allow 1e-9.
3. **Two test-data mistakes in my first draft of the tests,** caught when the tests ran: a wrong expected value in a recent-accuracy case, and an ambiguous fast-inaccurate fixture.

## Files created or changed in Phase 4
- **Lexicon:**
  - `content/lexicon/lexicon.json`
  - `content/lexicon/LICENSE.md`
  - `src/domain/lexicon/index.ts`
- **Shared formats:** `src/domain/puzzles/formats/{verbal,attention,math,critical,speed}.ts`
- **Generators:** `src/domain/puzzles/{verbal,attention,math,critical,speed}.ts`
- **Solvers:** `src/domain/validation/solvers/{verbal,attention,math,critical,speed}.ts`
- **Banks:** `content/bank/{verbal,attention,math,critical,speed}.json` (generated). The Phase 3 bank files were rebuilt; their puzzle and signature counts are unchanged.
- **Changed:**
  - `src/domain/validation/registry.ts` (new solvers and checks)
  - `src/domain/puzzles/engine.ts` (all 10 categories; `TEMPLATES` is now a full record)
  - `scripts/build-bank.mjs` (builds all 10 by default)
  - `tests/unit/puzzles.test.ts`
  - `PLAN.md` §11

## Bugs found and fixed in Phase 4
1. **The math generator used `Function()` to evaluate its steps.** It now uses the safe expression parser.
2. **Clock-angle explanations could subtract in the wrong order** and produce a negative difference.
3. **Clock-angle (levels 4–5) and letter-step items never got enough distinct distractors** for 5 or 4 options, so no puzzle was generated. More plausible distractors were added.
4. **Distractor quality:**
   - math: options such as "6/5" (a probability above 1), "2/4" (not simplified) and "220.5" (where the answer is a whole number)
   - speed: "10.5" offered for a whole-number answer
   These are now filtered out.
5. **A "must pass through" route could be wrongly unreachable:** the generator forbade revisiting a town. Both sides now treat it as two legs.
6. **The decision rule encoded "at most" as a negative minimum.** It was replaced by explicit at-most / at-least requirements.
7. **Wording:**
   - "who age is at least 21" now reads "who is aged at least 21"
   - "1 visits" now reads "1 visit"
8. **Math and speed had one subtype each,** which failed the "spread across subtypes" check. They now have 7 and 3 subtypes.
9. **Lint:** a comma-expression loop, an unused import and an unused helper.

## Known issues and risks
- **Lexicon size:** about 140 category words and 25 synonym groups. Verbal puzzles reuse words often, so the lexicon should grow before long-term daily play. Every addition must keep one sense per word.
- **Critical-thinking level 1** has the fewest puzzles (4). The level is covered, but thinly.
- **Speed time limits** (10–20 s) are design guesses and need calibration from play data.
- **Renderer look:** figures, nets and grids are drawn from data; only a few were checked by eye. Size differences between small / medium / large figures are subtle and may need tuning.
- **Bank size:** about 1.2 MB of JSON (with the forms), lazy-loaded per category but fully precached by the service worker (2,085 KiB total). To be measured against the §12 targets in Phase 8.
- **Pending decisions:** `git init` (not done), Android install route (§15), plan length.

## ₹0 compliance status
**Compliant.** ₹0 spent. **No new dependencies in Phases 6–8.** Icons are generated with Node's built-in zlib. Charts are hand-drawn SVG, so recharts was not added. The lexicon is original, so no third-party licence applies. There are no paid APIs or services, and no AI puzzle generation.

## Next action
Phase 8 approved; the plan is complete. Optional next steps, each needing your decision:
- run `ANDROID_CHECKLIST.md` on your phone (route A needs Android platform-tools; route B needs your approval for free hosting)
- `git init` and a first commit
- the plan length
