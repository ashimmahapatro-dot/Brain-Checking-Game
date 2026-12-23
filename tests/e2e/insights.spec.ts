import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answer, failOnPageErrors, readStore } from './helpers';

// Phase 7 insights: dashboard empty state and real data, achievements and
// recommendations in the UI, backup / import / restore through Settings.

failOnPageErrors();

async function practise(page: Page, n: number, opts: { resume?: boolean } = {}) {
  await page.goto('/practice/');
  if (opts.resume) await page.getByRole('button', { name: /^Resume Logical reasoning/ }).click();
  else await page.locator('[data-category="logical"]').click();
  for (let i = 0; i < n; i++) {
    await answer(page, 'correct');
    const fb = page.getByTestId('feedback');
    await expect(fb).toHaveAttribute('data-outcome', 'correct');
    await fb.getByRole('button', { name: 'Next' }).click();
  }
}

test('dashboard: empty state, then real data, achievements and recommendations', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/dashboard/');
  const empty = page.getByTestId('dashboard-empty');
  await expect(empty).toBeVisible();
  await expect(empty.getByRole('link', { name: 'Start assessment' })).toHaveAttribute('href', '/assessment/');
  await expect(empty.getByRole('link', { name: 'Start workout' })).toHaveAttribute('href', '/workout/');
  await expect(page.getByTestId('stat-puzzles')).toHaveCount(0); // no placeholder numbers

  // One full practice session, all correct.
  await practise(page, 10);
  await expect(page.getByTestId('session-results')).toHaveAttribute('data-status', 'complete');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await expect(page.getByTestId('stat-puzzles-value')).toHaveText('10');
  await expect(page.getByTestId('stat-accuracy-value')).toHaveText('100 %');
  await expect(page.getByTestId('stat-raw-accuracy-value')).toHaveText('100 %');
  await expect(page.getByTestId('stat-current-streak-value')).toHaveText('1 d');
  await expect(page.getByTestId('stat-longest-streak-value')).toHaveText('1 d');
  await expect(page.getByTestId('stat-strongest-value')).toHaveText('—'); // only one category has 10 answers
  await expect(page.getByTestId('today-workout')).toHaveAttribute('data-state', 'none');
  await expect(page.getByTestId('recent-sessions').locator('li')).toHaveCount(1);
  await expect(page.getByTestId('recent-sessions').locator('li').first()).toContainText('10 of 10 items, complete');

  const points = Number(await page.getByTestId('stat-points-value').textContent());
  expect(points).toBeGreaterThan(0);

  // Achievements shown match the stored records and their conditions.
  for (const id of ['first-puzzle', 'puzzles-10', 'perfect-accuracy']) {
    await expect(page.locator(`[data-achievement="${id}"]`)).toHaveAttribute('data-unlocked', '1');
  }
  for (const id of ['puzzles-100', 'streak-7', 'streak-30', 'logic-master', 'memory-champion', 'spatial-thinker', 'expert-challenger']) {
    await expect(page.locator(`[data-achievement="${id}"]`)).toHaveAttribute('data-unlocked', '0');
  }
  const stored = (await readStore(page, 'achievements')).map((a) => a.id).sort();
  expect(stored).toEqual(['first-puzzle', 'perfect-accuracy', 'puzzles-10']);
  expect(await readStore(page, 'streaks')).toEqual([expect.objectContaining({ id: 'daily', current: 1, longest: 1 })]);

  // Recommendations: logical has 10 answers; every other category reports what is missing.
  const recs = page.getByTestId('recommendations');
  await recs.getByText(/Categories without enough data/).click();
  await expect(recs.locator('[data-rec="insufficient-numerical"]')).toHaveText('Not enough data yet: 10 more puzzles in Numerical reasoning.');
  await expect(recs.locator('[data-rec="insufficient-logical"]')).toHaveCount(0);
  await expect(recs.locator('[data-rec="weekly"]')).toContainText('This week: 10 puzzles, 100 % accuracy');
  // Exercise: shown only for a subtype with ≥ 3 answers; with all answers correct, ties go to the first name.
  const perSub = new Map<string, number>();
  for (const a of await readStore(page, 'answers')) perSub.set(a.subtype as string, (perSub.get(a.subtype as string) ?? 0) + 1);
  const subs = [...perSub].filter(([, n]) => n >= 3).map(([s]) => s).sort();
  if (subs.length) await expect(recs.locator('[data-rec="exercise-logical"]')).toContainText(`"${subs[0]}" puzzles`);
  else await expect(recs.locator('[data-rec="exercise-logical"]')).toHaveCount(0);
  const storedRecs = await readStore(page, 'recommendations');
  expect(storedRecs.find((r) => r.id === 'insufficient-numerical')).toMatchObject({ kind: 'insufficient' });

  // Analytics charts render from the same data.
  await page.getByRole('link', { name: 'Charts and trends' }).click();
  await expect(page.getByTestId('chart-score')).toHaveAttribute('data-points', '1');
  await expect(page.getByTestId('chart-category-accuracy').locator('[data-category="logical"]')).toContainText('100 % (10)');
  await page.getByRole('radio', { name: 'Monthly' }).click();
  await expect(page.getByTestId('chart-score')).toHaveAttribute('data-points', '1');
});

test('backup, import and restore through Settings', async ({ page }) => {
  test.setTimeout(180_000);
  await practise(page, 3);
  await page.goto('/settings/');
  await expect(page.getByTestId('no-snapshots')).toBeVisible();

  // Download a backup with 3 answers.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^brainforge-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const text = readFileSync((await download.path())!, 'utf8');
  const file = JSON.parse(text);
  expect(file.format).toBe('brainforge-export');
  expect(file.data.stores.answers).toHaveLength(3);
  await expect(page.getByTestId('backup-message')).toContainText('Backup downloaded: 3 answers');

  // Two more answers after the backup.
  await practise(page, 2, { resume: true });
  expect(await readStore(page, 'answers')).toHaveLength(5);

  // A damaged file is rejected and nothing changes.
  await page.goto('/settings/');
  const input = page.getByLabel('Import backup file');
  await input.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{not json') });
  await expect(page.getByTestId('backup-message')).toHaveText('Import rejected: The file is not valid JSON. Your data was not changed.');
  const edited = JSON.parse(text);
  edited.data.stores.answers[0].outcome = 'wrong';
  await input.setInputFiles({ name: 'edited.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)) });
  await expect(page.getByTestId('backup-message')).toContainText('checksum does not match');
  expect(await readStore(page, 'answers')).toHaveLength(5);

  // Import the real backup: confirm, then the data matches the file.
  await input.setInputFiles({ name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  const dialog = page.getByTestId('confirm-replace');
  await expect(dialog).toContainText('good.json');
  await expect(dialog).toContainText('3 answers');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await readStore(page, 'answers')).toHaveLength(5); // cancel changes nothing
  await input.setInputFiles({ name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.getByTestId('confirm-replace').getByRole('button', { name: 'Replace my data' }).click();
  await expect(page.getByTestId('backup-message')).toHaveText('Backup imported: 3 answers, 1 session.');
  const afterImport = await readStore(page, 'answers');
  expect(afterImport.map((a) => a.id).sort()).toEqual(file.data.stores.answers.map((a: { id: string }) => a.id).sort());

  // The 5-answer state was saved first; restore it from the list.
  const snap = page.locator('[data-snapshot-kind="pre-import"]');
  await expect(snap).toHaveCount(1);
  await expect(snap).toContainText('5 answers');
  await snap.getByRole('button', { name: 'Restore' }).click();
  await page.getByTestId('confirm-replace').getByRole('button', { name: 'Replace my data' }).click();
  await expect(page.getByTestId('backup-message')).toHaveText('Backup restored: 5 answers, 1 session.');
  expect(await readStore(page, 'answers')).toHaveLength(5);
  await expect(page.locator('[data-snapshot-kind="pre-restore"]')).toHaveCount(1);

  // The restored data is what the app uses: the dashboard shows 5 puzzles.
  await page.goto('/dashboard/');
  await expect(page.getByTestId('stat-puzzles-value')).toHaveText('5');
});
