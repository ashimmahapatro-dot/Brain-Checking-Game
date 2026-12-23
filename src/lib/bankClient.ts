'use client';
import { withBase } from './basePath';
// Lazy-loads the frozen puzzle banks one category at a time from /bank/*.json
// (precached by the service worker, so this works offline).
import type { AssessmentForms } from '@/domain/assessment';
import type { CategoryId, Puzzle } from '@/domain/types';

interface BankFile {
  format: 'brainforge-bank';
  version: 1;
  category: CategoryId;
  puzzles: Puzzle[];
}

const cache = new Map<string, Promise<unknown>>();

function load<T>(name: string, check: (x: unknown) => x is T): Promise<T> {
  let p = cache.get(name) as Promise<T> | undefined;
  if (!p) {
    p = fetch(withBase(`/bank/${name}.json`))
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load puzzles (${name}).`);
        return r.json() as Promise<unknown>;
      })
      .then((x) => {
        if (!check(x)) throw new Error(`Puzzle file ${name} has an unexpected format.`);
        return x;
      });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}

const isBank = (x: unknown): x is BankFile =>
  typeof x === 'object' && x !== null && (x as BankFile).format === 'brainforge-bank' && Array.isArray((x as BankFile).puzzles);
const isForms = (x: unknown): x is AssessmentForms =>
  typeof x === 'object' && x !== null && (x as AssessmentForms).format === 'brainforge-assessment';

export async function loadBank(category: CategoryId): Promise<Puzzle[]> {
  return (await load(category, isBank)).puzzles;
}

export async function loadBanks(categories: readonly CategoryId[]): Promise<Partial<Record<CategoryId, Puzzle[]>>> {
  const entries = await Promise.all(categories.map(async (c) => [c, await loadBank(c)] as const));
  return Object.fromEntries(entries);
}

export const loadAssessmentForms = (): Promise<AssessmentForms> => load('assessment', isForms);

/** Time limits (seconds) of the puzzles behind some answers, loading only the banks they need. */
export async function timeLimitsFor(answers: { puzzleId: string; category: CategoryId }[]): Promise<(id: string) => number | undefined> {
  const cats = [...new Set(answers.map((a) => a.category))];
  const needForms = answers.some((a) => a.puzzleId.startsWith('assess-'));
  const [banks, forms] = await Promise.all([loadBanks(cats), needForms ? loadAssessmentForms() : Promise.resolve(null)]);
  const m = new Map<string, number | undefined>();
  for (const p of Object.values(banks).flat()) m.set(p!.id, p!.timeLimit);
  if (forms) for (const p of Object.values(forms.items).flat()) m.set(p.id, p.timeLimit);
  return (id) => m.get(id);
}
