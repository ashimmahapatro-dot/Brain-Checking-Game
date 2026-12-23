# BRAINFORGE – Plan (Phase 1)

Status: **awaiting approval**. No app code written yet.

**Revision 2 (2026-12-22), after review:**
- §4 migration safety redesigned
- §6 consistency and speed corrected, with worked examples
- §7 assessment added
- §8 adaptive edge cases defined
- §5, §10 and §12 gaps filled
- §15 requirements review added

This revision is ~5,500 words, well beyond the ~1,500 target. The corrections required the detail, but it can be condensed on request.

## 1. Environment (inspected 2026-12-22)
| Item | Found | Note |
|---|---|---|
| Folder | `D:\Iq Level Applciation` – only `BRAINFORGE_PROMPT_OPTIMIZED.md` | Nothing to preserve or migrate. Path has spaces (quote it in scripts). |
| Git | Not a repository | Propose `git init` (no commits without your OK). |
| Node / npm | v24.10.0 / 11.6.1 | Fine for Next 16. |
| Python | 3.13.15 | Not needed by the app. |
| Hardware | i3-1005G1, 4 threads, 7.8 GB RAM, 96 GB free | Builds will be slowish; keep deps small. |
| Playwright browsers | Chromium, Firefox, WebKit cached | No large download needed. |

**Compatibility risks** (status after Phase 2 in brackets)
1. Next 16 builds with Turbopack by default; `@serwist/next` hooks webpack. Phase 2 starts with a spike (build → serve `out/` → offline → reload). Fallback: a hand-written service worker plus a post-build script that writes the precache list from `out/` (zero dependencies).
   **[Resolved.]** `@serwist/build` + esbuild run as a post-build step on `out/`, independent of the bundler. The offline Playwright tests pass.
2. `typescript@latest` is 7.x (new native compiler); Next/ESLint tooling may expect 5.x. Pin TypeScript 5.9 unless the spike shows 7 works.
   **[Confirmed.]** `eslint-config-next` requires TypeScript < 6.1, so 5.9.3 is pinned.
3. Low-RAM machine: run Playwright with 1–2 workers. **[1 worker.]**
4. **[Found in Phase 2.]** The cached browsers only match Playwright ≤ 1.62.x (1.66 needs Chromium 1260, which isn't cached). Playwright is pinned to 1.62.1 to avoid a browser download.

## 2. Feasibility and ₹0 compliance
Everything runs in the browser; no backend, login, AI API or hosting. Feasible at ₹0.

**Final table (Phase 2):** exact pinned versions as installed. Licences come from each package's `package.json`.

| Dependency | Version | Use | Licence | Cost |
|---|---|---|---|---|
| next, react, react-dom | 16.5.3, 19.3.1, 19.3.1 | UI, static export | MIT | ₹0 |
| idb | 8.0.4 | IndexedDB wrapper | ISC | ₹0 |
| serwist, @serwist/build | 9.6.0 | Service worker runtime + precache injection | MIT | ₹0 |
| esbuild | 0.28.2 | Bundles the service worker | MIT | ₹0 (dev) |
| tailwindcss, @tailwindcss/postcss, postcss | 4.3.5, 4.3.5, 8.5.35 | Styling | MIT | ₹0 (dev) |
| typescript | 5.9.3 | Types | Apache-2.0 | ₹0 (dev) |
| eslint, eslint-config-next | 10.17.0, 16.5.3 | Lint | MIT | ₹0 (dev) |
| vitest, fake-indexeddb | 5.1.2, 6.2.9 | Unit tests | MIT / Apache-2.0 | ₹0 (dev) |
| @playwright/test | 1.62.1 | Browser tests | Apache-2.0 | ₹0 (dev) |
| serve | 14.2.8 | Serve `out/` locally | MIT | ₹0 (dev) |
| @types/node, @types/react, @types/react-dom | 24.19.5, 19.3.4, 19.3.0 | Type definitions | MIT | ₹0 (dev) |
| recharts | (Phase 7) | Charts, lazy-loaded | MIT | ₹0 |

**Transitive licence scan:** 474 installed packages. Most are MIT, ISC, Apache-2.0, BSD or BlueOak. Packages needing a note:
- sharp's libvips binary (LGPL-3.0): an optional Next image dependency. It's unused (`images.unoptimized`) and never shipped.
- lightningcss and axe-core (MPL-2.0): build and lint time only.
- caniuse-lite data (CC-BY-4.0): build time only.
- path-is-inside and rc: dual or triple permissive licences.

None are paid. A grep of `out/` found no code from any of them; the only trace is lightningcss's generated CSS variable names (`--lightningcss-light/dark`).

**Word list:** a hand-curated lexicon written for this project (~400 words with tagged relations: synonym, antonym, part-of, category, function, degree). Analogies need curated relations anyway, and an original list has no licence risk. Licence recorded as "original work, project-owned" in `content/lexicon/LICENSE.md`.

Hosting (optional, later): run locally with `npx serve out`, or free static hosting only with your approval.

## 3. Architecture
```
src/
  app/                 Next routes (one per screen), static export
  components/          UI primitives + puzzle renderers (SVG for spatial/pattern)
  domain/
    types.ts           Puzzle, Answer, Session, Stats types
    puzzles/<category>/ generators per subtype (seeded RNG)
    validation/        independent solvers + explanation checker + dedupe
    scoring/           pure scoring functions
    adaptive/          level engine + selection weights
    assessment/        fixed assessment blueprint + results
    workout/           daily workout builder, repetition guard, streaks
    analytics/         aggregations for dashboard/charts
    recommendations/   rules → recommendation + reason
    achievements/      condition definitions
  persistence/         idb schema, repositories, migrations, backup, import/export
  pwa/                 SW registration, precache manifest script
content/bank/*.json    frozen, validated puzzle bank (generated, committed)
content/lexicon/       word list + licence
tests/unit, tests/e2e
```
Rules: all logic in `domain/` is pure and React-free; components only render and dispatch.

## 4. Storage schema and migrations
**Main database** `brainforge`, version 1. Stores: `meta` (schemaVersion, appVersion), `prefs`, `answers` (indexes: category, timestamp, sessionId), `sessions` (assessment/workout/practice), `categoryStats`, `levels`, `workouts` (by local date), `achievements`, `streaks`, `recommendations`.

**Backup database** `brainforge-backups` (separate database, own version, never migrated by the main schema). Stores: `snapshots` (id, fromVersion, createdAt, checksum, data) and `migrationIntent` (single record). The backup is **not** stored inside the database being upgraded, so the upgrade transaction can never roll it back.

### 4.1 Migration sequence (corrected)
Facts relied on: IndexedDB runs every schema upgrade in one `versionchange` transaction. If that transaction aborts (exception, `abort()`, tab closed or browser crash before commit), all its changes are discarded and the database stays at the old version with the old data. That atomicity is what protects the original; the backup is a second, independent safety net.

1. **Detect.** Open `brainforge` *without* a version number to read the current version. If it equals the app's target version, stop here.
2. **Snapshot.** In one read-only transaction, read every store into memory; compute a SHA-256 checksum (Web Crypto, built in) over a canonical JSON form.
3. **Durable backup.** In `brainforge-backups`, in **one** read-write transaction (with `durability: 'strict'` where the browser supports it), write the snapshot **and** a `migrationIntent` record `{snapshotId, from, to, checksum, status: 'pending'}`. Wait for the `complete` event (commit), then re-read the snapshot and compare checksums. If any of this fails (e.g. `QuotaExceededError`), **do not migrate** (see 4.3).
4. **Close and upgrade.** Close the read connection, then open `brainforge` at the new version. The `upgrade` callback does all schema changes and data transforms using only requests on the upgrade transaction: no `await` on anything else (fetch, timers, Web Crypto), because the transaction auto-commits when it has no pending requests.
5. **Validate inside the transaction.** Before the callback returns, read back through the same transaction: record counts per store match the snapshot (allowing documented transforms), and every record matches the new version's schema. On any mismatch, call `transaction.abort()`. The database stays at the old version, unchanged.
6. **After commit.** Run the same checks once more on the committed database as a second line of defence. On success, set the intent to `status: 'done'` and keep that snapshot. Keep the 3 most recent snapshots; older ones are pruned only **after** a later migration has succeeded.
7. **Failure reporting.** On abort, the user sees: "Update of your saved data failed. Your data is unchanged and a backup was saved on <date>." Gameplay continues in **safe mode** (see 4.3).

### 4.2 Interrupted migrations
The `migrationIntent` record is checked at every app start:
- **No intent or `done`:** normal start.
- **`pending` and main DB still at `from`:** the upgrade never committed (crash, closed tab, abort), so the original is intact. Retry automatically **once** per app version (taking a fresh snapshot). A second failure goes to safe mode.
- **`pending` and main DB at `to`:** the upgrade committed but step 6 didn't finish. Run step 6 now.
- **Snapshot incomplete or checksum wrong:** the backup transaction itself never committed, so treat it as no backup and restart from step 2.
- **Another tab is open on the old version:** every connection listens for `versionchange` and closes itself with "BRAINFORGE was updated in another tab, reload". If an old tab still blocks (`blocked` event), show "Close other BRAINFORGE tabs" and wait. No migration runs while blocked.

### 4.3 Safe mode and restore
- **Safe mode:** the app opens no read-write transactions on `brainforge`. It shows the problem, offers **Download backup (JSON)** (works without storage quota) and **Retry**. Gameplay without saving can be offered, clearly labelled.
- **Post-commit check fails (step 6):** first save the *current* (migrated) state as another snapshot, so nothing is lost. Then restore automatically: delete `brainforge`, recreate it at the **old** version from the pre-migration snapshot, verify its checksum, and stay in safe mode (this prevents a migrate/restore loop). The user is told exactly what happened. A **Restore from backup** action in Settings (with confirmation) is always available.

### 4.4 Limitations (stated in the app and docs)
- Both databases share one origin. "Clear site data", browser storage eviction or uninstalling the PWA deletes **both**. Only a downloaded JSON export survives that. The app requests `navigator.storage.persist()` and reminds the user to export (with a "last export" date).
- `durability: 'strict'` is a hint; browsers that ignore it may lose the most recent writes on power loss.
- A large history means the whole snapshot is held in memory during migration. Expected size is a few MB (assumption, measured in Phase 8).
- A logic error that produces *valid-looking* wrong data can't be caught by count/schema checks. That's why snapshots are kept and restore is manual-accessible.

### 4.5 Testing recovery without risking user data
- **Unit (Vitest + fake-indexeddb):** each test creates its own `new IDBFactory()`, so no real browser storage is touched. Cases: clean migrate; exception at **every** step index of the transform (loop over steps) leaves v1 data byte-identical; `abort()` from validation; quota error during backup leads to no migration; pending-intent states from 4.2; post-commit failure → automatic restore → checksum equal to the original; blocked upgrade.
- **Browser (Playwright):** fresh, temporary browser contexts only (never the user's profile). Seed v1 data, load a test build with a deliberately failing migration (enabled by a test-only build flag that isn't present in production builds), and assert that the data is unchanged and safe mode is shown. Close the page in the middle of a slow upgrade to simulate interruption.
- **Known gap:** a true power cut during commit can't be reproduced here. fake-indexeddb may not match real abort timing exactly, so the Playwright tests are required too.

### 4.6 Export, import and storage errors
- **Export:** full JSON with schema version, app version and checksum.
- **Import:** validated (shape, version, checksum, value ranges). Older versions are migrated in memory. It shows a preview of counts, then **takes a snapshot of current data before replacing**.
- **Storage errors:** IndexedDB unavailable (private mode, disabled) → in-memory mode with a persistent warning and export button. `QuotaExceededError` → warning plus a suggestion to export and prune old snapshots. A failed write is retried once, then reported; it is never silently dropped.

## 5. Puzzle generation and independent validation
- Each subtype has a **generator** (seeded, produces data + options) and, in `validation/`, a **separate solver** written differently (brute force, rule evaluation, SVG-geometry transforms recomputed from matrices). The solver never imports generator code.
- Validation per puzzle: solver evaluates **every** option; exactly one may satisfy the question, and it must equal `correctAnswer`. Otherwise rejected.
- Explanations are stored as structured steps (`{expr, result}` or logical facts). The checker re-evaluates each step and confirms the final step equals the answer; the text shown is rendered from those steps.
- Bank: generated offline with fixed seeds, validated, frozen to JSON, and re-validated in tests. Generators can make extra instances at play time; those are validated at runtime and discarded if they fail.
- **Structural dedupe:** each puzzle gets a signature = subtype + rule chain/template with numbers, words and shapes abstracted. Test: ≥20 distinct signatures per category and ≥200 overall. This is the hardest content goal; I'll reach it with many rule variants (e.g. sequences: arithmetic, geometric, alternating, second-difference, interleaved, Fibonacci-like, mixed operations), not number swaps.
- Higher levels add steps, rules and distractors (near-miss options), not just shorter timers.
- **Puzzle schema:** `id, category, subtype, difficulty (1–5), question, options?, correctAnswer, explanation (structured steps), solvingMethod, estimatedDifficulty, timeLimit?, validationStatus`.
  - `validationStatus` is one of `'validated'` (bank, checked in tests), `'runtime-validated'` (generated in play) or `'rejected'` (never shown).
  - Interactive types (memory, attention, speed) store the stimulus spec plus a deterministic answer checker, and are validated the same way.

## 6. Scoring (per answer, then aggregated)
### 6.1 Per answer
- `k` = number of options; difficulty weight `w = 1.5^(level−1)`, giving 1, 1.5, 2.25, 3.375 and 5.0625 (`w₅`).
- **Credit `c`:** correct = 1; wrong = −1/(k−1) (0 for free-entry answers, where guessing can't succeed); skip or timeout = 0. With random guessing the expected credit is 0.
- **Time `t`:** measured from when the question is fully shown to submit, clamped to [0, timeLimit]. Answers under 300 ms are flagged as possible accidental taps but still scored.
- **Speed factor** `s = clamp(1 − t/T_ref, 0, 1)`. `T_ref` is per subtype and level. It starts as a design estimate (labelled as such) and is tuned from the median of my own correct answers once there are ≥20 of them.
- **Points:** correct = `100·w·(1 + 0.25·s)`; wrong = `−100·w/(k−1)`; skip/timeout = 0. Speed adds at most +25 % of a correct answer's base points. The gap between correct and wrong is always ≥100·w, so speed can never outweigh correctness.

### 6.2 Components (over a set of N presented items; skips and timeouts count in N)
- **Accuracy A** (chance-corrected) = `max(0, Σc / N)`. Raw accuracy (correct/N) is also shown, labelled.
- **Difficulty-adjusted performance D** = `clamp(Σ c·w / (N·w₅), 0, 1)`. Only perfect Expert play reaches 1.
- **Speed S** = `A × mean(s over correct answers)`. Speed is **0 when there are no correct answers** (and whenever A = 0, e.g. guessing). Because S ≤ A, speed can never exceed accuracy.
- **Consistency C** (corrected). It uses the chance-corrected accuracies `a₁…a_n` of the last ≤10 *qualifying* sessions (≥5 presented items each):
  `C = mean(a) × (1 − 2·σ(a))`, clamped to [0, 1], where σ is the population standard deviation. Since a ∈ [0, 1], σ ≤ 0.5.
  - Consistently 0 → mean 0, so **C = 0** (the old formula gave 1).
  - Consistently 1 → C = 1.
  - Alternating 0/1 → C = 0.5 × 0 = 0.
  - C is high only when performance is **both good and stable**.
- **Insufficient history:** fewer than 3 qualifying sessions → C is **undefined** (shown as "needs 3 sessions"). Its weight is redistributed proportionally: Overall = 1000 × (0.40·D + 0.30·A + 0.15·S) / 0.85.

### 6.3 Overall (0–1000)
`Overall = 1000 × (0.40·D + 0.30·A + 0.15·S + 0.15·C)`, or the reweighted form above when C is undefined. It's computed per session and as a rolling score over the last 30 days. It's labelled everywhere as "performance on practised tasks", never IQ.

| Case | A | D | S | C | Overall |
|---|---|---|---|---|---|
| No answers (N = 0) | — | — | — | — | "—" (stored as null, never 0) |
| All correct | 1 | mean(w)/w₅ | mean(s) | from history | > 0 |
| All incorrect | 0 (clamped) | 0 | 0 | 0 if history is all-incorrect | 0 |
| No correct (wrong + skips/timeouts) | 0 | 0 | 0 | from history | 0 + 0.15·C |
| Only one session | from session | from session | from session | undefined | reweighted |
| Insufficient history (< 3 sessions) | as computed | as computed | as computed | undefined | reweighted |
| Skips/timeouts | count in N with c = 0 | c = 0 | contribute 0 | session still qualifies if ≥5 presented | — |

Skipping has the same expected value as guessing (both 0), so neither strategy pays.

### 6.4 Worked examples
All use 20 items and k = 4 (wrong = −1/3), with w₅ = 5.0625.

| # | Situation | A | D | S | C | Overall |
|---|---|---|---|---|---|---|
| 1 | Level 3, all correct, mean s = 0.5. History accuracies 0.90, 0.95, 1, 0.90, 1 | 1.000 | 0.444 | 0.500 | 0.95 × (1 − 0.089) = 0.865 | **683** |
| 2 | Level 3, all wrong, history all 0 | 0 | 0 | 0 | 0 | **0** (old formula: 150) |
| 3 | Level 1, random guessing, very fast: 5 right, 15 wrong. Σc = 5 − 5 = 0 | 0 | 0 | 0 | ≈0 | **≈0** |
| 4a | Level 3, accurate but slow: 18 right, 2 wrong, s = 0.1, first session | 0.867 | 0.385 | 0.087 | undefined | **502** |
| 4b | Level 3, fast but sloppy: 12 right, 8 wrong, s = 1.0, first session | 0.467 | 0.207 | 0.467 | undefined | **345** |
| 5 | Level 2, 10 right (s = 0.5) and 10 skipped, first session | 0.500 | 0.148 | 0.250 | undefined | **290** |

Example 4a beats 4b, so accuracy wins over speed.

**Points check:** at level 3 a fast correct answer earns 281 and a slow correct one 225, while a wrong one costs −75. The best speed bonus (+56) is far smaller than the 300-point swing between right and wrong.

## 7. Assessment
- **Length:** 50 items: 10 categories × 5 levels, one item per (category, level). Estimated 20–25 min (an estimate, to be measured). It's split into two halves with an optional pause between them.
- **Difficulty:** exactly 10 items at each level, so the distribution is identical every time.
- **Order:** five blocks of increasing difficulty (block L = the 10 level-L items) with a fixed category order per form. There is no adaptation during the assessment, no hints, and fixed per-level time limits.
- **Repeatable but not memorisable:** three **parallel forms** (A, B, C). Each form holds the same (category, subtype, level) slots filled by different bank items. Forms rotate, and the form used is recorded.
- **Accuracy:** chance-corrected A per category (over its 5 items) and overall (over all 50), using §6. Raw accuracy is shown alongside.
- **Response time:** the median of `t/T_ref` over **answered** items (correct or wrong), per category and overall. Timeouts are recorded as hitting the limit and counted separately; skips are excluded from time. Medians resist outliers.
- **Category score (0–100)** = `100 × max(0, Σc·w) / Σw` over that category's 5 items (Σw = 13.19), so a perfect category is 100. The report shows Logical, Numerical, Memory, Spatial and Attention prominently, plus all 10.
- **Baseline level per category** = `clamp(round_half_down(Σc), 1, 5)` using that category's 5 credits. For example: 5 right → 5; 4 right and 1 wrong (3.67) → 4; 3 right and 2 wrong (2.33) → 2; ≤2 right → 1. This becomes that category's starting level and floor (§8).
- **Overall Performance Score:** the §6.3 formula with C undefined (one session), so it's on the same scale as later scores. For example, a perfect assessment with mean s = 0.5 scores 686.
- **Repeat comparison:** a per-category table showing score, baseline and time ratio versus the previous complete assessment, plus the form used. A change of less than 20 category points (one item) is labelled "within normal variation". Practice effects are noted. A gap of ≥7 days between assessments is recommended but not enforced.
- **Incomplete assessments:** progress is saved after every answer. It can be resumed within 24 h with the same form and order. The item showing at the interruption is re-presented with a fresh timer and flagged "resumed". If not finished, it's stored as **incomplete**: partial results are shown and labelled, but **no baselines are set** and it's excluded from comparisons.
- **No assessment:** if none is complete (skipped or abandoned), categories start at level 2 with no floor.

## 8. Adaptive engine (per category, deterministic)
**Shape:** a pure function `decide(history, state, config, now)` that returns `{decision: 'up'|'down'|'stay', ruleId, metrics, reason}`. There's no `Date.now()` or randomness inside; any randomness elsewhere uses a seeded RNG. Every rule and boundary value is unit-tested.

**Definitions**
- **Level window:** answers in this category at the current level **since the last level change**, capped at the most recent 8. Skips and timeouts count as presented items with c = 0.
- **Window accuracy:** chance-corrected A (§6.2) over the level window. Raw accuracy isn't used for decisions, so guessing can't trigger a step up. For k = 4 the thresholds below translate to raw accuracy as: 0.80 → 85 %, 0.60 → 70 %, 0.40 → 55 %. For free-entry items, chance-corrected and raw are the same.
- **Time ratio:** median `t/T_ref` over the *answered* items in the window.
- **Recent category accuracy** (used for selection, not levels): chance-corrected A over the last 20 answers in the category at any level. If there are fewer than 5, use the neutral prior 0.5.

**Minimum evidence:** no level change until the window has **≥6 presented items**. A step up also needs **≥4 of them actually answered**. Every change is one level, then the window resets, so 6 more items are needed before the next change. A single answer can never change the level.

**Rules, evaluated in this fixed order; the first match wins**
1. `insufficient` (fewer than 6 items) → stay. Reason example: "4 of 6 answers needed at this level."
2. `down-accuracy`: A ≤ 0.40 → down.
3. `down-streak`: the last 3 items are all wrong or timed out → down.
4. `fast-inaccurate`: time ratio < 0.5 and A < 0.60 → stay, relax timers, "slow down" tip.
5. `slow-accurate`: A ≥ 0.80 and time ratio > 1.5 → stay, extra practice at this level.
6. `up`: A ≥ 0.80, time ratio ≤ 1.2, ≤1 wrong in the last 4 → up (to at most 5).
7. `stay` → stay, reason quotes the metrics.

**Conflicts:** up and down can't both hold. A ≥ 0.80 excludes A ≤ 0.40, and 3 wrong in a row means at least 3 wrong in the last 4, which fails rule 6. The fixed order is still defined as a safeguard: down rules beat hold rules, which beat up. A test enumerates mixed windows to confirm this.

**Assessment floor:** floor = max(1, baseline − 1), taken from the latest **complete** assessment. With no assessment there's no floor and the start level is 2. A step down that would go below the floor doesn't happen ("At your floor, Easy, based on your assessment"). **Escape valve:** if the down condition holds for 2 consecutive full windows (≥12 items) at the floor, the floor drops by 1 with an explanation, so a lucky assessment can't trap me. "Never needlessly easy" is enforced by the floor and by requiring evidence for every step down.

**Selection weight** (used by workouts to choose categories):
`weight = 1 + 2·(1 − recentA) + 0.5·min(daysSincePractised, 3) − 0.5·(times already in this workout)`, clamped to ≥ 0.25, so a category never drops to zero.

**Repeat limits**
- No category takes more than 30 % of one workout.
- A specific puzzle isn't shown again within the last 50 puzzles **or** 7 days, whichever is longer.
- The same structure signature isn't shown twice in one session.
- If the pool at a level runs out, the least-recently-seen item is reused and flagged.

**Category with no history:** start level is the baseline (or 2), recentA = 0.5, and the "not practised" bonus is at its maximum (+1.5).

**Explanation:** every decision's `reason` is stored with the session and shown on the Results screen and on demand during practice. For example: "Moved up to Advanced: 7 of 8 correct (chance-corrected 0.83), median time 0.9× target." Every wrong answer also shows the puzzle's explanation steps.

## 9. UI plan
- **Screens:** Welcome, Assessment, Dashboard, Daily workout, Categories, Puzzle, Results, Analytics, Recommendations, Achievements, Settings, Backup/Restore.
- **Layout:** bottom tab bar on mobile, side rail on desktop.
- **Style:** dark and light themes via CSS variables; 44 px touch targets; CSS-only animations that respect `prefers-reduced-motion`.
- **Puzzle screen:** the answer stays hidden until submit and the choice locks after submit (single-submit guard). It has an optional timer, skip, feedback with explanation, points and level, then Next. Timeouts auto-submit as "timeout".
- **Scoring transparency:** a "How scoring works" page shows §6 in plain words.

## 10. Daily workout, streaks, dashboard, recommendations, achievements
### Daily workout
- **Length:** 10, 15 or 20 min (setting, default 15). Item count = `round(minutes·60 / mean expected time)`, bounded to 12–40.
- **Categories:** chosen by selection weight (§8), covering ≥5 categories and all 10 when there are ≥20 items.
- **Difficulty mix:** 60 % current level, 25 % one level below, 15 % one level above (clamped 1–5).
- **Repeats:** the §8 repeat limits apply.
- **Completion and history:** a workout is complete when all items are presented (skips count). It can be resumed the same local day. Daily score = §6.3 for that session. The history list shows date, score, items and completion.
- **Focused practice:** one category at its adaptive level. It counts toward stats and streak days but isn't a "workout".

### Streaks
- A local calendar day (device time zone, date stored as `YYYY-MM-DD` at completion) counts when the daily workout is completed.
- **Current streak:** consecutive counted days ending today or yesterday. **Longest streak:** the maximum ever.
- A clock moving backwards never double-counts a day.

### Dashboard and analytics
- **Totals:** puzzles, chance-corrected and raw accuracy, practice time, current and longest streak, points, strongest and weakest category (needs ≥10 answers each), the last 7 sessions, and today's workout completion.
- **Charts** (Analytics screen, lazy-loaded): daily, weekly and monthly overall score; accuracy by category; level over time per category; response-time-ratio trend.
- **No data:** an explicit empty state with "Start assessment" / "Start workout". Never placeholder numbers.

### Recommendations
These are rule-based over the last 30 days and need ≥10 answers in a category. Each one states its reason with numbers.
- **Weak:** the category's A is ≥15 points below my mean across categories. For example: "Spatial 45 % vs your average 72 % → 2 extra spatial items per workout, start at Easy."
- **Strong:** ≥15 points above my mean.
- **Exercises:** the lowest-accuracy subtypes within a category, with the current adaptive level as the suggested level.
- **Weekly summary:** this week vs last week for puzzles, accuracy, time and workouts, plus categories up or down. Only categories with ≥10 answers in both weeks are compared.
- **Not enough data:** "Not enough data yet: N more puzzles in X."
- Nothing is diagnostic, and nothing refers to IQ.

### Achievements
Each one has an exact condition and is unit-tested. None of them uses timers, loss-aversion messages or paid/expiring rewards.
- **First Puzzle:** ≥1 answered item.
- **10 Puzzles / 100 Puzzles:** ≥10 / ≥100 answered items (skips and timeouts excluded).
- **7-Day / 30-Day Streak:** current streak reaches 7 / 30.
- **Perfect Accuracy:** a completed session with ≥10 items, all correct, with no skips or timeouts.
- **Logic Master / Memory Champion / Spatial Thinker:** in Logical / Memory / Spatial, the last 20 answers at level ≥4 have chance-corrected A ≥ 0.80.
- **Expert Challenger:** 10 correct answers at Expert level (any category).

## 11. Roadmap and acceptance checks
Every phase must also pass: unit tests, `tsc --noEmit`, lint, production build, and browser tests where relevant.
1. **Plan:** this file is approved.
2. **Setup + storage:**
   - the service-worker spike passes offline reload from `out/`
   - the licence table is final
   - DB CRUD tests pass
   - **all §4.5 migration, interruption, quota and restore tests pass**
   - export/import tests (including corrupt-file rejection) pass
3. **Engine + categories 1–5:**
   - the validator rejects deliberately broken puzzles (wrong key, two valid options, explanation not reaching the answer)
   - each of categories 1–5 has ≥20 distinct-signature validated puzzles
   - **[Done in Phase 3. Deviations from this plan:]**
     - The **validator's solver** computes a puzzle's structural signature from the puzzle data, not the generator, so a generator can't label two equal structures as different.
     - Memory signatures are `kind:query` (for example `sequence:backward`). List length and timing are difficulty settings, not new structures.
     - Pattern cycle rules count once whatever their period (`cycle2` and `cycle3` both become `cycle`).
     - The bank is built by `npm run bank` (`scripts/build-bank.mjs`), which bundles `src/domain/bank/build.ts` with the esbuild already installed. It writes `content/bank/<category>.json`. Seeds are fixed, so rebuilds are deterministic.
     - The validator must not import generator code (only `src/domain/puzzles/formats/`). An ESLint `no-restricted-imports` rule and a unit test enforce this.
4. **Categories 6–10:** the same for 6–10; ≥200 distinct overall; the dedupe test passes; the word-list licence is recorded.
   - **[Done in Phase 4. Deviations from this plan:]**
     - **Word list:** no third-party list is bundled. The lexicon (`content/lexicon/lexicon.json`) is original, project-owned work (licence in `content/lexicon/LICENSE.md`). It is curated so each relation has one answer. Generators and the validator both read it via `src/domain/lexicon/`, which is data only; each side does its own lookups.
     - **Math generators** evaluate their explanation steps with the validator's safe expression parser (`validation/expr.ts`) instead of `Function()`. The math *solver* does not use those expressions: it recomputes each answer forward or by search.
     - **Math and speed subtypes** are families of kinds (for example `math-percent`, `speed-calculation`, `speed-pattern`, `speed-reasoning`). Signatures are `word-problem:<kind>` and `round:<kind>`.
     - **Interactive stimuli** (attention grids, Stroop items, speed lists, verbal codes) are stored in `data` for the Phase 6 UI to render. Their question text is a plain-text fallback.
     - **Dedupe test:**
       - re-rolling a template with new seeds must give fewer signatures than distinct questions;
       - a re-numbered copy of a bank puzzle must not raise the distinct count;
       - each signature must belong to one category.
5. **Scoring + adaptive:** unit tests cover:
   - every row of the §6.3 table and every §6.4 example (exact values)
   - a 10,000-answer guessing simulation with mean A ≈ 0 (|A| < 0.03)
   - extreme times
   - every §8 rule, boundary, conflict, floor and escape valve
   - **[Done in Phase 5. Deviations and clarifications:]**
     - **Return value:** `decide` also returns `actions` (`relax-timers`, `tip-slow-down`, `extra-practice`) and `next`, the level state to store. It stays pure: no clock and no mutation.
     - **Bound rule ids:** when a matched rule hits a bound, it is reported as `at-floor`, `floor-escape`, `at-min` or `at-max`.
     - **Escape valve:**
       - A step down blocked at the floor counts one strike and starts a fresh window, so the next strike is judged on 6 new answers (≥12 items in all).
       - A second consecutive strike drops the floor by 1 and steps the level down to it.
       - A full window without a down condition resets the strikes; an insufficient window keeps them.
     - **"≤1 wrong in the last 4"** counts wrong answers and timeouts. With a window of at most 8, A ≥ 0.80 already implies it, and also implies ≥4 answered. Both are still enforced.
     - **Float tolerance:** threshold comparisons allow 1e-9, so an exact 0.80 or 0.40 computed as 0.7999… still counts. Credit sums are snapped to 1e-9, so random guessing that nets exactly 0 gives A = 0, not 1.7e-17.
     - **Assessment helpers:** the §7 assessment scoring helpers (`categoryScore`, `baselineLevel`) and the §8 selection and repeat-limit helpers are in this phase too, as pure functions. The workout and assessment flows that use them come in Phase 6.
     - **Guessing test:** the simulation checks the mean credit Σc/N, because the per-session A is clamped at 0.
6. **UI core** – Playwright: full assessment (incl. resume after reload) and daily workout; double-submit, skip and timeout handled; mobile viewport.
   - **[Done in Phase 6. Deviations and clarifications:]**
     - **Assessment forms:** built at bank time into `content/bank/assessment.json` (`npm run bank -- assessment`). For each (category, level) slot one template is chosen (spreading subtypes across levels), and forms A, B and C hold three different validated puzzles from that template. Form items are separate from the daily bank. Category order: A uses the standard order, B and C are rotations of it (by 3 and 7).
     - **No per-item feedback during the assessment** (no hints): the answer locks, is saved, and the next item appears. Feedback with the explanation, points and level is shown in workouts and practice.
     - **Half-way pause:** shown after item 25 in the same session; it is not stored, so a reload at that point simply shows item 26.
     - **T_ref design estimate:** half of the item's time limit, until ≥20 own correct answers of that subtype and level exist (§6).
     - **Timer:** always on in the assessment. In workouts and practice it is a "Use time limits" toggle. For memory items the timer starts after the study phase, which can be ended early with "I'm ready".
     - **Free-entry answers** are compared without case, commas or extra spaces.
     - **Workout plan is fixed at the start** (so it resumes exactly). Level changes made during a workout are stored at once and used by the next plan, not by the remaining items.
     - **Workout size:** the "mean expected time" is the mean design T_ref over the banked items.
     - **Repeat limits vs level mix:** when no eligible puzzle is left at the wanted level, an eligible one from the nearest level is preferred over reusing one, so the 60/25/15 mix can shift slightly once pools run low.
     - **One daily workout per local day:** the workout record is keyed by date. After it is complete the screen offers focused practice instead of a second workout. Older unfinished workouts become incomplete.
     - **No stored level yet:** the category starts at level 2 with no floor, and its window counts the category's earlier answers.
     - **Idempotent saves:** answer ids are `<session>#<position>`; a repeated save of the same item keeps the first answer and does not count it twice. On resume the position is never behind the saved answers.
     - **Bank loading:** `scripts/copy-bank.mjs` copies `content/bank/*.json` to `public/bank/` (generated, git-ignored) before `dev` and `build`. Banks are fetched per category and precached by the service worker (now 54 files, about 2.0 MiB). Initial JS size is measured in Phase 8.
     - **Navigation:** Home, Workout, Practice, Assessment and Settings tabs. The dashboard and other Phase 7 screens are not added yet.
7. **Insights:**
   - dashboard empty state and real data
   - recommendation reasons match the data
   - each achievement condition is tested
   - streak day boundaries are tested
   - backup/restore works through the UI
   - **[Done in Phase 7. Deviations and clarifications:]**
     - **No chart dependency:** charts are plain SVG (`AnalyticsScreen`), so recharts (licence table, §2) was **not added**. ₹0 either way; one fewer dependency. The Analytics route loads its own code, so charts are not in other screens' JS.
     - **Screens:** Dashboard is `/dashboard/` ("Progress" tab). Recommendations and Achievements are sections of the Dashboard rather than separate routes; Analytics is `/analytics/`; "How scoring works" is `/scoring/`; Backup/Restore is in Settings.
     - **Streak days:** a local date counts when a daily workout **or a focused practice session** is completed on it (§10 says practice "counts toward streak days"). The date is that of completion (`endedAt`), not start. The assessment does not count. Days are a set, so two sessions on one day, or a clock moved back, never count twice. If the newest counted day is after "today" (clock moved back), the run ending on it is kept rather than dropped.
     - **Derived records:** streak, achievements and recommendations are recomputed from answers and sessions after every completed session and on opening the Dashboard, then stored. An unlocked achievement keeps its first unlock time and is never removed (for example when a streak later breaks). Stale recommendations are deleted.
     - **"Answers" in thresholds:** ≥10 answers per category (recommendations, strongest/weakest) counts presented items, skips and timeouts included, matching chance-corrected A (§6.2). Strongest/weakest need two such categories. First / 10 / 100 Puzzles count correct + wrong only, as §10 says.
     - **Mastery achievements:** "last 20 answers at level ≥4" are the category's 20 most recent records at level 4–5 (any session kind); fewer than 20 → not met.
     - **Perfect Accuracy:** any completed session kind (assessment, workout or practice) whose saved answers equal its item count (≥10), all correct.
     - **Weak recommendation text:** the §10 example promises "2 extra items per workout". The workout planner does not add a fixed number; it already weights weaker categories through selection weight (§8). The text says so instead of promising something the app does not do.
     - **Weak/strong** need ≥2 eligible categories (a mean of one category is itself). The 15-point gap is inclusive (1e-9 tolerance).
     - **Exercises:** the lowest-accuracy subtype (≥3 answers) of each weak category, or of the lowest-accuracy eligible category when none is weak, at the current adaptive level.
     - **Weekly summary:** rolling last 7 days vs the 7 before (not calendar weeks). Category changes are whole percentage points of chance-corrected A.
     - **"Not enough data"** lists every category with <10 answers in the last 30 days, once there is any answer at all.
     - **Charts:** overall score per day / week (Monday start) / month uses §6.3 **without** the consistency part (labelled on screen). Level over time comes from the level stored with each adaptive decision; decisions saved before Phase 7 have no level and are skipped. Response-time ratio = time ÷ T_ref, median of correct answers per day.
     - **Points total** re-scores each answer with the T_ref that applied when it was saved (design estimate until 20 earlier correct answers of that subtype and level, then their median).
     - **Recent sessions** show items, status and chance-corrected accuracy; a score only for workouts (the stored daily score), to avoid a second, slightly different score formula.
     - **Backup UI:** Download backup (validated export format, §4.6; also stores `prefs.lastExportAt`), Import (validated before anything changes; preview with counts; explicit "Replace my data" confirmation; a pre-import snapshot is saved first), and Restore from the automatic backups list (same confirmation; a pre-restore snapshot is saved first). Not available in the in-memory fallback.
8. **PWA + QA:**
   - Playwright offline reload and offline workout
   - throttled runs
   - §12 performance report
   - Android and low-end manual checklist
   - **[Done in Phase 8. Deviations and clarifications:]**
     - **Installability added:** there was no web manifest or icon before this phase. `src/app/manifest.ts` (static `/manifest.webmanifest`), and PNG icons (192, 512, maskable 512, apple-touch 180) generated by `scripts/make-icons.mjs` with Node's zlib only (no image dependency). Chrome's own check (`Page.getInstallabilityErrors`) returns no errors.
     - **Storage persistence (§4.4):** Home asks `navigator.storage.persist()` and says whether the browser agreed. The Dashboard shows a backup reminder when no backup was ever downloaded or the last one is >7 days old.
     - **Service worker** now registers after the page `load` event, so precaching never competes with the first page's scripts.
     - **Assessment intro** no longer waits for the forms file (it blocked the first paint); Start / Resume enable when it has loaded.
     - **Measurements** (`tests/e2e/perf.spec.ts`, Chromium + CDP; report in `PERFORMANCE_REPORT.md`, raw data in `reports/performance.json`):
       - first load is judged on the median of 3 fresh runs per route
       - "initial JS" excludes `noModule` legacy polyfills, which modern browsers never download
       - first loads use a Pixel-7-sized viewport
     - **Throttled runs** = the first-load runs (Slow 4G + 4× CPU) and the offline repeat runs (4× CPU).
     - **Firefox and WebKit smoke runs** (load, save an answer, see it on the dashboard) were added as their own projects, using the already-cached browsers (no download). Full suites stay Chromium-only.
     - **Android / low-end:** a manual checklist (`ANDROID_CHECKLIST.md`) with route A (USB + `adb reverse`, no account) and route B (free hosting, only with approval). Nothing on a real device has been verified by me.

## 12. Test and performance strategy
- **Unit:** Vitest for all `domain/` and `persistence/` code (fake-indexeddb).
- **Browser:** Playwright on Chromium (desktop plus Pixel 7 emulation), with Firefox and WebKit smoke runs.
- **How measurements are taken:**
  - load times with Playwright + Chrome DevTools Protocol (CDP) network/CPU throttling and the LCP performance entry
  - JS size by gzipping `out/_next/static` with Node's zlib
  - memory with CDP `Performance.getMetrics` (JSHeapUsedSize) at the start and end of a scripted full workout
  - these are Chromium-only
- **Proposed targets** (measured, not estimated):
  - First load on Slow 4G with 4× CPU throttle: LCP ≤ 3.0 s
  - Repeat/offline load: ≤ 1.0 s
  - Initial JS (gzip): ≤ 200 KB, with charts loaded only on Analytics
  - JS heap during a full workout: ≤ 80 MB, with < 20 % growth from start to end
  - Offline: every screen and a full workout work with the network off

## 13. Top risks
1. 200 *structurally distinct* validated puzzles: the largest effort; may need extra phase time.
2. Serwist + Next 16 static export: mitigated by the spike and the zero-dependency fallback.
3. Spatial (cube nets, 3D rotation) validation correctness: handled with matrix-based solvers and visual Playwright checks.
4. IndexedDB eviction on mobile: both databases can be wiped together (§4.4), so export reminders and `navigator.storage.persist()` are used.
5. Slow builds on this machine: keep dependencies minimal.
6. Installing on Android needs a secure origin (see §15).
7. Bank size vs repeat limits: ~4 bank items per (category, level) means repeats come quickly without runtime generators.

## 14. MVP checklist
- [ ] 10 categories, 5 levels, ≥200 distinct validated puzzles
- [ ] Assessment with baseline
- [ ] Adaptive difficulty with visible reasons
- [ ] Daily workout + focused practice, streaks
- [ ] Scoring as above, documented in-app
- [ ] Dashboard, analytics charts, recommendations, achievements
- [ ] IndexedDB persistence, safe migrations, export/import
- [ ] Installable PWA, full offline play
- [ ] Unit + browser tests passing; performance report

## 15. Requirements review (revised plan vs master prompt)
Each requirement in the master prompt was checked against this plan. Nothing was removed or weakened, and the ₹0 and project-safety rules are unchanged.

**Missing in revision 1, now covered:**
- precise migration safety (§4)
- consistency and speed edge cases (§6)
- assessment specification (§7)
- adaptive edge cases (§8)
- puzzle schema fields (§5)
- daily-workout composition, completion and history (§10)
- streak definition (§10)
- exact achievement conditions (§10)
- recommendation rules and weekly summary (§10)
- dashboard metric list and empty state (§10)
- storage-error handling (§4.6)
- how performance is measured (§12)

**Still open (needs your decision or later evidence):**
- **Android install route.** Installing a PWA needs HTTPS or `localhost`. Two ₹0 options:
  - (a) USB + Chrome port forwarding (`adb reverse`) so the phone loads `localhost`: no account needed, but it needs Android platform-tools (free, Apache-2.0; not checked as installed).
  - (b) Free static hosting (e.g. GitHub Pages): needs an account and publishing, so **only with your approval**.
  - Gameplay itself never needs the internet after install.
- **Linux browsers:** only Windows is available here. Linux can't be tested on this machine (WSL isn't checked). Plan: Playwright suites are platform-neutral; Linux stays **unverified** unless you run them on Linux or approve a check via WSL.
- **Real Android device:** manual checklist only; I can't verify it myself.

**Conflicting or tense requirements and how they're resolved:**
- *"Same conditions each time"* vs avoiding memorisation in the assessment → parallel forms (§7).
- *"Avoid recent repeats"* vs a 200-item bank → runtime generators with runtime validation; reuse is flagged if a pool runs out.
- *"Restore automatically if migration fails"* vs *"never delete data without asking"*:
  - an aborted upgrade needs no restore, because the original is untouched
  - for a post-commit failure, the migrated state is backed up before the automatic restore, so nothing is deleted unrecoverably (§4.3)
- *Speed category* vs *"difficulty not only by shorter timers"* → Speed levels add operations and items per screen too.
- *Plan length:* the ~1,500-word target vs the detail you asked for in this review (exceeded, noted at the top).

**Technical risks:** see §13. In addition:
- fake-indexeddb may not reproduce real abort timing exactly
- Recharts may push initial JS over budget if not lazy-loaded
- `durability` is only a hint in some browsers

**Unverified assumptions:**
1. Serwist works with Next 16 static export (spike in Phase 2).
2. TypeScript 5.9 works with Next 16 tooling.
3. Package versions and licences were read from `npm view` on 2026-12-22 and may change by install time; exact versions will be pinned.
4. The assessment takes 20–25 min, and the snapshot is a few MB (both estimates).
5. Initial `T_ref` values are design estimates until tuned from my data.
6. A real Android device and adb are available.
7. The Playwright browsers already cached match the version that will be installed.

**Paid dependencies or services proposed:** none. Every listed package is MIT, ISC or Apache-2.0 at ₹0. Optional free hosting is listed only as a choice for you; it isn't part of the plan by default.
