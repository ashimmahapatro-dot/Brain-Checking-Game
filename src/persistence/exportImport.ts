// JSON export, validated import and restore-from-backup (PLAN.md §4.6).
// Older data is upgraded by running the real migrations on a temporary
// database, so import uses exactly the same code paths as normal upgrades.
import { deleteDB } from 'idb';
import { buildSnapshotRecord, getSnapshot, pruneSnapshots, saveSnapshot, type SnapshotKind } from './backupDb';
import { latestVersion, stepAt, type AnyDb, type MigrationStep } from './migrations';
import { checkData, expectedCountsAfter, openWithUpgrade, restoreFromSnapshot, writeAllStores } from './openDatabase';
import { APP_VERSION } from './schema';
import { checksumOf, countsOf, readAllStores, type SnapshotData } from './snapshot';

export const EXPORT_FORMAT = 'brainforge-export';
export const EXPORT_FORMAT_VERSION = 1;
const TMP_DB = 'brainforge-import-tmp';

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  appVersion: string;
  exportedAt: number;
  schemaVersion: number;
  checksum: string;
  data: SnapshotData;
}

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

export async function exportData(db: AnyDb, now: number = Date.now()): Promise<ExportFile> {
  const data = await readAllStores(db);
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: now,
    schemaVersion: data.schemaVersion,
    checksum: await checksumOf(data),
    data,
  };
}

export function exportToJson(file: ExportFile): string {
  return JSON.stringify(file);
}

export interface ImportPreview {
  sourceVersion: number;
  exportedAt: number;
  counts: Record<string, number>;
  /** Data upgraded to the app's current schema and validated. */
  data: SnapshotData;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Upgrades snapshot data to the latest schema on a temporary DB and validates it. */
export async function upgradeData(data: SnapshotData, steps: MigrationStep[]): Promise<SnapshotData> {
  const target = latestVersion(steps);
  if (data.schemaVersion === target) {
    checkData(stepAt(steps, target), Object.keys(data.stores), data.stores, countsOf(data));
    return data;
  }
  await deleteDB(TMP_DB);
  try {
    await restoreFromSnapshot(TMP_DB, steps, data);
    const db = await openWithUpgrade(TMP_DB, target, steps, countsOf(data), {});
    try {
      const upgraded = await readAllStores(db);
      checkData(
        stepAt(steps, target),
        Object.keys(upgraded.stores),
        upgraded.stores,
        expectedCountsAfter(steps, data.schemaVersion, target, countsOf(data)),
      );
      return upgraded;
    } finally {
      db.close();
    }
  } finally {
    await deleteDB(TMP_DB);
  }
}

/** Parses and fully validates an export file. Never writes to the main DB. */
export async function parseImport(text: string, steps: MigrationStep[]): Promise<ImportPreview> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ImportError('The file is not valid JSON.');
  }
  if (!isObj(raw) || raw.format !== EXPORT_FORMAT) throw new ImportError('This is not a BRAINFORGE backup file.');
  if (raw.formatVersion !== EXPORT_FORMAT_VERSION) throw new ImportError(`Unsupported backup format version ${String(raw.formatVersion)}.`);
  const target = latestVersion(steps);
  const sv = raw.schemaVersion;
  if (typeof sv !== 'number' || !Number.isInteger(sv) || sv < 1) throw new ImportError('Backup has an invalid schema version.');
  if (sv > target) throw new ImportError(`Backup is from a newer app (data version ${sv}); this app supports up to ${target}.`);
  const data = raw.data;
  if (!isObj(data) || data.schemaVersion !== sv || !isObj(data.stores)) throw new ImportError('Backup data section is malformed.');
  for (const [k, v] of Object.entries(data.stores)) {
    if (!Array.isArray(v)) throw new ImportError(`Backup store "${k}" is malformed.`);
  }
  const snapshot = data as unknown as SnapshotData;
  if (typeof raw.checksum !== 'string' || (await checksumOf(snapshot)) !== raw.checksum) {
    throw new ImportError('Backup checksum does not match: the file is damaged or was edited.');
  }
  let upgraded: SnapshotData;
  try {
    upgraded = await upgradeData(snapshot, steps);
  } catch (err) {
    throw new ImportError(`Backup contents failed validation: ${err instanceof Error ? err.message : String(err)}`);
  }
  return {
    sourceVersion: sv,
    exportedAt: typeof raw.exportedAt === 'number' ? raw.exportedAt : 0,
    counts: countsOf(upgraded),
    data: upgraded,
  };
}

/** Replaces all data atomically, after saving a snapshot of the current data. */
export async function replaceAllData(db: AnyDb, data: SnapshotData, kind: SnapshotKind, now: number = Date.now()): Promise<void> {
  if (data.schemaVersion !== db.version) throw new ImportError('Data version does not match the database.');
  const current = await readAllStores(db);
  await saveSnapshot(await buildSnapshotRecord(kind, current, now));
  await writeAllStores(db, data);
  await pruneSnapshots(kind);
}

export async function applyImport(db: AnyDb, preview: ImportPreview, now?: number): Promise<void> {
  await replaceAllData(db, preview.data, 'pre-import', now);
}

/** Restores a saved backup snapshot (upgrading it if it is older). */
export async function restoreBackup(db: AnyDb, snapshotId: string, steps: MigrationStep[], now?: number): Promise<void> {
  const snap = await getSnapshot(snapshotId);
  if (!snap) throw new ImportError('Backup not found.');
  if ((await checksumOf(snap.data)) !== snap.checksum) throw new ImportError('Backup is damaged (checksum mismatch).');
  const data = await upgradeData(snap.data, steps);
  await replaceAllData(db, data, 'pre-restore', now);
}
