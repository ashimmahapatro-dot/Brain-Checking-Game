'use client';
// One shared repository per page load for the play screens. Falls back to the
// volatile in-memory repository (with a visible warning) when IndexedDB is
// unavailable; safe mode blocks play so nothing is written over recoverable data.
import { openAppDatabase } from './client';
import type { AnyDb } from './migrations';
import { idbRepository, memoryRepository, type Repository } from './repository';

export type RepoState =
  | { status: 'ready'; repo: Repository; db: AnyDb }
  | { status: 'memory'; repo: Repository; message: string }
  | { status: 'blocked'; message: string };

let pending: Promise<RepoState> | null = null;

export function getAppRepository(): Promise<RepoState> {
  pending ??= openAppDatabase().then((res): RepoState => {
    if (res.status === 'ready') return { status: 'ready', repo: idbRepository(res.db), db: res.db };
    if (res.status === 'unavailable') {
      return { status: 'memory', repo: memoryRepository(), message: `${res.message} Progress in this tab will not be saved.` };
    }
    return { status: 'blocked', message: `${res.message} Open the home page to recover your data before playing.` };
  });
  return pending;
}
