// Test-only migration steps for browser tests. Loaded through a dynamic import
// that exists only when NEXT_PUBLIC_TEST_HOOKS=1 at build time.
import type { MigrationStep } from './migrations';
import { V1_STORES, V1_VALIDATORS } from './schema';

export type TestMigrationMode = 'fail' | 'hang';

export function testStepV2(mode: TestMigrationMode): MigrationStep {
  return {
    to: 2,
    description: `Test-only v2 (${mode})`,
    stores: { ...V1_STORES, notes: { keyPath: 'id' } },
    validators: { ...V1_VALIDATORS, notes: () => true },
    expectCounts: (c) => ({ ...c, notes: 0 }),
    upgrade: async ({ db, tx }) => {
      console.info('bf-test: upgrade-started');
      db.createObjectStore('notes', { keyPath: 'id' });
      let cursor = await tx.objectStore('answers').openCursor();
      let i = 0;
      while (cursor) {
        await cursor.update({ ...(cursor.value as object), v2tag: true });
        i += 1;
        if (mode === 'fail' && i === 5) throw new Error('Injected browser-test migration failure');
        cursor = await cursor.continue();
      }
      if (mode === 'hang') {
        // Keep the upgrade transaction alive until the page is closed.
        for (;;) await tx.objectStore('answers').count();
      }
    },
  };
}
