import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assessmentItemIds,
  assessmentResults,
  compareScores,
  expiredAssessments,
  FORMS,
  isResumable,
  nextForm,
  RESUME_WINDOW_MS,
  type AssessmentForms,
} from '@/domain/assessment';
import { answerId, judge, makeAnswer, normalizeFree } from '@/domain/session';
import { CATEGORY_IDS, LEVELS, type AnswerRecord, type CategoryId, type Puzzle, type SessionRecord } from '@/domain/types';
import { validatePuzzle } from '@/domain/validation/validate';
import { createRng } from '@/domain/puzzles/rng';
import { chooseCategories, levelOffsets, planPractice, planWorkout, workoutSize, type Banks } from '@/domain/workout';
import { maxPerCategory } from '@/domain/adaptive';
import { memoryRepository } from '@/persistence/repository';
import { applyBaselines, resumePosition, saveAnswer, sessionAnswers, sessionScore } from '@/lib/flow';

const root = path.resolve(__dirname, '../..');
const forms = JSON.parse(readFileSync(path.join(root, 'content/bank/assessment.json'), 'utf8')) as AssessmentForms;
const banks: Banks = Object.fromEntries(
  CATEGORY_IDS.map((c) => [c, (JSON.parse(readFileSync(path.join(root, `content/bank/${c}.json`), 'utf8')) as { puzzles: Puzzle[] }).puzzles]),
);
const formPuzzles = new Map(Object.values(forms.items).flat().map((p) => [p.id, p]));
const NOW = Date.UTC(2026, 11, 23, 12);

function session(over: Partial<SessionRecord> = {}): SessionRecord {
  return { id: 's1', kind: 'assessment', status: 'in-progress', startedAt: NOW, itemIds: [], position: 0, decisions: [], ...over };
}

describe('assessment forms (content/bank/assessment.json)', () => {
  it('has three forms of 50 items, one per (category, level), with the same subtype per slot', () => {
    expect(forms.slots).toHaveLength(50);
    for (const f of FORMS) {
      const items = forms.items[f];
      expect(items).toHaveLength(50);
      for (const slot of forms.slots) {
        const hits = items.filter((p) => p.category === slot.category && p.difficulty === slot.level);
        expect(hits).toHaveLength(1);
        expect(hits[0]!.subtype).toBe(slot.subtype);
      }
    }
  });

  it('fills each slot with different content in each form', () => {
    for (const slot of forms.slots) {
      const contents = FORMS.map((f) => {
        const p = forms.items[f].find((x) => x.category === slot.category && x.difficulty === slot.level)!;
        return JSON.stringify([p.question, p.data, p.options]);
      });
      expect(new Set(contents).size).toBe(3);
    }
  });

  it('every form item passes independent validation', () => {
    for (const p of formPuzzles.values()) {
      const res = validatePuzzle(p);
      expect(res.errors, p.id).toEqual([]);
      expect(res.ok).toBe(true);
    }
  });

  it('orders items in five blocks of increasing level with the form category order', () => {
    for (const f of FORMS) {
      const ids = assessmentItemIds(forms, f);
      expect(ids).toHaveLength(50);
      ids.forEach((id, i) => {
        const p = formPuzzles.get(id)!;
        expect(p.difficulty).toBe(LEVELS[Math.floor(i / 10)]);
        expect(p.category).toBe(forms.order[f][i % 10]);
      });
    }
    expect(forms.order.A).not.toEqual(forms.order.B);
  });
});

describe('assessment rules', () => {
  it('rotates forms A → B → C → A by the latest started assessment', () => {
    expect(nextForm([])).toBe('A');
    expect(nextForm([session({ form: 'A' })])).toBe('B');
    expect(nextForm([session({ form: 'A', startedAt: 1 }), session({ id: 's2', form: 'C', startedAt: 2 })])).toBe('A');
    expect(nextForm([session({ form: 'B', status: 'incomplete' })])).toBe('C');
  });

  it('allows resuming for 24 h only; older ones expire to incomplete', () => {
    const s = session({ startedAt: NOW });
    expect(isResumable(s, NOW + RESUME_WINDOW_MS)).toBe(true);
    expect(isResumable(s, NOW + RESUME_WINDOW_MS + 1)).toBe(false);
    expect(isResumable({ ...s, status: 'complete' }, NOW)).toBe(false);
    expect(expiredAssessments([s], NOW + RESUME_WINDOW_MS + 1)).toEqual([s]);
    expect(expiredAssessments([s], NOW + 1000)).toEqual([]);
  });

  const ids = assessmentItemIds(forms, 'A');
  const answersFor = (outcome: (p: Puzzle, i: number) => AnswerRecord['outcome'], ms = 1000) =>
    ids.map((id, i) => {
      const p = formPuzzles.get(id)!;
      return makeAnswer('s1', i, p, outcome(p, i), ms, NOW + i);
    });

  it('perfect complete assessment: category scores 100, baselines 5', () => {
    const r = assessmentResults(answersFor(() => 'correct'), formPuzzles, true);
    expect(r.categories.every((c) => c.score === 100 && c.baseline === 5 && c.accuracy === 1)).toBe(true);
    expect(r.accuracy).toBe(1);
    expect(r.overall).toBeGreaterThan(600);
  });

  it('baseline follows round_half_down of the category credits (4 right and 1 wrong → 4)', () => {
    const r = assessmentResults(answersFor((p) => (p.difficulty === 5 ? 'wrong' : 'correct')), formPuzzles, true);
    // Σc = 4 − 1/(k−1) for k options (or exactly 4 for free entry), which rounds to 4.
    for (const c of r.categories) expect(c.baseline).toBe(4);
  });

  it('incomplete assessments give partial results but no baselines', () => {
    const r = assessmentResults(answersFor(() => 'correct').slice(0, 20), formPuzzles, false);
    expect(r.presented).toBe(20);
    expect(r.categories.every((c) => c.baseline === null)).toBe(true);
  });

  it('counts timeouts separately and takes the time ratio over answered items only', () => {
    const r = assessmentResults(answersFor((_, i) => (i % 2 ? 'timeout' : 'skip')), formPuzzles, true);
    expect(r.timeouts).toBe(25);
    expect(r.timeRatio).toBeNull();
    expect(r.categories.every((c) => c.baseline === 1)).toBe(true);
  });

  it('labels differences under 20 points as normal variation', () => {
    expect(compareScores(60, 45)).toBe('within normal variation');
    expect(compareScores(80, 60)).toBe('higher');
    expect(compareScores(40, 60)).toBe('lower');
    expect(compareScores(null, 60)).toBeNull();
  });
});

describe('answers', () => {
  const free = formPuzzles.get(assessmentItemIds(forms, 'A').find((id) => !formPuzzles.get(id)!.options)!) ?? banks.memory!.find((p) => !p.options)!;
  it('free entry ignores case, commas and extra spaces', () => {
    expect(normalizeFree('  A,b   C ')).toBe('a b c');
    expect(judge(free, free.correctAnswer.toLowerCase().split(' ').join(', '))).toBe('correct');
    expect(judge(free, 'nope')).toBe('wrong');
  });
  it('multiple choice must match an option exactly', () => {
    const p = banks.logical![0]!;
    expect(judge(p, p.correctAnswer)).toBe('correct');
    expect(judge(p, p.options!.find((o) => o !== p.correctAnswer)!)).toBe('wrong');
  });
  it('timeouts record the full limit and times are clamped to it', () => {
    const p = banks.logical![0]!;
    const limit = (p.timeLimit ?? 60) * 1000;
    expect(makeAnswer('s', 0, p, 'timeout', 5, NOW).responseMs).toBe(limit);
    expect(makeAnswer('s', 0, p, 'correct', limit * 3, NOW).responseMs).toBe(limit);
    expect(answerId('s', 7)).toBe('s#007');
  });
});

describe('workout planning', () => {
  it('sizes the workout to 12–40 items', () => {
    expect(workoutSize(15, 30_000)).toBe(30);
    expect(workoutSize(10, 120_000)).toBe(12);
    expect(workoutSize(20, 10_000)).toBe(40);
  });

  it('covers ≥5 categories below 20 items and all 10 from 20, at most 30 % each', () => {
    for (const n of [12, 15, 19, 20, 30, 40]) {
      for (let seed = 1; seed <= 20; seed++) {
        const cats = chooseCategories(n, [], NOW, createRng(seed));
        expect(cats).toHaveLength(n);
        expect(new Set(cats).size).toBeGreaterThanOrEqual(n >= 20 ? 10 : 5);
        for (const c of CATEGORY_IDS) expect(cats.filter((x) => x === c).length).toBeLessThanOrEqual(maxPerCategory(n));
      }
    }
  });

  it('favours weak and unpractised categories', () => {
    const history: AnswerRecord[] = [];
    let t = NOW - 3_600_000;
    for (const c of CATEGORY_IDS) {
      for (let i = 0; i < 10; i++) {
        history.push({ id: `${c}${i}`, sessionId: 'h', puzzleId: `${c}-x-${i}`, signature: `${c}${i}`, category: c, subtype: 'x', level: 2, outcome: c === 'spatial' ? 'wrong' : 'correct', optionsCount: 4, responseMs: 1000, timestamp: t++ });
      }
    }
    let spatial = 0;
    let logical = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const cats = chooseCategories(12, history, NOW, createRng(seed));
      spatial += cats.filter((c) => c === 'spatial').length;
      logical += cats.filter((c) => c === 'logical').length;
    }
    expect(spatial).toBeGreaterThan(logical);
  });

  it('mixes levels 60 / 25 / 15', () => {
    const offs = levelOffsets(20, createRng(3));
    expect(offs.filter((o) => o === -1)).toHaveLength(5);
    expect(offs.filter((o) => o === 1)).toHaveLength(3);
    expect(offs.filter((o) => o === 0)).toHaveLength(12);
  });

  it('plans deterministically, without repeating a structure, and avoids recently shown puzzles', () => {
    const a = planWorkout({ banks, levels: {}, history: [], minutes: 15, now: NOW, seed: 42 });
    const b = planWorkout({ banks, levels: {}, history: [], minutes: 15, now: NOW, seed: 42 });
    expect(a).toEqual(b);
    const sigs = a.map((x) => [...Object.values(banks)].flat().find((p) => p!.id === x.puzzleId)!.signature);
    expect(new Set(sigs).size).toBe(a.length);
    const history = a.map((x, i) => ({ id: `h${i}`, sessionId: 'old', puzzleId: x.puzzleId, signature: 'old', category: x.category, subtype: 'x', level: x.level, outcome: 'correct' as const, optionsCount: 4, responseMs: 1000, timestamp: NOW - 60_000 }));
    const c = planWorkout({ banks, levels: {}, history, minutes: 15, now: NOW, seed: 42 });
    const recent = new Set(a.map((x) => x.puzzleId));
    expect(c.filter((x) => recent.has(x.puzzleId) && !x.reused)).toEqual([]);
  });

  it('focused practice stays in one category near its level', () => {
    const plan = planPractice({ category: 'verbal', bank: banks.verbal!, levels: { verbal: { category: 'verbal', level: 4, changedAt: 0, floorDownWindows: 0 } }, history: [], now: NOW, seed: 1 });
    expect(plan).toHaveLength(10);
    expect(plan.every((x) => x.category === 'verbal')).toBe(true);
    expect(plan.filter((x) => x.level === 4).length).toBeGreaterThanOrEqual(3);
  });
});

describe('session flow with storage (memory repository)', () => {
  const lookupOf = (m: Map<string, Puzzle>) => (id: string) => m.get(id);

  it('saving the same position twice keeps one answer; the session advances and completes', async () => {
    const repo = memoryRepository();
    const items = banks.logical!.slice(0, 2);
    const m = new Map(items.map((p) => [p.id, p]));
    let s = session({ kind: 'practice', itemIds: items.map((p) => p.id) });
    await repo.put('sessions', s);
    const first = await saveAnswer(repo, s, items[0]!, 'correct', 2000, NOW, lookupOf(m));
    await saveAnswer(repo, s, items[0]!, 'correct', 2000, NOW + 1, lookupOf(m)); // repeated save of position 0
    expect(await sessionAnswers(repo, 's1')).toHaveLength(1);
    s = first.session;
    expect(s.position).toBe(1);
    expect(first.decision?.ruleId).toBe('insufficient');
    const done = await saveAnswer(repo, s, items[1]!, 'skip', 0, NOW + 2, lookupOf(m));
    expect(done.session.status).toBe('complete');
    expect(await sessionAnswers(repo, 's1')).toHaveLength(2);
    const score = await sessionScore(repo, done.session, lookupOf(m));
    expect(score.answers).toHaveLength(2);
    expect(score.score).not.toBeNull();
    expect((await repo.get('categoryStats', 'logical'))!.answered).toBe(1);
  });

  it('assessments make no level decisions until complete, then set baseline and floor', async () => {
    const repo = memoryRepository();
    const ids = assessmentItemIds(forms, 'B');
    let s = session({ form: 'B', itemIds: ids });
    for (const id of ids) {
      const res = await saveAnswer(repo, s, formPuzzles.get(id)!, 'correct', 3000, NOW + s.position, lookupOf(formPuzzles));
      expect(res.decision).toBeNull();
      s = res.session;
    }
    expect(s.status).toBe('complete');
    expect(await repo.count('levels')).toBe(0);
    await applyBaselines(repo, s, formPuzzles, NOW + 100);
    const levels = await repo.getAll('levels');
    expect(levels).toHaveLength(10);
    expect(levels.every((l) => l.level === 5 && l.floor === 4)).toBe(true);
  });

  it('resume never goes behind the answers already saved (crash between the two writes)', async () => {
    const repo = memoryRepository();
    const items = banks.math!.slice(0, 3);
    const s = session({ kind: 'workout', itemIds: items.map((p) => p.id) });
    await repo.put('sessions', s);
    await repo.put('answers', makeAnswer('s1', 0, items[0]!, 'wrong', 1000, NOW)); // answer saved, session not updated
    const fixed = await resumePosition(repo, s);
    expect(fixed.position).toBe(1);
    expect((await repo.get('sessions', 's1'))!.position).toBe(1);
  });

  it('workout levels move only with enough evidence (six answers at a level)', async () => {
    const repo = memoryRepository();
    const pool = banks.numerical!.filter((p) => p.difficulty === 2).slice(0, 6);
    const m = new Map(pool.map((p) => [p.id, p]));
    let s = session({ kind: 'workout', itemIds: pool.map((p) => p.id) });
    const rules: string[] = [];
    for (const p of pool) {
      const res = await saveAnswer(repo, s, p, 'correct', 1000, NOW + s.position * 1000, lookupOf(m));
      rules.push(res.decision!.ruleId);
      s = res.session;
    }
    expect(rules.slice(0, 5).every((r) => r === 'insufficient')).toBe(true);
    expect(rules[5]).toBe('up');
    expect((await repo.get('levels', 'numerical' as CategoryId))!.level).toBe(3);
    expect(s.decisions).toHaveLength(6);
  });
});
