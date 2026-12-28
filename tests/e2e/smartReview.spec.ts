import { expect, test } from '@playwright/test';
import { failOnPageErrors } from './helpers';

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
