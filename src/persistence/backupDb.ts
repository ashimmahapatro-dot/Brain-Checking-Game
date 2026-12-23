// Separate backup database (PLAN.md §4). It is never touched by the main
// database's upgrade transaction, so an aborted upgrade can't roll it back.
import { openDB, type IDBPDatabase } from 'idb';
import { checksumOf, countsOf, type SnapshotData } from './snapshot';
import type { Counts } from './migrations';

export const BACKUP_DB_NAME = 'brainforge-backups';
const BACKUP_DB_VERSION = 1;
const KEEP_PER_KIND = 3;

export type SnapshotKind = 'pre-migration' | 'post-migration-failed' | 'pre-import' | 'pre-restore';

export interface SnapshotRecord {
  id: string;
  kind: SnapshotKind;
  createdAt: number;
  schemaVersion: number;
  checksum: string;
  counts: Counts;
  data: SnapshotData;
}

export type IntentStatus = 'pending' | 'done' | 'failed' | 'abandoned';
export interface MigrationIntent {
  key: 'migration';
  snapshotId: string;
  from: number;
  to: number;
  checksum: string;
  status: IntentStatus;
  attempts: number;
  startedAt: number;
  updatedAt: number;
}

type BackupDb = IDBPDatabase<unknown>;

export function openBackupDb(): Promise<BackupDb> {
  return openDB(BACKUP_DB_NAME, BACKUP_DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('snapshots')) {
        const s = db.createObjectStore('snapshots', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('intent')) db.createObjectStore('intent', { keyPath: 'key' });
    },
  });
}

async function withBackupDb<T>(fn: (db: BackupDb) => Promise<T>): Promise<T> {
  const db = await openBackupDb();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

let idCounter = 0;
export async function buildSnapshotRecord(kind: SnapshotKind, data: SnapshotData, now: number): Promise<SnapshotRecord> {
  idCounter += 1;
  return {
    id: `${kind}-${now}-${idCounter}`,
    kind,
    createdAt: now,
    schemaVersion: data.schemaVersion,
    checksum: await checksumOf(data),
    counts: countsOf(data),
    data,
  };
}

/** Re-reads a stored snapshot and confirms its checksum. */
export async function verifySnapshot(id: string): Promise<SnapshotRecord> {
  const rec = await getSnapshot(id);
  if (!rec) throw new Error(`Backup ${id} not found after write`);
  const sum = await checksumOf(rec.data);
  if (sum !== rec.checksum) throw new Error(`Backup ${id} checksum mismatch`);
  return rec;
}

/**
 * Writes a snapshot and (optionally) the migration intent in ONE transaction,
 * waits for commit, then verifies by reading back.
 */
export async function saveSnapshot(
  rec: SnapshotRecord,
  intent?: MigrationIntent,
  fault?: () => void,
): Promise<SnapshotRecord> {
  await withBackupDb(async (db) => {
    const stores = intent ? ['snapshots', 'intent'] : ['snapshots'];
    const tx = db.transaction(stores, 'readwrite', { durability: 'strict' });
    // Request errors surface through tx.done; silence the per-request promises.
    tx.objectStore('snapshots').put(rec).catch(() => undefined);
    if (intent) tx.objectStore('intent').put(intent).catch(() => undefined);
    if (fault) {
      try {
        fault();
      } catch (err) {
        tx.abort();
        await tx.done.catch(() => undefined);
        throw err;
      }
    }
    await tx.done;
  });
  return verifySnapshot(rec.id);
}

export function getSnapshot(id: string): Promise<SnapshotRecord | undefined> {
  return withBackupDb((db) => db.get('snapshots', id) as Promise<SnapshotRecord | undefined>);
}

export function listSnapshots(): Promise<SnapshotRecord[]> {
  return withBackupDb(async (db) => {
    const all = (await db.getAllFromIndex('snapshots', 'createdAt')) as SnapshotRecord[];
    return all.reverse(); // newest first
  });
}

export function getIntent(): Promise<MigrationIntent | undefined> {
  return withBackupDb((db) => db.get('intent', 'migration') as Promise<MigrationIntent | undefined>);
}

export function putIntent(intent: MigrationIntent): Promise<void> {
  return withBackupDb(async (db) => {
    await db.put('intent', intent);
  });
}

/** Keeps the newest KEEP_PER_KIND snapshots of one kind. */
export function pruneSnapshots(kind: SnapshotKind): Promise<number> {
  return withBackupDb(async (db) => {
    const all = ((await db.getAll('snapshots')) as SnapshotRecord[])
      .filter((s) => s.kind === kind)
      .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    const doomed = all.slice(KEEP_PER_KIND);
    const tx = db.transaction('snapshots', 'readwrite');
    for (const s of doomed) tx.store.delete(s.id).catch(() => undefined);
    await tx.done;
    return doomed.length;
  });
}
