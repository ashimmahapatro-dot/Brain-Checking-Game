import { expect, test, type Page } from '@playwright/test';
import { answer, failOnPageErrors, readStore } from './helpers';

// Phase 8: installable PWA (manifest, icons, Chrome's own installability check)
// and a full daily workout played with the network off.

failOnPageErrors();

async function waitForController(page: Page) {
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
}

const pngSize = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)];

test('manifest and icons make the app installable', async ({ page, request, browserName }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const m = await (await request.get(href!)).json();
  expect(m).toMatchObject({ name: 'BRAINFORGE', start_url: '/', scope: '/', display: 'standalone' });
  for (const icon of m.icons as { src: string; sizes: string; purpose: string }[]) {
    const res = await request.get(icon.src);
    expect(res.status(), icon.src).toBe(200);
    const [w, h] = pngSize(await res.body());
    expect(`${w}x${h}`).toBe(icon.sizes);
  }
  expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);

  // Chrome's own installability verdict (DevTools protocol). An empty list means installable.
  test.skip(browserName !== 'chromium', 'CDP check is Chromium-only');
  await waitForController(page);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);
});

test('a full daily workout works offline, and the dashboard shows it offline', async ({ page, context }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await waitForController(page);
  await context.setOffline(true);

  // Reach the workout by client-side navigation, then also by a full offline page load.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Workout' }).click();
  await expect(page.getByTestId('workout-intro')).toBeVisible();
  await page.goto('/workout/');
  await page.getByRole('radio', { name: '10 min' }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.getByTestId('progress')).toBeVisible();
  const total = Number((await page.getByTestId('progress').textContent())!.match(/of (\d+)/)![1]);
  for (let i = 0; i < total; i++) {
    await answer(page, i % 4 === 3 ? 'wrong' : 'correct');
    const fb = page.getByTestId('feedback');
    await expect(fb).toBeVisible();
    await fb.getByRole('button', { name: 'Next' }).click();
  }
  await expect(page.getByTestId('session-results')).toHaveAttribute('data-status', 'complete');
  expect(await readStore(page, 'answers')).toHaveLength(total);
  expect(await readStore(page, 'workouts')).toEqual([expect.objectContaining({ completed: true })]);

  await page.goto('/dashboard/');
  await expect(page.getByTestId('stat-puzzles-value')).toHaveText(String(total));
  await expect(page.getByTestId('today-workout')).toHaveAttribute('data-state', 'complete');
  await expect(page.getByTestId('backup-reminder')).toContainText('You have not downloaded a backup yet.');

  // Every other screen loads offline too.
  for (const [path, heading] of [
    ['/assessment/', 'Assessment'],
    ['/practice/', 'Practice'],
    ['/analytics/', 'Analytics'],
    ['/scoring/', 'How scoring works'],
    ['/settings/', 'Settings'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});
