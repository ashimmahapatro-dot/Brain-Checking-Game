'use client';
// Settings: backup (export), import and restore from the automatic backups
// (PLAN.md §4.3, §4.6). Data is only ever replaced after an explicit
// confirmation, and a snapshot of the current data is saved first.
import { useCallback, useEffect, useState } from 'react';
import { listSnapshots, type SnapshotRecord } from '@/persistence/backupDb';
import { applyImport, exportData, exportToJson, ImportError, parseImport, restoreBackup, type ImportPreview } from '@/persistence/exportImport';
import { MIGRATIONS, type AnyDb } from '@/persistence/migrations';
import type { Repository } from '@/persistence/repository';
import { localDate } from '@/domain/session';
import { useRepository } from '@/components/session/useRepository';
import { FeedbackSettings } from './FeedbackSettings';
import { GoalSettings } from './GoalSettings';
import { StorageNotice } from './StorageNotice';

type Msg = { tone: 'ok' | 'error'; text: string } | null;
type Confirm = { kind: 'import'; preview: ImportPreview; fileName: string } | { kind: 'restore'; snap: SnapshotRecord } | null;

const KIND_LABEL: Record<SnapshotRecord['kind'], string> = {
  'pre-migration': 'Before a data update',
  'post-migration-failed': 'After a failed data update',
  'pre-import': 'Before an import',
  'pre-restore': 'Before a restore',
};

const when = (ms: number) => new Date(ms).toLocaleString();
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const countsText = (c: Record<string, number>) => `${plural(c.answers ?? 0, 'answer')}, ${plural(c.sessions ?? 0, 'session')}`;
const errText = (e: unknown) => (e instanceof ImportError || e instanceof Error ? e.message : String(e));

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------- actions (outside the component: they read the clock and write storage) ----------

async function exportAction(db: AnyDb, repo: Repository): Promise<string> {
  const now = Date.now();
  const prefs = (await repo.get('prefs', 'prefs')) ?? { key: 'prefs' as const, theme: 'system' as const, workoutMinutes: 15 as const, reducedMotion: false };
  await repo.put('prefs', { ...prefs, lastExportAt: now });
  const file = await exportData(db, now);
  download(exportToJson(file), `brainforge-backup-${localDate(now)}.json`);
  return `Backup downloaded: ${countsText(Object.fromEntries(Object.entries(file.data.stores).map(([k, v]) => [k, v.length])))}.`;
}

export function SettingsScreen() {
  const state = useRepository();
  const [snaps, setSnaps] = useState<SnapshotRecord[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setSnaps(await listSnapshots());
    } catch {
      setSnaps([]);
    }
  }, []);

  useEffect(() => {
    // Reading the backup list from IndexedDB is an external-system sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (state.status === 'ready') void refresh();
  }, [state.status, refresh]);

  if (state.status === 'loading') return <p>Loading…</p>;
  if (state.status === 'blocked') return <StorageNotice message={state.message} />;
  if (state.status === 'memory') return <StorageNotice message={`${state.message} Backup and restore need saved data.`} />;
  const { db, repo } = state;

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ tone: 'ok', text: await fn() });
    } catch (e) {
      setMsg({ tone: 'error', text: errText(e) });
    } finally {
      setBusy(false);
      setConfirm(null);
      void refresh();
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setMsg(null);
    setConfirm(null);
    try {
      const preview = await parseImport(await file.text(), MIGRATIONS);
      setConfirm({ kind: 'import', preview, fileName: file.name });
    } catch (e) {
      setMsg({ tone: 'error', text: `Import rejected: ${errText(e)} Your data was not changed.` });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <FeedbackSettings repo={repo} />
      <GoalSettings repo={repo} />
      <section className="card flex flex-col gap-3" data-testid="backup-section">
        <h2 className="text-xl font-semibold">Backup and restore</h2>
        <p className="text-sm text-[var(--muted)]">
          Your data lives only in this browser. Browsers or the operating system can clear it, so download a backup regularly. Importing or
          restoring replaces all current data; a copy of the current data is saved first.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(() => exportAction(db, repo))}>
            Download backup
          </button>
          <label className="btn-secondary cursor-pointer">
            Import backup file
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Import backup file"
              disabled={busy}
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {confirm && (
          <div className="rounded-lg border border-[var(--accent)] p-3" role="alertdialog" aria-label="Confirm replacing data" data-testid="confirm-replace">
            {confirm.kind === 'import' ? (
              <p>
                Replace all current data with <strong>{confirm.fileName}</strong> (exported {when(confirm.preview.exportedAt)}, {countsText(confirm.preview.counts)})?
              </p>
            ) : (
              <p>
                Replace all current data with the backup from {when(confirm.snap.createdAt)} ({countsText(confirm.snap.counts)})?
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (confirm.kind === 'import') {
                      await applyImport(db, confirm.preview, Date.now());
                      return `Backup imported: ${countsText(confirm.preview.counts)}.`;
                    }
                    await restoreBackup(db, confirm.snap.id, MIGRATIONS, Date.now());
                    return `Backup restored: ${countsText(confirm.snap.counts)}.`;
                  })
                }
              >
                Replace my data
              </button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {msg && (
          <p role={msg.tone === 'error' ? 'alert' : 'status'} data-testid="backup-message" data-tone={msg.tone} className={msg.tone === 'error' ? 'text-[var(--danger)]' : ''}>
            {msg.text}
          </p>
        )}

        <h3 className="font-semibold">Automatic backups</h3>
        {snaps === null ? (
          <p>Loading…</p>
        ) : snaps.length === 0 ? (
          <p className="text-sm text-[var(--muted)]" data-testid="no-snapshots">
            None yet. One is saved before every data update, import or restore.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="snapshot-list">
            {snaps.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2" data-snapshot-kind={s.kind}>
                <span className="flex-1 text-sm">
                  {KIND_LABEL[s.kind]} · {when(s.createdAt)} · {countsText(s.counts)}
                </span>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => setConfirm({ kind: 'restore', snap: s })}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
