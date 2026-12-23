import { beforeEach, describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import { dbChecksum, freshIndexedDB, seedV1, stepV2, V1_ONLY, withV2 } from './helpers';
import {
  buildSnapshotRecord,
  getIntent,
  listSnapshots,
  pruneSnapshots,
  putIntent,
  saveSnapshot,
} from '@/persistence/backupDb';
import { STEP_V1 } from '@/persistence/migrations';
import { MAX_AUTO_ATTEMPTS, openDatabase } from '@/persistence/openDatabase';
import { checksumOf } from '@/persistence/snapshot';

beforeEach(freshIndexedDB);

const ANSWERS = 12;

describe('successful migration v1 → v2', () => {
  it('transforms data, keeps a verified pre-migration backup and marks the intent done', async () => {
    const original = await seedV1('brainforge', ANSWERS);
    const res = await openDatabase({ migrations: withV2() });
    expect(res.status).toBe('ready');
    if (res.status !== 'ready') return;
    expect(res.version).toBe(2);
    expect(res.notices[0]).toMatch(/version 1 to 2/);
    const answers = (await res.db.getAll('answers')) as { v2tag?: boolean }[];
    expect(answers).toHaveLength(ANSWERS);
    expect(answers.every((a) => a.v2tag === true)).toBe(true);
    expect(res.db.objectStoreNames.contains('notes')).toBe(true);
    res.db.close();

    const snaps = await listSnapshots();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.kind).toBe('pre-migration');
    expect(snaps[0]!.checksum).toBe(await checksumOf(original));
    expect(snaps[0]!.data).toEqual(original);
    const intent = await getIntent();
    expect(intent).toMatchObject({ status: 'done', from: 1, to: 2, attempts: 1 });
  });
});

describe('failed migration leaves the original intact', () => {
  // An exception at every step of the transform, plus one after it.
  const failPoints = Array.from({ length: ANSWERS + 1 }, (_, i) => i);
  it.each(failPoints)('failure at record %i', async (failAt) => {
    const original = await seedV1('brainforge', ANSWERS);
    const before = await checksumOf(original);
    const res = await openDatabase({ migrations: withV2({ failAtRecord: failAt }) });
    expect(res.status).toBe('safe-mode');
    if (res.status !== 'safe-mode') return;
    expect(res.reason).toBe('migration-failed');
    expect(res.error).toMatch(/Injected failure/);
    expect(res.snapshotData).toEqual(original);
    const after = await dbChecksum();
    expect(after.version).toBe(1);
    expect(after.checksum).toBe(before);
    expect(await getIntent()).toMatchObject({ status: 'failed', attempts: 1 });
    expect(await listSnapshots()).toHaveLength(1);
  });

  it('in-transaction validation rejection aborts the upgrade', async () => {
    const original = await seedV1();
    const res = await openDatabase({ migrations: withV2({ badValidation: true }) });
    expect(res.status === 'safe-mode' && res.reason).toBe('migration-failed');
    if (res.status === 'safe-mode') expect(res.error).toMatch(/fails version 2 schema/);
    const after = await dbChecksum();
    expect(after.version).toBe(1);
    expect(after.checksum).toBe(await checksumOf(original));
  });

  it('retries automatically once on the next start, then stops at the limit; manual retry still works', async () => {
    await seedV1();
    const calls = { n: 0 };
    const failing = () => withV2({ failAtRecord: 3, calls });
    const r1 = await openDatabase({ migrations: failing() });
    const r2 = await openDatabase({ migrations: failing() });
    expect(r1.status === 'safe-mode' && r1.reason).toBe('migration-failed');
    expect(r2.status === 'safe-mode' && r2.reason).toBe('migration-failed');
    expect(calls.n).toBe(MAX_AUTO_ATTEMPTS);
    const r3 = await openDatabase({ migrations: failing() });
    expect(r3.status === 'safe-mode' && r3.reason).toBe('retry-limit');
    expect(calls.n).toBe(MAX_AUTO_ATTEMPTS); // no further attempt
    const r4 = await openDatabase({ migrations: withV2(), manualRetry: true });
    expect(r4.status).toBe('ready');
    if (r4.status === 'ready') r4.db.close();
  });
});

describe('backup failure prevents migration', () => {
  it('quota error while writing the backup: no migration, no partial snapshot, data unchanged', async () => {
    const original = await seedV1();
    const calls = { n: 0 };
    const res = await openDatabase({
      migrations: withV2({ calls }),
      faults: {
        backupWrite: () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        },
      },
    });
    expect(res.status === 'safe-mode' && res.reason).toBe('backup-failed');
    if (res.status === 'safe-mode') {
      expect(res.error).toMatch(/QuotaExceededError/);
      expect(res.snapshotData).toEqual(original); // still offered as a download
    }
    expect(calls.n).toBe(0);
    expect(await listSnapshots()).toEqual([]);
    expect(await getIntent()).toBeUndefined();
    const after = await dbChecksum();
    expect(after.version).toBe(1);
    expect(after.checksum).toBe(await checksumOf(original));
  });
});

describe('interrupted migrations (§4.2)', () => {
  it('pending intent with DB still at the old version: retries and succeeds', async () => {
    const original = await seedV1();
    // Simulate a crash after the backup committed but before the upgrade committed.
    const rec = await buildSnapshotRecord('pre-migration', original, 100);
    await saveSnapshot(rec, {
      key: 'migration',
      snapshotId: rec.id,
      from: 1,
      to: 2,
      checksum: rec.checksum,
      status: 'pending',
      attempts: 1,
      startedAt: 100,
      updatedAt: 100,
    });
    const res = await openDatabase({ migrations: withV2() });
    expect(res.status).toBe('ready');
    if (res.status === 'ready') res.db.close();
    expect(await getIntent()).toMatchObject({ status: 'done', attempts: 2 });
  });

  it('pending intent with DB already at the new version: finishes the post-commit check', async () => {
    await seedV1();
    const first = await openDatabase({ migrations: withV2() });
    if (first.status === 'ready') first.db.close();
    const intent = (await getIntent())!;
    await putIntent({ ...intent, status: 'pending' }); // crash before "done" was written
    const res = await openDatabase({ migrations: withV2() });
    expect(res.status).toBe('ready');
    if (res.status === 'ready') {
      expect(res.notices[0]).toMatch(/earlier data update/);
      res.db.close();
    }
    expect((await getIntent())?.status).toBe('done');
  });

  it('pending intent whose deferred check fails: restores the backup', async () => {
    const original = await seedV1();
    const first = await openDatabase({ migrations: withV2() });
    if (first.status === 'ready') first.db.close();
    await putIntent({ ...(await getIntent())!, status: 'pending' });
    const res = await openDatabase({ migrations: withV2(), faults: { failPostCommitCheck: true } });
    expect(res.status === 'safe-mode' && res.reason).toBe('restored-after-failed-check');
    const after = await dbChecksum();
    expect(after.version).toBe(1);
    expect(after.checksum).toBe(await checksumOf(original));
  });

  it('stale pending intent when no migration is needed is marked abandoned', async () => {
    await seedV1();
    await putIntent({
      key: 'migration',
      snapshotId: 'x',
      from: 1,
      to: 2,
      checksum: 'x',
      status: 'pending',
      attempts: 1,
      startedAt: 1,
      updatedAt: 1,
    });
    const res = await openDatabase({ migrations: V1_ONLY });
    expect(res.status).toBe('ready');
    if (res.status === 'ready') res.db.close();
    expect((await getIntent())?.status).toBe('abandoned');
  });
});

describe('post-commit check failure (§4.3)', () => {
  it('saves the migrated state, restores the original automatically and enters safe mode', async () => {
    const original = await seedV1();
    const res = await openDatabase({ migrations: withV2(), faults: { failPostCommitCheck: true } });
    expect(res.status === 'safe-mode' && res.reason).toBe('restored-after-failed-check');
    const after = await dbChecksum();
    expect(after.version).toBe(1);
    expect(after.checksum).toBe(await checksumOf(original));
    const kinds = (await listSnapshots()).map((s) => s.kind).sort();
    expect(kinds).toEqual(['post-migration-failed', 'pre-migration']);
    const migrated = (await listSnapshots()).find((s) => s.kind === 'post-migration-failed')!;
    expect(migrated.schemaVersion).toBe(2);
    expect(await getIntent()).toMatchObject({ status: 'failed' });
  });
});

describe('other tabs and versions', () => {
  it('waits while an old connection blocks, then migrates once it closes', async () => {
    await seedV1();
    const old = await openDB('brainforge', 1); // an old tab that ignores versionchange
    let blocked = 0;
    const pending = openDatabase({
      migrations: withV2(),
      onBlocked: () => {
        blocked += 1;
        old.close();
      },
    });
    const res = await pending;
    expect(blocked).toBe(1);
    expect(res.status).toBe('ready');
    if (res.status === 'ready') res.db.close();
  });

  it('a connection opened by the app closes itself when another tab upgrades', async () => {
    await seedV1();
    let notified = 0;
    const tab1 = await openDatabase({ migrations: V1_ONLY, onVersionChange: () => (notified += 1) });
    expect(tab1.status).toBe('ready');
    const tab2 = await openDatabase({ migrations: withV2() });
    expect(tab2.status).toBe('ready');
    expect(notified).toBe(1);
    if (tab2.status === 'ready') tab2.db.close();
  });

  it('data newer than the app: safe mode, nothing changed', async () => {
    await seedV1();
    const up = await openDatabase({ migrations: withV2() });
    if (up.status === 'ready') up.db.close();
    const before = await dbChecksum();
    const res = await openDatabase({ migrations: [STEP_V1] });
    expect(res.status === 'safe-mode' && res.reason).toBe('newer-data');
    expect((await dbChecksum()).checksum).toBe(before.checksum);
  });
});

describe('snapshot retention', () => {
  it('keeps the 3 newest snapshots of a kind and leaves other kinds alone', async () => {
    const data = { schemaVersion: 1, stores: { a: [] } };
    for (let i = 0; i < 5; i++) await saveSnapshot(await buildSnapshotRecord('pre-migration', data, 1000 + i));
    await saveSnapshot(await buildSnapshotRecord('pre-import', data, 50));
    expect(await pruneSnapshots('pre-migration')).toBe(2);
    const left = await listSnapshots();
    expect(left.filter((s) => s.kind === 'pre-migration').map((s) => s.createdAt)).toEqual([1004, 1003, 1002]);
    expect(left.filter((s) => s.kind === 'pre-import')).toHaveLength(1);
  });

  it('a damaged backup is detected on read-back', async () => {
    const { verifySnapshot, openBackupDb } = await import('@/persistence/backupDb');
    const rec = await buildSnapshotRecord('pre-migration', { schemaVersion: 1, stores: { a: [1] } }, 1);
    await saveSnapshot(rec);
    const db = await openBackupDb();
    await db.put('snapshots', { ...rec, data: { schemaVersion: 1, stores: { a: [2] } } });
    db.close();
    await expect(verifySnapshot(rec.id)).rejects.toThrow(/checksum mismatch/);
  });
});

it('test v2 step is well-formed', () => {
  expect(stepV2().to).toBe(2);
});
