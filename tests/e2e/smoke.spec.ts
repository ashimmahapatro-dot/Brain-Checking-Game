import { expect, test } from '@playwright/test';
import { answer, readStore } from './helpers';

// Firefox and WebKit smoke run (PLAN.md §12): the app loads, saves an answer to
// IndexedDB, and the dashboard shows it. The full suites run on Chromium.

test('loads, saves an answer and shows it on the dashboard', async ({ page }) => {
  test.setTimeout(120_000); // Firefox here is slower to start than Chromium
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'BRAINFORGE' })).toBeVisible();
  await expect(page.getByTestId('storage-status')).toHaveAttribute('data-status', 'ready');
  await page.goto('/practice/');
  await page.locator('[data-category="pattern"]').click();
  await answer(page, 'correct');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'correct');
  expect(await readStore(page, 'answers')).toHaveLength(1);
  await page.goto('/dashboard/');
  await expect(page.getByTestId('stat-puzzles-value')).toHaveText('1');
  expect(errors).toEqual([]);
});
