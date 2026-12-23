// Migration registry. Each step upgrades version (to - 1) -> to inside the
// single versionchange transaction. Steps must only await IndexedDB requests
// on that transaction (see PLAN.md §4.1 step 4).
import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { V1_STORES, V1_VALIDATORS, type StoreDef, type ValidatorMap } from './schema';

export type AnyDb = IDBPDatabase<unknown>;
export type UpgradeTx = IDBPTransaction<unknown, string[], 'versionchange'>;
export type Counts = Record<string, number>;

export interface UpgradeContext {
  db: AnyDb;
  tx: UpgradeTx;
}

export interface MigrationStep {
  to: number;
  description: string;
  upgrade(ctx: UpgradeContext): Promise<void>;
  /** Stores that exist after this step (full list). */
  stores: Record<string, StoreDef>;
  /** Validators for every store after this step. */
  validators: ValidatorMap;
  /** Expected record counts after this step, given counts before. Default: unchanged. */
  expectCounts?: (before: Counts) => Counts;
}

export function createStores(db: AnyDb, stores: Record<string, StoreDef>): void {
  for (const [name, def] of Object.entries(stores)) {
    if (db.objectStoreNames.contains(name)) continue;
    const store = db.createObjectStore(name, { keyPath: def.keyPath });
    for (const idx of def.indexes ?? []) store.createIndex(idx.name, idx.keyPath, { unique: idx.unique ?? false });
  }
}

export const STEP_V1: MigrationStep = {
  to: 1,
  description: 'Create initial stores',
  stores: V1_STORES,
  validators: V1_VALIDATORS,
  upgrade: async ({ db }) => {
    createStores(db, V1_STORES);
  },
  expectCounts: () => Object.fromEntries(Object.keys(V1_STORES).map((s) => [s, 0])),
};

/** Production migrations, in order. */
export const MIGRATIONS: MigrationStep[] = [STEP_V1];

export function latestVersion(steps: MigrationStep[]): number {
  return steps.reduce((v, s) => Math.max(v, s.to), 0);
}

export function stepAt(steps: MigrationStep[], version: number): MigrationStep {
  const step = steps.find((s) => s.to === version);
  if (!step) throw new Error(`No migration step defined for version ${version}`);
  return step;
}

export function assertContiguous(steps: MigrationStep[]): void {
  steps.forEach((s, i) => {
    if (s.to !== i + 1) throw new Error(`Migration steps must be contiguous from 1; found ${s.to} at position ${i}`);
  });
}
