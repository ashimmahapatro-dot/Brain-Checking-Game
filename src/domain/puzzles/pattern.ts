// Pattern-recognition generators over abstract figures (rendered as SVG by the UI).
import type { ExplanationStep, Level } from '@/domain/types';
import { retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import { describeFigure, encodeFigure, FILLS, MAX_COUNT, ROTATIONS, SHAPES, SIZES, type Attr, type Figure } from './formats/figure';
import type { Rng } from './rng';

const CAT = 'pattern' as const;

type NumAttr = Exclude<Attr, 'shape'>;
const RANGE: Record<NumAttr, [number, number]> = { count: [1, MAX_COUNT], fill: [0, FILLS.length - 1], size: [0, SIZES.length - 1], rot: [0, ROTATIONS - 1] };
const ATTR_WORD: Record<Attr, string> = { shape: 'shape (its number of sides)', count: 'number of shapes', fill: 'shading', size: 'size', rot: 'arrow direction' };

function getAttr(f: Figure, a: Attr): number {
  return a === 'shape' ? (f.shape === 'arrow' ? -1 : SHAPES.indexOf(f.shape)) : f[a];
}
function setAttr(f: Figure, a: Attr, v: number): Figure {
  if (a === 'shape') return { ...f, shape: SHAPES[v]! };
  return { ...f, [a]: v };
}
function inRange(a: Attr, v: number): boolean {
  if (a === 'shape') return v >= 0 && v < SHAPES.length;
  const [lo, hi] = RANGE[a];
  return Number.isInteger(v) && v >= lo && v <= hi;
}

function randomFigure(rng: Rng, arrow: boolean): Figure {
  return {
    shape: arrow ? 'arrow' : rng.pick(SHAPES),
    count: rng.int(1, 3),
    fill: rng.int(0, FILLS.length - 1),
    size: rng.int(0, SIZES.length - 1),
    rot: arrow ? rng.int(0, ROTATIONS - 1) : 0,
  };
}

/** Options: the answer plus figures that each differ from it in one changed attribute. */
function figureOptions(rng: Rng, answer: Figure, attrs: Attr[], extra: Figure[] = []): string[] {
  const out = new Set<string>([encodeFigure(answer)]);
  const cands: Figure[] = [...extra];
  for (const a of attrs) {
    const v = getAttr(answer, a);
    for (const d of [1, -1, 2, -2]) {
      const nv = a === 'rot' ? (v + d + ROTATIONS) % ROTATIONS : v + d;
      if (inRange(a, nv)) cands.push(setAttr(answer, a, nv));
    }
  }
  for (const c of rng.shuffle(cands)) {
    if (out.size >= 4) break;
    out.add(encodeFigure(c));
  }
  if (out.size < 4) retry('not enough distinct option figures');
  return rng.shuffle([...out]);
}

const encodeStep = (f: Figure, text: string): ExplanationStep =>
  step(text, { kind: 'figure-encode', input: f, expected: encodeFigure(f) });

// =============== Figure sequences ===============
type SeqRule = { kind: 'step'; d: number } | { kind: 'cycle'; values: number[] };

function seqValue(rule: SeqRule, start: number, i: number, a: Attr): number {
  if (rule.kind === 'cycle') return rule.values[i % rule.values.length]!;
  const v = start + rule.d * i;
  return a === 'rot' ? (((v % ROTATIONS) + ROTATIONS) % ROTATIONS) : v;
}

const SEQ_PLAN: Record<Level, { attrs: number; arrow: number; shown: number }> = {
  1: { attrs: 1, arrow: 0.4, shown: 4 },
  2: { attrs: 2, arrow: 0.4, shown: 4 },
  3: { attrs: 2, arrow: 0.5, shown: 5 },
  4: { attrs: 3, arrow: 0.6, shown: 5 },
  5: { attrs: 3, arrow: 0.7, shown: 5 },
};

const figureSequence: Template = {
  id: 'figure-sequence',
  category: CAT,
  subtype: 'figure-sequence',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const plan = SEQ_PLAN[level];
    const arrow = rng.bool(plan.arrow);
    const base = randomFigure(rng, arrow);
    const pool: Attr[] = arrow ? ['count', 'fill', 'size', 'rot'] : ['count', 'fill', 'size', 'shape'];
    // Level 1 changes only a stepping feature (count or direction).
    const changing = level === 1 ? [arrow ? rng.pick(['count', 'rot'] as Attr[]) : 'count'] : rng.sample(pool, plan.attrs);
    const shown = plan.shown;
    const rules = new Map<Attr, SeqRule>();
    for (const a of changing) {
      if (a === 'count') {
        rules.set(a, { kind: 'step', d: rng.pick([1, 1, -1]) });
      } else if (a === 'rot' && (level < 4 || rng.bool(0.5))) {
        rules.set(a, { kind: 'step', d: rng.pick([1, 2, 3, -1, -2]) });
      } else {
        // shading, size, shape (and sometimes direction) repeat in a cycle
        const period = level >= 3 ? rng.pick([2, 3]) : 2;
        const max = a === 'rot' ? ROTATIONS : a === 'shape' ? SHAPES.length : 3;
        rules.set(a, { kind: 'cycle', values: rng.sample([...Array(max).keys()], period) });
      }
    }
    if (level === 5 && ![...rules.values()].some((r) => r.kind === 'cycle' && r.values.length === 3)) retry('level 5 needs a 3-cycle');
    // Choose starting values so that every figure (including the answer) stays in range.
    const figures: Figure[] = [];
    let start = base;
    for (const [a, r] of rules) {
      if (r.kind !== 'step' || a === 'rot') continue;
      const [lo, hi] = a === 'shape' ? [0, SHAPES.length - 1] : RANGE[a as NumAttr];
      const span = r.d * shown;
      const minStart = Math.max(lo, lo - span);
      const maxStart = Math.min(hi, hi - span);
      if (minStart > maxStart) retry('progression does not fit the range');
      start = setAttr(start, a, rng.int(minStart, maxStart));
    }
    for (let i = 0; i <= shown; i++) {
      let f = start;
      for (const [a, r] of rules) f = setAttr(f, a, seqValue(r, getAttr(start, a), i, a));
      figures.push(f);
    }
    const answer = figures[shown]!;
    const visible = figures.slice(0, shown);
    const steps: ExplanationStep[] = changing.map((a) => {
      const r = rules.get(a)!;
      const vals = visible.map((f) => getAttr(f, a));
      const next = getAttr(answer, a);
      const text =
        r.kind === 'step'
          ? `The ${ATTR_WORD[a]} changes by the same amount each time${a === 'rot' ? ` (${Math.abs(r.d) * 45}° ${r.d > 0 ? 'clockwise' : 'anticlockwise'})` : ''}.`
          : `The ${ATTR_WORD[a]} repeats in a cycle of ${r.values.length}.`;
      return step(text, { kind: 'attr-next', input: { attr: a, values: vals }, expected: next });
    });
    const constant = pool.filter((a) => !changing.includes(a));
    if (constant.length) steps.push(step(`The ${constant.map((a) => ATTR_WORD[a]).join(' and ')} stay${constant.length > 1 ? '' : 's'} the same.`));
    steps.push(encodeStep(answer, `So the next figure is ${describeFigure(answer)}.`));
    return {
      category: CAT,
      subtype: 'figure-sequence',
      template: `figure-sequence-${changing.length}`,
      difficulty: level,
      question: 'Which figure comes next in the sequence?',
      options: figureOptions(rng, answer, changing, [visible[shown - 1]!]),
      correctAnswer: encodeFigure(answer),
      explanation: steps,
      solvingMethod: 'Track one feature at a time: count, shading, size, shape and direction.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: { kind: 'figure-sequence', figures: visible.map(encodeFigure), alt: visible.map(describeFigure) },
    } satisfies PuzzleDraft;
  },
};

// =============== 3×3 matrices ===============
type MatrixRule = 'row-constant' | 'progression' | 'distribution' | 'addition';

const MATRIX_PLAN: Record<Level, { attrs: number; rules: MatrixRule[] }> = {
  1: { attrs: 1, rules: ['row-constant', 'progression'] },
  2: { attrs: 2, rules: ['row-constant', 'progression', 'distribution'] },
  3: { attrs: 2, rules: ['progression', 'distribution'] },
  4: { attrs: 3, rules: ['progression', 'distribution', 'row-constant'] },
  5: { attrs: 3, rules: ['distribution', 'progression', 'addition'] },
};

function matrixValues(rng: Rng, a: Attr, rule: MatrixRule): number[][] | null {
  const max = a === 'shape' ? SHAPES.length - 1 : a === 'rot' ? ROTATIONS - 1 : RANGE[a as NumAttr][1];
  const min = a === 'shape' || a === 'rot' ? 0 : RANGE[a as NumAttr][0];
  switch (rule) {
    case 'row-constant': {
      const vals = rng.sample([...Array(max - min + 1).keys()].map((x) => x + min), 3);
      return vals.map((v) => [v, v, v]);
    }
    case 'progression': {
      const d = a === 'rot' ? rng.pick([1, 2, -1, -2]) : rng.pick([1, -1]);
      return [0, 1, 2].map(() => {
        if (a === 'rot') {
          const s = rng.int(0, 7);
          return [0, 1, 2].map((i) => (((s + d * i) % 8) + 8) % 8);
        }
        const lo = d > 0 ? min : min + 2;
        const hi = d > 0 ? max - 2 : max;
        const s = rng.int(lo, hi);
        return [s, s + d, s + 2 * d];
      });
    }
    case 'distribution': {
      if (max - min + 1 < 3) return null;
      const set = rng.sample([...Array(max - min + 1).keys()].map((x) => x + min), 3);
      const rows = [rng.shuffle(set), rng.shuffle(set), rng.shuffle(set)];
      // avoid accidental per-column constancy (would allow a second rule direction)
      if ([0, 1, 2].some((c) => rows[0]![c] === rows[1]![c] && rows[1]![c] === rows[2]![c])) return null;
      return rows;
    }
    case 'addition': {
      if (a !== 'count') return null;
      return [0, 1, 2].map(() => {
        const x = rng.int(1, 3);
        const y = rng.int(1, MAX_COUNT - x);
        return [x, y, x + y];
      });
    }
  }
}

const RULE_TEXT: Record<MatrixRule, string> = {
  'row-constant': 'is the same within each row',
  progression: 'changes by the same step along each row',
  distribution: 'takes the same three values in every row, in different orders',
  addition: 'in the third column equals the first plus the second',
};

const matrixTemplate: Template = {
  id: 'matrix',
  category: CAT,
  subtype: 'matrix',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const plan = MATRIX_PLAN[level];
    const arrow = rng.bool(0.4);
    const base = randomFigure(rng, arrow);
    const pool: Attr[] = arrow ? ['count', 'fill', 'size', 'rot'] : ['count', 'fill', 'size', 'shape'];
    const attrs = rng.sample(pool, plan.attrs);
    const chosen = new Map<Attr, MatrixRule>();
    const grid: Figure[][] = [0, 1, 2].map(() => [base, base, base]);
    for (const a of attrs) {
      const rule = a === 'count' && plan.rules.includes('addition') && rng.bool(0.6) ? 'addition' : rng.pick(plan.rules.filter((r) => r !== 'addition'));
      const vals = matrixValues(rng, a, rule);
      if (!vals) retry('rule does not suit attribute');
      chosen.set(a, rule);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) grid[r]![c] = setAttr(grid[r]![c]!, a, vals[r]![c]!);
    }
    if (level >= 4 && [...chosen.values()].every((r) => r === 'row-constant')) retry('too easy for level');
    const answer = grid[2]![2]!;
    const cells = grid.flat().map(encodeFigure);
    const steps: ExplanationStep[] = attrs.map((a) => {
      const values = grid.map((row) => row.map((f) => getAttr(f, a)));
      return step(`The ${ATTR_WORD[a]} ${RULE_TEXT[chosen.get(a)!]}.`, {
        kind: 'matrix-attr',
        input: { attr: a, rows: values.map((row, r) => (r === 2 ? [row[0], row[1], null] : row)) },
        expected: getAttr(answer, a),
      });
    });
    steps.push(encodeStep(answer, `So the missing figure is ${describeFigure(answer)}.`));
    return {
      category: CAT,
      subtype: 'matrix',
      template: `matrix-${[...chosen.values()].sort().join('-')}`,
      difficulty: level,
      question: 'Which figure completes the grid? Read each row from left to right.',
      options: figureOptions(rng, answer, attrs, [grid[2]![1]!, grid[1]![2]!]),
      correctAnswer: encodeFigure(answer),
      explanation: steps,
      solvingMethod: 'Find a rule for each feature that holds in the first two rows, then apply it to the third.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level] + 15,
      data: { kind: 'matrix', cells: cells.map((c, i) => (i === 8 ? null : c)), alt: grid.flat().map((f, i) => (i === 8 ? 'missing' : describeFigure(f))) },
    };
  },
};

// =============== Odd figure out ===============
type OddProp = 'shape' | 'fill' | 'size' | 'count-parity' | 'rot-diagonal' | 'count-equals-sides';

const ODD_LEVELS: Record<Level, OddProp[]> = {
  1: ['shape', 'fill'],
  2: ['fill', 'size'],
  3: ['count-parity', 'rot-diagonal'],
  4: ['count-parity', 'rot-diagonal', 'size'],
  5: ['count-equals-sides', 'rot-diagonal'],
};

const SIDES: Record<string, number> = { triangle: 3, square: 4, pentagon: 5, hexagon: 6 };

const ODD_TEXT: Record<OddProp, string> = {
  shape: 'the same shape',
  fill: 'the same shading',
  size: 'the same size',
  'count-parity': 'an even number of shapes',
  'rot-diagonal': 'an arrow pointing straight (up, down, left or right) rather than diagonally',
  'count-equals-sides': 'as many shapes as each shape has sides',
};

const oddFigure: Template = {
  id: 'odd-figure',
  category: CAT,
  subtype: 'odd-figure',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const prop = rng.pick(ODD_LEVELS[level]);
    const arrow = prop === 'rot-diagonal';
    const figs: Figure[] = [];
    const makeVaried = (): Figure => {
      const f = randomFigure(rng, arrow);
      return { ...f, count: rng.int(1, MAX_COUNT) };
    };
    const shared = makeVaried();
    for (let i = 0; i < 5; i++) {
      let f = makeVaried();
      if (prop === 'shape') f = { ...f, shape: shared.shape };
      if (prop === 'fill') f = { ...f, fill: shared.fill };
      if (prop === 'size') f = { ...f, size: shared.size };
      if (prop === 'count-parity') f = { ...f, count: rng.pick([2, 4, 6]) };
      if (prop === 'rot-diagonal') f = { ...f, rot: rng.pick([0, 2, 4, 6]) };
      if (prop === 'count-equals-sides') {
        const shape = rng.pick(SHAPES.slice(0, 3)); // up to pentagon so count <= MAX_COUNT
        f = { ...f, shape, count: SIDES[shape]! };
      }
      figs.push(f);
    }
    const oddIndex = rng.int(0, 4);
    const o = figs[oddIndex]!;
    let odd: Figure;
    switch (prop) {
      case 'shape':
        odd = { ...o, shape: rng.pick(SHAPES.filter((s) => s !== shared.shape)) };
        break;
      case 'fill':
        odd = { ...o, fill: rng.pick([0, 1, 2].filter((x) => x !== shared.fill)) };
        break;
      case 'size':
        odd = { ...o, size: rng.pick([0, 1, 2].filter((x) => x !== shared.size)) };
        break;
      case 'count-parity':
        odd = { ...o, count: rng.pick([1, 3, 5]) };
        break;
      case 'rot-diagonal':
        odd = { ...o, rot: rng.pick([1, 3, 5, 7]) };
        break;
      case 'count-equals-sides':
        odd = { ...o, count: SIDES[o.shape]! + rng.pick([-1, 1]) };
        break;
    }
    figs[oddIndex] = odd;
    const options = figs.map(encodeFigure);
    if (new Set(options).size !== 5) retry('duplicate figures');
    return {
      category: CAT,
      subtype: 'odd-figure',
      template: `odd-figure-${prop}`,
      difficulty: level,
      question: 'Which figure is the odd one out?',
      options,
      correctAnswer: encodeFigure(odd),
      explanation: [
        step(`Four of the figures have ${ODD_TEXT[prop]}.`, { kind: 'odd-figure-index', input: { figures: options, property: prop }, expected: oddIndex }),
        encodeStep(odd, `The odd one out is ${describeFigure(odd)}.`),
      ],
      solvingMethod: 'Compare one feature at a time and look for the one figure that breaks a shared property.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: { kind: 'odd-figure', alt: figs.map(describeFigure) },
    };
  },
};

// =============== Figure analogies ===============
type Transform = { kind: 'add'; d: number } | { kind: 'set'; v: number } | { kind: 'double' };

const ANALOGY_PLAN: Record<Level, number> = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 3 };

const analogy: Template = {
  id: 'figure-analogy',
  category: CAT,
  subtype: 'figure-analogy',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const arrow = rng.bool(0.5);
    const pool: Attr[] = arrow ? ['count', 'fill', 'size', 'rot'] : ['count', 'fill', 'size', 'shape'];
    const attrs = rng.sample(pool, ANALOGY_PLAN[level]);
    const ts = new Map<Attr, Transform>();
    for (const a of attrs) {
      if (a === 'count' && level >= 4 && rng.bool(0.5)) ts.set(a, { kind: 'double' });
      else if (a === 'rot') ts.set(a, { kind: 'add', d: rng.pick([1, 2, 3]) });
      else if ((a === 'fill' || a === 'size') && rng.bool(0.5)) ts.set(a, { kind: 'set', v: rng.int(0, 2) });
      else ts.set(a, { kind: 'add', d: rng.pick([1, -1]) });
    }
    const apply = (f: Figure): Figure => {
      let g = f;
      for (const [a, t] of ts) {
        const v = getAttr(f, a);
        const nv = t.kind === 'set' ? t.v : t.kind === 'double' ? v * 2 : a === 'rot' ? (v + t.d) % ROTATIONS : v + t.d;
        if (!inRange(a, nv)) retry('transform leaves range');
        g = setAttr(g, a, nv);
      }
      return g;
    };
    const ins = [randomFigure(rng, arrow), randomFigure(rng, arrow), randomFigure(rng, arrow)];
    const outs = ins.map(apply);
    // the "set" rule must actually change something in an example, or it reads as "unchanged"
    for (const [a, t] of ts) {
      if (t.kind === 'set' && ins.slice(0, 2).every((f) => getAttr(f, a) === t.v)) retry('set rule not visible');
      if (ins.slice(0, 2).every((f) => getAttr(f, a) === getAttr(ins[0]!, a))) retry('examples do not vary');
    }
    const answer = outs[2]!;
    const steps: ExplanationStep[] = attrs.map((a) => {
      const t = ts.get(a)!;
      const text =
        t.kind === 'set'
          ? `In both examples the ${ATTR_WORD[a]} becomes ${a === 'fill' ? FILLS[t.v] : SIZES[t.v]}, whatever it was before.`
          : t.kind === 'double'
            ? `In both examples the number of shapes doubles.`
            : a === 'rot'
              ? `In both examples the arrow turns ${t.d * 45}° clockwise.`
              : `In both examples the ${ATTR_WORD[a]} goes ${t.d > 0 ? 'up' : 'down'} by one step.`;
      return step(text, {
        kind: 'analogy-attr',
        input: { attr: a, pairs: [0, 1].map((i) => [getAttr(ins[i]!, a), getAttr(outs[i]!, a)]), query: getAttr(ins[2]!, a) },
        expected: getAttr(answer, a),
      });
    });
    steps.push(encodeStep(answer, `So the missing figure is ${describeFigure(answer)}.`));
    return {
      category: CAT,
      subtype: 'figure-analogy',
      template: `analogy-${[...ts].map(([a, t]) => `${a}:${t.kind}`).sort().join(',')}`,
      difficulty: level,
      question: 'The first figure changes into the second in the same way in both examples. Which figure completes the last pair?',
      options: figureOptions(rng, answer, attrs, [ins[2]!]),
      correctAnswer: encodeFigure(answer),
      explanation: steps,
      solvingMethod: 'Work out what changes from left to right in both examples, then apply exactly that change.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: {
        kind: 'figure-analogy',
        pairs: [0, 1].map((i) => [encodeFigure(ins[i]!), encodeFigure(outs[i]!)]),
        query: encodeFigure(ins[2]!),
        alt: [...ins.slice(0, 2).flatMap((f, i) => [describeFigure(f), describeFigure(outs[i]!)]), describeFigure(ins[2]!)],
      },
    };
  },
};

export const PATTERN_TEMPLATES: Template[] = [figureSequence, matrixTemplate, oddFigure, analogy];
