'use client';
import { useEffect, useState } from 'react';
import { getAppRepository, type RepoState } from '@/persistence/appRepository';

/** The shared repository, opened once per page load. */
export function useRepository(): RepoState | { status: 'loading' } {
  const [state, setState] = useState<RepoState | { status: 'loading' }>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    void getAppRepository().then((s) => {
      if (live) setState(s);
    });
    return () => {
      live = false;
    };
  }, []);
  return state;
}
