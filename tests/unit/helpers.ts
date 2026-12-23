import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { createStores, STEP_V1, type MigrationStep } from '@/persistence/migrations';
import { V1_STORES, V1_VALIDATORS } from '@/persistence/schema';
import { checksumOf, readAllStores, type SnapshotData } from '@/persistence/snapshot';
import { seedData } from '../fixtures/seed';

export { makeAnswer, seedData } from '../fixtures/seed';

/** Gives each test its own empty IndexedDB: real browser storage is never used. */
export function freshIndexedDB(): void {
  globalThis.indexedDB = new IDBFactory();
}

/** Creates a v1 database directly (as an older app version would have). */
export async function seedV1(name = 'brainforge', answerCount = 12): Promise<SnapshotData> {
  const db = await openDB(name, 1, {
    upgrade(d) {
      createStores(d, V1_STORES);
    },
  });
  const stores = seedData(answerCount);
  const tx = db.transaction(Object.keys(stores), 'readwrite');
  for (const [s, rows] of Object.entries(stores)) for (const r of rows) void tx.objectStore(s).put(r);
  await tx.done;
  const snap = await readAllStores(db);
  db.close();
  return snap;
}

export async function dbChecksum(name = 'brainforge'): Promise<{ version: number; checksum: string; data: SnapshotData }> {
  const db = await openDB(name);
  const data = await readAllStores(db);
  db.close();
  return { version: data.schemaVersion, checksum: await checksumOf(data), data };
}

export interface V2Options {
  /** Throw after transforming this many answer records. */
  failAtRecord?: number;
  /** Make the in-transaction validation reject the result. */
  badValidation?: boolean;
  /** Counts how many times the upgrade ran. */
  calls?: { n: number };
}

/**
 * Test-only v2 migration: tags every answer, adds an index and a new store.
 * It transforms data record by record, so a failure can be injected at any step.
 */
export function stepV2(opts: V2Options = {}): MigrationStep {
  const stores = { ...V1_STORES, notes: { keyPath: 'id' } };
  return {
    to: 2,
    description: 'Test: tag answers, add notes store',
    stores,
    validators: {
      ...V1_VALIDATORS,
      answers: (r) =>
        V1_VALIDATORS.answers!(r) && (r as { v2tag?: unknown }).v2tag === (opts.badValidation ? 'never' : true),
      notes: () => true,
    },
    expectCounts: (c) => ({ ...c, notes: 0 }),
    upgrade: async ({ db, tx }) => {
      if (opts.calls) opts.calls.n += 1;
      db.createObjectStore('notes', { keyPath: 'id' });
      tx.objectStore('answers').createIndex('outcome', 'outcome');
      let cursor = await tx.objectStore('answers').openCursor();
      let i = 0;
      while (cursor) {
        if (opts.failAtRecord === i) throw new Error(`Injected failure at record ${i}`);
        await cursor.update({ ...(cursor.value as object), v2tag: true });
        i += 1;
        cursor = await cursor.continue();
      }
      if (opts.failAtRecord !== undefined && opts.failAtRecord >= i) throw new Error('Injected failure at end');
    },
  };
}

export const V1_ONLY: MigrationStep[] = [STEP_V1];
export const withV2 = (opts?: V2Options): MigrationStep[] => [STEP_V1, stepV2(opts)];
