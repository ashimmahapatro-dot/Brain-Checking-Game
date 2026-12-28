import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Shared browser-test helpers. Answer keys come from the frozen bank files,
// read by the test runner (not the app).

export interface P {
  id: string;
  options?: string[];
  correctAnswer: string;
  timeLimit?: number;
}

export const KEYS = new Map<string, P>();
const bankDir = path.resolve(__dirname, '../../content/bank');
for (const f of readdirSync(bankDir).filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(readFileSync(path.join(bankDir, f), 'utf8'));
  const list: P[] = j.format === 'brainforge-assessment' ? Object.values(j.items as Record<string, P[]>).flat() : j.puzzles;
  for (const p of list) KEYS.set(p.id, p);
}

export type Mode = 'correct' | 'wrong' | 'skip';

/** Any uncaught page error fails the test, with the message in the report. */
export function failOnPageErrors(): void {
  const pageErrors: string[] = [];
  test.beforeEach(({ page }) => {
    pageErrors.length = 0;
    page.on('pageerror', (e) => {
      pageErrors.push(`${e.message}\n${e.stack ?? ''}`);
      console.log(`[pageerror] ${e.message}\n${e.stack ?? ''}`);
    });
  });
  test.afterEach(() => {
    expect(pageErrors, 'uncaught page errors').toEqual([]);
  });
}

/** Answers the current puzzle. Returns its id. */
export async function answer(page: Page, mode: Mode = 'correct', opts: { double?: boolean } = {}): Promise<string> {
  const card = page.getByTestId('puzzle');
  // Wait for a fresh card: the previous one stays on screen in its "saving" phase for a moment.
  await expect(card).toHaveAttribute('data-phase', /^(study|answer)$/);
  const id = (await card.getAttribute('data-puzzle-id'))!;
  const key = KEYS.get(id);
  expect(key, `answer key for ${id}`).toBeTruthy();
  // Memory items start with a study phase.
  if ((await card.getAttribute('data-phase')) === 'study') await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(card).toHaveAttribute('data-phase', 'answer');
  if (mode === 'skip') {
    await card.getByRole('button', { name: 'Skip' }).click();
    return id;
  }
  const submit = card.getByRole('button', { name: 'Submit' });
  if (key!.options && key!.options.length) {
    const pick = mode === 'correct' ? key!.correctAnswer : key!.options.find((o) => o !== key!.correctAnswer)!;
    const i = key!.options.indexOf(pick);
    await card.getByRole('radio').nth(i).click();
  } else {
    await card.getByLabel('Your answer').fill(mode === 'correct' ? key!.correctAnswer : 'zzz');
  }
  if (opts.double) await submit.dblclick();
  else await submit.click();
  return id;
}

export async function readStore(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    (s) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const req = indexedDB.open('brainforge');
        req.onsuccess = () => {
          const db = req.result;
          const r = db.transaction(s, 'readonly').objectStore(s).getAll();
          r.onsuccess = () => {
            db.close();
            resolve(r.result);
          };
          r.onerror = () => reject(r.error);
        };
        req.onerror = () => reject(req.error);
      }),
    store,
  );
}

/** Writes records straight into the app's IndexedDB store (the database must exist: visit a page first). */
export async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ([s, rs]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('brainforge');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(s, 'readwrite');
          for (const r of rs) tx.objectStore(s).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    [store, records] as const,
  );
}
