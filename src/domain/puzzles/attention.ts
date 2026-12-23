// Attention task generators: differences, counting, scanning, matching,
// interference (colour words, arrows) and careful reading.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, type PuzzleDraft, type Template } from './draft';
import { ARROW_NAMES, gridCell, type AttentionSpec, type Grid } from './formats/attention';
import type { Rng } from './rng';

const CAT = 'attention' as const;
const TIME: Record<Level, number> = { 1: 30, 2: 40, 3: 45, 4: 50, 5: 60 };
const SIZE: Record<Level, number> = { 1: 4, 2: 5, 3: 5, 4: 6, 5: 7 };
// similar-looking symbol sets get harder with level
const SYMBOL_SETS: Record<Level, string[]> = {
  1: ['★', '●', '▲', '■'],
  2: ['★', '●', '▲', '■', '◆'],
  3: ['◐', '◑', '◒', '◓', '●'],
  4: ['b', 'd', 'p', 'q', 'o'],
  5: ['6', '9', '8', '0', '3'],
};
const COLOURS = ['red', 'blue', 'green', 'yellow'];
const SHAPES = ['circle', 'square', 'triangle'];

function numericOptions(rng: Rng, answer: number, n = 4): string[] {
  const near = [-3, -2, -1, 1, 2, 3].map((d) => answer + d).filter((x) => x >= 0);
  return makeOptions(rng, String(answer), rng.shuffle(near).map(String), n);
}
function fill(rng: Rng, size: number, symbols: string[]): Grid {
  return [...Array(size)].map(() => [...Array(size)].map(() => rng.pick(symbols)));
}
const countIn = (g: Grid, f: (s: string) => boolean) => g.flat().filter(f).length;

function draft(level: Level, subtype: string, template: string, question: string, spec: AttentionSpec, answer: string, options: string[] | undefined, how: string, steps: string[]): PuzzleDraft {
  return {
    category: CAT,
    subtype,
    template,
    difficulty: level,
    question,
    ...(options ? { options } : {}),
    correctAnswer: answer,
    explanation: [
      ...steps.map((t) => step(t)),
      step(`So the answer is ${answer}.`, { kind: 'attention-solve', input: { spec, options }, expected: answer }),
    ],
    solvingMethod: how,
    estimatedDifficulty: level,
    timeLimit: TIME[level],
    data: spec,
  };
}

// ---- spot the difference ----
function diffTemplate(q: 'count' | 'locate' | 'mirror-count'): Template {
  return {
    id: `diff-${q}`,
    category: CAT,
    subtype: 'find-difference',
    levels: q === 'locate' ? [1, 2, 3, 4] : q === 'count' ? [2, 3, 4, 5] : [4, 5],
    generate(rng, level) {
      const size = SIZE[level];
      const syms = SYMBOL_SETS[level];
      const a = fill(rng, size, syms);
      const base = q === 'mirror-count' ? a.map((row) => [...row].reverse()) : a.map((row) => [...row]);
      const k = q === 'locate' ? 1 : rng.int(1, Math.min(5, level + 1));
      const cells = rng.sample([...Array(size * size).keys()], k);
      const b = base.map((row) => [...row]);
      for (const i of cells) {
        const r = Math.floor(i / size);
        const c = i % size;
        b[r]![c] = rng.pick(syms.filter((s) => s !== base[r]![c]));
      }
      const spec: AttentionSpec = { kind: 'diff', a, b, q };
      if (q === 'locate') {
        const i = cells[0]!;
        const answer = gridCell(Math.floor(i / size), i % size);
        const others = [...Array(size * size).keys()].filter((x) => x !== i).map((x) => gridCell(Math.floor(x / size), x % size));
        const options = makeOptions(rng, answer, rng.shuffle(others), 4);
        return draft(level, 'find-difference', `diff-${q}`, 'The two grids are identical except for one square. Where is the difference?', spec, answer, options, 'Scan both grids row by row, comparing one square at a time.', []);
      }
      const question =
        q === 'count'
          ? 'How many squares differ between the two grids?'
          : 'The second grid should be the first grid flipped left to right. How many squares break that rule?';
      return draft(level, 'find-difference', `diff-${q}`, question, spec, String(k), numericOptions(rng, k), q === 'count' ? 'Compare square by square and keep a tally.' : 'Compare each square with the square in the mirrored position in the same row.', [`${k} square${k > 1 ? 's' : ''} differ${k > 1 ? '' : 's'}.`]);
    },
  };
}

// ---- counting in a grid ----
type CountQ = 'single' | 'pair' | 'conjunction' | 'not' | 'row-max';
function countTemplate(q: CountQ): Template {
  const levels: Record<CountQ, Level[]> = { single: [1, 2, 3], pair: [2, 3, 4], not: [2, 3, 4], conjunction: [3, 4, 5], 'row-max': [3, 4, 5] };
  return {
    id: `count-${q}`,
    category: CAT,
    subtype: 'symbol-count',
    levels: levels[q],
    generate(rng, level) {
      const size = SIZE[level];
      if (q === 'conjunction') {
        const symbols = SHAPES.flatMap((s) => COLOURS.slice(0, level >= 4 ? 4 : 3).map((c) => `${s}:${c}`));
        const grid = fill(rng, size, symbols);
        const target = rng.pick(symbols);
        const n = countIn(grid, (s) => s === target);
        const [shape, colour] = target.split(':');
        const spec: AttentionSpec = { kind: 'count', grid, q: { q: 'conjunction', target } };
        return draft(level, 'symbol-count', 'count-conjunction', `How many ${colour} ${shape}s are in the grid?`, spec, String(n), numericOptions(rng, n), 'Look for both features at once; ignore shapes that match only the colour or only the shape.', []);
      }
      const syms = SYMBOL_SETS[level];
      const grid = fill(rng, size, syms);
      const target = rng.pick(syms);
      if (q === 'row-max') {
        const per = grid.map((row) => row.filter((s) => s === target).length);
        const max = Math.max(...per);
        if (per.filter((x) => x === max).length !== 1) retry('tie for the most');
        const answer = `row ${per.indexOf(max) + 1}`;
        const spec: AttentionSpec = { kind: 'count', grid, q: { q: 'row-max', target } };
        const options = makeOptions(rng, answer, grid.map((_, i) => `row ${i + 1}`), 4);
        return draft(level, 'symbol-count', 'count-row-max', `Which row contains the most ${target}?`, spec, answer, options, 'Count the target in each row separately, then compare.', [`Counts per row: ${per.join(', ')}.`]);
      }
      if (q === 'pair') {
        const other = rng.pick(syms.filter((s) => s !== target));
        const n = countIn(grid, (s) => s === target || s === other);
        const spec: AttentionSpec = { kind: 'count', grid, q: { q: 'pair', targets: [target, other] } };
        return draft(level, 'symbol-count', 'count-pair', `How many ${target} and ${other} are there altogether?`, spec, String(n), numericOptions(rng, n), 'Count both symbols in one pass, row by row.', []);
      }
      const n = countIn(grid, (s) => (q === 'not' ? s !== target : s === target));
      const spec: AttentionSpec = { kind: 'count', grid, q: q === 'not' ? { q: 'not', target } : { q: 'single', target } };
      return draft(level, 'symbol-count', `count-${q}`, q === 'not' ? `How many symbols are NOT ${target}?` : `How many ${target} are in the grid?`, spec, String(n), numericOptions(rng, n), q === 'not' ? 'Count the target and subtract from the total, or count the others directly.' : 'Scan row by row and keep a tally.', []);
    },
  };
}

// ---- rows ----
function rowTemplate(q: 'sequence' | 'between'): Template {
  return {
    id: `row-${q}`,
    category: CAT,
    subtype: 'symbol-row',
    levels: [2, 3, 4, 5],
    generate(rng, level) {
      const syms = SYMBOL_SETS[Math.min(level, 4) as Level];
      const len = 10 + level * 3;
      if (q === 'sequence') {
        const row = [...Array(len)].map(() => rng.pick(syms));
        const [first, second] = rng.sample(syms, 2) as [string, string];
        let n = 0;
        for (let i = 0; i + 1 < row.length; i++) if (row[i] === first && row[i + 1] === second) n++;
        if (n === 0) retry('no occurrences');
        const spec: AttentionSpec = { kind: 'row', row, q: { q: 'sequence', first, second } };
        return draft(level, 'symbol-row', 'row-sequence', `How many times is ${first} immediately followed by ${second}? ${row.join(' ')}`, spec, String(n), numericOptions(rng, n), 'Stop at every first symbol and check only its right-hand neighbour.', []);
      }
      const [target, bound] = rng.sample(syms, 2) as [string, string];
      const rest = syms.filter((s) => s !== bound);
      const row = [...Array(len)].map(() => rng.pick(rest));
      const i = rng.int(0, Math.floor(len / 3));
      const j = rng.int(Math.ceil((2 * len) / 3), len - 1);
      row[i] = bound;
      row[j] = bound;
      const n = row.slice(i + 1, j).filter((s) => s === target).length;
      const spec: AttentionSpec = { kind: 'row', row, q: { q: 'between', target, bound } };
      return draft(level, 'symbol-row', 'row-between', `There are exactly two ${bound} in this row. How many ${target} lie between them? ${row.join(' ')}`, spec, String(n), numericOptions(rng, n), 'Find both boundary symbols first, then count only inside them.', []);
    },
  };
}

// ---- exact matching ----
const MATCH_CHARS: Record<Level, string> = { 1: 'ABCDEFGHJK', 2: 'ABCDEFGHJK23456789', 3: 'BDPQRO0869', 4: 'MNWVHK1lI7', 5: 'O0QDCGB8S5' };
function matchTemplate(mode: 'exact' | 'reverse'): Template {
  return {
    id: `match-${mode}`,
    category: CAT,
    subtype: 'string-match',
    levels: mode === 'exact' ? [1, 2, 3, 4, 5] : [3, 4, 5],
    generate(rng, level) {
      const chars = MATCH_CHARS[level].split('');
      const len = 4 + level;
      const target = [...Array(len)].map(() => rng.pick(chars)).join('');
      const answer = mode === 'exact' ? target : [...target].reverse().join('');
      const near = [...Array(8)].map(() => {
        const s = answer.split('');
        const i = rng.int(0, len - 1);
        if (rng.bool() && i + 1 < len) [s[i], s[i + 1]] = [s[i + 1]!, s[i]!];
        else s[i] = rng.pick(chars.filter((c) => c !== s[i]));
        return s.join('');
      });
      if (mode === 'reverse') near.push(target);
      const options = makeOptions(rng, answer, rng.shuffle(near), level >= 4 ? 5 : 4);
      const spec: AttentionSpec = { kind: 'match', target, mode };
      return draft(level, 'string-match', `match-${mode}`, mode === 'exact' ? `Which option is exactly the same as ${target}?` : `Which option is ${target} written backwards?`, spec, answer, options, 'Compare one character at a time from the left; reject an option at its first mismatch.', []);
    },
  };
}

// ---- scanning ----
function scanTemplate(q: 'odd-one' | 'missing' | 'duplicate'): Template {
  return {
    id: `scan-${q}`,
    category: CAT,
    subtype: 'visual-scan',
    levels: q === 'odd-one' ? [1, 2, 3, 4, 5] : [2, 3, 4, 5],
    generate(rng, level) {
      const size = SIZE[level];
      if (q === 'odd-one') {
        const [main, odd] = rng.sample(SYMBOL_SETS[level], 2) as [string, string];
        const grid: Grid = [...Array(size)].map(() => [...Array(size)].map(() => main));
        const r = rng.int(0, size - 1);
        const c = rng.int(0, size - 1);
        grid[r]![c] = odd;
        const answer = gridCell(r, c);
        const others = [...Array(size * size).keys()].map((x) => gridCell(Math.floor(x / size), x % size)).filter((x) => x !== answer);
        const spec: AttentionSpec = { kind: 'scan', grid, q: 'odd-one' };
        return draft(level, 'visual-scan', 'scan-odd-one', 'Every symbol is the same except one. Where is it?', spec, answer, makeOptions(rng, answer, rng.shuffle(others), 4), 'Sweep the grid in rows; a different shape stands out more when you do not fixate.', []);
      }
      const n = size * size - (q === 'missing' ? 0 : 1);
      // numbers 1..n+? : for "missing" one of 1..N is absent; for "duplicate" one appears twice
      const N = q === 'missing' ? n + 1 : n;
      const nums = [...Array(N).keys()].map((x) => x + 1);
      const special = rng.pick(nums);
      const cells = q === 'missing' ? nums.filter((x) => x !== special) : [...nums, special];
      const shuffled = rng.shuffle(cells).map(String);
      const grid: Grid = [...Array(size)].map((_, r) => shuffled.slice(r * size, r * size + size));
      const spec: AttentionSpec = { kind: 'scan', grid, q };
      const question = q === 'missing' ? `The grid holds every number from 1 to ${N} except one. Which number is missing?` : `The grid holds every number from 1 to ${N}, and one of them twice. Which number appears twice?`;
      return draft(level, 'visual-scan', `scan-${q}`, question, spec, String(special), numericOptions(rng, special), 'Search for the numbers in order (1, 2, 3, …) rather than reading the grid at random.', []);
    },
  };
}

// ---- colour-word interference ----
function stroopTemplate(q: 'congruent' | 'ink'): Template {
  return {
    id: `stroop-${q}`,
    category: CAT,
    subtype: 'colour-word',
    levels: [2, 3, 4, 5],
    generate(rng, level) {
      const len = 5 + level * 2;
      const items = [...Array(len)].map(() => ({ word: rng.pick(COLOURS), ink: rng.pick(COLOURS) }));
      if (q === 'congruent') {
        const n = items.filter((x) => x.word === x.ink).length;
        const spec: AttentionSpec = { kind: 'stroop', items, q: { q: 'congruent' } };
        return draft(level, 'colour-word', 'stroop-congruent', 'Each colour word is printed in an ink colour. How many words are printed in the colour they name?', spec, String(n), numericOptions(rng, n), 'For each word, ignore its meaning first and name the ink; then compare.', []);
      }
      const ink = rng.pick(COLOURS);
      const n = items.filter((x) => x.ink === ink).length;
      const spec: AttentionSpec = { kind: 'stroop', items, q: { q: 'ink', ink } };
      return draft(level, 'colour-word', 'stroop-ink', `How many words are printed in ${ink} ink (whatever the word says)?`, spec, String(n), numericOptions(rng, n), 'Look only at the ink colour and ignore what the word says.', []);
    },
  };
}

// ---- arrows ----
const ARROWS = Object.keys(ARROW_NAMES);
function flankerTemplate(q: 'middle' | 'count'): Template {
  return {
    id: `flanker-${q}`,
    category: CAT,
    subtype: 'arrows',
    levels: q === 'middle' ? [1, 2, 3] : [3, 4, 5],
    generate(rng, level) {
      if (q === 'middle') {
        const width = level === 1 ? 5 : 7;
        const flank = rng.pick(ARROWS);
        const middle = rng.pick(ARROWS.filter((a) => a !== flank));
        const row = [...Array(width)].map((_, i) => (i === (width - 1) / 2 ? middle : level === 3 && rng.bool(0.3) ? rng.pick(ARROWS) : flank)).join('');
        const answer = ARROW_NAMES[middle]!;
        const spec: AttentionSpec = { kind: 'flanker', rows: [row], q: { q: 'middle' } };
        return draft(level, 'arrows', 'flanker-middle', `Which way does the middle arrow point? ${row}`, spec, answer, rng.shuffle(Object.values(ARROW_NAMES)), 'Fix your eyes on the centre and ignore the arrows around it.', []);
      }
      const rows = [...Array(level)].map(() => [...Array(7)].map(() => rng.pick(ARROWS)).join(''));
      const arrow = rng.pick(ARROWS);
      const n = rows.join('').split('').filter((ch) => ch === arrow).length;
      const spec: AttentionSpec = { kind: 'flanker', rows, q: { q: 'count', arrow } };
      return draft(level, 'arrows', 'flanker-count', `How many arrows point ${ARROW_NAMES[arrow]}? ${rows.join(' / ')}`, spec, String(n), numericOptions(rng, n), 'Count one direction only, row by row.', []);
    },
  };
}

// ---- first difference ----
const compareTemplate: Template = {
  id: 'compare-first-diff',
  category: CAT,
  subtype: 'compare-strings',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const chars = MATCH_CHARS[level].split('');
    const len = 6 + level * 2;
    const a = [...Array(len)].map(() => rng.pick(chars));
    const b = [...a];
    const pos = rng.int(1, len - 1);
    b[pos] = rng.pick(chars.filter((c) => c !== a[pos]));
    if (level >= 4 && pos + 2 < len) b[pos + 2] = rng.pick(chars.filter((c) => c !== a[pos + 2]));
    const spec: AttentionSpec = { kind: 'compare', a: a.join(''), b: b.join('') };
    const answer = String(pos + 1);
    const options = makeOptions(rng, answer, [pos, pos + 2, pos + 3, pos - 1].filter((x) => x >= 1 && x <= len).map(String), 4);
    return draft(level, 'compare-strings', 'compare-first-diff', `At which position (counting from 1) do these two strings first differ? ${a.join('')} and ${b.join('')}`, spec, answer, options, 'Move along both strings together, one character at a time.', []);
  },
};

// ---- careful reading ----
const TEXT_WORDS = ['apple', 'every', 'little', 'stone', 'under', 'open', 'river', 'island', 'orange', 'yellow', 'eagle', 'table', 'umbrella', 'window', 'idea', 'garden', 'ocean', 'forest', 'evening', 'basket', 'animal', 'sugar', 'ink', 'bottle'];
function textTemplate(q: 'letter' | 'vowel-start'): Template {
  return {
    id: `text-${q}`,
    category: CAT,
    subtype: 'text-scan',
    levels: [2, 3, 4, 5],
    generate(rng, level) {
      const words = [...Array(6 + level * 2)].map(() => rng.pick(TEXT_WORDS));
      const text = words.join(' ');
      if (q === 'letter') {
        const letter = rng.pick(['e', 'a', 'o', 't', 'r', 'l']);
        const n = text.split('').filter((ch) => ch === letter).length;
        const spec: AttentionSpec = { kind: 'text', text, q: { q: 'letter', letter } };
        return draft(level, 'text-scan', 'text-letter', `How many times does the letter "${letter}" appear? ${text}`, spec, String(n), numericOptions(rng, n), 'Read letter by letter rather than word by word; skimming hides repeats.', []);
      }
      const n = words.filter((w) => 'aeiou'.includes(w[0]!)).length;
      const spec: AttentionSpec = { kind: 'text', text, q: { q: 'vowel-start' } };
      return draft(level, 'text-scan', 'text-vowel-start', `How many words begin with a vowel (a, e, i, o, u)? ${text}`, spec, String(n), numericOptions(rng, n), 'Look only at the first letter of each word.', []);
    },
  };
}

export const ATTENTION_TEMPLATES: Template[] = [
  diffTemplate('locate'),
  diffTemplate('count'),
  diffTemplate('mirror-count'),
  ...(['single', 'pair', 'conjunction', 'not', 'row-max'] as CountQ[]).map(countTemplate),
  rowTemplate('sequence'),
  rowTemplate('between'),
  matchTemplate('exact'),
  matchTemplate('reverse'),
  scanTemplate('odd-one'),
  scanTemplate('missing'),
  scanTemplate('duplicate'),
  stroopTemplate('congruent'),
  stroopTemplate('ink'),
  flankerTemplate('middle'),
  flankerTemplate('count'),
  compareTemplate,
  textTemplate('letter'),
  textTemplate('vowel-start'),
];
