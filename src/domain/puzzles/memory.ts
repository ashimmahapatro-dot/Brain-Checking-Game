// Memory task generators. The study material is shown first and hidden before
// the question appears; the UI enforces the timing in data.perItemMs / studyMs.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import { encodeCellsExact, type Cell } from './formats/cells';
import {
  cellLabel,
  joinItems,
  pairLabel,
  positionLabel,
  type GridMemory,
  type LayoutMemory,
  type PairMemory,
  type SequenceMemory,
  type SequenceQuery,
} from './formats/memory';
import type { Rng } from './rng';

const CAT = 'memory' as const;
const DIGITS = '0123456789'.split('');
const LETTERS = 'BCDFGHJKLMNPRSTVWXZ'.split('');
export const WORDS = [
  'lamp', 'river', 'stone', 'cloud', 'apple', 'chair', 'bread', 'glove', 'tiger', 'piano', 'candle', 'mirror',
  'basket', 'ladder', 'pepper', 'rocket', 'button', 'garden', 'forest', 'window', 'bottle', 'pencil', 'carpet', 'violin',
];
const SYMBOLS = ['★', '●', '▲', '■', '◆', '♥', '♣', '♠', '✿', '☂', '☀', '☾'];

const SPAN: Record<Level, number> = { 1: 4, 2: 5, 3: 6, 4: 7, 5: 8 };
const PER_ITEM_MS: Record<Level, number> = { 1: 1200, 2: 1100, 3: 1000, 4: 900, 5: 800 };

type SeqKind = SequenceQuery['q'];
const SEQ_TASKS: { q: SeqKind; levels: Level[]; content: SequenceMemory['content'][] }[] = [
  { q: 'forward', levels: [1, 2, 3], content: ['digits', 'letters', 'words'] },
  { q: 'at-position', levels: [1, 2, 3], content: ['digits', 'letters', 'words'] },
  { q: 'not-shown', levels: [1, 2, 3, 4], content: ['words', 'letters'] },
  { q: 'came-first', levels: [2, 3, 4], content: ['words', 'letters'] },
  { q: 'position-of', levels: [2, 3, 4], content: ['words', 'letters', 'digits'] },
  { q: 'came-after', levels: [3, 4, 5], content: ['words', 'letters'] },
  { q: 'backward', levels: [3, 4, 5], content: ['digits', 'letters'] },
  { q: 'count-even', levels: [3, 4, 5], content: ['digits'] },
  { q: 'ascending', levels: [4, 5], content: ['digits'] },
  { q: 'odd-positions', levels: [4, 5], content: ['digits', 'letters'] },
  { q: 'plus-one', levels: [4, 5], content: ['digits'] },
];

function seqTemplate(task: (typeof SEQ_TASKS)[number]): Template {
  return {
    id: `sequence-${task.q}`,
    category: CAT,
    subtype: 'sequence-recall',
    levels: task.levels,
    generate(rng, level): PuzzleDraft {
      const content = rng.pick(task.content);
      // spans shrink a little for the heavier manipulation tasks
      const heavy = ['backward', 'ascending', 'odd-positions', 'plus-one'].includes(task.q);
      const span = Math.max(3, SPAN[level] - (heavy ? 1 : 0) - (content === 'words' ? 1 : 0));
      const pool = content === 'digits' ? DIGITS : content === 'letters' ? LETTERS : WORDS;
      const items = rng.sample(pool, span); // no repeats, so every position is unambiguous
      const unit = content === 'digits' ? 'digits' : content === 'letters' ? 'letters' : 'words';
      let query: SequenceQuery;
      let question: string;
      let answer: string;
      let options: string[] | undefined;
      let op = 'identity';
      switch (task.q) {
        case 'forward':
          query = { q: 'forward' };
          question = `Type the ${unit} in the order you saw them.`;
          answer = joinItems(items);
          break;
        case 'backward':
          query = { q: 'backward' };
          question = `Type the ${unit} in reverse order (last one first).`;
          answer = joinItems([...items].reverse());
          op = 'reverse';
          break;
        case 'ascending':
          query = { q: 'ascending' };
          question = 'Type the digits from smallest to largest.';
          answer = joinItems([...items].sort());
          op = 'sort-asc';
          break;
        case 'plus-one':
          query = { q: 'plus-one' };
          question = 'Type each digit plus one, in the order shown (9 becomes 0).';
          answer = joinItems(items.map((d) => String((Number(d) + 1) % 10)));
          op = 'plus-one';
          break;
        case 'odd-positions':
          query = { q: 'odd-positions' };
          question = `Type only the 1st, 3rd, 5th … ${unit}, in order.`;
          answer = joinItems(items.filter((_, i) => i % 2 === 0));
          op = 'odd-positions';
          break;
        case 'at-position': {
          const pos = rng.int(0, span - 1);
          query = { q: 'at-position', pos };
          question = `Which item was ${positionLabel(pos)} in the list?`;
          answer = items[pos]!;
          options = makeOptions(rng, answer, items.filter((x) => x !== answer));
          break;
        }
        case 'position-of': {
          const i = rng.int(0, span - 1);
          query = { q: 'position-of', item: items[i]! };
          question = `In which position was "${items[i]}"?`;
          answer = positionLabel(i);
          options = makeOptions(rng, answer, [...Array(span).keys()].filter((p) => p !== i).map(positionLabel));
          break;
        }
        case 'not-shown': {
          const unseen = rng.pick(pool.filter((x) => !items.includes(x)));
          query = { q: 'not-shown' };
          question = 'Which of these was NOT in the list?';
          answer = unseen;
          options = rng.shuffle([unseen, ...rng.sample(items, 3)]);
          break;
        }
        case 'came-first': {
          const chosen = rng.sample([...Array(span).keys()], 4).sort((a, b) => a - b);
          query = { q: 'came-first' };
          question = 'Which of these came earliest in the list?';
          answer = items[chosen[0]!]!;
          options = rng.shuffle(chosen.map((i) => items[i]!));
          break;
        }
        case 'came-after': {
          const i = rng.int(0, span - 2);
          query = { q: 'came-after', item: items[i]! };
          question = `Which item came straight after "${items[i]}"?`;
          answer = items[i + 1]!;
          options = makeOptions(rng, answer, items.filter((x) => x !== answer && x !== items[i]));
          break;
        }
        case 'count-even': {
          const n = items.filter((d) => Number(d) % 2 === 0).length;
          query = { q: 'count-even' };
          question = 'How many of the digits were even?';
          answer = String(n);
          const lo = Math.max(0, Math.min(n - rng.int(0, 3), span - 3));
          options = [0, 1, 2, 3].map((k) => String(lo + k));
          if (!options.includes(answer)) retry('answer outside option range');
          break;
        }
      }
      const spec: SequenceMemory = { kind: 'sequence', content, items, perItemMs: PER_ITEM_MS[level], query };
      return {
        category: CAT,
        subtype: 'sequence-recall',
        template: this.id,
        difficulty: level,
        question,
        ...(options ? { options } : {}),
        correctAnswer: answer,
        explanation: [
          step(`The list was: ${joinItems(items)}.`),
          step(`So the answer is ${answer}.`, op === 'identity' ? { kind: 'memory-answer', input: { spec, options }, expected: answer } : { kind: 'list-op', input: { op, items }, expected: answer }),
        ],
        solvingMethod: heavy ? 'Rehearse the list silently, then transform it one item at a time.' : 'Group the items into chunks of two or three and rehearse them.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// =============== Grid patterns ===============
const GRID_SIZE: Record<Level, number> = { 1: 3, 2: 4, 3: 4, 4: 5, 5: 5 };
const GRID_CELLS: Record<Level, number> = { 1: 3, 2: 4, 3: 5, 4: 6, 5: 7 };
const GRID_MS: Record<Level, number> = { 1: 3000, 2: 3000, 3: 2500, 4: 2500, 5: 2000 };

const keyOf = (c: Cell) => `${c[0]},${c[1]}`;
function allCells(n: number): Cell[] {
  const out: Cell[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out.push([r, c]);
  return out;
}
function moveOne(rng: Rng, cells: Cell[], n: number): Cell[] {
  const free = allCells(n).filter((c) => !cells.some((x) => keyOf(x) === keyOf(c)));
  const drop = rng.int(0, cells.length - 1);
  return [...cells.filter((_, i) => i !== drop), rng.pick(free)];
}

function gridTemplate(q: 'same-pattern' | 'mirror-pattern' | 'added-cell' | 'removed-cell', levels: Level[]): Template {
  return {
    id: `grid-${q}`,
    category: CAT,
    subtype: 'grid-recall',
    levels,
    generate(rng, level) {
      const n = GRID_SIZE[level];
      const k = GRID_CELLS[level];
      const cells = rng.sample(allCells(n), k);
      let query: GridMemory['query'];
      let question: string;
      let answer: string;
      let options: string[];
      if (q === 'same-pattern' || q === 'mirror-pattern') {
        const target = q === 'same-pattern' ? cells : cells.map((c) => [c[0], n - 1 - c[1]] as Cell);
        if (q === 'mirror-pattern' && encodeCellsExact(target) === encodeCellsExact(cells)) retry('symmetric pattern');
        answer = encodeCellsExact(target);
        const ds = [moveOne(rng, target, n), moveOne(rng, target, n), moveOne(rng, target, n), q === 'mirror-pattern' ? cells : moveOne(rng, target, n)].map(encodeCellsExact);
        options = makeOptions(rng, answer, ds);
        query = { q };
        question = q === 'same-pattern' ? 'Which grid shows the pattern you saw?' : 'Which grid shows the pattern you saw, flipped left to right?';
      } else if (q === 'added-cell') {
        const free = allCells(n).filter((c) => !cells.some((x) => keyOf(x) === keyOf(c)));
        const extra = rng.pick(free);
        const probe = rng.shuffle([...cells, extra]);
        query = { q, probe };
        question = 'One more square is lit now than before. Which one is new?';
        answer = cellLabel(extra);
        options = makeOptions(rng, answer, cells.map(cellLabel));
      } else {
        const gone = rng.int(0, k - 1);
        const probe = cells.filter((_, i) => i !== gone);
        query = { q, probe };
        question = 'One square that was lit is now dark. Which one?';
        answer = cellLabel(cells[gone]!);
        const unlit = allCells(n).filter((c) => !cells.some((x) => keyOf(x) === keyOf(c)));
        options = makeOptions(rng, answer, [...rng.sample(unlit, 2), ...rng.sample(probe, 2)].map(cellLabel));
      }
      const spec: GridMemory = { kind: 'grid', size: n, cells, studyMs: GRID_MS[level], query };
      return {
        category: CAT,
        subtype: 'grid-recall',
        template: this.id,
        difficulty: level,
        question,
        options,
        correctAnswer: answer,
        explanation: [
          step(`The lit squares were: ${cells.map(cellLabel).join('; ')}.`),
          step(`So the answer is ${q.endsWith('pattern') ? 'the grid that matches exactly' : answer}.`, { kind: 'memory-answer', input: { spec, options }, expected: answer }),
        ],
        solvingMethod: 'Look for a familiar shape or a path that links the lit squares.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// =============== Paired associates ===============
const PAIRS: Record<Level, number> = { 1: 4, 2: 4, 3: 5, 4: 6, 5: 6 };

function pairTemplate(q: PairMemory['query']['q'], levels: Level[]): Template {
  return {
    id: `pairs-${q}`,
    category: CAT,
    subtype: 'pair-recall',
    levels,
    generate(rng, level) {
      const m = PAIRS[level];
      const cues = rng.sample(SYMBOLS, m);
      const targets = rng.sample(WORDS, m);
      const pairs = cues.map((c, i) => [c, targets[i]!] as [string, string]);
      let query: PairMemory['query'];
      let question: string;
      let answer: string;
      let options: string[];
      const i = rng.int(0, m - 1);
      switch (q) {
        case 'cue-to-target':
          query = { q, cue: cues[i]! };
          question = `Which word was paired with ${cues[i]}?`;
          answer = targets[i]!;
          options = makeOptions(rng, answer, targets.filter((t) => t !== answer));
          break;
        case 'target-to-cue':
          query = { q, target: targets[i]! };
          question = `Which symbol was paired with "${targets[i]}"?`;
          answer = cues[i]!;
          options = makeOptions(rng, answer, cues.filter((c) => c !== answer));
          break;
        case 'which-pair': {
          query = { q };
          question = 'Which of these pairs did you see?';
          answer = pairLabel(pairs[i]!);
          const wrong: string[] = [];
          for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) if (a !== b) wrong.push(pairLabel([cues[a]!, targets[b]!]));
          options = makeOptions(rng, answer, wrong);
          break;
        }
        case 'pair-order':
          query = { q };
          question = 'Which pair was shown first?';
          answer = pairLabel(pairs[0]!);
          options = makeOptions(rng, answer, pairs.slice(1).map(pairLabel));
          break;
      }
      const spec: PairMemory = { kind: 'pairs', pairs, perPairMs: level <= 2 ? 2000 : level <= 4 ? 1600 : 1300, query };
      return {
        category: CAT,
        subtype: 'pair-recall',
        template: this.id,
        difficulty: level,
        question,
        options,
        correctAnswer: answer,
        explanation: [
          step(`The pairs were: ${pairs.map(pairLabel).join('; ')}.`),
          step(`So the answer is ${answer}.`, { kind: 'memory-answer', input: { spec, options }, expected: answer }),
        ],
        solvingMethod: 'Link each symbol and word with a quick mental picture.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// =============== Symbol layouts ===============
const LAYOUT: Record<Level, { n: number; k: number; ms: number }> = {
  1: { n: 3, k: 4, ms: 4500 },
  2: { n: 3, k: 4, ms: 4000 },
  3: { n: 3, k: 5, ms: 3500 },
  4: { n: 4, k: 6, ms: 3500 },
  5: { n: 4, k: 7, ms: 3000 },
};

function layoutTemplate(q: LayoutMemory['query']['q'], levels: Level[]): Template {
  return {
    id: `layout-${q}`,
    category: CAT,
    subtype: 'layout-recall',
    levels,
    generate(rng, level) {
      const { n, k, ms } = LAYOUT[level];
      const spots = rng.sample(allCells(n), k);
      const symbols = rng.sample(SYMBOLS, k);
      const grid: (string | null)[][] = [...Array(n)].map(() => Array<string | null>(n).fill(null));
      spots.forEach((c, i) => (grid[c[0]]![c[1]] = symbols[i]!));
      let query: LayoutMemory['query'];
      let question: string;
      let answer: string;
      let options: string[];
      const i = rng.int(0, k - 1);
      if (q === 'where-was') {
        query = { q, symbol: symbols[i]! };
        question = `Where was the ${symbols[i]}?`;
        answer = cellLabel(spots[i]!);
        options = makeOptions(rng, answer, spots.filter((_, j) => j !== i).map(cellLabel));
      } else if (q === 'what-was-at') {
        query = { q, cell: spots[i]! };
        question = `Which symbol was at ${cellLabel(spots[i]!)}?`;
        answer = symbols[i]!;
        options = makeOptions(rng, answer, symbols.filter((s) => s !== answer));
      } else {
        let j = rng.int(0, k - 2);
        if (j >= i) j++;
        const probe = grid.map((row) => [...row]);
        const [a, b] = [spots[i]!, spots[j]!];
        probe[a[0]]![a[1]] = symbols[j]!;
        probe[b[0]]![b[1]] = symbols[i]!;
        query = { q, probe };
        question = 'Two symbols have swapped places. Which two?';
        const label = (x: string, y: string) => [x, y].sort().join(' and ');
        answer = label(symbols[i]!, symbols[j]!);
        const wrong: string[] = [];
        for (let x = 0; x < k; x++) for (let y = x + 1; y < k; y++) wrong.push(label(symbols[x]!, symbols[y]!));
        options = makeOptions(rng, answer, wrong);
      }
      const spec: LayoutMemory = { kind: 'layout', grid, studyMs: ms, query };
      return {
        category: CAT,
        subtype: 'layout-recall',
        template: this.id,
        difficulty: level,
        question,
        options,
        correctAnswer: answer,
        explanation: [
          step(`The symbols were at: ${spots.map((c, x) => `${symbols[x]} ${cellLabel(c)}`).join('; ')}.`),
          step(`So the answer is ${answer}.`, { kind: 'memory-answer', input: { spec, options }, expected: answer }),
        ],
        solvingMethod: 'Name each symbol with its row and column while you study.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

export const MEMORY_TEMPLATES: Template[] = [
  ...SEQ_TASKS.map(seqTemplate),
  gridTemplate('same-pattern', [1, 2, 3]),
  gridTemplate('added-cell', [2, 3, 4]),
  gridTemplate('removed-cell', [3, 4, 5]),
  gridTemplate('mirror-pattern', [4, 5]),
  pairTemplate('cue-to-target', [1, 2, 3]),
  pairTemplate('target-to-cue', [2, 3, 4]),
  pairTemplate('which-pair', [3, 4, 5]),
  pairTemplate('pair-order', [4, 5]),
  layoutTemplate('where-was', [1, 2, 3]),
  layoutTemplate('what-was-at', [2, 3, 4]),
  layoutTemplate('swapped', [4, 5]),
];
