// Independent spatial solver. Uses 2×2 matrices on Cartesian coordinates for
// shape transforms, a rolling die for cube nets, forward fold mapping for
// paper folding, and vector sums for directions.
import { SolverError, type CheckFn, type Solver } from '../types';

type P = [number, number]; // [row, col]

function parse(s: string): P[] {
  if (!s) return [];
  return s.split(';').map((t) => {
    const [r, c] = t.split(',').map(Number);
    if (!Number.isInteger(r) || !Number.isInteger(c)) throw new SolverError(`bad cells ${s}`);
    return [r!, c!];
  });
}
function encode(ps: P[]): string {
  return [...ps]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((p) => `${p[0]},${p[1]}`)
    .join(';');
}
function normalize(ps: P[]): P[] {
  const mr = Math.min(...ps.map((p) => p[0]));
  const mc = Math.min(...ps.map((p) => p[1]));
  return ps.map((p) => [p[0] - mr, p[1] - mc]);
}
const shapeKey = (ps: P[]) => encode(normalize(ps));

// Matrices act on Cartesian (x = col, y = -row).
type M = [[number, number], [number, number]];
const MATS: Record<string, M> = {
  cw: [[0, 1], [-1, 0]],
  ccw: [[0, -1], [1, 0]],
  half: [[-1, 0], [0, -1]],
  'flip-h': [[-1, 0], [0, 1]],
  'flip-v': [[1, 0], [0, -1]],
  id: [[1, 0], [0, 1]],
};
function transform(ps: P[], op: string): P[] {
  const m = MATS[op];
  if (!m) throw new SolverError(`unknown transform ${op}`);
  return ps.map(([r, c]) => {
    const x = c;
    const y = -r;
    const x2 = m[0][0] * x + m[0][1] * y;
    const y2 = m[1][0] * x + m[1][1] * y;
    return [-y2, x2];
  });
}
const turns = (ps: P[]) => ['id', 'cw', 'half', 'ccw'].map((op) => shapeKey(transform(ps, op)));

const opts = (options: string[] | undefined) => {
  if (!options) throw new SolverError('options required');
  return options;
};

// ---------- cube nets: roll a die across the net ----------
/** Returns the face id (0..5) that lands on each cell, or null if two cells share a face. */
export function rollNet(cells: P[]): Map<string, number> | null {
  if (cells.length !== 6) return null;
  const set = new Set(cells.map((p) => `${p[0]},${p[1]}`));
  // die = [bottom, top, north, south, east, west]
  const faces = new Map<string, number>();
  const visit = (p: P, die: number[]) => {
    const k = `${p[0]},${p[1]}`;
    if (faces.has(k)) return;
    faces.set(k, die[0]!);
    const [B, T, N, S, E, W] = die as [number, number, number, number, number, number];
    const moves: [P, number[]][] = [
      [[p[0], p[1] + 1], [E, W, N, S, T, B]], // roll east
      [[p[0], p[1] - 1], [W, E, N, S, B, T]], // roll west
      [[p[0] + 1, p[1]], [S, N, B, T, E, W]], // roll south
      [[p[0] - 1, p[1]], [N, S, T, B, E, W]], // roll north
    ];
    for (const [q, next] of moves) if (set.has(`${q[0]},${q[1]}`)) visit(q, next);
  };
  visit(cells[0]!, [0, 1, 2, 3, 4, 5]);
  if (faces.size !== 6) return null; // not connected
  return new Set(faces.values()).size === 6 ? faces : null;
}
const OPPOSITE = [1, 0, 3, 2, 5, 4];

function cubeOpposite(net: string, labels: string[], label: string): string {
  const cells = parse(net).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const faces = rollNet(cells);
  if (!faces) throw new SolverError('net does not fold into a cube');
  const i = labels.indexOf(label);
  if (i < 0) throw new SolverError('label not on net');
  const f = faces.get(`${cells[i]![0]},${cells[i]![1]}`)!;
  const j = cells.findIndex((c) => faces.get(`${c[0]},${c[1]}`) === OPPOSITE[f]);
  return labels[j]!;
}

// ---------- paper folding: map each cell forward through the folds ----------
export function holesAfterUnfold(n: number, folds: string[], punches: P[]): string {
  const result: P[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let pr = r;
      let pc = c;
      let top = 0;
      let bottom = n - 1;
      let left = 0;
      let right = n - 1;
      for (const f of folds) {
        const midC = (left + right + 1) / 2; // first column of the right half
        const midR = (top + bottom + 1) / 2;
        const vertical = f === 'L' || f === 'R';
        if (!Number.isInteger(vertical ? midC : midR)) throw new SolverError('fold does not halve the sheet');
        if (f === 'L') {
          if (pc < midC) pc = left + right - pc;
          left = midC;
        } else if (f === 'R') {
          if (pc >= midC) pc = left + right - pc;
          right = midC - 1;
        } else if (f === 'T') {
          if (pr < midR) pr = top + bottom - pr;
          top = midR;
        } else if (f === 'B') {
          if (pr >= midR) pr = top + bottom - pr;
          bottom = midR - 1;
        } else throw new SolverError(`unknown fold ${f}`);
      }
      if (punches.some((p) => p[0] === pr && p[1] === pc)) result.push([r, c]);
    }
  }
  return encode(result);
}

// ---------- directions ----------
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const TURN_DEG: Record<string, number> = { right: 90, left: -90, about: 180, right45: 45, left45: -45 };

function compass(start: string, ts: string[]): string {
  const s = DIRS.indexOf(start);
  if (s < 0) throw new SolverError(`unknown direction ${start}`);
  const deg = s * 45 + ts.reduce((a, t) => a + (TURN_DEG[t] ?? NaN), 0);
  if (!Number.isFinite(deg)) throw new SolverError('unknown turn');
  return DIRS[(((deg / 45) % 8) + 8) % 8]!;
}

type Move = { dir?: string; n?: number; turn?: string; forward?: number };
function walk(start: string, moves: Move[], size = 6): string {
  let col = 'ABCDEF'.indexOf(start[0]!);
  let row = Number(start.slice(1)) - 1;
  let hx = 0;
  let hy = -1; // facing up the page: row decreases
  const D: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  for (const m of moves) {
    if (m.turn) {
      // turning right while facing up (0,-1) gives right (1,0): (x,y) -> (-y, x)
      [hx, hy] = m.turn === 'right' ? [-hy, hx] : [hy, -hx];
    } else if (m.forward) {
      col += hx * m.forward;
      row += hy * m.forward;
    } else if (m.dir && m.n) {
      col += D[m.dir]![0] * m.n;
      row += D[m.dir]![1] * m.n;
    }
    if (col < 0 || row < 0 || col >= size || row >= size) throw new SolverError('walk leaves the grid');
  }
  return `${'ABCDEF'[col]}${row + 1}`;
}

const VEC: Record<string, [number, number]> = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] };
function relativeDirection(legs: { dir: string; km: number }[]): string {
  let x = 0;
  let y = 0;
  for (const l of legs) {
    const v = VEC[l.dir];
    if (!v) throw new SolverError(`unknown direction ${l.dir}`);
    x += v[0] * l.km;
    y += v[1] * l.km;
  }
  if (x === 0 && y === 0) throw new SolverError('same place');
  if (x !== 0 && y !== 0 && Math.abs(x) !== Math.abs(y)) throw new SolverError('not an exact compass direction');
  const angle = Math.round((Math.atan2(x, y) * 180) / Math.PI); // clockwise from north
  return DIRS[(((angle / 45) % 8) + 8) % 8]!;
}

// ---------- solvers ----------
const answersFrom = (options: string[] | undefined, valid: string[]) => (options ? options.filter((o) => valid.includes(o)) : valid);

export const SPATIAL_SOLVERS: Record<string, Solver> = {
  'mental-rotation': {
    solve(data, options) {
      const shape = parse((data as { shape: string }).shape);
      const ok = turns(shape);
      return { answers: opts(options).filter((o) => ok.includes(shapeKey(parse(o)))), signature: 'mental-rotation:any' };
    },
  },
  'shape-transform': {
    solve(data, options) {
      const d = data as { shape: string; ops: string[] };
      let ps = parse(d.shape);
      for (const op of d.ops) ps = transform(ps, op);
      const target = shapeKey(ps);
      return { answers: answersFrom(options, [target]), signature: `shape-transform:${d.ops.join('+')}` };
    },
  },
  'cube-net': {
    solve(data, options) {
      const d = data as { query: string; net?: string; labels?: string[]; label?: string };
      const signature = `cube-net:${d.query}`;
      if (d.query === 'opposite') return { answers: answersFrom(options, [cubeOpposite(d.net!, d.labels!, d.label!)]), signature };
      const folds = opts(options).map((o) => rollNet(parse(o)) !== null);
      const want = d.query === 'valid';
      return { answers: opts(options).filter((_, i) => folds[i] === want), signature };
    },
  },
  'piece-fit': {
    solve(data, options) {
      const hole = shapeKey(parse((data as { hole: string }).hole));
      return { answers: opts(options).filter((o) => turns(parse(o)).includes(hole)), signature: 'piece-fit:turn-only' };
    },
  },
  compass: {
    solve(data, options) {
      const d = data as { start: string; turns: string[] };
      const eighth = d.turns.some((t) => t.endsWith('45'));
      return { answers: answersFrom(options, [compass(d.start, d.turns)]), signature: `compass:${eighth ? 'eighth' : 'quarter'}` };
    },
  },
  'grid-walk': {
    solve(data, options) {
      const d = data as { start: string; moves: Move[]; relative: boolean; size: number };
      return { answers: answersFrom(options, [walk(d.start, d.moves, d.size)]), signature: `grid-walk:${d.relative ? 'relative' : 'absolute'}` };
    },
  },
  'relative-direction': {
    solve(data, options) {
      const d = data as { legs: { dir: string; km: number }[] };
      return { answers: answersFrom(options, [relativeDirection(d.legs)]), signature: `relative-direction:${d.legs.length}` };
    },
  },
  'paper-fold': {
    solve(data, options) {
      const d = data as { n: number; folds: string[]; punches: P[] };
      const axis = (f: string) => (f === 'L' || f === 'R' ? 'v' : 'h');
      const shape = d.folds.length === 1 ? '1' : `${d.folds.length}-${new Set(d.folds.map(axis)).size === 1 ? 'same' : 'cross'}`;
      return {
        answers: answersFrom(options, [holesAfterUnfold(d.n, d.folds, d.punches)]),
        signature: `paper-fold:${shape}${d.punches.length > 1 ? '-multi' : ''}`,
      };
    },
  },
};

const cast = <T>(f: (input: T) => unknown): CheckFn => f as CheckFn;
const single = (xs: string[]) => (xs.length === 1 ? xs[0] : xs);

export const SPATIAL_CHECKS: Record<string, CheckFn> = {
  'shape-transform': cast((i: { cells: string; ops: string[] }) => shapeKey(i.ops.reduce((ps, op) => transform(ps, op), parse(i.cells)))),
  'rotation-match': cast((i: { shape: string; options: string[] }) => {
    const ok = turns(parse(i.shape));
    return single(i.options.filter((o) => ok.includes(shapeKey(parse(o)))));
  }),
  'cube-opposite': cast((i: { net: string; labels: string[]; label: string }) => cubeOpposite(i.net, i.labels, i.label)),
  'net-folds': cast((i: { net: string }) => rollNet(parse(i.net)) !== null),
  'net-select': cast((i: { options: string[]; wantValid: boolean }) => single(i.options.filter((o) => (rollNet(parse(o)) !== null) === i.wantValid))),
  'piece-fits': cast((i: { hole: string; piece: string }) => turns(parse(i.piece)).includes(shapeKey(parse(i.hole)))),
  'piece-select': cast((i: { hole: string; options: string[] }) => single(i.options.filter((o) => turns(parse(o)).includes(shapeKey(parse(i.hole)))))),
  compass: cast((i: { start: string; turns: string[] }) => compass(i.start, i.turns)),
  'grid-walk': cast((i: { start: string; moves: Move[] }) => walk(i.start, i.moves)),
  'relative-direction': cast((i: { legs: { dir: string; km: number }[] }) => relativeDirection(i.legs)),
  unfold: cast((i: { n: number; folds: string[]; punches: P[] }) => holesAfterUnfold(i.n, i.folds, i.punches)),
};

export { encode as encodeCells, parse as parseCellList };
