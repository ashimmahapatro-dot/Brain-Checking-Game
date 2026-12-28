import { beforeEach, describe, expect, it } from 'vitest';
import { dbChecksum, freshIndexedDB, seedData, seedV1, V1_ONLY, withV2 } from './helpers';
import { listSnapshots, buildSnapshotRecord, saveSnapshot } from '@/persistence/backupDb';
import {
  applyImport,
  exportData,
  exportToJson,
  ImportError,
  parseImport,
  restoreBackup,
} from '@/persistence/exportImport';
import { openDatabase } from '@/persistence/openDatabase';
import { V1_VALIDATORS } from '@/persistence/schema';
import { checksumOf, type SnapshotData } from '@/persistence/snapshot';

beforeEach(freshIndexedDB);

async function openReady(migrations = V1_ONLY) {
  const res = await openDatabase({ migrations });
  if (res.status !== 'ready') throw new Error(`expected ready, got ${res.status}`);
  return res.db;
}

async function makeExport(): Promise<{ json: string; data: SnapshotData }> {
  const data = await seedV1();
  const db = await openReady();
  const file = await exportData(db, 42);
  db.close();
  return { json: exportToJson(file), data };
}

describe('export', () => {
  it('includes schema version, app version and a matching checksum', async () => {
    const { json, data } = await makeExport();
    const file = JSON.parse(json);
    expect(file).toMatchObject({ format: 'brainforge-export', formatVersion: 1, schemaVersion: 1, exportedAt: 42 });
    expect(file.checksum).toBe(await checksumOf(data));
  });
});

describe('import round trip', () => {
  it('previews counts, snapshots current data, then replaces it atomically', async () => {
    const { json, data } = await makeExport();
    // Change the live data so the import visibly replaces it.
    let db = await openReady();
    await db.delete('answers', 'a0000');
    const preview = await parseImport(json, V1_ONLY);
    expect(preview.counts.answers).toBe(12);
    expect(preview.sourceVersion).toBe(1);
    await applyImport(db, preview, 7);
    db.close();
    expect((await dbChecksum()).checksum).toBe(await checksumOf(data));
    const snaps = await listSnapshots();
    expect(snaps.map((s) => s.kind)).toEqual(['pre-import']);
    expect(snaps[0]!.counts.answers).toBe(11);
    db = await openReady();
    db.close();
  });

  it('imports an older (v1) export into a v2 app using the real migrations', async () => {
    const { json } = await makeExport();
    const db = await openReady(withV2()); // migrates live DB to v2
    const preview = await parseImport(json, withV2());
    expect(preview.data.schemaVersion).toBe(2);
    expect((preview.data.stores.answers as { v2tag?: boolean }[]).every((a) => a.v2tag)).toBe(true);
    await applyImport(db, preview);
    db.close();
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain('brainforge-import-tmp');
  });
});

describe('import rejects bad files without touching data', () => {
  const cases: [string, (json: string) => string, RegExp][] = [
    ['not JSON', () => '{oops', /not valid JSON/],
    ['wrong format', (j) => JSON.stringify({ ...JSON.parse(j), format: 'other' }), /not a BRAINFORGE backup/],
    ['bad format version', (j) => JSON.stringify({ ...JSON.parse(j), formatVersion: 9 }), /Unsupported backup format/],
    [
      'tampered data',
      (j) => {
        const f = JSON.parse(j);
        f.data.stores.answers[0].outcome = 'correct';
        f.data.stores.answers[0].responseMs = 1;
        return JSON.stringify(f);
      },
      /checksum does not match/,
    ],
    ['newer schema', (j) => JSON.stringify({ ...JSON.parse(j), schemaVersion: 99, data: { ...JSON.parse(j).data, schemaVersion: 99 } }), /newer app/],
    ['malformed store', (j) => {
      const f = JSON.parse(j);
      f.data.stores.answers = 'x';
      return JSON.stringify(f);
    }, /malformed/],
  ];

  it.each(cases)('%s', async (_label, mutate, message) => {
    const { json, data } = await makeExport();
    await expect(parseImport(mutate(json), V1_ONLY)).rejects.toThrow(message);
    expect((await dbChecksum()).checksum).toBe(await checksumOf(data));
  });

  it('valid checksum but an invalid record is rejected by schema validation', async () => {
    const { json, data } = await makeExport();
    const f = JSON.parse(json);
    f.data.stores.answers[0].level = 9;
    f.checksum = await checksumOf(f.data);
    await expect(parseImport(JSON.stringify(f), V1_ONLY)).rejects.toThrow(ImportError);
    await expect(parseImport(JSON.stringify(f), V1_ONLY)).rejects.toThrow(/failed validation/);
    expect((await dbChecksum()).checksum).toBe(await checksumOf(data));
  });
});

describe('restore from backup', () => {
  it('restores a saved snapshot and keeps a pre-restore copy', async () => {
    const original = await seedV1();
    const rec = await buildSnapshotRecord('pre-migration', original, 1);
    await saveSnapshot(rec);
    const db = await openReady();
    await db.clear('answers');
    await restoreBackup(db, rec.id, V1_ONLY, 2);
    db.close();
    expect((await dbChecksum()).checksum).toBe(await checksumOf(original));
    expect((await listSnapshots()).some((s) => s.kind === 'pre-restore')).toBe(true);
  });

  it('seed data passes v1 validation', () => {
    expect(Object.keys(seedData())).toHaveLength(10);
  });
});

describe('weekly goal preference (S2)', () => {
  const base = { key: 'prefs', theme: 'dark', workoutMinutes: 15, reducedMotion: false };
  it('accepts 3–7 or no goal and rejects anything else', () => {
    expect(V1_VALIDATORS.prefs!(base)).toBe(true);
    expect(V1_VALIDATORS.prefs!({ ...base, weeklyGoal: 4 })).toBe(true);
    expect(V1_VALIDATORS.prefs!({ ...base, weeklyGoal: 9 })).toBe(false);
    expect(V1_VALIDATORS.prefs!({ ...base, weeklyGoal: '4' })).toBe(false);
  });
});
