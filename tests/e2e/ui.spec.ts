import { expect, test } from '@playwright/test';
import { answer, failOnPageErrors, KEYS, readStore, type Mode } from './helpers';

// Phase 6 UI core: full assessment (with resume after reload), daily workout,
// double-submit, skip and timeout, on desktop Chrome and Pixel 7 (see playwright.config).
// Every test runs in a fresh temporary browser context.

failOnPageErrors();

test('full assessment: resume after reload, half-way pause, results and baselines', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/assessment/');
  await page.getByRole('button', { name: /Start assessment \(form A\)/ }).click();

  for (let i = 0; i < 10; i++) {
    await expect(page.getByTestId('progress')).toContainText(`${i + 1} of 50`);
    await answer(page, 'correct', { double: i === 0 });
  }
  // Interrupt on item 11 and reload: the same item comes back, flagged "resumed".
  await expect(page.getByTestId('progress')).toContainText('11 of 50');
  const interrupted = await page.getByTestId('puzzle').getAttribute('data-puzzle-id');
  await page.reload();
  await page.getByRole('button', { name: /Resume assessment \(10 of 50 done\)/ }).click();
  await expect(page.getByTestId('puzzle')).toHaveAttribute('data-puzzle-id', interrupted!);
  await expect(page.getByTestId('resumed')).toBeVisible();

  for (let i = 10; i < 50; i++) {
    if (i === 25) {
      await expect(page.getByTestId('half-pause')).toBeVisible();
      await page.getByRole('button', { name: 'Continue' }).click();
    }
    await answer(page, 'correct');
  }

  const results = page.getByTestId('assessment-results');
  await expect(results).toHaveAttribute('data-complete', '1');
  await expect(results.getByText('not an IQ score')).toBeVisible();
  for (const c of ['logical', 'numerical', 'pattern', 'memory', 'spatial', 'verbal', 'attention', 'math', 'critical', 'speed']) {
    await expect(page.getByTestId(`baseline-${c}`)).toHaveText('Expert');
  }

  const answers = await readStore(page, 'answers');
  expect(answers).toHaveLength(50); // the double-click on item 1 saved one answer
  expect(new Set(answers.map((a) => a.puzzleId)).size).toBe(50);
  expect(answers.every((a) => a.outcome === 'correct')).toBe(true);
  const levels = await readStore(page, 'levels');
  expect(levels).toHaveLength(10);
  expect(levels.every((l) => l.level === 5 && l.floor === 4)).toBe(true);
  const sessions = await readStore(page, 'sessions');
  expect(sessions).toEqual([expect.objectContaining({ kind: 'assessment', status: 'complete', form: 'A', position: 50 })]);

  // The next assessment uses form B.
  await page.goto('/assessment/');
  await expect(page.getByRole('button', { name: /Start assessment \(form B\)/ })).toBeVisible();
});

test('daily workout: mixed answers, double submit, skip, resume after reload, completion', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/workout/');
  await page.getByRole('radio', { name: '10 min' }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.getByTestId('progress')).toBeVisible();
  const total = Number((await page.getByTestId('progress').textContent())!.match(/of (\d+)/)![1]);
  expect(total).toBeGreaterThanOrEqual(12);
  expect(total).toBeLessThanOrEqual(40);

  const modes: Mode[] = ['correct', 'wrong', 'skip'];
  for (let i = 0; i < total; i++) {
    if (i === 4) {
      // Reload mid-workout: resume on the same item.
      const before = await page.getByTestId('puzzle').getAttribute('data-puzzle-id');
      await page.reload();
      await page.getByRole('button', { name: 'Resume workout' }).click();
      await expect(page.getByTestId('puzzle')).toHaveAttribute('data-puzzle-id', before!);
      await expect(page.getByTestId('resumed')).toBeVisible();
    }
    const mode = modes[i % 3]!;
    await answer(page, mode, { double: i === 1 });
    const fb = page.getByTestId('feedback');
    await expect(fb).toBeVisible();
    await expect(fb).toHaveAttribute('data-outcome', mode);
    // After submit the choice is locked.
    await expect(page.getByTestId('puzzle').locator('button:enabled', { hasText: /^Submit$/ })).toHaveCount(0);
    await fb.getByRole('button', { name: 'Next' }).click();
  }

  const results = page.getByTestId('session-results');
  await expect(results).toHaveAttribute('data-status', 'complete');
  await expect(page.getByTestId('session-score')).not.toHaveText('');

  const answers = await readStore(page, 'answers');
  expect(answers).toHaveLength(total);
  expect(new Set(answers.map((a) => a.signature)).size).toBe(total); // no structure twice in one session
  expect(answers.filter((a) => a.outcome === 'skip')).toHaveLength(Math.floor(total / 3));
  const workouts = await readStore(page, 'workouts');
  expect(workouts).toEqual([expect.objectContaining({ completed: true, minutes: 10 })]);
  expect(typeof workouts[0]!.score).toBe('number');
  const sessions = await readStore(page, 'sessions');
  expect(sessions[0]!.decisions).toHaveLength(total);
  expect(new Set(answers.map((a) => a.category)).size).toBeGreaterThanOrEqual(5);

  await page.goto('/workout/');
  await expect(page.getByTestId('done-today')).toBeVisible();
});

test('timeout auto-submits once, and the late answer cannot be submitted', async ({ page }) => {
  await page.clock.install();
  await page.goto('/practice/');
  await page.locator('[data-category="logical"]').click();
  const card = page.getByTestId('puzzle');
  await expect(card).toHaveAttribute('data-phase', 'answer');
  const id = (await card.getAttribute('data-puzzle-id'))!;
  const limit = (KEYS.get(id)!.timeLimit ?? 60) * 1000;
  await card.getByRole('radio').first().click();
  await page.clock.runFor(limit + 1000);
  const fb = page.getByTestId('feedback');
  await expect(fb).toHaveAttribute('data-outcome', 'timeout');
  await expect(card.getByRole('radio').first()).toBeDisabled();
  await page.clock.runFor(5000);
  const answers = await readStore(page, 'answers');
  expect(answers).toEqual([expect.objectContaining({ puzzleId: id, outcome: 'timeout', responseMs: limit })]);
});

test('mobile layout: bottom tab bar and 44 px touch targets', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile project only');
  await page.goto('/practice/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const vp = page.viewportSize()!;
  const box = (await nav.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(vp.height - 2);
  expect(box.width).toBeGreaterThan(vp.width - 2);
  await page.locator('[data-category="spatial"]').click();
  const card = page.getByTestId('puzzle');
  await expect(card).toHaveAttribute('data-phase', 'answer');
  const targets = [...(await card.getByRole('radio').all()), card.getByRole('button', { name: 'Submit' }), card.getByRole('button', { name: 'Skip' })];
  for (const t of targets) expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for (const link of await nav.getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Nothing overflows the viewport horizontally.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vp.width);
});
