// Full-data snapshots with a deterministic SHA-256 checksum.
import type { AnyDb, Counts } from './migrations';

export interface SnapshotData {
  schemaVersion: number;
  stores: Record<string, unknown[]>;
}

/** JSON with object keys sorted recursively, so equal data gives equal text. */
export function canonicalJSON(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = sortDeep(v);
    }
    return out;
  }
  return value;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function checksumOf(data: SnapshotData): Promise<string> {
  return sha256Hex(canonicalJSON(data));
}

export function countsOf(data: SnapshotData): Counts {
  return Object.fromEntries(Object.entries(data.stores).map(([k, v]) => [k, v.length]));
}

/** Reads every store in one read-only transaction. Rows are in key order. */
export async function readAllStores(db: AnyDb): Promise<SnapshotData> {
  const names = Array.from(db.objectStoreNames);
  const stores: Record<string, unknown[]> = {};
  if (names.length > 0) {
    const tx = db.transaction(names, 'readonly');
    await Promise.all(
      names.map(async (n) => {
        stores[n] = await tx.objectStore(n).getAll();
      }),
    );
    await tx.done;
  }
  return { schemaVersion: db.version, stores };
}
