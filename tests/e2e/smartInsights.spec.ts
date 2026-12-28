import { expect, test, type Page } from '@playwright/test';
import { failOnPageErrors, putRecords } from './helpers';

// Smart features S2: trends, forgiving streak, weekly goal, levels reached.

failOnPageErrors();

const T0 = new Date(2026, 11, 1, 9).getTime();

/** `n` pattern answers at level 2; within each block of 20 the first `correct[k]` are correct. */
function patternAnswers(n: number, correct: [number, number]) {
  return Array.from({ length: n }, (_, i) => {
    const k = i < 20 ? 0 : 1;
    const j = i % 20;
    return {
      id: `seed-${String(i).padStart(3, '0')}`,
      sessionId: 'seed-session',
      puzzleId: `seed-p${i}`,
      signature: `seed-sig-${i}`,
      category: 'pattern',
      subtype: 'seed',
      level: 2,
      outcome: j < correct[k] ? 'correct' : 'wrong',
      optionsCount: 4,
      responseMs: 5000,
      timestamp: T0 + i * 60_000,
    };
  });
}

async function seed(page: Page, store: string, records: object[]) {
  await page.goto('/dashboard/');
  await expect(page.getByTestId('dashboard-empty')).toBeVisible();
  await putRecords(page, store, records);
}

// ---------- Task 2: trends ----------

test('dashboard shows an improving trend with its range', async ({ page }) => {
  await seed(page, 'answers', patternAnswers(40, [8, 18]));
  await page.goto('/dashboard/');
  const card = page.getByTestId('trends');
  await expect(card).toContainText('Improving at Pattern recognition');
  await expect(card).toContainText('Last 20 at Easy: 90 % correct (range 70–97 %). 20 before: 40 % (range 22–61 %).');
  await expect(card.locator('.badge[data-tone="good"]')).toHaveText('Improving at Pattern recognition');
  await expect(card).toContainText('Trends describe these puzzle types only.');
  await expect(card.getByRole('link', { name: 'All trends' })).toHaveAttribute('href', '/analytics/');
});

test('analytics lists every category with range bars', async ({ page }) => {
  await seed(page, 'answers', patternAnswers(40, [8, 18]));
  await page.goto('/analytics/');
  const all = page.getByTestId('trends-all');
  await expect(all.getByTestId('trend')).toHaveCount(10);
  const pattern = all.locator('[data-testid="trend"][data-category="pattern"]');
  await expect(pattern).toHaveAttribute('data-kind', 'improving');
  await expect(pattern.getByRole('img', { name: 'Pattern recognition, last 20: 90 % (range 70–97 %, 20 answers)' })).toBeVisible();
  await expect(pattern.getByRole('img', { name: 'Pattern recognition, 20 before: 40 % (range 22–61 %, 20 answers)' })).toBeVisible();
  await expect(all.locator('[data-testid="trend"][data-category="logical"]')).toContainText('Not enough data yet for Logical reasoning');
});

test('no trends yet below 40 answers', async ({ page }) => {
  await seed(page, 'answers', patternAnswers(39, [8, 18]));
  await page.goto('/dashboard/');
  await expect(page.getByTestId('trends')).toContainText('No trends yet: a category needs 40 answers at one level.');
  await page.goto('/analytics/');
  await expect(page.locator('[data-testid="trend"][data-category="pattern"]')).toContainText('39 of 40 answers at Easy');
});
