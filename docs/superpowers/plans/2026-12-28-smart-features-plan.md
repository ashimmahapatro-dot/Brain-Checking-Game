# Smart features: proposed plan (for your review, nothing built yet)

**Status:** proposal. Nothing will be built until you approve. After approval I will write the detailed TDD task plan (writing-plans format) and run it in a git worktree.
**Evidence:** `reports/Smart features for BRAINFORGE.md` (sources and limits), with notes in `research_notes/Smart features for BRAINFORGE/`.
**Rules kept:** ₹0, local algorithms only, no AI services, no backend, no new dependency without a licence check and your OK, no IQ number, no "smarter / brain age / protects your brain" wording, no diagnosis. No original feature is removed.

## What "intelligent" means here
Small, explainable algorithms that run on the phone and show their reasons. No black box and no AI. Every number on screen comes with how much data it rests on (n) and a range.

## Phase S1: Smarter review (highest value per effort)
1. **Spaced "Review mistakes".** A missed puzzle comes back after 1, then 3, then 7 days. It retires after two correct reviews in a row, and a wrong answer resets it to 1 day. The card shows "N due today" instead of a raw total.
   - Evidence: retrieval practice and spacing are the two "high utility" techniques (Dunlosky 2013).
   - Code: extend `src/domain/mistakes` (pure due-date rules) and the existing Review card. No new dependency.
2. **Mixed review sessions.** Due puzzles from different subtypes are interleaved, not blocked (g ≈ 0.42, Brunmair & Richter 2019).
3. **"Why this puzzle" labels** on workout and review items ("due for review", "your weakest subtype", "new"). They reuse the reasons `src/domain/recommendations` already writes.

**Checkpoint S1:** you play a review on day 1 and check the due dates. Unit tests simulate later days with a fake clock.

## Phase S2: Honest insights
4. **Trend insights** on Dashboard and Analytics, from a fixed short list only:
   - "improving at X"
   - "slower but more accurate in X"
   - "steady"
   - "not enough data yet"

   Rules for every insight:
   - Wilson intervals on accuracy, and the median time of correct answers.
   - At least 20 answers per window, compared within one level.
   - "Improving" only when the intervals don't overlap.
   - Shows n and the range.
5. **Forgiving streak.**
   - One rest day per week doesn't break the streak.
   - Optional weekly goal (for example 4 days).
   - "Welcome back" instead of a reset message.
   - The longest streak is kept, as today.
   - `src/domain/streaks` gains a grace rule. Old data is read unchanged.
6. **Mastery badges** for "reached level N in X", not points or leaderboards. Hanus & Fox 2015 found points and leaderboards lowered motivation.

**Checkpoint S2:** you see the insights against your own real data (or seeded data).

## Phase S3: Better difficulty inside a level
7. **A hidden skill rating per category.**
   - Elo-style, with K = 1/(1 + 0.05·n). A correct answer earns time-weighted credit: max(0, 1 − t/limit).
   - The 5 levels stay the visible rule, so nothing you know changes. The rating picks which puzzles to show within a level, aiming at about 75% predicted success.
   - It moves faster after a long break.
   - About 1 in 10 puzzles is off-target, to stop the rating drifting outward (Bolsinova 2025).
   - The Analytics screen shows it as "level band ± range" only, never as a score to compare with other people.
8. **Simulated-user tests.** Fake players of known skill check that the rating converges and that the success rate settles near the target. This is how the constants get tuned.

**Checkpoint S3:** the simulation results and the per-category ranges on the Analytics screen.

## Phase S4 (optional, ask first)
9. **Hint ladder.** After a mistake, show the first explanation step, then the next. Hints fade as the rating rises. It uses the explanation steps puzzles already store.
10. **"How sure?" toggle** (off by default). After answering, rate your confidence and see your calibration. The evidence for learning gains is mixed, so it is offered as self-awareness only.
11. **FSRS per subtype**, replacing the 1-3-7 rule.
    - `ts-fsrs` (MIT) or about 80 hand-written lines.
    - Only if S1 data shows the simple rule isn't enough. It is unvalidated for generated puzzles.
    - The bundle size must be measured before adding it.

## Not planned (and why)
- AI or LLM explanations: cost money and need the cloud.
- BKT, IRT or Glicko calibration: need many users.
- Per-user FSRS tuning: loses to the defaults on small data.
- Leaderboards, points, and "you'll lose your streak" reminders.
- Any combined "brain score".
- Time-of-day advice: too weak and confounded for one person.

## Design system: how the new screens fit
An audit of `src/app/globals.css` and the components:

**Tokens**
- 15 colour tokens with a light theme, plus ink colours.
- Zero hard-coded hex values in components, apart from one in `layout.tsx`, probably the theme colour.
- No arbitrary Tailwind sizes.

**Components**
- `.card`, `.hover-card`, `.badge`, `.btn-primary` / `.btn-secondary`, `.input`, `.option`, `.page`, `.page-title`, the nav, plus the `data-fx` motion pattern.

**Gaps to close as part of S1–S3** (small, no visual redesign):
1. Radius, spacing and font sizes are literal numbers repeated in many rules (radius 0.4–0.9 rem in 7 places). Add `--radius-sm/md/lg` and `--fs-xs/sm` tokens and switch existing rules to them, with no visual change, so new screens reuse them.
2. Add a `.badge` variant for insights (`data-tone='good' | 'warn' | 'neutral'`) using the `--good`, `--danger` and `--muted` tokens. Every insight also carries text, never colour alone.
3. A shared "range bar" component (value plus interval) in SVG, like the existing charts, for the Wilson ranges and the rating bands. It needs aria text such as "72 % (range 61–81 %, 40 answers)".
4. A "Due today" card pattern built from the existing `.card` and `.btn-primary`.

New motion uses the existing `data-motion` switch, so Animations off and reduced motion still apply.

## How the work will be run (worktree)
- Currently on `main` at `ed72454` in a normal checkout. There is no worktree folder yet.
- After approval I'll use the app's own worktree tool (EnterWorktree), based on `ed72454`, on a branch `smart-features`. `npm install`, then a baseline run of tsc, eslint, vitest and e2e before any change.
- If the tool isn't available: a `.worktrees/` folder, first added to `.gitignore` in its own commit (it is not ignored today).
- Tests are written first in every task. You check each phase at its checkpoint. Then the final code review, then a merge to `main` with no merge request, a push and the live-site test, each only on your go-ahead.

## Honest limits
- No study validates these models for one person with generated puzzles.
- The thresholds (20 answers, 75 % target, how the levels map onto the rating) are starting guesses, tuned with simulated users, not proven.
- Brain-training gains transfer little beyond the practised puzzle types. All wording will say "better at this puzzle type".
- The effort estimates are mine.

## Effort (my estimate)
| Phase | Size | New dependencies |
|---|---|---|
| S1 | ~1 day | none |
| S2 | ~1 day | none |
| S3 | ~1.5 days | none |
| S4 | ~1–2 days | ts-fsrs only if you approve |
