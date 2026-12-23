import { beforeEach, describe, expect, it } from 'vitest';
import { freshIndexedDB, makeAnswer, V1_ONLY } from './helpers';
import { openDatabase, probeVersion } from '@/persistence/openDatabase';
import { idbRepository, memoryRepository, type Repository } from '@/persistence/repository';
import { V1_STORES } from '@/persistence/schema';

beforeEach(freshIndexedDB);

describe('fresh install', () => {
  it('probeVersion reports 0 and does not create the database', async () => {
    expect(await probeVersion('brainforge')).toBe(0);
    expect(await indexedDB.databases()).toEqual([]);
  });

  it('creates every v1 store and opens ready', async () => {
    const res = await openDatabase({ migrations: V1_ONLY });
    expect(res.status).toBe('ready');
    if (res.status !== 'ready') return;
    expect(res.version).toBe(1);
    expect(Array.from(res.db.objectStoreNames).sort()).toEqual(Object.keys(V1_STORES).sort());
    res.db.close();
  });

  it('reopening an up-to-date database makes no backup', async () => {
    const a = await openDatabase({ migrations: V1_ONLY });
    if (a.status === 'ready') a.db.close();
    const b = await openDatabase({ migrations: V1_ONLY });
    expect(b.status).toBe('ready');
    if (b.status === 'ready') b.db.close();
    const dbs = (await indexedDB.databases()).map((d) => d.name);
    // The backup DB exists (intent lookup) but holds no snapshots.
    const { listSnapshots } = await import('@/persistence/backupDb');
    expect(await listSnapshots()).toEqual([]);
    expect(dbs).toContain('brainforge');
  });

  it('reports unavailable when IndexedDB is missing', async () => {
    const saved = globalThis.indexedDB;
    // @ts-expect-error simulate a browser without IndexedDB
    delete globalThis.indexedDB;
    try {
      const res = await openDatabase({ migrations: V1_ONLY });
      expect(res.status).toBe('unavailable');
    } finally {
      globalThis.indexedDB = saved;
    }
  });
});

function crudSuite(name: string, make: () => Promise<{ repo: Repository; done: () => void }>) {
  describe(`${name} repository CRUD`, () => {
    it('put, get, getAll, index lookup, count, delete', async () => {
      const { repo, done } = await make();
      const answers = [makeAnswer(2), makeAnswer(0), makeAnswer(1)];
      await repo.putMany('answers', answers);
      expect(await repo.count('answers')).toBe(3);
      expect(await repo.get('answers', 'a0001')).toEqual(makeAnswer(1));
      expect((await repo.getAll('answers')).map((a) => a.id)).toEqual(['a0000', 'a0001', 'a0002']);
      const logical = await repo.getAllByIndex('answers', 'category', 'logical');
      expect(logical.map((a) => a.id)).toEqual(['a0000']);
      await repo.put('prefs', { key: 'prefs', theme: 'light', workoutMinutes: 10, reducedMotion: true });
      expect((await repo.get('prefs', 'prefs'))?.theme).toBe('light');
      await repo.put('prefs', { key: 'prefs', theme: 'dark', workoutMinutes: 10, reducedMotion: true });
      expect((await repo.get('prefs', 'prefs'))?.theme).toBe('dark');
      await repo.delete('answers', 'a0001');
      expect(await repo.get('answers', 'a0001')).toBeUndefined();
      expect(await repo.count('answers')).toBe(2);
      done();
    });

    it('returns copies, not live references', async () => {
      const { repo, done } = await make();
      const a = makeAnswer(5);
      await repo.put('answers', a);
      a.outcome = 'skip';
      expect((await repo.get('answers', a.id))?.outcome).toBe('correct');
      done();
    });
  });
}

crudSuite('IndexedDB', async () => {
  const res = await openDatabase({ migrations: V1_ONLY });
  if (res.status !== 'ready') throw new Error('open failed');
  return { repo: idbRepository(res.db), done: () => res.db.close() };
});
crudSuite('memory', async () => ({ repo: memoryRepository(), done: () => undefined }));
