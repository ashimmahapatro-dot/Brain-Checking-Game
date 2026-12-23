// Daily workout and focused practice planning (PLAN.md §10, using §8 rules).
// Pure and deterministic: the caller passes `now` and a seed.
import { eligible, maxPerCategory, pickFromPool, recentAccuracy, selectionWeight } from '@/domain/adaptive';
import { createRng, type Rng } from '@/domain/puzzles/rng';
import { DAY_MS, designTRefMs } from '@/domain/session';
import { CATEGORY_IDS, type AnswerRecord, type CategoryId, type Level, type LevelStateRecord, type Puzzle } from '@/domain/types';

export const MIN_ITEMS = 12;
export const MAX_ITEMS = 40;
export const PRACTICE_ITEMS = 10;
export const MIX = { current: 0.6, below: 0.25, above: 0.15 } as const;

export type Banks = Partial<Record<CategoryId, Puzzle[]>>;
export type Levels = Partial<Record<CategoryId, LevelStateRecord>>;

const clampLevel = (n: number): Level => Math.min(5, Math.max(1, n)) as Level;

/** round(minutes·60 / mean expected seconds), bounded to 12–40. */
export function workoutSize(minutes: number, meanExpectedMs: number): number {
  if (!(meanExpectedMs > 0)) return MIN_ITEMS;
  return Math.min(MAX_ITEMS, Math.max(MIN_ITEMS, Math.round((minutes * 60_000) / meanExpectedMs)));
}

/** Mean expected time (design T_ref) over the banked items. */
export function meanExpectedMs(banks: Banks): number {
  const xs = Object.values(banks).flatMap((ps) => (ps ?? []).map(designTRefMs));
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
}

function weightedPick<T>(rng: Rng, items: { item: T; weight: number }[]): T {
  const total = items.reduce((s, x) => s + x.weight, 0);
  let r = rng.next() * total;
  for (const x of items) {
    r -= x.weight;
    if (r < 0) return x.item;
  }
  return items[items.length - 1]!.item;
}

/**
 * Category for each slot, chosen by selection weight, at most 30 % per
 * category, covering ≥5 categories (all 10 when there are ≥20 items).
 */
export function chooseCategories(n: number, history: AnswerRecord[], now: number, rng: Rng, available: readonly CategoryId[] = CATEGORY_IDS): CategoryId[] {
  const cap = maxPerCategory(n);
  const need = Math.min(available.length, n >= 20 ? 10 : 5);
  const times = new Map<CategoryId, number>();
  const recentA = new Map<CategoryId, number>();
  const days = new Map<CategoryId, number | null>();
  for (const c of available) {
    const own = history.filter((a) => a.category === c);
    recentA.set(c, recentAccuracy(own));
    const last = Math.max(-Infinity, ...own.map((a) => a.timestamp));
    days.set(c, Number.isFinite(last) ? Math.floor((now - last) / DAY_MS) : null);
  }
  const out: CategoryId[] = [];
  for (let i = 0; i < n; i++) {
    const covered = new Set(out);
    const missing = available.filter((c) => !covered.has(c));
    const stillNeeded = Math.max(0, need - covered.size);
    let candidates = available.filter((c) => (times.get(c) ?? 0) < cap);
    if (stillNeeded >= n - i) candidates = candidates.filter((c) => missing.includes(c));
    if (candidates.length === 0) candidates = [...available];
    const c = weightedPick(
      rng,
      candidates.map((item) => ({ item, weight: selectionWeight(recentA.get(item)!, days.get(item)!, times.get(item) ?? 0) })),
    );
    out.push(c);
    times.set(c, (times.get(c) ?? 0) + 1);
  }
  return out;
}

/** Level offsets for n items: 60 % current, 25 % one below, 15 % one above, shuffled. */
export function levelOffsets(n: number, rng: Rng): (-1 | 0 | 1)[] {
  const below = Math.round(n * MIX.below);
  const above = Math.round(n * MIX.above);
  const offs: (-1 | 0 | 1)[] = [...Array<-1>(below).fill(-1), ...Array<1>(above).fill(1), ...Array<0>(Math.max(0, n - below - above)).fill(0)];
  return rng.shuffle(offs);
}

export interface PlannedItem {
  puzzleId: string;
  category: CategoryId;
  level: Level;
  reused: boolean;
}

/** Picks a puzzle at the wanted level, else the nearest level that has one. */
function pickNear(
  bank: Puzzle[],
  level: Level,
  shown: { puzzleId: string; timestamp: number }[],
  sigs: Set<string>,
  now: number,
  rng: Rng,
): { puzzle: Puzzle; reused: boolean } | null {
  const order = [0, -1, 1, -2, 2, -3, 3, -4, 4].map((d) => level + d).filter((l) => l >= 1 && l <= 5);
  // Prefer an eligible item at the nearest level before reusing one at the wanted level.
  for (const l of order) {
    const pool = rng.shuffle(bank.filter((p) => p.difficulty === l));
    const ok = pool.find((p) => eligible(p, shown, sigs, now));
    if (ok) return { puzzle: ok, reused: false };
  }
  for (const l of order) {
    const hit = pickFromPool(bank.filter((p) => p.difficulty === l), shown, sigs, now);
    if (hit) return hit;
  }
  return null;
}

export function levelOf(levels: Levels, c: CategoryId): Level {
  return levels[c]?.level ?? 2;
}

export function planItems(
  categories: CategoryId[],
  offsets: (-1 | 0 | 1)[],
  banks: Banks,
  levels: Levels,
  history: AnswerRecord[],
  now: number,
  rng: Rng,
): PlannedItem[] {
  const shown = history.map((a) => ({ puzzleId: a.puzzleId, timestamp: a.timestamp }));
  const sigs = new Set<string>();
  const out: PlannedItem[] = [];
  categories.forEach((c, i) => {
    const bank = banks[c] ?? [];
    const level = clampLevel(levelOf(levels, c) + (offsets[i] ?? 0));
    const hit = pickNear(bank, level, shown, sigs, now, rng);
    if (!hit) return;
    sigs.add(hit.puzzle.signature);
    shown.push({ puzzleId: hit.puzzle.id, timestamp: now });
    out.push({ puzzleId: hit.puzzle.id, category: c, level: hit.puzzle.difficulty, reused: hit.reused });
  });
  return out;
}

export function planWorkout(input: { banks: Banks; levels: Levels; history: AnswerRecord[]; minutes: number; now: number; seed: number }): PlannedItem[] {
  const rng = createRng(input.seed);
  const available = CATEGORY_IDS.filter((c) => (input.banks[c]?.length ?? 0) > 0);
  const n = workoutSize(input.minutes, meanExpectedMs(input.banks));
  const cats = chooseCategories(n, input.history, input.now, rng, available);
  return planItems(cats, levelOffsets(n, rng), input.banks, input.levels, input.history, input.now, rng);
}

/** Focused practice: one category at its adaptive level. */
export function planPractice(input: { category: CategoryId; bank: Puzzle[]; levels: Levels; history: AnswerRecord[]; now: number; seed: number; size?: number }): PlannedItem[] {
  const rng = createRng(input.seed);
  const n = input.size ?? PRACTICE_ITEMS;
  const cats = Array<CategoryId>(n).fill(input.category);
  return planItems(cats, Array<0>(n).fill(0), { [input.category]: input.bank }, input.levels, input.history, input.now, rng);
}
