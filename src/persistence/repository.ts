// Typed CRUD over the main database, with an in-memory fallback used when
// IndexedDB is unavailable (PLAN.md §4.6). Write failures are retried once and
// then reported; they are never silently dropped.
import type {
  AchievementRecord,
  AnswerRecord,
  CategoryStatsRecord,
  LevelStateRecord,
  MetaRecord,
  PrefsRecord,
  RecommendationRecord,
  SessionRecord,
  StreakRecord,
  WorkoutRecord,
} from '@/domain/types';
import type { AnyDb } from './migrations';

export interface StoreRecords {
  meta: MetaRecord;
  prefs: PrefsRecord;
  answers: AnswerRecord;
  sessions: SessionRecord;
  categoryStats: CategoryStatsRecord;
  levels: LevelStateRecord;
  workouts: WorkoutRecord;
  achievements: AchievementRecord;
  streaks: StreakRecord;
  recommendations: RecommendationRecord;
}
export type StoreName = keyof StoreRecords;

export const KEY_PATHS: { [S in StoreName]: keyof StoreRecords[S] & string } = {
  meta: 'key',
  prefs: 'key',
  answers: 'id',
  sessions: 'id',
  categoryStats: 'category',
  levels: 'category',
  workouts: 'date',
  achievements: 'id',
  streaks: 'id',
  recommendations: 'id',
};

export class StorageWriteError extends Error {
  constructor(
    message: string,
    readonly quota: boolean,
  ) {
    super(message);
    this.name = 'StorageWriteError';
  }
}

export interface Repository {
  readonly kind: 'indexeddb' | 'memory';
  get<S extends StoreName>(store: S, key: string): Promise<StoreRecords[S] | undefined>;
  getAll<S extends StoreName>(store: S): Promise<StoreRecords[S][]>;
  getAllByIndex<S extends StoreName>(store: S, index: string, value: IDBValidKey): Promise<StoreRecords[S][]>;
  put<S extends StoreName>(store: S, record: StoreRecords[S]): Promise<void>;
  putMany<S extends StoreName>(store: S, records: StoreRecords[S][]): Promise<void>;
  delete<S extends StoreName>(store: S, key: string): Promise<void>;
  count<S extends StoreName>(store: S): Promise<number>;
}

function isQuota(err: unknown): boolean {
  return err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22);
}

async function withRetry(op: () => Promise<void>, what: string): Promise<void> {
  try {
    await op();
  } catch (first) {
    try {
      await op();
    } catch (second) {
      const quota = isQuota(second) || isQuota(first);
      throw new StorageWriteError(
        quota ? `Storage is full while saving ${what}. Export a backup and free space.` : `Could not save ${what}.`,
        quota,
      );
    }
  }
}

export function idbRepository(db: AnyDb): Repository {
  return {
    kind: 'indexeddb',
    get: (store, key) => db.get(store, key),
    getAll: (store) => db.getAll(store),
    getAllByIndex: (store, index, value) => db.getAllFromIndex(store, index, value),
    put: (store, record) =>
      withRetry(async () => {
        await db.put(store, record);
      }, store),
    putMany: (store, records) =>
      withRetry(async () => {
        const tx = db.transaction(store, 'readwrite');
        for (const r of records) tx.store.put(r).catch(() => undefined);
        await tx.done;
      }, store),
    delete: (store, key) => withRetry(() => db.delete(store, key), store),
    count: (store) => db.count(store),
  };
}

/** Volatile repository for browsers without usable IndexedDB. */
export function memoryRepository(): Repository {
  const data = new Map<StoreName, Map<string, unknown>>();
  const table = (s: StoreName) => {
    let t = data.get(s);
    if (!t) data.set(s, (t = new Map()));
    return t;
  };
  const clone = <T>(v: T): T => structuredClone(v);
  const keyOf = <S extends StoreName>(s: S, r: StoreRecords[S]): string => String(r[KEY_PATHS[s]]);
  const sorted = (s: StoreName) =>
    [...table(s).entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => clone(v));
  return {
    kind: 'memory',
    get: async (s, key) => clone(table(s).get(key)) as never,
    getAll: async (s) => sorted(s) as never,
    getAllByIndex: async (s, index, value) =>
      sorted(s).filter((r) => (r as Record<string, unknown>)[index] === value) as never,
    put: async (s, record) => {
      table(s).set(keyOf(s, record), clone(record));
    },
    putMany: async (s, records) => {
      for (const r of records) table(s).set(keyOf(s, r), clone(r));
    },
    delete: async (s, key) => {
      table(s).delete(key);
    },
    count: async (s) => table(s).size,
  };
}
