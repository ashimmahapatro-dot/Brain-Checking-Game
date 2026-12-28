import { expect, test, type Page } from '@playwright/test';
import { answer, failOnPageErrors, readStore } from './helpers';

// Smart features S1: design tokens, spaced review card, why-this-puzzle labels.

failOnPageErrors();

test('tokens: card radius unchanged and badge tones use theme colours', async ({ page }) => {
  await page.goto('/practice/');
  await expect(page.getByTestId('practice-intro')).toBeVisible();
  const r = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const add = (html: string) => {
      const d = document.createElement('div');
      d.innerHTML = html;
      document.body.append(d);
      return d.firstElementChild as HTMLElement;
    };
    const card = add('<div class="card">x</div>');
    const btn = add('<button class="btn-primary">x</button>');
    const probe = (v: string) => {
      const el = add(`<span style="color: var(${v})">x</span>`);
      return getComputedStyle(el).color;
    };
    const tone = (t: string) => getComputedStyle(add(`<span class="badge" data-tone="${t}">x</span>`)).color;
    return {
      radiusCard: root.getPropertyValue('--radius-card').trim(),
      radiusControl: root.getPropertyValue('--radius-control').trim(),
      card: getComputedStyle(card).borderTopLeftRadius,
      btn: getComputedStyle(btn).borderTopLeftRadius,
      good: [tone('good'), probe('--good')],
      warn: [tone('warn'), probe('--danger')],
      neutral: [tone('neutral'), probe('--muted')],
    };
  });
  expect(r.radiusCard).toMatch(/^0?\.9rem$/);
  expect(r.radiusControl).toMatch(/^0?\.6rem$/);
  expect(r.card).toBe('14.4px');
  expect(r.btn).toBe('9.6px');
  for (const [got, want] of [r.good, r.warn, r.neutral]) expect(got).toBe(want);
});

// ---------- Task 4: due-today card, spaced and mixed review ----------

/** Local 10:00 on 28 Dec 2026 plus n days (the browser runs in the machine's zone). */
const day = (n: number) => new Date(2026, 11, 28 + n, 10);

async function at(page: Page, n: number, url = '/practice/') {
  await page.clock.setFixedTime(day(n));
  await page.goto(url);
}

async function missTwo(page: Page): Promise<string[]> {
  await at(page, 0);
  await page.locator('[data-category="pattern"]').click();
  const ids = [await answer(page, 'wrong')];
  await page.getByRole('button', { name: 'Next' }).click();
  ids.push(await answer(page, 'wrong'));
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', 'wrong');
  return ids;
}

/** Plays a whole review session with the given answers, ending on the results screen. */
async function review(page: Page, modes: ('correct' | 'wrong')[]): Promise<string[]> {
  await page.getByRole('button', { name: 'Review mistakes' }).click();
  const ids: string[] = [];
  for (const [i, m] of modes.entries()) {
    await expect(page.getByTestId('progress')).toHaveText(`Review · ${i + 1} of ${modes.length}`);
    ids.push(await answer(page, m));
    await expect(page.getByTestId('feedback')).toHaveAttribute('data-outcome', m);
    await page.getByRole('button', { name: 'Next' }).click();
  }
  await expect(page.getByTestId('session-results')).toBeVisible();
  return ids;
}

const card = (page: Page) => page.getByTestId('review-mistakes');
const HELP = "Missed puzzles come back after 1, 3 and 7 days. Reviews don't change your level.";

test('spaced review: 1, 3, 7 days then retired', async ({ page }) => {
  test.setTimeout(120_000);
  const missed = await missTwo(page);
  await at(page, 0);
  await expect(card(page)).toContainText('Nothing due today. Next review: 29 Dec');
  await expect(card(page)).toContainText(HELP);
  await expect(card(page).getByRole('button', { name: 'Review mistakes' })).toHaveCount(0);

  await at(page, 1);
  await expect(card(page)).toContainText('Due for review: 2');
  const levelsBefore = await readStore(page, 'levels');
  expect((await review(page, ['correct', 'correct'])).sort()).toEqual([...missed].sort());
  expect(await readStore(page, 'levels')).toEqual(levelsBefore);
  await at(page, 1);
  await expect(card(page)).toContainText('Next review: 1 Jan');

  await at(page, 4);
  await expect(card(page)).toContainText('Due for review: 2');
  await review(page, ['correct', 'correct']);
  await at(page, 4);
  await expect(card(page)).toContainText('Next review: 8 Jan');

  await at(page, 11);
  await review(page, ['correct', 'correct']);
  await at(page, 11);
  await expect(page.getByTestId('practice-intro')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('a wrong answer in review restarts at 1 day', async ({ page }) => {
  test.setTimeout(90_000);
  await missTwo(page);
  await at(page, 1);
  await review(page, ['wrong', 'correct']);
  await at(page, 1);
  await expect(card(page)).toContainText('Next review: 30 Dec');
});

// ---------- Task 5: why this puzzle ----------

const LEVEL_PART = '(Warm-up: below your level|At your level|Stretch: above your level)( · seen before)?';
const why = (page: Page) => page.getByTestId('why-label');

test('practice puzzles say why they were picked', async ({ page }) => {
  await page.goto('/practice/');
  await page.locator('[data-category="pattern"]').click();
  await expect(why(page)).toHaveText(new RegExp(`^${LEVEL_PART}$`));
  await expect(why(page)).toHaveAttribute('data-tone', 'neutral');
});

test('workout puzzles say why they were picked', async ({ page }) => {
  await page.goto('/workout/');
  await page.getByRole('radio', { name: '10 min' }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(why(page)).toHaveText(new RegExp(`^(Weaker area · )?${LEVEL_PART}$`));
});

test('review puzzles say which check it is', async ({ page }) => {
  await missTwo(page);
  await at(page, 1);
  await page.getByRole('button', { name: 'Review mistakes' }).click();
  await expect(why(page)).toHaveText('Review 1 of 3 · missed yesterday');
});

test('the review label stays the same after a reload and resume', async ({ page }) => {
  await missTwo(page);
  await at(page, 1);
  await page.getByRole('button', { name: 'Review mistakes' }).click();
  await expect(why(page)).toHaveText('Review 1 of 3 · missed yesterday');
  await answer(page, 'correct');
  await page.reload();
  await page.getByRole('button', { name: /Resume review \(1 of 2\)/ }).click();
  await expect(why(page)).toHaveText('Review 1 of 3 · missed yesterday');
});

test('assessment shows no label', async ({ page }) => {
  await page.goto('/assessment/');
  await page.getByRole('button', { name: /Start assessment \(form A\)/ }).click();
  await expect(page.getByTestId('puzzle')).toBeVisible();
  await expect(why(page)).toHaveCount(0);
});

test('workout labels stay the same after a level change and a resume', async ({ page }) => {
  await page.goto('/workout/');
  await page.getByRole('radio', { name: '10 min' }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  const before = await why(page).textContent();
  const id = await page.getByTestId('puzzle').getAttribute('data-puzzle-id');
  // Drop every category to level 1, as if levels had changed since the workout began (any label then reads differently).
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('brainforge');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('levels', 'readwrite');
          const store = tx.objectStore('levels');
          for (const category of ['logical', 'numerical', 'pattern', 'memory', 'spatial', 'verbal', 'attention', 'math', 'critical', 'speed'])
            store.put({ category, level: 1, changedAt: Date.now(), floorDownWindows: 0 });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await expect(page.getByTestId('puzzle')).toHaveAttribute('data-puzzle-id', id!);
  await expect(why(page)).toHaveText(before!);
});
