import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generatePuzzle, TEMPLATES } from '@/domain/puzzles/engine';
import { createRng } from '@/domain/puzzles/rng';
import { CUBE_NETS } from '@/domain/puzzles/spatial';
import type { CategoryId, Puzzle } from '@/domain/types';
import { LEXICON } from '@/domain/lexicon';
import { evaluate } from '@/domain/validation/expr';
import { rollNet } from '@/domain/validation/solvers/spatial';
import type { PuzzleLike } from '@/domain/validation/types';
import { validatePuzzle } from '@/domain/validation/validate';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ALL: CategoryId[] = ['logical', 'numerical', 'pattern', 'memory', 'spatial', 'verbal', 'attention', 'math', 'critical', 'speed'];

function loadBank(category: CategoryId): Puzzle[] {
  const file = JSON.parse(readFileSync(path.join(ROOT, 'content', 'bank', `${category}.json`), 'utf8')) as {
    format: string;
    version: number;
    category: string;
    puzzles: Puzzle[];
  };
  expect(file.format).toBe('brainforge-bank');
  expect(file.version).toBe(1);
  expect(file.category).toBe(category);
  return file.puzzles;
}

const clone = <T>(x: T): T => structuredClone(x);
const find = (category: CategoryId, idPart: string) => {
  const p = loadBank(category).find((x) => x.id.includes(idPart));
  if (!p) throw new Error(`no bank puzzle matching ${idPart}`);
  return clone(p) as PuzzleLike & Puzzle;
};

describe('expression checker', () => {
  it('follows precedence, unary minus and right-associative powers', () => {
    expect(evaluate('2 + 3 * 4')).toBe(14);
    expect(evaluate('(2 + 3) * 4')).toBe(20);
    expect(evaluate('-3^2')).toBe(-9);
    expect(evaluate('2^3^2')).toBe(512);
    expect(evaluate('10 − 4 − 3')).toBe(3);
    expect(evaluate('12 ÷ 4 × 3')).toBe(9);
    expect(evaluate('x*2 + (-1)', { x: 5 })).toBe(9);
    expect(evaluate('★ + ●', { '★': 3, '●': 4 })).toBe(7);
  });
  it('rejects malformed input instead of guessing', () => {
    expect(() => evaluate('2 +')).toThrow();
    expect(() => evaluate('2 3')).toThrow();
    expect(() => evaluate('(2')).toThrow();
    expect(() => evaluate('y + 1')).toThrow();
    expect(() => evaluate('1 / 0')).toThrow();
  });
});

describe('validator rejects deliberately broken puzzles', () => {
  it('accepts the untouched originals (control)', () => {
    for (const id of ['numerical-arith-L1', 'logical-order-who-at-L3', 'memory-sequence-not-shown-L3', 'spatial-piece-fit-L3', 'pattern-matrix-L3']) {
      const p = find(id.split('-')[0] as CategoryId, id);
      expect(validatePuzzle(p).errors).toEqual([]);
    }
  });

  it('rejects a wrong answer key in every category', () => {
    for (const category of ALL) {
      const p = clone(loadBank(category).find((x) => x.options && x.options.length >= 3)!);
      p.correctAnswer = p.options!.find((o) => o !== p.correctAnswer)!;
      const res = validatePuzzle(p);
      expect(res.ok, category).toBe(false);
      expect(res.errors.join(' '), category).toMatch(/differs from key|explanation ends at/);
    }
  });

  it('rejects a key that is not among the options', () => {
    const p = find('numerical', 'numerical-geometric-L2');
    p.correctAnswer = '999999';
    expect(validatePuzzle(p).errors.join(' ')).toMatch(/not one of the options/);
  });

  it('rejects a sequence that two different rules continue differently', () => {
    // 1, 2, 4, 8, 16 doubles (next 32) but also adds its own digit sum each time (next 23).
    const p = find('numerical', 'numerical-arith-L1');
    p.data = { kind: 'seq', terms: [1, 2, 4, 8, 16] };
    p.options = ['32', '23', '30', '24'];
    p.correctAnswer = '32';
    p.explanation = [{ text: 'Doubling.', check: { kind: 'expr', input: { expr: '16*2' }, expected: 32 } }];
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/ambiguous: rules disagree/);
    expect(res.errors.join(' ')).toMatch(/more than one valid answer/);
    // removing the second answer from the options does not hide the ambiguity
    const q = { ...p, options: ['32', '31', '30', '24'] };
    expect(validatePuzzle(q).errors.join(' ')).toMatch(/ambiguous/);
  });

  it('rejects an odd-one-out where two numbers each stand out', () => {
    const q = find('numerical', 'numerical-odd-prime-L2');
    // 9 is the only non-prime, but 2 is the only even number: both are defensible.
    q.data = { kind: 'odd', numbers: [2, 3, 5, 7, 9] };
    q.options = ['2', '3', '5', '7', '9'];
    q.correctAnswer = '9';
    const res = validatePuzzle(q);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/more than one valid answer|ambiguous/);
  });
  it('rejects a syllogism with two valid conclusions', () => {
    const p = find('logical', 'logical-syllogism-L3');
    const terms = ['daxes', 'wugs', 'feps'];
    p.data = {
      kind: 'syllogism',
      terms,
      premises: [
        { q: 'all', s: 0, p: 1 },
        { q: 'all', s: 1, p: 2 },
      ],
      options: {
        'All daxes are feps.': { q: 'all', s: 0, p: 2 },
        'Some feps are daxes.': { q: 'some', s: 2, p: 0 },
        'No daxes are feps.': { q: 'no', s: 0, p: 2 },
        'All feps are daxes.': { q: 'all', s: 2, p: 0 },
      },
    };
    p.options = Object.keys((p.data as { options: object }).options);
    p.correctAnswer = 'All daxes are feps.';
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/more than one valid answer/);
  });

  it('rejects an ordering puzzle whose clues do not settle the answer', () => {
    const p = find('logical', 'logical-order-who-at-L3');
    const spec = p.data as { constraints: unknown[] };
    spec.constraints = spec.constraints.slice(0, 1);
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/ambiguous|more than one valid answer/);
  });

  it('rejects a memory question with two unseen options', () => {
    const p = find('memory', 'memory-sequence-not-shown-L3');
    const spec = p.data as { items: string[] };
    const seen = p.options!.filter((o) => spec.items.includes(o));
    p.options = [...p.options!.filter((o) => o !== seen[0]), 'zzzunseen'];
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/more than one valid answer/);
  });

  it('rejects a spatial puzzle where a mirror image is also a rotation', () => {
    const p = find('spatial', 'spatial-any-rotation-L1');
    // a symmetric T-tetromino: its mirror image equals itself, so two options fit
    p.data = { kind: 'mental-rotation', shape: '0,0;0,1;0,2;1,1' };
    p.options = ['0,0;0,1;0,2;1,1', '0,1;1,0;1,1;2,1', '0,0;1,0;2,0;2,1', '0,0;0,1;1,0;2,0'];
    p.correctAnswer = '0,0;0,1;0,2;1,1';
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/more than one valid answer/);
  });

  it('rejects a pattern puzzle with a duplicated option', () => {
    const p = find('pattern', 'pattern-matrix-L3');
    p.options = [p.correctAnswer, p.correctAnswer, ...p.options!.filter((o) => o !== p.correctAnswer).slice(0, 2)];
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/duplicate options|more than one valid answer/);
  });

  it('rejects an explanation that does not reach the answer', () => {
    const p = find('numerical', 'numerical-arith-L1');
    const last = p.explanation[p.explanation.length - 1]!;
    last.check = { ...last.check!, expected: Number(p.correctAnswer) + 1 };
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/explanation ends at|recomputes to/);
  });

  it('rejects an explanation with a false intermediate step', () => {
    const p = find('numerical', 'numerical-quadratic-L3');
    const first = p.explanation[0]!;
    first.check = { ...first.check!, expected: [1, 2, 3, 4, 5] };
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/explanation step 1 claims/);
  });

  it('rejects a logic explanation that claims a wrong conclusion follows', () => {
    const p = find('logical', 'logical-propositional-L2');
    const step0 = p.explanation[0]!;
    step0.check = { ...step0.check!, expected: true }; // claims a distractor follows
    expect(validatePuzzle(p).errors.join(' ')).toMatch(/explanation step 1 claims true but recomputes to false/);
  });

  it('rejects an explanation whose last step has no check', () => {
    const p = find('spatial', 'spatial-compass-quarter-L1');
    p.explanation = [{ text: 'Trust me.' }];
    expect(validatePuzzle(p).errors.join(' ')).toMatch(/last explanation step has no check/);
  });

  it('rejects an anagram that spells two words of its category', () => {
    const p = find('verbal', 'verbal-anagram-L2');
    p.data = { kind: 'anagram', scrambled: 'NOLEM', category: 'fruit' };
    p.options = ['lemon', 'melon', 'apple', 'grape'];
    p.correctAnswer = 'lemon';
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/ambiguous|more than one valid answer/);
  });

  it('rejects an attention count whose key was miscounted', () => {
    const p = find('attention', 'attention-count-pair-L2');
    const spec = p.data as { grid: string[][] };
    spec.grid[0]![0] = spec.grid[0]![0] === '●' ? '★' : '●'; // one symbol changed, key not updated
    expect(validatePuzzle(p).ok).toBe(false);
  });

  it('rejects a word problem whose givens no longer match the key', () => {
    const p = find('math', 'math-percent-of-L1');
    (p.data as { p: Record<string, number> }).p.pct = 10;
    expect(validatePuzzle(p).errors.join(' ')).toMatch(/differs from key|no valid answer|explanation/);
  });

  it('rejects a diagnosis that two causes explain equally well', () => {
    const p = find('critical', 'critical-diagnose-L2');
    p.data = {
      kind: 'diagnose',
      factors: ['salad', 'fish', 'rice', 'curry'],
      cases: [
        { name: 'Asha', present: ['fish', 'rice'], affected: true },
        { name: 'Ben', present: ['salad'], affected: false },
        { name: 'Chen', present: ['fish', 'rice', 'curry'], affected: true },
      ],
    };
    p.correctAnswer = 'fish';
    expect(validatePuzzle(p).errors.join(' ')).toMatch(/more than one valid answer/);
  });

  it('rejects a missing-operator item that two signs complete', () => {
    const p = find('speed', 'speed-operator-L1');
    p.data = { kind: 'operator', n: { a: 2, b: 2, r: 4 } };
    p.correctAnswer = '+';
    const res = validatePuzzle(p);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/ambiguous|more than one valid answer/);
  });

  it('rejects unknown subtypes and bad metadata', () => {
    const p = find('numerical', 'numerical-arith-L1');
    expect(validatePuzzle({ ...p, subtype: 'nope' }).errors.join(' ')).toMatch(/no solver/);
    expect(validatePuzzle({ ...p, difficulty: 7 }).errors.join(' ')).toMatch(/difficulty/);
  });
});

describe('frozen bank (all ten categories)', () => {
  for (const category of ALL) {
    describe(category, () => {
      const bank = loadBank(category);

      it('every puzzle re-validates independently and keeps its signature', () => {
        const failures: string[] = [];
        for (const p of bank) {
          expect(p.validationStatus).toBe('validated');
          expect(p.category).toBe(category);
          const res = validatePuzzle(p);
          if (!res.ok) failures.push(`${p.id}: ${res.errors.join('; ')}`);
          else if (res.signature !== p.signature) failures.push(`${p.id}: signature ${res.signature} != stored ${p.signature}`);
        }
        expect(failures).toEqual([]);
      });

      it('has at least 20 puzzles with distinct structural signatures', () => {
        const sigs = new Set(bank.map((p) => p.signature));
        expect(sigs.size).toBeGreaterThanOrEqual(20);
      });

      it('spreads across subtypes and all five levels', () => {
        expect(new Set(bank.map((p) => p.subtype)).size).toBeGreaterThanOrEqual(3);
        for (const level of [1, 2, 3, 4, 5]) expect(bank.some((p) => p.difficulty === level), `level ${level}`).toBe(true);
      });

      it('has unique ids and complete schema fields', () => {
        expect(new Set(bank.map((p) => p.id)).size).toBe(bank.length);
        for (const p of bank) {
          for (const field of ['id', 'category', 'subtype', 'question', 'correctAnswer', 'solvingMethod', 'signature'] as const) {
            expect(typeof p[field], `${p.id}.${field}`).toBe('string');
          }
          expect(p.explanation.length).toBeGreaterThan(0);
          expect(p.estimatedDifficulty).toBeGreaterThanOrEqual(1);
        }
      });
    });
  }

  it('has at least 200 distinct structures across all categories, each counted once', () => {
    const all = ALL.flatMap(loadBank);
    const sigs = new Set(all.map((p) => p.signature));
    expect(sigs.size).toBeGreaterThanOrEqual(200);
    // a signature belongs to exactly one category
    const owner = new Map<string, string>();
    for (const p of all) {
      expect(owner.get(p.signature) ?? p.category, p.signature).toBe(p.category);
      owner.set(p.signature, p.category);
    }
  });
});

describe('structural duplicate detection', () => {
  it('gives the same signature to puzzles that differ only in numbers or wording', () => {
    // Re-rolling a template changes the numbers and words; the structure (and so the
    // signature) must mostly stay put, or the 200-structure count would be inflated.
    const misses: string[] = [];
    for (const category of ALL) {
      for (const t of TEMPLATES[category]) {
        const level = t.levels[0]!;
        const made = [11, 12, 13, 14, 15, 16].map((s) => generatePuzzle(t, level, s).puzzle).filter((p) => p !== null);
        const questions = new Set(made.map((p) => p.question)).size;
        const sigs = new Set(made.map((p) => p.signature)).size;
        if (questions > 2 && !(sigs < questions)) misses.push(`${category}/${t.id}: ${questions} questions, ${sigs} signatures`);
      }
    }
    expect(misses).toEqual([]);
  });

  it('counts a re-numbered copy of a bank puzzle once', () => {
    const bank = loadBank('math');
    const original = bank.find((p) => p.id.includes('math-percent-of-L1'))!;
    const copy = generatePuzzle(TEMPLATES.math.find((t) => t.id === 'percent-of')!, 1, 999).puzzle!;
    expect(copy.question).not.toBe(original.question);
    expect(copy.signature).toBe(original.signature);
    const sigs = new Set([...bank, copy].map((p) => p.signature));
    expect(sigs.size).toBe(new Set(bank.map((p) => p.signature)).size);
  });

  it('gives different signatures to different structures in the same category', () => {
    const sig = (id: string) => loadBank(id.split('-')[0] as CategoryId).find((p) => p.id.includes(id))!.signature;
    expect(sig('critical-route-shortest-L2')).not.toBe(sig('critical-route-via-L4'));
    expect(sig('speed-add-L1')).not.toBe(sig('speed-subtract-L1'));
    expect(sig('math-percent-of-L1')).not.toBe(sig('math-percent-change-L2'));
  });
});

describe('bundled lexicon', () => {
  it('puts every category word in exactly one category', () => {
    const seen = new Map<string, string>();
    for (const c of LEXICON.categories) {
      for (const w of c.words) {
        expect(seen.get(w), `${w} in ${seen.get(w)} and ${c.name}`).toBeUndefined();
        seen.set(w, c.name);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(100);
  });

  it('keeps synonym groups apart from their opposites and from each other', () => {
    const owner = new Map<string, number>();
    LEXICON.concepts.forEach((c, i) => {
      for (const w of c.words) {
        expect(c.opposite, w).not.toContain(w);
        expect(owner.get(w), w).toBeUndefined();
        owner.set(w, i);
      }
    });
  });

  it('has category parents that exist and a recorded licence', () => {
    const names = new Set(LEXICON.categories.map((c) => c.name));
    // a parent is a grouping label ("animal") over at least two word categories, never a word category itself
    for (const c of LEXICON.categories) {
      if (!c.parent) continue;
      expect(names.has(c.parent), c.parent).toBe(false);
      expect(LEXICON.categories.filter((d) => d.parent === c.parent).length, c.parent).toBeGreaterThanOrEqual(2);
    }
    const licence = readFileSync(path.join(ROOT, 'content', 'lexicon', 'LICENSE.md'), 'utf8');
    expect(licence).toMatch(/Licence:/);
    expect(licence).toMatch(/original work/);
  });
});

describe('generators at play time', () => {
  it('every template produces a validated puzzle at every level it supports, for several seeds', () => {
    const failures: string[] = [];
    for (const category of ALL) {
      for (const t of TEMPLATES[category]!) {
        for (const level of t.levels) {
          for (const seed of [101, 202]) {
            const { puzzle, stats } = generatePuzzle(t, level, seed);
            if (!puzzle) failures.push(`${t.id} L${level} seed ${seed}: ${stats.lastErrors.join('; ')}`);
            else expect(puzzle.validationStatus).toBe('runtime-validated');
          }
        }
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('is deterministic for a given seed', () => {
    const t = TEMPLATES.logical![0]!;
    const a = generatePuzzle(t, 3, 42).puzzle;
    const b = generatePuzzle(t, 3, 42).puzzle;
    expect(a).toEqual(b);
    const r1 = createRng(7);
    const r2 = createRng(7);
    expect([r1.next(), r1.next()]).toEqual([r2.next(), r2.next()]);
  });
});

describe('cube-net folding (validator side)', () => {
  type C = [number, number];
  const norm = (cs: C[]): C[] => {
    const mr = Math.min(...cs.map((c) => c[0]));
    const mc = Math.min(...cs.map((c) => c[1]));
    return cs.map(([r, c]) => [r - mr, c - mc] as C).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  };
  const enc = (cs: C[]) => norm(cs).map((c) => c.join(',')).join(';');
  const canon = (cs: C[]) => {
    const forms: string[] = [];
    let cur = cs;
    for (let i = 0; i < 4; i++) {
      cur = cur.map(([r, c]) => [c, -r] as C);
      forms.push(enc(cur), enc(cur.map(([r, c]) => [r, -c] as C)));
    }
    return forms.sort()[0]!;
  };

  it('folds all 11 known cube nets', () => {
    for (const net of CUBE_NETS) expect(rollNet(norm(net as C[]))).not.toBeNull();
  });

  it('finds exactly 11 foldable shapes among all 35 free hexominoes', () => {
    let level = new Set([enc([[0, 0]])]);
    for (let size = 2; size <= 6; size++) {
      const next = new Set<string>();
      for (const s of level) {
        const cells = s.split(';').map((p) => p.split(',').map(Number) as C);
        for (const [r, c] of cells) {
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as C[]) {
            const n: C = [r + dr, c + dc];
            if (cells.some((x) => x[0] === n[0] && x[1] === n[1])) continue;
            next.add(canon([...cells, n]));
          }
        }
      }
      level = next;
    }
    expect(level.size).toBe(35);
    const foldable = [...level].filter((s) => rollNet(norm(s.split(';').map((p) => p.split(',').map(Number) as C))) !== null);
    expect(foldable.length).toBe(11);
  });
});

describe('independence of the validator', () => {
  it('no validation file imports generator code (only shared formats)', () => {
    const dir = path.join(ROOT, 'src', 'domain', 'validation');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(5);
    const bad: string[] = [];
    for (const f of files) {
      const src = readFileSync(path.join(dir, f), 'utf8');
      for (const m of src.matchAll(/from '([^']+)'/g)) {
        const spec = m[1]!;
        if (/domain\/puzzles|\.\.\/puzzles/.test(spec) && !/puzzles\/formats\//.test(spec)) bad.push(`${f}: ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
