// App-facing entry point: picks the migration list and opens the database.
import { MIGRATIONS, type MigrationStep } from './migrations';
import { openDatabase, type OpenOptions, type OpenResult } from './openDatabase';

export const TEST_MIGRATION_KEY = 'bf-test-migration';

async function resolveMigrations(): Promise<MigrationStep[]> {
  if (process.env.NEXT_PUBLIC_TEST_HOOKS === '1') {
    const mode = window.localStorage.getItem(TEST_MIGRATION_KEY);
    if (mode === 'fail' || mode === 'hang') {
      const { testStepV2 } = await import('./testHooks');
      return [...MIGRATIONS, testStepV2(mode)];
    }
  }
  return MIGRATIONS;
}

export async function openAppDatabase(opts: Omit<OpenOptions, 'migrations'> = {}): Promise<OpenResult> {
  return openDatabase({ ...opts, migrations: await resolveMigrations() });
}
