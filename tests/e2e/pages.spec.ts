import { expect, test } from '@playwright/test';
import { answer, failOnPageErrors, readStore } from './helpers';

// GitHub Pages serves the app under a sub-path. This runs the BASE_PATH build
// (out-pages/Brain-Checking-Game/) and checks that installability, the puzzle
// files, saving and offline play all work from there.

failOnPageErrors();
const BASE = '/Brain-Checking-Game';

test('works installed and offline under the GitHub Pages sub-path', async ({ page, context, request }) => {
  test.setTimeout(120_000);
  await page.goto(`${BASE}/`);
  await expect(page.getByRole('heading', { name: 'BRAINFORGE' })).toBeVisible();

  const m = await (await request.get(`${BASE}/manifest.webmanifest`)).json();
  expect(m).toMatchObject({ start_url: `${BASE}/`, scope: `${BASE}/` });
  for (const icon of m.icons as { src: string }[]) expect((await request.get(icon.src)).status(), icon.src).toBe(200);

  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null && reg.scope.endsWith('/Brain-Checking-Game/');
  });
  const cdp = await context.newCDPSession(page);
  expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);

  await context.setOffline(true);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Practice' }).click();
  await expect(page).toHaveURL(`${BASE}/practice/`);
  await page.locator('[data-category="pattern"]').click();
  await answer(page, 'correct');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'correct');
  expect(await readStore(page, 'answers')).toHaveLength(1);

  await page.goto(`${BASE}/dashboard/`);
  await expect(page.getByTestId('stat-puzzles-value')).toHaveText('1');
});
