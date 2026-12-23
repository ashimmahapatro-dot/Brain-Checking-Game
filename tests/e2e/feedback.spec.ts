import { expect, test } from '@playwright/test';
import { failOnPageErrors, readStore } from './helpers';

// Answer feedback effects: Settings switches, tones, vibration, animations
// and the Mistakes notebook.

failOnPageErrors();

test('settings: feedback switches persist', async ({ page }) => {
  await page.goto('/settings/');
  const section = page.getByTestId('feedback-settings');
  await expect(section.getByRole('checkbox', { name: 'Sounds' })).toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Vibration' })).toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Animations' })).toBeChecked();
  await expect(section.getByRole('button', { name: 'Test sound' })).toBeVisible();

  await section.getByRole('checkbox', { name: 'Sounds' }).uncheck();
  await section.getByRole('checkbox', { name: 'Animations' }).uncheck();
  await expect.poll(async () => (await readStore(page, 'prefs'))[0]).toMatchObject({ sound: false, reducedMotion: true });

  await page.reload();
  await expect(section.getByRole('checkbox', { name: 'Sounds' })).not.toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Animations' })).not.toBeChecked();
  await expect(section.getByRole('checkbox', { name: 'Vibration' })).toBeChecked();
});

test('settings: changing a switch keeps the last backup date', async ({ page }) => {
  await page.goto('/settings/');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  await download;
  await expect.poll(async () => (await readStore(page, 'prefs'))[0]?.lastExportAt).toBeTruthy();
  await page.getByTestId('feedback-settings').getByRole('checkbox', { name: 'Vibration' }).uncheck();
  await expect.poll(async () => (await readStore(page, 'prefs'))[0]).toMatchObject({ vibration: false, lastExportAt: expect.any(Number) });
});
