'use client';

import { useCallback, useEffect, useState } from 'react';
import { openAppDatabase } from '@/persistence/client';
import type { OpenResult } from '@/persistence/openDatabase';
import type { SnapshotData } from '@/persistence/snapshot';

type View = { status: 'loading' } | { status: 'blocked' } | OpenResult;

function downloadJson(data: SnapshotData) {
  const blob = new Blob([JSON.stringify({ format: 'brainforge-raw-backup', data })], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `brainforge-backup-v${data.schemaVersion}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Opens the database on load and shows its state, including safe mode. */
export function StorageStatus() {
  const [view, setView] = useState<View>({ status: 'loading' });
  const [otherTab, setOtherTab] = useState(false);

  const open = useCallback(async (manualRetry = false) => {
    setView({ status: 'loading' });
    const res = await openAppDatabase({
      manualRetry,
      onBlocked: () => setView({ status: 'blocked' }),
      onVersionChange: () => setOtherTab(true),
    });
    setView(res);
  }, []);

  useEffect(() => {
    // Opening IndexedDB is an external-system sync; setting state from its result is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void open();
  }, [open]);

  useEffect(() => {
    return () => {
      if (view.status === 'ready') view.db.close();
    };
  }, [view]);

  // Ask the browser not to evict saved data (PLAN.md §4.4). Browsers may refuse; a downloaded backup is the only sure copy.
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    if (view.status !== 'ready' || typeof navigator === 'undefined' || !navigator.storage?.persisted) return;
    let live = true;
    navigator.storage
      .persisted()
      .then((p) => (p ? true : navigator.storage.persist()))
      .then(
        (p) => live && setPersisted(p),
        () => live && setPersisted(false),
      );
    return () => {
      live = false;
    };
  }, [view.status]);

  return (
    <section
      data-testid="storage-status"
      data-status={view.status}
      data-reason={view.status === 'safe-mode' ? view.reason : undefined}
      className="rounded-xl bg-[var(--surface)] p-4 text-sm"
      aria-live="polite"
    >
      {view.status === 'loading' && <p>Opening saved data…</p>}
      {view.status === 'blocked' && <p>Close other BRAINFORGE tabs to finish updating your saved data.</p>}
      {view.status === 'ready' && (
        <>
          <p>Saved data ready (version {view.version}).</p>
          {persisted !== null && (
            <p className="text-[var(--muted)]" data-testid="storage-persisted" data-persisted={persisted ? '1' : '0'}>
              {persisted
                ? 'The browser has agreed to keep this data unless you clear it.'
                : 'The browser may clear this data when space runs low. Download a backup from Settings regularly.'}
            </p>
          )}
          {view.notices.map((n) => (
            <p key={n} className="text-[var(--muted)]">
              {n}
            </p>
          ))}
        </>
      )}
      {view.status === 'unavailable' && <p className="text-[var(--danger)]">{view.message}</p>}
      {view.status === 'safe-mode' && (
        <div className="space-y-3">
          <p className="font-semibold text-[var(--danger)]">Safe mode</p>
          <p>{view.message}</p>
          <div className="flex flex-wrap gap-2">
            {view.snapshotData && (
              <button
                type="button"
                className="min-h-11 rounded-lg bg-[var(--accent)] px-4 text-[var(--on-accent)]"
                onClick={() => downloadJson(view.snapshotData!)}
              >
                Download backup
              </button>
            )}
            <button type="button" className="min-h-11 rounded-lg border border-[var(--muted)] px-4" onClick={() => void open(true)}>
              Retry
            </button>
          </div>
        </div>
      )}
      {otherTab && <p className="mt-2">BRAINFORGE was updated in another tab. Reload this page.</p>}
    </section>
  );
}
