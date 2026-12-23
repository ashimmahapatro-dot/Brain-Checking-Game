// Opens the main database, running migrations with the safety sequence from
// PLAN.md §4.1–4.3: durable backup in a separate DB first, atomic upgrade with
// in-transaction validation, post-commit check, restore and safe mode.
import { deleteDB, openDB } from 'idb';
import {
  buildSnapshotRecord,
  getIntent,
  getSnapshot,
  pruneSnapshots,
  putIntent,
  saveSnapshot,
  type MigrationIntent,
} from './backupDb';
import { assertContiguous, latestVersion, stepAt, type AnyDb, type Counts, type MigrationStep, type UpgradeTx } from './migrations';
import { DB_NAME } from './schema';
import { checksumOf, countsOf, readAllStores, type SnapshotData } from './snapshot';

export type SafeModeReason =
  | 'backup-failed'
  | 'migration-failed'
  | 'restored-after-failed-check'
  | 'retry-limit'
  | 'newer-data'
  | 'open-failed';

export type OpenResult =
  | { status: 'ready'; db: AnyDb; version: number; notices: string[] }
  | {
      status: 'safe-mode';
      reason: SafeModeReason;
      message: string;
      version: number;
      error?: string;
      /** Pre-migration data, offered as a download (works without quota). */
      snapshotData?: SnapshotData;
      snapshotId?: string;
    }
  | { status: 'unavailable'; message: string; error?: string };

export interface OpenOptions {
  name?: string;
  migrations: MigrationStep[];
  now?: () => number;
  /** Ignore the automatic retry limit (user pressed Retry). */
  manualRetry?: boolean;
  onBlocked?: () => void;
  /** Called when another tab upgrades; the connection has already closed itself. */
  onVersionChange?: () => void;
  /** Test-only fault injection. */
  faults?: { backupWrite?: () => void; failPostCommitCheck?: boolean };
}

export const MAX_AUTO_ATTEMPTS = 2;

export class MigrationValidationError extends Error {}

/** Current version of a database, or 0 if it doesn't exist (never creates it). */
export function probeVersion(name: string): Promise<number> {
  return new Promise((resolve, reject) => {
    let creating = false;
    const req = indexedDB.open(name);
    req.onupgradeneeded = () => {
      // Opening without a version would create the DB at v1; abort instead.
      creating = true;
      req.transaction?.abort();
    };
    req.onsuccess = () => {
      const v = req.result.version;
      req.result.close();
      resolve(v);
    };
    req.onerror = (e) => {
      if (creating) {
        e.preventDefault();
        resolve(0);
      } else reject(req.error);
    };
  });
}

export function expectedCountsAfter(steps: MigrationStep[], from: number, to: number, before: Counts): Counts {
  let counts = before;
  for (let v = from + 1; v <= to; v++) {
    const step = stepAt(steps, v);
    counts = step.expectCounts ? step.expectCounts(counts) : counts;
  }
  return counts;
}

/** Checks store set, counts and every record against the target step. */
export function checkData(step: MigrationStep, storeNames: string[], data: Record<string, unknown[]>, expected: Counts): void {
  const want = Object.keys(step.stores).sort();
  const have = [...storeNames].sort();
  if (want.join('|') !== have.join('|')) {
    throw new MigrationValidationError(`Store set mismatch: expected [${want}] got [${have}]`);
  }
  for (const name of want) {
    const rows = data[name] ?? [];
    const exp = expected[name] ?? 0;
    if (rows.length !== exp) throw new MigrationValidationError(`Store ${name}: expected ${exp} records, found ${rows.length}`);
    const valid = step.validators[name];
    if (!valid) throw new MigrationValidationError(`No validator for store ${name}`);
    const bad = rows.findIndex((r) => !valid(r));
    if (bad >= 0) throw new MigrationValidationError(`Store ${name}: record ${bad} fails version ${step.to} schema`);
  }
}

async function validateInTx(tx: UpgradeTx, step: MigrationStep, expected: Counts): Promise<void> {
  const names = Array.from(tx.objectStoreNames);
  const data: Record<string, unknown[]> = {};
  for (const n of names) data[n] = await tx.objectStore(n).getAll();
  checkData(step, names, data, expected);
}

/**
 * Opens `name` at `target`, running steps (oldVersion+1..target) and validating
 * inside the versionchange transaction. Any error aborts the transaction, which
 * leaves the database exactly as it was.
 */
export async function openWithUpgrade(
  name: string,
  target: number,
  steps: MigrationStep[],
  before: Counts,
  opts: Pick<OpenOptions, 'onBlocked' | 'onVersionChange'>,
): Promise<AnyDb> {
  let failure: unknown;
  try {
    return await openDB(name, target, {
      upgrade(db, oldVersion, _newVersion, tx) {
        // The outcome is reported through openDB's promise; avoid a duplicate unhandled rejection.
        tx.done.catch(() => undefined);
        const run = async () => {
          for (let v = oldVersion + 1; v <= target; v++) {
            await stepAt(steps, v).upgrade({ db, tx });
          }
          await validateInTx(tx, stepAt(steps, target), expectedCountsAfter(steps, oldVersion, target, before));
        };
        run().catch((err: unknown) => {
          failure = err;
          try {
            tx.abort();
          } catch {
            // Already committed; the post-commit check is the second line of defence.
          }
        });
      },
      blocked: () => opts.onBlocked?.(),
      blocking: (_cur, _next, event) => {
        (event.target as IDBDatabase).close();
        opts.onVersionChange?.();
      },
    });
  } catch (err) {
    throw failure ?? err;
  }
}

async function openExisting(name: string, version: number, opts: OpenOptions): Promise<AnyDb> {
  return openDB(name, version, {
    blocked: () => opts.onBlocked?.(),
    blocking: (_cur, _next, event) => {
      (event.target as IDBDatabase).close();
      opts.onVersionChange?.();
    },
  });
}

async function postCommitCheck(db: AnyDb, steps: MigrationStep[], from: number, before: Counts, fail?: boolean): Promise<void> {
  if (fail) throw new MigrationValidationError('Injected post-commit check failure');
  const data = await readAllStores(db);
  checkData(stepAt(steps, db.version), Array.from(db.objectStoreNames), data.stores, expectedCountsAfter(steps, from, db.version, before));
}

/** Deletes the DB and recreates it at the snapshot's version from snapshot data. */
export async function restoreFromSnapshot(name: string, steps: MigrationStep[], data: SnapshotData): Promise<void> {
  await deleteDB(name);
  const version = data.schemaVersion;
  const db = await openDB(name, version, {
    async upgrade(db2, oldVersion, _nv, tx) {
      for (let v = oldVersion + 1; v <= version; v++) await stepAt(steps, v).upgrade({ db: db2, tx });
    },
  });
  try {
    await writeAllStores(db, data);
    const back = await readAllStores(db);
    if ((await checksumOf(back)) !== (await checksumOf(data))) throw new Error('Restored data checksum mismatch');
  } finally {
    db.close();
  }
}

/** Replaces the contents of every store in one atomic transaction. */
export async function writeAllStores(db: AnyDb, data: SnapshotData): Promise<void> {
  const names = Array.from(db.objectStoreNames);
  const tx = db.transaction(names, 'readwrite', { durability: 'strict' });
  for (const n of names) {
    const store = tx.objectStore(n);
    store.clear().catch(() => undefined);
    for (const row of data.stores[n] ?? []) store.put(row).catch(() => undefined);
  }
  await tx.done;
}

function errText(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}

export async function openDatabase(opts: OpenOptions): Promise<OpenResult> {
  const name = opts.name ?? DB_NAME;
  const steps = opts.migrations;
  const now = opts.now ?? Date.now;
  assertContiguous(steps);
  const target = latestVersion(steps);
  const notices: string[] = [];

  if (typeof indexedDB === 'undefined') {
    return { status: 'unavailable', message: 'This browser has no IndexedDB. Progress will not be saved.' };
  }

  let current: number;
  let intent: MigrationIntent | undefined;
  try {
    current = await probeVersion(name);
    intent = await getIntent();
  } catch (err) {
    return { status: 'unavailable', message: 'Browser storage is unavailable (private mode or disabled).', error: errText(err) };
  }

  if (current > target) {
    return {
      status: 'safe-mode',
      reason: 'newer-data',
      version: current,
      message: `Your saved data (version ${current}) is newer than this app (version ${target}). Nothing was changed.`,
    };
  }

  // §4.2: upgrade committed but the post-commit check never finished.
  if (intent && intent.status === 'pending' && current === intent.to && current === target) {
    const snap = await getSnapshot(intent.snapshotId);
    const db = await openExisting(name, current, opts);
    try {
      if (!snap) throw new MigrationValidationError('Pre-migration backup missing');
      await postCommitCheck(db, steps, intent.from, snap.counts, opts.faults?.failPostCommitCheck);
      await putIntent({ ...intent, status: 'done', updatedAt: now() });
      await pruneSnapshots('pre-migration');
      notices.push('Finished checking an earlier data update.');
      return { status: 'ready', db, version: current, notices };
    } catch (err) {
      db.close();
      return failedCheckRestore(name, steps, intent, snap?.data, err, now);
    }
  }

  if (current === target) {
    if (intent && intent.status === 'pending') {
      await putIntent({ ...intent, status: 'abandoned', updatedAt: now() });
    }
    try {
      const db = current === 0 ? await openWithUpgrade(name, target, steps, {}, opts) : await openExisting(name, current, opts);
      return { status: 'ready', db, version: target, notices };
    } catch (err) {
      return { status: 'safe-mode', reason: 'open-failed', version: current, message: 'Could not open saved data.', error: errText(err) };
    }
  }

  // Fresh install: nothing to back up.
  if (current === 0) {
    try {
      const db = await openWithUpgrade(name, target, steps, {}, opts);
      return { status: 'ready', db, version: target, notices };
    } catch (err) {
      return { status: 'safe-mode', reason: 'open-failed', version: 0, message: 'Could not create the database.', error: errText(err) };
    }
  }

  // current < target: migration needed.
  const sameMigration = intent && intent.from === current && intent.to === target && intent.status !== 'done';
  const attempts = sameMigration ? intent!.attempts : 0;
  if (attempts >= MAX_AUTO_ATTEMPTS && !opts.manualRetry) {
    return {
      status: 'safe-mode',
      reason: 'retry-limit',
      version: current,
      snapshotId: intent!.snapshotId,
      message: `Updating your saved data failed ${attempts} times. Your data is unchanged. Download a backup or retry.`,
    };
  }

  // Steps 2–3: snapshot and durable backup, before any change.
  let snapshot: SnapshotData | undefined;
  let snapshotId: string;
  try {
    const db = await openExisting(name, current, opts);
    try {
      snapshot = await readAllStores(db);
    } finally {
      db.close();
    }
    const rec = await buildSnapshotRecord('pre-migration', snapshot, now());
    const newIntent: MigrationIntent = {
      key: 'migration',
      snapshotId: rec.id,
      from: current,
      to: target,
      checksum: rec.checksum,
      status: 'pending',
      attempts: attempts + 1,
      startedAt: now(),
      updatedAt: now(),
    };
    await saveSnapshot(rec, newIntent, opts.faults?.backupWrite);
    snapshotId = rec.id;
    intent = newIntent;
  } catch (err) {
    return {
      status: 'safe-mode',
      reason: 'backup-failed',
      version: current,
      message: 'Could not save a backup before updating your data, so no update was made. Your data is unchanged.',
      error: errText(err),
      ...(snapshot ? { snapshotData: snapshot } : {}),
    };
  }

  // Steps 4–5: atomic upgrade with in-transaction validation.
  let db: AnyDb;
  try {
    db = await openWithUpgrade(name, target, steps, countsOf(snapshot), opts);
  } catch (err) {
    await putIntent({ ...intent, status: 'failed', updatedAt: now() }).catch(() => undefined);
    return {
      status: 'safe-mode',
      reason: 'migration-failed',
      version: current,
      snapshotId,
      snapshotData: snapshot,
      error: errText(err),
      message: `Update of your saved data failed. Your data is unchanged and a backup was saved on ${new Date(intent.startedAt).toLocaleString()}.`,
    };
  }

  // Step 6: post-commit check.
  try {
    await postCommitCheck(db, steps, current, countsOf(snapshot), opts.faults?.failPostCommitCheck);
  } catch (err) {
    db.close();
    return failedCheckRestore(name, steps, intent, snapshot, err, now);
  }
  await putIntent({ ...intent, status: 'done', updatedAt: now() });
  await pruneSnapshots('pre-migration');
  notices.push(`Your saved data was updated from version ${current} to ${target}. A backup was kept.`);
  return { status: 'ready', db, version: target, notices };
}

/** §4.3: save the migrated state, restore the pre-migration snapshot, safe mode. */
async function failedCheckRestore(
  name: string,
  steps: MigrationStep[],
  intent: MigrationIntent,
  original: SnapshotData | undefined,
  cause: unknown,
  now: () => number,
): Promise<OpenResult> {
  const version = await probeVersion(name);
  if (!original) {
    return { status: 'safe-mode', reason: 'open-failed', version, message: 'Data check failed and no backup was found.', error: errText(cause) };
  }
  try {
    const db = await openDB(name, version);
    let migrated: SnapshotData;
    try {
      migrated = await readAllStores(db);
    } finally {
      db.close();
    }
    await saveSnapshot(await buildSnapshotRecord('post-migration-failed', migrated, now()));
    await restoreFromSnapshot(name, steps, original);
    await putIntent({ ...intent, status: 'failed', updatedAt: now() });
    return {
      status: 'safe-mode',
      reason: 'restored-after-failed-check',
      version: original.schemaVersion,
      snapshotId: intent.snapshotId,
      snapshotData: original,
      error: errText(cause),
      message: 'Updated data failed its check, so your data was restored from the backup taken just before the update. Both copies were kept.',
    };
  } catch (err) {
    return {
      status: 'safe-mode',
      reason: 'open-failed',
      version,
      snapshotId: intent.snapshotId,
      snapshotData: original,
      message: 'Data check failed and automatic restore also failed. Your backup is still saved; download it from this screen.',
      error: `${errText(cause)}; restore: ${errText(err)}`,
    };
  }
}
