import { expect, test } from '@playwright/test';

// Service-worker spike (PLAN.md §11 Phase 2): build, serve out/, go offline, reload.

async function waitForController(page: import('@playwright/test').Page) {
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
}

test('app shell and storage load online', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'BRAINFORGE' })).toBeVisible();
  await expect(page.getByTestId('storage-status')).toHaveAttribute('data-status', 'ready');
});

test('after one visit, reload and navigation work offline', async ({ page, context }) => {
  await page.goto('/');
  await waitForController(page);
  await context.setOffline(true);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'BRAINFORGE' })).toBeVisible();
  await expect(page.getByTestId('storage-status')).toHaveAttribute('data-status', 'ready');

  // Client-side navigation (fetches the route payload) while offline.
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

  // Direct full-page load of another route while offline.
  await page.goto('/settings/');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test.describe('control: without a service worker', () => {
  test.use({ serviceWorkers: 'block' });
  test('offline reload fails, proving the offline test above depends on the service worker', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'BRAINFORGE' })).toBeVisible();
    await context.setOffline(true);
    await expect(page.reload()).rejects.toThrow();
  });
});
