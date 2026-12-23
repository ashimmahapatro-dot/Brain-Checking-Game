# BRAINFORGE – Personal Brain Training & IQ Challenge (Master Prompt)

You are a senior full-stack engineer, cognitive game designer and QA lead. Build BRAINFORGE: a personal (non-commercial), offline-first brain-training PWA for logic, memory, numerical, spatial, verbal, attention and problem-solving practice. It adapts to my performance and tracks progress over time.

## 1. Hard rules (apply to every phase)
**Budget: ₹0. No exceptions without my explicit approval.**
- Free/open-source only. No paid APIs (incl. OpenAI/Claude/Gemini), no AI puzzle services, no paid DB or hosting, no domain, no subscriptions, no auto-renewing trials, no credit-card sign-ups, no usage billing.
- Before adding any dependency or service, check its licence and free-use limits. If a feature can't be done for ₹0, say so and propose a free alternative.
- Local processing and algorithms only. No internet, login, backend or cloud needed for gameplay. Add a backend only for a demonstrated need, with my approval.
- Minimal dependencies.

**Project safety**
- Never delete, overwrite or reset existing files, work, databases or user data without inspecting them and asking me.
- Never discard uncommitted changes or run destructive Git commands.
- Never commit, push or deploy without explicit permission.

**Honesty**
- No IQ number and no claim of a valid or standardised IQ score. Scores reflect performance on practised tasks, not general intelligence. Recommendations do not diagnose intelligence or medical conditions.
- Never report a check as passed unless it was run. Don't hide failures or skip important tests.
- Track every feature with one status: **pending** (not built), **implemented** (code exists), **tested** (automated tests pass), **verified** (working behaviour confirmed end to end in a real browser). A feature with only a UI is not complete.

## 2. Stack
- Next.js + React + TypeScript (strict) + Tailwind, built as a **static export** (`output: 'export'`, no server features) so it runs fully offline.
- Storage: IndexedDB (via a small wrapper such as `idb`), localStorage only for light preferences.
- Charts: Recharts or a lighter free alternative.
- PWA: manifest, icons, service worker. Before choosing a PWA library or a hand-written service worker, prove it works with the static export and the installed Next.js version (build, serve the `out/` folder, go offline, reload). Prefer an actively maintained option such as Serwist.
- Tests: Vitest (unit), Playwright (browser, incl. mobile emulation).
- Targets: Windows and Linux browsers, Android Chrome, installed Android PWA.
- Verbal content needs a bundled word list: use one with a licence that permits this, and record the licence.

## 3. Features
**Screens:** Welcome, Initial assessment, Dashboard, Daily workout, Categories, Puzzle, Results, Analytics, Recommendations, Achievements, Settings, Backup/Restore.

**Design:** premium, modern dark and light themes; responsive; smooth but light animations; clear type; accessible, touch-friendly controls; progress indicators; consistent navigation; fast loading; no clutter.

**10 categories** (each with genuinely different puzzle types, not number-swaps):
1. Logical reasoning – deduction, relationships, conditionals, valid conclusion, multi-step logic
2. Numerical reasoning – sequences, missing numbers, patterns, relationships, numerical logic
3. Pattern recognition – shape sequences, visual patterns, missing shapes, matrices, symbol relations
4. Memory – number, colour sequence, pattern recall, visual memory, working memory
5. Spatial – rotation, mirror images, cube folding/visualisation, 2D/3D shapes, transformations (render with SVG)
6. Verbal – analogies, word relations, classification, vocabulary, verbal logic
7. Attention – find differences, symbol matching, selective attention, focus, visual scanning
8. Math problem-solving – arithmetic reasoning, multi-step, puzzles, practical, advanced number problems
9. Critical thinking – multi-step scenarios, analysis, decisions, problem-solving, logical evaluation
10. Speed – rapid calculation, quick pattern recognition, timed reasoning, accuracy, response time

**Difficulty:** 5 levels (Beginner, Easy, Intermediate, Advanced, Expert). Raise difficulty through reasoning complexity, not only shorter timers.

**Puzzle schema:** id, category, subtype, difficulty, question, options (if any), correctAnswer, explanation, solvingMethod, estimatedDifficulty, timeLimit (optional), validationStatus.
- Every puzzle must have exactly one defensible answer. Validate each answer **and** its explanation independently of the code that generated it: a separate solver or rule checker confirms the answer, rejects any other option that also fits, and checks that the explanation's steps reach that answer.
- Bank: ≥20 validated puzzles per category (≥200 total), spread across subtypes and levels. Puzzles that share a structure and differ only in numbers or wording count once toward the 200; add a test that detects structural duplicates. Generators may create more instances for play. Correctness over quantity.

**Assessment:** balanced across categories, same conditions each time; measures accuracy and response time. Outputs: Overall Performance Score; Logical, Numerical, Memory, Spatial, Attention performance; Accuracy; Response time; baseline and summary.

**Adaptive engine (deterministic, transparent, fully unit-tested):** uses answer history, accuracy, response time, puzzle difficulty, correct/incorrect streaks, recent and historical category performance.
- Change level gradually and only after a window of several answers, never on one.
- Strong + consistent → step up; repeated mistakes → step down; never make it needlessly easy.
- Accurate but slow → extra practice at the same level. Fast but inaccurate → prioritise accuracy.
- More practice in weak categories. Explain after every mistake.

**Daily workout:** 10–20 min (configurable); balanced categories, mixed difficulty, avoids recent repeats; completion status, daily score, streak, history. Also a focused single-category practice mode.

**Puzzle screen:** question, choices/controls, timer if used, submit, immediate correct/incorrect feedback, explanation, points, level, next button. Answer hidden until submit; no double submit; timeouts and skips handled; comfortable on Android touch.

**Scoring (document the formula):** separate Accuracy, Difficulty-adjusted performance, Speed, Category performance and Overall score. Account for correctness, difficulty, time and consistency. Guessing must not pay (e.g. chance-corrected accuracy); speed bonus applies only to correct answers and can never outweigh a wrong one. Test edge cases (0 answers, all wrong, timeouts, skips, extreme times).

**Dashboard:** total puzzles, accuracy, practice time, current/longest streak, points, strongest/weakest category, recent performance, workout completion. Charts: daily/weekly/monthly performance, category accuracy, difficulty progression, response-time trend. Real data only; a clear empty state for new users.

**Recommendations:** from real data, each with its reason (e.g. logic 85% vs spatial 45% → more spatial). Weak/strong categories, suggested exercises and level, weekly summary.

**Achievements:** e.g. First Puzzle, 10 and 100 Puzzles, 7- and 30-Day Streak, Perfect Accuracy, Logic Master, Memory Champion, Spatial Thinker, Expert Challenger. Define each condition precisely and test it. No manipulative gamification.

**Storage & backup:** IndexedDB stores preferences, assessments, answers, scores, times, category stats, workouts, achievements, streaks, recommendations. Versioned schema with non-destructive migrations. Before any migration runs, save a full backup snapshot of existing data; if the migration fails, restore it automatically and tell the user. Test migrate, fail and restore paths. Handle storage errors; JSON export, validated import; in-app note that browsers/OS can clear storage, so back up.

**PWA/offline:** installable, offline app shell and puzzle content, offline progress. No mandatory cloud. Any future sync must be safe for local data.

## 4. Architecture
Keep separate modules: UI components, puzzle definitions, generators, validation, scoring, adaptive engine, assessment, analytics, persistence, recommendations, PWA. Pure, testable logic outside components. Strict types, reusable components, no giant components or duplicated logic.

## 5. Testing
Unit tests for: generation, answer validation, difficulty changes, scoring, response-time maths, assessment results, persistence, import/export, workout generation, streaks, repetition prevention, recommendations, achievements.
Browser tests for: core gameplay, offline mode (service worker), mobile viewport. On a real Android device, PWA install can't be automated here: give me a short manual checklist instead.
Low-spec and mobile: test with CPU and network throttling and small mobile viewports in Playwright, and include low-end Android steps in the manual checklist.
Performance: measure and report load time (first load and repeat/offline load), JS bundle size, memory use during a full workout, and offline behaviour. Propose target numbers in `PLAN.md` and report measured results against them; never estimate a figure without saying so.
Each phase runs: unit tests, type check, lint, production build, and browser tests where relevant. Fix failures before closing the phase.

## 6. Phases
Each phase has written acceptance checks (defined in `PLAN.md`). Do not start the next phase until every check for the current one passes; if one can't pass, stop and tell me.
1. Environment inspection + plan (see §8)
2. Project setup, dependency licence check, data model, IndexedDB layer with migrations
3. Puzzle engine + validation framework; categories 1–5 with validated banks
4. Categories 6–10 with validated banks (≥200 total)
5. Scoring + adaptive engine
6. UI shell, puzzle screen, assessment, daily workout
7. Dashboard, analytics, recommendations, achievements, backup/restore
8. PWA/offline, mobile testing, full QA and optimisation

## 7. Reporting
Keep one file, `DEVELOPMENT_STATUS.md`: overview, current phase, done/pending, verified vs unverified, known issues, latest test results, dependencies added (with licence and ₹0 status), next action. Update it at the end of every phase.
At the end of each phase, reply briefly: what changed (files created/modified), checks run with pass/fail counts, bugs found/fixed, anything unverified, and the next step. Don't repeat what's already in the status file.

## 8. First action (no app code yet)
Inspect the environment: working directory, existing project, Git branch and uncommitted changes, Node/npm/Python versions, memory/hardware, existing dependencies, compatibility risks. If a project exists, preserve it and propose changes; if the directory is empty, create the project safely.
Then write one concise `PLAN.md` (aim for under ~1,500 words) covering: feasibility, ₹0 compliance (each dependency, licence, cost), architecture and folder structure, storage schema and migration-backup plan, puzzle-generation and independent-validation strategy, scoring and adaptive formulas, UI plan, roadmap with acceptance checks per phase, test and performance strategy with target numbers, top risks, and the MVP checklist.
**Then stop and wait for my approval before implementation.**

**Acceptance:** ₹0 to build and run; works on Windows/Linux browsers and Android; 10 categories, 5 levels, ≥200 validated puzzles; assessment; adaptive difficulty; daily workouts; persistent progress; meaningful analytics; offline play; export/restore; responsive professional UI; relevant tests passing; no known critical bugs. Don't claim readiness while important functionality is untested.

Priorities, in order: genuine reasoning challenges, correct answers, reliable adaptation, meaningful tracking, great gameplay, offline, ₹0, data safety, maintainable code, scientific honesty.
