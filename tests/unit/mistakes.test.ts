import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { levelWindow } from '@/domain/adaptive';
import { mistakeList, REVIEW_SIZE, reviewItems } from '@/domain/mistakes';
import { V1_VALIDATORS } from '@/persistence/schema';
import type { AnswerOutcome, AnswerRecord, Puzzle, SessionRecord } from '@/domain/types';
import { memoryRepository } from '@/persistence/repository';
import { saveAnswer } from '@/lib/flow';
import { makeAnswer } from '../fixtures/seed';

let n = 0;
const rec =
  (outcome: AnswerOutcome) =>
  (puzzleId: string, timestamp: number): AnswerRecord => ({
    ...makeAnswer(++n),
    id: `m${n}`,
    puzzleId,
    category: 'pattern',
    outcome,
    timestamp,
  });
const w = rec('wrong');
const c = rec('correct');
const t = rec('timeout');
const s = rec('skip');

describe('mistakeList', () => {
  it('lists a puzzle whose latest answer was wrong', () =>
    expect(mistakeList([w('p1', 1)])).toEqual([{ puzzleId: 'p1', category: 'pattern', lastWrongAt: 1, times: 1 }]));
  it('a later correct answer clears it', () => expect(mistakeList([w('p1', 1), c('p1', 2)])).toEqual([]));
  it('a later wrong answer lists it again', () => expect(mistakeList([c('p1', 1), w('p1', 2)]).map((e) => e.puzzleId)).toEqual(['p1']));
  it('a timeout counts as a mistake', () => expect(mistakeList([t('p1', 1)])).toHaveLength(1));
  it('a skip alone is not a mistake', () => expect(mistakeList([s('p1', 1)])).toEqual([]));
  it('a skip does not clear a mistake', () => expect(mistakeList([w('p1', 1), s('p1', 2)])).toHaveLength(1));
  it('assessment items are left out', () => expect(mistakeList([w('assess-A-1', 1)])).toEqual([]));
  it('newest mistake first', () => expect(mistakeList([w('p1', 1), w('p2', 5)]).map((e) => e.puzzleId)).toEqual(['p2', 'p1']));
  it('counts every wrong and timeout answer, uses timestamps not input order', () =>
    expect(mistakeList([w('p1', 9), c('p1', 3), t('p1', 1)])).toEqual([{ puzzleId: 'p1', category: 'pattern', lastWrongAt: 9, times: 2 }]));
});

describe('reviewItems', () => {
  it('leaves out puzzles no longer in the bank', () =>
    expect(reviewItems(mistakeList([w('p1', 1), w('gone', 2)]), (id) => id !== 'gone')).toEqual(['p1']));
  it('takes at most REVIEW_SIZE (10)', () => {
    const list12 = mistakeList(Array.from({ length: 12 }, (_, i) => w(`q${i}`, i)));
    expect(REVIEW_SIZE).toBe(10);
    expect(reviewItems(list12, () => true)).toHaveLength(10);
    expect(reviewItems(list12, () => true)[0]).toBe('q11');
  });
});

describe('review sessions do not change levels', () => {
  const root = path.resolve(__dirname, '../..');
  const bank = (JSON.parse(readFileSync(path.join(root, 'content/bank/pattern.json'), 'utf8')) as { puzzles: Puzzle[] }).puzzles;
  it('saveAnswer stores the answer but writes no level and no decision', async () => {
    const repo = memoryRepository();
    const p = bank[0]!;
    const session: SessionRecord = {
      id: 'r1',
      kind: 'practice',
      category: 'pattern',
      review: true,
      status: 'in-progress',
      startedAt: 1,
      itemIds: [p.id],
      position: 0,
      decisions: [],
    };
    await repo.put('sessions', session);
    const res = await saveAnswer(repo, session, p, 'wrong', 1500, 2, () => p);
    expect(res.session.decisions).toEqual([]);
    expect(res.decision).toBeNull();
    expect(await repo.getAll('levels')).toEqual([]);
    expect(await repo.getAll('answers')).toHaveLength(1);
    expect(res.session.status).toBe('complete');
  });
});

describe('review answers never count toward a level (final review fix)', () => {
  const root = path.resolve(__dirname, '../..');
  const bank = (JSON.parse(readFileSync(path.join(root, 'content/bank/pattern.json'), 'utf8')) as { puzzles: Puzzle[] }).puzzles;

  it('levelWindow ignores answers marked review', () => {
    const state = { category: 'pattern' as const, level: 2 as const, changedAt: 0, floorDownWindows: 0 };
    const a = (i: number, review?: true): AnswerRecord => ({ ...c(`x${i}`, i + 1), level: 2, ...(review ? { review } : {}) });
    expect(levelWindow([a(1, true), a(2, true), a(3)], state).map((x) => x.timestamp)).toEqual([4]);
  });

  it('saveAnswer marks answers from a review session', async () => {
    const repo = memoryRepository();
    const p = bank[0]!;
    const session: SessionRecord = {
      id: 'r2',
      kind: 'practice',
      review: true,
      status: 'in-progress',
      startedAt: 1,
      itemIds: [p.id],
      position: 0,
      decisions: [],
    };
    const res = await saveAnswer(repo, session, p, 'correct', 1500, 2, () => p);
    expect(res.answer.review).toBe(true);
    const normal = await saveAnswer(repo, { ...session, id: 'n1', review: undefined }, p, 'correct', 1500, 3, () => p);
    expect(normal.answer.review).toBeUndefined();
  });

  it('8 correct review answers do not move the level on the next normal answer', async () => {
    const repo = memoryRepository();
    const counts = [1, 2, 3, 4, 5].map((l) => bank.filter((p) => p.difficulty === l).length);
    const lvl = (counts.indexOf(Math.max(...counts)) + 1) as 1 | 2 | 3 | 4 | 5;
    const pool = bank.filter((p) => p.difficulty === lvl);
    const items = Array.from({ length: 9 }, (_, i) => pool[i % pool.length]!);
    const lookup = (id: string) => items.find((p) => p.id === id);
    await repo.put('levels', { category: 'pattern', level: lvl, changedAt: 0, floorDownWindows: 0 });
    let review: SessionRecord = {
      id: 'rv',
      kind: 'practice',
      review: true,
      status: 'in-progress',
      startedAt: 1,
      itemIds: items.slice(0, 8).map((p) => p.id),
      position: 0,
      decisions: [],
    };
    for (let i = 0; i < 8; i++) review = (await saveAnswer(repo, review, items[i]!, 'correct', 1000, 10 + i, lookup)).session;
    const normal: SessionRecord = {
      id: 'pr',
      kind: 'practice',
      category: 'pattern',
      status: 'in-progress',
      startedAt: 100,
      itemIds: [items[8]!.id],
      position: 0,
      decisions: [],
    };
    const res = await saveAnswer(repo, normal, items[8]!, 'correct', 1000, 200, lookup);
    expect(res.decision?.decision).toBe('stay');
    expect((await repo.get('levels', 'pattern'))!.level).toBe(lvl);
  });

  it('the answers validator accepts review: true and rejects other values', () => {
    const base = { ...c('p1', 1) };
    expect(V1_VALIDATORS.answers!(base)).toBe(true);
    expect(V1_VALIDATORS.answers!({ ...base, review: true })).toBe(true);
    expect(V1_VALIDATORS.answers!({ ...base, review: 1 })).toBe(false);
  });
});
