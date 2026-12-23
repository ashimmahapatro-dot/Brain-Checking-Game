// Spatial reasoning generators. Shapes are cell sets (rendered as SVG by the UI).
// Geometry here uses direct coordinate rules; the validator recomputes with
// matrices, die-rolling and forward fold mapping instead.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import { encodeCellsExact, encodeShape, normalizeCells, type Cell } from './formats/cells';
import type { Rng } from './rng';

const CAT = 'spatial' as const;

// ---------- cell-set helpers (generator side) ----------
type Op = 'cw' | 'ccw' | 'half' | 'flip-h' | 'flip-v';
function applyOp(cells: Cell[], op: Op): Cell[] {
  const f: Record<Op, (c: Cell) => Cell> = {
    cw: ([r, c]) => [c, -r],
    ccw: ([r, c]) => [-c, r],
    half: ([r, c]) => [-r, -c],
    'flip-h': ([r, c]) => [r, -c],
    'flip-v': ([r, c]) => [-r, c],
  };
  return normalizeCells(cells.map(f[op]));
}
const rotations = (cells: Cell[]) => [cells, applyOp(cells, 'cw'), applyOp(cells, 'half'), applyOp(cells, 'ccw')].map(normalizeCells);
const symmetries = (cells: Cell[]) => [...rotations(cells), ...rotations(applyOp(cells, 'flip-h'))];
const canonical = (cells: Cell[]) => symmetries(cells).map(encodeShape).sort()[0]!;
const key = (c: Cell) => `${c[0]},${c[1]}`;

function neighbours([r, c]: Cell): Cell[] {
  return [
    [r - 1, c],
    [r + 1, c],
    [r, c - 1],
    [r, c + 1],
  ];
}

function randomPolyomino(rng: Rng, k: number, bound = 4): Cell[] {
  const cells: Cell[] = [[0, 0]];
  const has = (c: Cell) => cells.some((x) => key(x) === key(c));
  while (cells.length < k) {
    const frontier = cells.flatMap(neighbours).filter((c) => !has(c));
    const next = rng.pick(frontier);
    cells.push(next);
    const n = normalizeCells(cells);
    const h = Math.max(...n.map((x) => x[0])) + 1;
    const w = Math.max(...n.map((x) => x[1])) + 1;
    if (h > bound || w > bound) cells.pop();
  }
  return normalizeCells(cells);
}

function isConnected(cells: Cell[]): boolean {
  if (cells.length === 0) return false;
  const set = new Set(cells.map(key));
  const seen = new Set([key(cells[0]!)]);
  const stack = [cells[0]!];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const nb of neighbours(cur)) {
      if (set.has(key(nb)) && !seen.has(key(nb))) {
        seen.add(key(nb));
        stack.push(nb);
      }
    }
  }
  return seen.size === set.size;
}

function nudge(rng: Rng, cells: Cell[]): Cell[] | null {
  for (let tries = 0; tries < 30; tries++) {
    const drop = rng.int(0, cells.length - 1);
    const rest = cells.filter((_, i) => i !== drop);
    const add = rng.pick(rest.flatMap(neighbours).filter((c) => !cells.some((x) => key(x) === key(c))));
    const res = normalizeCells([...rest, add]);
    if (isConnected(res) && canonical(res) !== canonical(cells)) return res;
  }
  return null;
}

const SIZE: Record<Level, number> = { 1: 4, 2: 5, 3: 5, 4: 6, 5: 7 };

function chiralAsymmetric(rng: Rng, k: number): Cell[] {
  for (let i = 0; i < 200; i++) {
    const s = randomPolyomino(rng, k);
    const rots = new Set(rotations(s).map(encodeShape));
    const mirrorRots = new Set(rotations(applyOp(s, 'flip-h')).map(encodeShape));
    if (rots.size === 4 && ![...mirrorRots].some((m) => rots.has(m))) return s;
  }
  return retry('no chiral shape found');
}

// =============== Shape transforms ===============
const OP_TEXT: Record<Op, string> = {
  cw: 'turned 90° clockwise',
  ccw: 'turned 90° anticlockwise',
  half: 'turned 180°',
  'flip-h': 'flipped left to right (mirror image)',
  'flip-v': 'flipped upside down (mirror image)',
};

function transformTemplate(id: string, ops: Op[], levels: Level[]): Template {
  return {
    id,
    category: CAT,
    subtype: 'shape-transform',
    levels,
    generate(rng, level) {
      const shape = chiralAsymmetric(rng, SIZE[level]);
      let target = shape;
      for (const op of ops) target = applyOp(target, op);
      const answer = encodeShape(target);
      const pool = [...rotations(shape), ...rotations(applyOp(shape, 'flip-h'))].map(encodeShape);
      const options = makeOptions(rng, answer, pool);
      const desc = ops.map((o) => OP_TEXT[o]).join(', then ');
      return {
        category: CAT,
        subtype: 'shape-transform',
        template: id,
        difficulty: level,
        question: `Which option shows the shape ${desc}?`,
        options,
        correctAnswer: answer,
        explanation: [
          ...ops.slice(0, -1).map((o, i) =>
            step(`After being ${OP_TEXT[o]}, the shape looks like this.`, {
              kind: 'shape-transform',
              input: { cells: encodeShape(shape), ops: ops.slice(0, i + 1) },
              expected: encodeShape(ops.slice(0, i + 1).reduce((s, op) => applyOp(s, op), shape)),
            }),
          ),
          step(`Track one distinctive corner of the shape through the ${ops.length > 1 ? 'moves' : 'move'}: only one option matches.`, {
            kind: 'shape-transform',
            input: { cells: encodeShape(shape), ops },
            expected: answer,
          }),
        ],
        solvingMethod: 'Pick one distinctive end of the shape and follow where it goes.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'shape-transform', shape: encodeShape(shape), ops },
      } satisfies PuzzleDraft;
    },
  };
}

const anyRotation: Template = {
  id: 'any-rotation',
  category: CAT,
  subtype: 'mental-rotation',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const shape = chiralAsymmetric(rng, SIZE[level]);
    const turn = rng.pick<Op>(['cw', 'half', 'ccw']);
    const answer = encodeShape(applyOp(shape, turn));
    const mirrors = rotations(applyOp(shape, 'flip-h')).map(encodeShape);
    const options = makeOptions(rng, answer, mirrors);
    return {
      category: CAT,
      subtype: 'mental-rotation',
      template: 'any-rotation',
      difficulty: level,
      question: 'Which option is the same shape, only turned? (The others are mirror images.)',
      options,
      correctAnswer: answer,
      explanation: [
        step(`The shape ${OP_TEXT[turn]} gives this option.`, { kind: 'shape-transform', input: { cells: encodeShape(shape), ops: [turn] }, expected: answer }),
        step('The other options are mirror images: no amount of turning makes them match.', {
          kind: 'rotation-match',
          input: { shape: encodeShape(shape), options },
          expected: answer,
        }),
      ],
      solvingMethod: 'Find a corner where the shape turns left or right; a mirror image turns the other way.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: { kind: 'mental-rotation', shape: encodeShape(shape) },
    };
  },
};

// =============== Cube nets ===============
const NET_ROWS = [
  ['#...', '####', '#...'],
  ['#...', '####', '.#..'],
  ['#...', '####', '..#.'],
  ['#...', '####', '...#'],
  ['.#..', '####', '.#..'],
  ['.#..', '####', '..#.'],
  ['##..', '.###', '.#..'],
  ['##..', '.###', '..#.'],
  ['##..', '.###', '...#'],
  ['##..', '.##.', '..##'],
  ['###..', '..###'],
];
const fromRows = (rows: string[]): Cell[] =>
  rows.flatMap((row, r) => row.split('').flatMap((ch, c) => (ch === '#' ? [[r, c] as Cell] : [])));
export const CUBE_NETS: Cell[][] = NET_ROWS.map(fromRows);
const NET_CANON = new Set(CUBE_NETS.map(canonical));

function randomOrientation(rng: Rng, cells: Cell[]): Cell[] {
  return rng.pick(symmetries(cells));
}

/** Fold by tracking face normals in 3D: east/south directions rotate as the paper bends. */
function foldNormals(cells: Cell[]): Map<string, string> | null {
  type V = [number, number, number];
  const neg = (v: V): V => [-v[0], -v[1], -v[2]];
  const out = new Map<string, string>();
  const set = new Set(cells.map(key));
  const visit = (c: Cell, n: V, east: V, south: V) => {
    if (out.has(key(c))) return;
    out.set(key(c), n.join(','));
    const [r, col] = c;
    const go = (nc: Cell, nn: V, ne: V, ns: V) => set.has(key(nc)) && visit(nc, nn, ne, ns);
    go([r, col + 1], east, neg(n), south);
    go([r, col - 1], neg(east), n, south);
    go([r + 1, col], south, east, neg(n));
    go([r - 1, col], neg(south), east, n);
  };
  visit(cells[0]!, [0, 0, -1], [1, 0, 0], [0, 1, 0]);
  const normals = new Set(out.values());
  return normals.size === 6 && out.size === 6 ? out : null;
}

function invalidHexomino(rng: Rng): Cell[] {
  for (let i = 0; i < 200; i++) {
    const h = randomPolyomino(rng, 6, 5);
    if (!NET_CANON.has(canonical(h))) return h;
  }
  return retry('no invalid hexomino found');
}

function cubeNetTemplate(query: 'valid' | 'invalid' | 'opposite', levels: Level[]): Template {
  return {
    id: `cube-net-${query}`,
    category: CAT,
    subtype: 'cube-net',
    levels,
    generate(rng, level) {
      if (query === 'opposite') {
        const net = randomOrientation(rng, rng.pick(CUBE_NETS));
        const normals = foldNormals(net);
        if (!normals) throw new Error('hard-coded net does not fold');
        const sorted = normalizeCells(net);
        const labels = rng.sample(['A', 'B', 'C', 'D', 'E', 'F'], 6);
        const qi = rng.int(0, 5);
        const nq = normals.get(key(sorted[qi]!))!.split(',').map(Number);
        const oppIndex = sorted.findIndex((c) => normals.get(key(c)) === nq.map((x) => -x).join(','));
        // Level 5: the opposite face is not in a straight line with the asked face
        const collinear = sorted[qi]![0] === sorted[oppIndex]![0] || sorted[qi]![1] === sorted[oppIndex]![1];
        if (level === 5 && collinear) retry('too easy for level 5');
        const answer = labels[oppIndex]!;
        const options = makeOptions(rng, answer, labels.filter((_, i) => i !== qi && i !== oppIndex));
        return {
          category: CAT,
          subtype: 'cube-net',
          template: 'cube-net-opposite',
          difficulty: level,
          question: `This net is folded into a cube. Which letter ends up opposite ${labels[qi]}?`,
          options,
          correctAnswer: answer,
          explanation: [
            step(
              collinear
                ? `${labels[qi]} and ${answer} are in a straight line with one square between them, so they become opposite faces.`
                : `Fold the net around ${labels[qi]}: the four squares that touch it become its sides, and ${answer} is the face left over.`,
              { kind: 'cube-opposite', input: { net: encodeShape(sorted), labels, label: labels[qi] }, expected: answer },
            ),
          ],
          solvingMethod: 'Squares in a straight line with one square between them end up opposite each other.',
          estimatedDifficulty: level,
          timeLimit: TIME_BY_LEVEL[level] + 15,
          data: { kind: 'cube-net', query: 'opposite', net: encodeShape(sorted), labels, label: labels[qi] },
        };
      }
      const valid = () => encodeShape(randomOrientation(rng, rng.pick(CUBE_NETS)));
      const invalid = () => encodeShape(randomOrientation(rng, invalidHexomino(rng)));
      const answer = query === 'valid' ? valid() : invalid();
      const others: string[] = [];
      let guard = 0;
      while (others.length < 3 && guard++ < 50) {
        const o = query === 'valid' ? invalid() : valid();
        if (o !== answer && !others.includes(o)) others.push(o);
      }
      if (others.length < 3) retry('not enough distinct nets');
      const options = rng.shuffle([answer, ...others]);
      return {
        category: CAT,
        subtype: 'cube-net',
        template: `cube-net-${query}`,
        difficulty: level,
        question: query === 'valid' ? 'Which of these nets folds into a closed cube?' : 'Three of these nets fold into a closed cube. Which one does NOT?',
        options,
        correctAnswer: answer,
        explanation: [
          step(
            query === 'valid'
              ? 'Fold each net in your mind: in the others, two squares land on the same face.'
              : 'In this net, two squares land on the same face when it is folded, leaving one face open.',
            { kind: 'net-folds', input: { net: answer }, expected: query === 'valid' },
          ),
          step('Only this option has that property.', { kind: 'net-select', input: { options, wantValid: query === 'valid' }, expected: answer }),
        ],
        solvingMethod: 'Pick a base square and fold the neighbours up one at a time; watch for two squares meeting on one face.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level] + 15,
        data: { kind: 'cube-net', query },
      };
    },
  };
}

// =============== Piece fit ===============
const pieceFit: Template = {
  id: 'piece-fit',
  category: CAT,
  subtype: 'piece-fit',
  levels: [1, 2, 3, 4, 5],
  generate(rng, level) {
    const n = level <= 2 ? 4 : 5;
    const k = SIZE[level];
    const piece = randomPolyomino(rng, k, n - 1);
    const offR = rng.int(0, n - 1 - Math.max(...piece.map((c) => c[0])));
    const offC = rng.int(0, n - 1 - Math.max(...piece.map((c) => c[1])));
    const hole = piece.map(([r, c]) => [r + offR, c + offC] as Cell);
    const answer = encodeShape(rng.pick(rotations(piece)));
    const distractors: string[] = [];
    const mirrorRots = rotations(applyOp(piece, 'flip-h'));
    const pieceRots = new Set(rotations(piece).map(encodeShape));
    for (const m of mirrorRots) if (!pieceRots.has(encodeShape(m))) distractors.push(encodeShape(m));
    for (let i = 0; i < 6; i++) {
      const nd = nudge(rng, piece);
      if (nd) distractors.push(encodeShape(rng.pick(rotations(nd))));
    }
    const options = makeOptions(rng, answer, distractors);
    return {
      category: CAT,
      subtype: 'piece-fit',
      template: 'piece-fit',
      difficulty: level,
      question: 'Which piece fills the gap in the board exactly? Pieces may be turned but not flipped over.',
      options,
      correctAnswer: answer,
      explanation: [
        step('Turning this piece makes it match the gap square for square.', { kind: 'piece-fits', input: { hole: encodeCellsExact(hole), piece: answer }, expected: true }),
        step('No other piece matches the gap in any orientation.', { kind: 'piece-select', input: { hole: encodeCellsExact(hole), options }, expected: answer }),
      ],
      solvingMethod: 'Count the squares in each row of the gap, then look for a piece with the same profile in some turn.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: { kind: 'piece-fit', board: n, hole: encodeCellsExact(hole) },
    };
  },
};

// =============== Compass turns ===============
export const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
type Turn = 'right' | 'left' | 'about' | 'right45' | 'left45';
const TURN_STEPS: Record<Turn, number> = { right: 2, left: -2, about: 4, right45: 1, left45: -1 };
const TURN_TEXT: Record<Turn, string> = { right: 'turn right', left: 'turn left', about: 'turn around', right45: 'turn 45° to the right', left45: 'turn 45° to the left' };

function compassTemplate(eighths: boolean, levels: Level[]): Template {
  return {
    id: eighths ? 'compass-eighth' : 'compass-quarter',
    category: CAT,
    subtype: 'compass',
    levels,
    generate(rng, level) {
      const start = eighths ? rng.int(0, 7) : rng.pick([0, 2, 4, 6]);
      const kinds: Turn[] = eighths ? ['right', 'left', 'right45', 'left45', 'about'] : level <= 1 ? ['right', 'left'] : ['right', 'left', 'about'];
      const turns = [...Array(level + 1)].map(() => rng.pick(kinds));
      if (eighths && !turns.some((t) => t.endsWith('45'))) retry('no 45° turn');
      const end = (((start + turns.reduce((s, t) => s + TURN_STEPS[t], 0)) % 8) + 8) % 8;
      const answer = DIRS[end]!;
      const pool = eighths ? DIRS : DIRS.filter((_, i) => i % 2 === 0);
      const options = makeOptions(rng, answer, pool);
      return {
        category: CAT,
        subtype: 'compass',
        template: this.id,
        difficulty: level,
        question: `You are facing ${DIRS[start]}. You ${turns.map((t) => TURN_TEXT[t]).join(', then ')}. Which way are you facing now?`,
        options,
        correctAnswer: answer,
        explanation: [
          step(`Add up the turns: ${turns.map((t) => `${TURN_STEPS[t] * 45 > 0 ? '+' : ''}${TURN_STEPS[t] * 45}°`).join(' ')}, measured clockwise from ${DIRS[start]}.`, {
            kind: 'expr',
            input: { expr: turns.map((t) => `(${TURN_STEPS[t] * 45})`).join(' + ') },
            expected: turns.reduce((s, t) => s + TURN_STEPS[t] * 45, 0),
          }),
          step(`So you end up facing ${answer}.`, { kind: 'compass', input: { start: DIRS[start], turns }, expected: answer }),
        ],
        solvingMethod: 'Count each right turn as +90° and each left turn as −90°, then add them up.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'compass', start: DIRS[start], turns },
      };
    },
  };
}

// =============== Grid walks ===============
const COLS = 'ABCDEF';
const cellName = (r: number, c: number) => `${COLS[c]}${r + 1}`;
type Move = { dir: 'up' | 'down' | 'left' | 'right'; n: number } | { turn: 'left' | 'right' } | { forward: number };

function walkTemplate(relative: boolean, levels: Level[]): Template {
  return {
    id: relative ? 'grid-walk-relative' : 'grid-walk-absolute',
    category: CAT,
    subtype: 'grid-walk',
    levels,
    generate(rng, level) {
      const size = 6;
      let r = rng.int(1, 4);
      let c = rng.int(1, 4);
      const start = cellName(r, c);
      const moves: Move[] = [];
      const D = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] } as const;
      let heading = 0; // 0 north (up), 1 east, 2 south, 3 west
      const HEAD: [number, number][] = [[-1, 0], [0, 1], [1, 0], [0, -1]];
      const count = level + 2;
      for (let i = 0; i < count; i++) {
        if (relative && i % 2 === 1) {
          const t = rng.pick(['left', 'right'] as const);
          heading = (heading + (t === 'right' ? 1 : 3)) % 4;
          moves.push({ turn: t });
          continue;
        }
        const n = rng.int(1, 3);
        if (relative) {
          const [dr, dc] = HEAD[heading]!;
          if (r + dr * n < 0 || r + dr * n >= size || c + dc * n < 0 || c + dc * n >= size) retry('walks off the grid');
          r += dr * n;
          c += dc * n;
          moves.push({ forward: n });
        } else {
          const dir = rng.pick(['up', 'down', 'left', 'right'] as const);
          const [dr, dc] = D[dir];
          if (r + dr * n < 0 || r + dr * n >= size || c + dc * n < 0 || c + dc * n >= size) retry('walks off the grid');
          r += dr * n;
          c += dc * n;
          moves.push({ dir, n });
        }
      }
      const answer = cellName(r, c);
      if (answer === start) retry('ends at start');
      const near: string[] = [];
      for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1]]) {
        const nr = r + dr!;
        const nc = c + dc!;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) near.push(cellName(nr, nc));
      }
      near.push(start);
      const options = makeOptions(rng, answer, near);
      const text = moves
        .map((m) => ('dir' in m ? `${m.n} square${m.n > 1 ? 's' : ''} ${m.dir}` : 'turn' in m ? `turn ${m.turn}` : `walk ${m.forward} square${m.forward > 1 ? 's' : ''} forward`))
        .join(', ');
      return {
        category: CAT,
        subtype: 'grid-walk',
        template: this.id,
        difficulty: level,
        question: relative
          ? `On a 6×6 grid (columns A–F from left to right, rows 1–6 from top to bottom) you stand on ${start} facing up the page (towards row 1). You ${text}. Which square are you on?`
          : `On a 6×6 grid (columns A–F from left to right, rows 1–6 from top to bottom) a counter starts on ${start}. It moves ${text}. Which square is it on now?`,
        options,
        correctAnswer: answer,
        explanation: [step(`Follow each move from ${start}: the counter finishes on ${answer}.`, { kind: 'grid-walk', input: { start, moves, relative }, expected: answer })],
        solvingMethod: relative ? 'Keep track of which way you face after each turn before moving.' : 'Add up the horizontal and vertical moves separately.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'grid-walk', size, start, moves, relative },
      };
    },
  };
}

// =============== Relative directions ===============
const PLACES = ['school', 'park', 'library', 'station', 'museum', 'bakery', 'harbour', 'stadium', 'market', 'clinic'];
const AXES: Record<string, [number, number]> = { north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] };

function relativeTemplate(steps: number, levels: Level[]): Template {
  return {
    id: `relative-direction-${steps}`,
    category: CAT,
    subtype: 'relative-direction',
    levels,
    generate(rng, level) {
      const places = rng.sample(PLACES, steps + 1);
      const legs = [...Array(steps)].map(() => ({ dir: rng.pick(Object.keys(AXES)), km: rng.int(1, 4) }));
      let x = 0;
      let y = 0;
      for (const l of legs) {
        x += AXES[l.dir]![0] * l.km;
        y += AXES[l.dir]![1] * l.km;
      }
      if (x === 0 && y === 0) retry('returns to start');
      if (x !== 0 && y !== 0 && Math.abs(x) !== Math.abs(y)) retry('not an exact compass direction');
      const ns = y > 0 ? 'north' : y < 0 ? 'south' : '';
      const ew = x > 0 ? 'east' : x < 0 ? 'west' : '';
      const answer = ns && ew ? `${ns}-${ew}` : ns || ew;
      const options = makeOptions(rng, answer, DIRS);
      const sentences = legs.map((l, i) => `The ${places[i + 1]} is ${l.km} km ${l.dir} of the ${places[i]}.`);
      return {
        category: CAT,
        subtype: 'relative-direction',
        template: this.id,
        difficulty: level,
        question: `${sentences.join(' ')} In which direction is the ${places[steps]} from the ${places[0]}?`,
        options,
        correctAnswer: answer,
        explanation: [
          step(x === 0 ? 'The east–west distances cancel out.' : `Add the east–west distances: ${Math.abs(x)} km ${x > 0 ? 'east' : 'west'} in total.`, {
            kind: 'expr',
            input: { expr: legs.map((l) => `(${AXES[l.dir]![0] * l.km})`).join(' + ') },
            expected: x,
          }),
          step(y === 0 ? 'The north–south distances cancel out.' : `Add the north–south distances: ${Math.abs(y)} km ${y > 0 ? 'north' : 'south'} in total.`, {
            kind: 'expr',
            input: { expr: legs.map((l) => `(${AXES[l.dir]![1] * l.km})`).join(' + ') },
            expected: y,
          }),
          step(`So the ${places[steps]} is ${answer} of the ${places[0]}.`, { kind: 'relative-direction', input: { legs }, expected: answer }),
        ],
        solvingMethod: 'Sketch the places on a grid, or add up the east–west and north–south distances separately.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: { kind: 'relative-direction', places, legs },
      };
    },
  };
}

// =============== Paper folding ===============
type Fold = 'L' | 'R' | 'T' | 'B';
const FOLD_TEXT: Record<Fold, string> = {
  L: 'the left half is folded over onto the right half',
  R: 'the right half is folded over onto the left half',
  T: 'the top half is folded down onto the bottom half',
  B: 'the bottom half is folded up onto the top half',
};

interface Region {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/** Unfold backwards: each fold, undone, adds the mirror image of every hole across the fold line. */
function unfold(n: number, folds: Fold[], punches: Cell[]): Cell[] {
  const regions: Region[] = [{ r0: 0, r1: n - 1, c0: 0, c1: n - 1 }];
  for (const f of folds) {
    const g = { ...regions[regions.length - 1]! };
    const w = g.c1 - g.c0 + 1;
    const h = g.r1 - g.r0 + 1;
    if ((f === 'L' || f === 'R') && w % 2) retry('odd width');
    if ((f === 'T' || f === 'B') && h % 2) retry('odd height');
    if (f === 'L') g.c0 += w / 2;
    if (f === 'R') g.c1 -= w / 2;
    if (f === 'T') g.r0 += h / 2;
    if (f === 'B') g.r1 -= h / 2;
    regions.push(g);
  }
  let holes = punches.map((c) => [c[0], c[1]] as Cell);
  for (let i = folds.length - 1; i >= 0; i--) {
    const before = regions[i]!;
    const f = folds[i]!;
    const mirrored = holes.map(([r, c]): Cell => {
      if (f === 'L' || f === 'R') return [r, before.c0 + before.c1 - c];
      return [before.r0 + before.r1 - r, c];
    });
    holes = [...holes, ...mirrored];
  }
  return holes;
}

function foldTemplate(id: string, kinds: Fold[][], punchCount: number, levels: Level[]): Template {
  return {
    id,
    category: CAT,
    subtype: 'paper-fold',
    levels,
    generate(rng, level) {
      const n = 4;
      const folds = rng.pick(kinds);
      // final region after folding
      let g: Region = { r0: 0, r1: n - 1, c0: 0, c1: n - 1 };
      for (const f of folds) {
        const w = g.c1 - g.c0 + 1;
        const h = g.r1 - g.r0 + 1;
        g = f === 'L' ? { ...g, c0: g.c0 + w / 2 } : f === 'R' ? { ...g, c1: g.c1 - w / 2 } : f === 'T' ? { ...g, r0: g.r0 + h / 2 } : { ...g, r1: g.r1 - h / 2 };
      }
      const area: Cell[] = [];
      for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) area.push([r, c]);
      const punches = rng.sample(area, punchCount);
      const holes = unfold(n, folds, punches);
      const answer = encodeCellsExact(holes);
      // distractors: wrong mirror axis, missing layer, punched cells only
      const swapAxis = folds.map((f): Fold => ({ L: 'T', R: 'B', T: 'L', B: 'R' } as const)[f]);
      const distract: string[] = [];
      try {
        distract.push(encodeCellsExact(unfold(n, swapAxis, punches.map(([r, c]) => [c, r] as Cell))));
      } catch {
        /* swapped folds may not apply */
      }
      distract.push(encodeCellsExact(punches));
      if (folds.length > 1) distract.push(encodeCellsExact(unfold(n, folds.slice(1), punches)));
      distract.push(encodeCellsExact(holes.map(([r, c]) => [r, n - 1 - c] as Cell)));
      distract.push(encodeCellsExact(holes.map(([r, c]) => [n - 1 - r, c] as Cell)));
      distract.push(encodeCellsExact(holes.map(([r, c]) => [c, r] as Cell)));
      const options = makeOptions(rng, answer, distract);
      return {
        category: CAT,
        subtype: 'paper-fold',
        template: id,
        difficulty: level,
        question: `A square sheet of paper is folded: ${folds.map((f) => FOLD_TEXT[f]).join('; then ')}. ${punchCount > 1 ? 'Holes are' : 'A hole is'} punched through the marked square${punchCount > 1 ? 's' : ''}. Which picture shows the sheet when it is unfolded?`,
        options,
        correctAnswer: answer,
        explanation: [
          step(`Unfold one step at a time: each unfold mirrors every hole across that fold line, giving ${holes.length} holes.`, {
            kind: 'unfold',
            input: { n, folds, punches },
            expected: answer,
          }),
        ],
        solvingMethod: 'Undo the folds in reverse order; each one doubles the holes as a mirror image.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level] + 15,
        data: { kind: 'paper-fold', n, folds, punches },
      };
    },
  };
}

export const SPATIAL_TEMPLATES: Template[] = [
  anyRotation,
  transformTemplate('rotate-cw', ['cw'], [1, 2, 3]),
  transformTemplate('rotate-ccw', ['ccw'], [2, 3, 4]),
  transformTemplate('rotate-half', ['half'], [2, 3, 4]),
  transformTemplate('mirror-h', ['flip-h'], [1, 2, 3]),
  transformTemplate('mirror-v', ['flip-v'], [2, 3, 4]),
  transformTemplate('flip-then-cw', ['flip-h', 'cw'], [4, 5]),
  transformTemplate('flip-v-then-cw', ['flip-v', 'cw'], [4, 5]),
  cubeNetTemplate('valid', [3, 4]),
  cubeNetTemplate('invalid', [3, 4, 5]),
  cubeNetTemplate('opposite', [4, 5]),
  pieceFit,
  compassTemplate(false, [1, 2, 3]),
  compassTemplate(true, [3, 4, 5]),
  walkTemplate(false, [1, 2, 3]),
  walkTemplate(true, [3, 4, 5]),
  relativeTemplate(2, [1, 2, 3]),
  relativeTemplate(3, [3, 4, 5]),
  foldTemplate('fold-1', [['L'], ['R'], ['T'], ['B']], 1, [1, 2]),
  foldTemplate('fold-2-same', [['L', 'L'], ['T', 'T'], ['R', 'R'], ['B', 'B']], 1, [3, 4]),
  foldTemplate('fold-2-cross', [['L', 'T'], ['T', 'L'], ['R', 'B'], ['B', 'R']], 1, [3, 4, 5]),
  foldTemplate('fold-2-cross-2holes', [['L', 'T'], ['T', 'R'], ['R', 'B'], ['B', 'L']], 2, [5]),
];
