import { expect, test, type Page } from '@playwright/test';
import { answer, failOnPageErrors, readStore } from './helpers';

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

// ---------- Task 4: tones and vibration ----------

/** Records tones (one entry per group of notes) in window.__tones and vibrations in window.__vib. */
async function recordEffects(page: Page, opts: { noAudio?: boolean } = {}) {
  await page.addInitScript((noAudio) => {
    const w = window as unknown as { __tones: number[][]; __vib: number; AudioContext?: unknown };
    w.__tones = [];
    w.__vib = 0;
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => (w.__vib++, true) });
    if (noAudio) {
      delete w.AudioContext;
      return;
    }
    let group: number[] | null = null;
    let lastStart = -1;
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
    class FakeCtx {
      currentTime = 0;
      state = 'running';
      destination = {};
      resume() {
        return Promise.resolve();
      }
      createGain() {
        return { gain: param(), connect: (n: unknown) => n };
      }
      createOscillator() {
        const frequency = param();
        return {
          type: 'sine',
          frequency,
          connect: (n: unknown) => n,
          start: (t: number) => {
            // A group is the notes scheduled from one call: their start times rise from 0.01.
            if (group === null || t <= lastStart) w.__tones.push((group = []));
            group.push(frequency.value);
            lastStart = t;
          },
          stop() {},
        };
      }
    }
    w.AudioContext = FakeCtx;
  }, opts.noAudio ?? false);
}

const tones = (page: Page) => page.evaluate(() => (window as unknown as { __tones: number[][] }).__tones);
const vibs = (page: Page) => page.evaluate(() => (window as unknown as { __vib: number }).__vib);

async function startPractice(page: Page) {
  await page.goto('/practice/');
  await page.locator('[data-category="pattern"]').click();
}

test('practice: wrong → mistake tone + vibration; correct → chime rising with the run', async ({ page }) => {
  await recordEffects(page);
  await startPractice(page);
  await answer(page, 'wrong');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'wrong');
  expect((await tones(page)).at(-1)).toEqual([440, 349.23]);
  expect(await vibs(page)).toBe(1);

  await page.getByRole('button', { name: 'Next' }).click();
  await answer(page, 'correct');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'correct');
  expect((await tones(page)).at(-1)).toEqual([523.25, 659.25]);

  await page.getByRole('button', { name: 'Next' }).click();
  await answer(page, 'correct');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'correct');
  expect((await tones(page)).at(-1)![0]).toBeGreaterThan(523.25);

  const before = (await tones(page)).length;
  await page.getByRole('button', { name: 'Next' }).click();
  await answer(page, 'skip');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'skip');
  expect(await tones(page)).toHaveLength(before);
  expect(await vibs(page)).toBe(1);
});

test('double submit plays once', async ({ page }) => {
  await recordEffects(page);
  await startPractice(page);
  await answer(page, 'wrong', { double: true });
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'wrong');
  expect(await tones(page)).toHaveLength(1);
  expect(await vibs(page)).toBe(1);
});

test('sounds off is silent', async ({ page }) => {
  await recordEffects(page);
  await page.goto('/settings/');
  await page.getByTestId('feedback-settings').getByRole('checkbox', { name: 'Sounds' }).uncheck();
  await expect.poll(async () => (await readStore(page, 'prefs'))[0]?.sound).toBe(false);
  await startPractice(page);
  await answer(page, 'wrong');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'wrong');
  expect(await tones(page)).toEqual([]);
  expect(await vibs(page)).toBe(1);
});

test('reload mid-session restarts the run and plays nothing on load', async ({ page }) => {
  await recordEffects(page);
  await startPractice(page);
  await answer(page, 'correct');
  await page.getByRole('button', { name: 'Next' }).click();
  await answer(page, 'correct');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'correct');
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await expect(page.getByTestId('puzzle')).toBeVisible();
  expect(await tones(page)).toEqual([]);
  await answer(page, 'correct');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'correct');
  expect(await tones(page)).toEqual([[523.25, 659.25]]);
});

test('no AudioContext: answering still works', async ({ page }) => {
  await recordEffects(page, { noAudio: true });
  await startPractice(page);
  await answer(page, 'wrong');
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'wrong');
  expect(await vibs(page)).toBe(1);
});

test('assessment stays silent', async ({ page }) => {
  await recordEffects(page);
  await page.goto('/assessment/');
  await page.getByRole('button', { name: /Start assessment \(form A\)/ }).click();
  await answer(page, 'wrong');
  await expect(page.getByTestId('progress')).toContainText('2 of 50');
  expect(await tones(page)).toEqual([]);
  expect(await vibs(page)).toBe(0);
});
