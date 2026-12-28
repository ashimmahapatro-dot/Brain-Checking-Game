'use client';
// Data-driven stimulus renderers. Each puzzle's `data` (see domain/puzzles/formats)
// says what to draw; the question text stays as the accessible fallback.
import { useEffect, useState, type ReactNode } from 'react';
import { parseCells, type Cell } from '@/domain/puzzles/formats/cells';
import type { Puzzle } from '@/domain/types';
import { CellsSvg, FigureSvg } from './Figure';

type Data = Record<string, unknown> & { kind?: string };
const dataOf = (p: Puzzle): Data => (typeof p.data === 'object' && p.data !== null ? (p.data as Data) : {});

const INLINE_STIMULUS = new Set(['flanker', 'row', 'text', 'compare']);

/** The question as shown above a rendered stimulus (inline copies of the stimulus are dropped). */
export function promptOf(p: Puzzle): string {
  const d = dataOf(p);
  if (d.kind && INLINE_STIMULUS.has(d.kind)) {
    const i = p.question.indexOf('?');
    if (i > 0) return p.question.slice(0, i + 1);
  }
  if (d.kind === 'table') {
    const i = p.question.lastIndexOf('. ');
    if (i > 0) return p.question.slice(i + 2);
  }
  return p.question;
}

// ---------- option rendering ----------

const FIGURE_KINDS = new Set(['figure-analogy', 'figure-sequence', 'matrix', 'odd-figure']);
const SHAPE_KINDS = new Set(['mental-rotation', 'shape-transform', 'piece-fit']);

export function optionVisual(p: Puzzle, option: string, index: number): ReactNode | null {
  const d = dataOf(p);
  const label = `Option ${index + 1}`;
  if (d.kind && FIGURE_KINDS.has(d.kind)) return <FigureSvg code={option} size={64} />;
  if (d.kind && SHAPE_KINDS.has(d.kind)) return <CellsSvg cells={option} size={64} label={`${label}: shape`} />;
  if (d.kind === 'cube-net' && d.query !== 'opposite') return <CellsSvg cells={option} size={72} label={`${label}: net`} />;
  if (d.kind === 'paper-fold') return <CellsSvg cells={option} grid={Number(d.n) || 4} holes size={64} label={`${label}: unfolded sheet`} />;
  if (p.category === 'memory' && d.kind === 'grid' && typeof d.query === 'object' && d.query && ['same-pattern', 'mirror-pattern'].includes((d.query as { q: string }).q)) {
    return <CellsSvg cells={option} grid={Number(d.size) || 4} size={64} label={`${label}: grid`} />;
  }
  return null;
}

// ---------- small building blocks ----------

const INK: Record<string, string> = { red: 'var(--ink-red)', green: 'var(--ink-green)', blue: 'var(--ink-blue)', yellow: 'var(--ink-yellow)' };
const GLYPH: Record<string, string> = { circle: '●', square: '■', triangle: '▲' };

function SymbolGrid({ grid, label, highlight }: { grid: (string | null)[][]; label: string; highlight?: string }) {
  return (
    <table className="stim-grid" aria-label={label}>
      <tbody>
        {grid.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => {
              let content: ReactNode = cell ?? '';
              let color: string | undefined;
              let ink: string | undefined;
              if (cell && cell.includes(':')) {
                const [shape, colour] = cell.split(':');
                content = GLYPH[shape!] ?? shape;
                ink = colour;
                color = INK[colour!] ?? colour;
              }
              return (
                <td key={c} style={color ? { color } : undefined} data-ink={ink} data-hl={highlight && cell === highlight ? '1' : undefined}>
                  {content}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Row({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3" aria-label={label}>
      {children}
    </div>
  );
}

const Arrow = () => <span aria-hidden className="text-2xl text-[var(--muted)]">→</span>;
const Missing = () => (
  <span className="grid h-16 w-16 place-items-center rounded-lg border-2 border-dashed border-[var(--muted)] text-2xl" aria-label="missing figure">
    ?
  </span>
);

/** Region left after the folds (in sheet coordinates). */
function foldedRegion(n: number, folds: string[]) {
  let g = { r0: 0, r1: n - 1, c0: 0, c1: n - 1 };
  for (const f of folds) {
    const w = g.c1 - g.c0 + 1;
    const h = g.r1 - g.r0 + 1;
    if (f === 'L') g = { ...g, c0: g.c0 + w / 2 };
    else if (f === 'R') g = { ...g, c1: g.c1 - w / 2 };
    else if (f === 'T') g = { ...g, r0: g.r0 + h / 2 };
    else if (f === 'B') g = { ...g, r1: g.r1 - h / 2 };
  }
  return g;
}

// ---------- answer-phase stimulus ----------

export function Stimulus({ puzzle }: { puzzle: Puzzle }) {
  const d = dataOf(puzzle);
  // Memory and numerical puzzles both use kind "grid"; only memory grids are drawn.
  if ((d.kind === 'grid' || d.kind === 'layout') && puzzle.category !== 'memory') return null;
  switch (d.kind) {
    case 'figure-analogy': {
      const pairs = d.pairs as [string, string][];
      return (
        <div className="flex flex-col items-center gap-2">
          {pairs.map(([a, b], i) => (
            <Row key={i} label={`Example ${i + 1}`}>
              <FigureSvg code={a} />
              <Arrow />
              <FigureSvg code={b} />
            </Row>
          ))}
          <Row label="Complete this pair">
            <FigureSvg code={d.query as string} />
            <Arrow />
            <Missing />
          </Row>
        </div>
      );
    }
    case 'figure-sequence':
      return (
        <Row label="Sequence">
          {(d.figures as string[]).map((f, i) => (
            <FigureSvg key={i} code={f} size={60} />
          ))}
          <Missing />
        </Row>
      );
    case 'matrix': {
      const cells = d.cells as (string | null)[];
      return (
        <div className="mx-auto grid w-fit grid-cols-3 gap-2" aria-label="3 by 3 grid of figures">
          {cells.map((c, i) => (c ? <FigureSvg key={i} code={c} size={64} /> : <Missing key={i} />))}
        </div>
      );
    }
    case 'mental-rotation':
    case 'shape-transform':
      return (
        <Row>
          <CellsSvg cells={d.shape as string} size={96} label="Original shape" />
        </Row>
      );
    case 'piece-fit': {
      const n = Number(d.board) || 4;
      const hole = parseCells(d.hole as string);
      const filled: Cell[] = [];
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!hole.some((h) => h[0] === r && h[1] === c)) filled.push([r, c]);
      return (
        <Row>
          <CellsSvg cells={filled} grid={n} size={112} label="Board with a gap" />
        </Row>
      );
    }
    case 'paper-fold': {
      const n = Number(d.n) || 4;
      const g = foldedRegion(n, d.folds as string[]);
      const away: Cell[] = [];
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (r < g.r0 || r > g.r1 || c < g.c0 || c > g.c1) away.push([r, c]);
      return (
        <Row>
          <CellsSvg cells={d.punches as Cell[]} grid={n} holes shade={away} size={112} label="Folded sheet: the shaded part is folded away; circles mark the punched holes" />
        </Row>
      );
    }
    case 'cube-net':
      if (d.query === 'opposite') {
        return (
          <Row>
            <CellsSvg cells={d.net as string} labels={d.labels as string[]} size={128} label={`Cube net with faces ${(d.labels as string[]).join(', ')}`} />
          </Row>
        );
      }
      return null;
    case 'diff':
      return (
        <Row>
          <SymbolGrid grid={d.a as string[][]} label="First grid" />
          <SymbolGrid grid={d.b as string[][]} label="Second grid" />
        </Row>
      );
    case 'count':
    case 'scan':
      return <SymbolGrid grid={d.grid as string[][]} label="Grid" />;
    case 'row':
      return <p className="stim-text text-center text-2xl tracking-wide">{(d.row as string[]).join(' ')}</p>;
    case 'flanker':
      return (
        <div className="stim-text text-center text-3xl leading-relaxed">
          {(d.rows as string[]).map((r, i) => (
            <div key={i}>{r}</div>
          ))}
        </div>
      );
    case 'compare':
      return (
        <div className="stim-text flex flex-col items-center gap-1 font-mono text-2xl tracking-[0.3em]">
          <span>{d.a as string}</span>
          <span>{d.b as string}</span>
        </div>
      );
    case 'text':
      return <p className="stim-text text-center text-xl leading-relaxed">{d.text as string}</p>;
    case 'stroop':
      return (
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-2xl font-bold" aria-label="Colour words">
          {(d.items as { word: string; ink: string }[]).map((it, i) => (
            <span key={i} style={{ color: INK[it.ink] ?? it.ink }} data-ink={it.ink} aria-label={`${it.word} in ${it.ink} ink`}>
              {it.word.toUpperCase()}
            </span>
          ))}
        </p>
      );
    case 'table': {
      const t = d.table as { rows: string[]; cols: string[]; values: number[][] };
      return (
        <table className="stim-table mx-auto">
          <caption className="pb-1 text-sm text-[var(--muted)]">{puzzle.question.split(':')[0]}</caption>
          <thead>
            <tr>
              <th />
              {t.cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={r}>
                <th>{r}</th>
                {t.values[i]!.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'grid': {
      // memory: after study, the changed grid for added/removed-cell questions
      const q = d.query as { q: string; probe?: Cell[] } | undefined;
      if (q?.probe) return <CellsSvg cells={q.probe} grid={Number(d.size) || 4} size={128} label="The grid now" />;
      return null;
    }
    case 'layout': {
      const q = d.query as { q: string; probe?: (string | null)[][] } | undefined;
      if (q?.q === 'swapped' && q.probe) return <SymbolGrid grid={q.probe} label="The layout now" />;
      return null;
    }
    default:
      return null;
  }
}

// ---------- memory study phase ----------

export const hasStudy = (p: Puzzle): boolean => p.category === 'memory' && ['sequence', 'grid', 'pairs', 'layout'].includes(dataOf(p).kind ?? '');

export function studyMs(p: Puzzle): number {
  const d = dataOf(p);
  if (d.kind === 'sequence') return (d.items as string[]).length * Number(d.perItemMs);
  if (d.kind === 'pairs') return (d.pairs as unknown[]).length * Number(d.perPairMs);
  return Number(d.studyMs) || 3000;
}

/** Shows the material to remember, then calls onDone. Sequences show one item at a time. */
export function Study({ puzzle, onDone }: { puzzle: Puzzle; onDone: () => void }) {
  const d = dataOf(puzzle);
  const steps = d.kind === 'sequence' ? (d.items as string[]).length : d.kind === 'pairs' ? (d.pairs as unknown[]).length : 1;
  const stepMs = d.kind === 'sequence' ? Number(d.perItemMs) : d.kind === 'pairs' ? Number(d.perPairMs) : studyMs(puzzle);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => (step + 1 >= steps ? onDone() : setStep(step + 1)), stepMs);
    return () => clearTimeout(t);
  }, [step, steps, stepMs, onDone]);

  let body: ReactNode = null;
  if (d.kind === 'sequence') {
    body = (
      <p key={step} className="stim-flash text-center text-5xl font-bold" aria-live="assertive">
        {(d.items as string[])[step]}
      </p>
    );
  } else if (d.kind === 'pairs') {
    const [cue, target] = (d.pairs as [string, string][])[step]!;
    body = (
      <p key={step} className="stim-flash text-center text-4xl font-bold" aria-live="assertive">
        {cue} – {target}
      </p>
    );
  } else if (d.kind === 'grid') {
    body = <CellsSvg cells={d.cells as Cell[]} grid={Number(d.size) || 4} size={160} label="Remember the lit squares" />;
  } else if (d.kind === 'layout') {
    body = <SymbolGrid grid={d.grid as (string | null)[][]} label="Remember where each symbol is" />;
  }
  return (
    <div className="flex flex-col items-center gap-4" data-testid="study">
      <p className="text-sm text-[var(--muted)]">
        Remember this{steps > 1 ? ` (${step + 1} of ${steps})` : ''}.
      </p>
      <div className="flex min-h-40 items-center justify-center">{body}</div>
      <button type="button" className="btn-secondary" onClick={onDone}>
        I&apos;m ready
      </button>
    </div>
  );
}
