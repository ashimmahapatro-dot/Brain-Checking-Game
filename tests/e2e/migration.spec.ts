import { expect, test, type Page } from '@playwright/test';
import { V1_STORES } from '../../src/persistence/schema';
import { seedData } from '../fixtures/seed';

// Runs against the test-hooks build (out-e2e-hooks). Every test uses a fresh,
// temporary browser context: the user's real browser profile is never touched.

const SEED_URL = '/__seed';

/** A same-origin page with no app code, used to seed and inspect IndexedDB. */
async function openBlank(page: Page) {
  await page.route('**/__seed', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>seed</title>' }));
  await page.goto(SEED_URL);
}

async function seedV1(page: Page) {
  await openBlank(page);
  await page.evaluate(
    async ({ stores, data }) => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('brainforge', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const [name, def] of Object.entries(stores)) {
            const s = db.createObjectStore(name, { keyPath: def.keyPath });
            for (const idx of def.indexes ?? []) s.createIndex(idx.name, idx.keyPath);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(Object.keys(data), 'readwrite');
          for (const [s, rows] of Object.entries(data)) for (const r of rows) tx.objectStore(s).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    },
    { stores: V1_STORES, data: seedData(12) },
  );
}

/** Reads every store of a database plus its version (without upgrading it). */
async function dump(page: Page, name: string) {
  await openBlank(page);
  return page.evaluate(async (dbName) => {
    return new Promise<{ version: number; stores: Record<string, unknown[]> }>((resolve, reject) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = async () => {
        const db = req.result;
        const names = Array.from(db.objectStoreNames);
        const out: Record<string, unknown[]> = {};
        if (names.length) {
          const tx = db.transaction(names, 'readonly');
          await Promise.all(
            names.map(
              (n) =>
                new Promise<void>((res) => {
                  const r = tx.objectStore(n).getAll();
                  r.onsuccess = () => {
                    out[n] = r.result;
                    res();
                  };
                }),
            ),
          );
        }
        const version = db.version;
        db.close();
        resolve({ version, stores: out });
      };
      req.onerror = () => reject(req.error);
    });
  }, name);
}

async function setMode(page: Page, mode: 'fail' | 'hang' | '') {
  await openBlank(page);
  await page.evaluate((m) => {
    if (m) localStorage.setItem('bf-test-migration', m);
    else localStorage.removeItem('bf-test-migration');
  }, mode);
}

test.use({ serviceWorkers: 'block' });

test('failing migration in a real browser leaves v1 data intact and shows safe mode', async ({ page }) => {
  await seedV1(page);
  const before = await dump(page, 'brainforge');
  expect(before.version).toBe(1);
  expect(before.stores.answers).toHaveLength(12);

  await setMode(page, 'fail');
  await page.goto('/');
  const status = page.getByTestId('storage-status');
  await expect(status).toHaveAttribute('data-status', 'safe-mode');
  await expect(status).toHaveAttribute('data-reason', 'migration-failed');
  await expect(status.getByText('Your data is unchanged')).toBeVisible();
  await expect(status.getByRole('button', { name: 'Download backup' })).toBeVisible();

  const after = await dump(page, 'brainforge');
  expect(after).toEqual(before);

  const backups = await dump(page, 'brainforge-backups');
  const snaps = backups.stores.snapshots as { kind: string; data: { stores: unknown } }[];
  expect(snaps).toHaveLength(1);
  expect(snaps[0]!.kind).toBe('pre-migration');
  expect(snaps[0]!.data.stores).toEqual(before.stores);
  expect(backups.stores.intent).toEqual([expect.objectContaining({ status: 'failed', from: 1, to: 2, attempts: 1 })]);
});

test('closing the page during an upgrade leaves v1 data intact', async ({ context }) => {
  const page = await context.newPage();
  await seedV1(page);
  const before = await dump(page, 'brainforge');
  await setMode(page, 'hang');

  const started = page.waitForEvent('console', (m) => m.text().includes('bf-test: upgrade-started'));
  await page.goto('/');
  await started;
  await page.close(); // interrupts the versionchange transaction

  const page2 = await context.newPage();
  const after = await dump(page2, 'brainforge');
  expect(after).toEqual(before);
  const backups = await dump(page2, 'brainforge-backups');
  expect(backups.stores.intent).toEqual([expect.objectContaining({ status: 'pending', from: 1, to: 2 })]);

  // An app build that needs no migration starts normally and retires the stale intent.
  await setMode(page2, '');
  await page2.goto('/');
  await expect(page2.getByTestId('storage-status')).toHaveAttribute('data-status', 'ready');
  const final = await dump(page2, 'brainforge-backups');
  expect(final.stores.intent).toEqual([expect.objectContaining({ status: 'abandoned' })]);
});
