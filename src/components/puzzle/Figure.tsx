// SVG rendering of a pattern figure ("shape|count|fill|size|rot") and of cell sets ("r,c;r,c").
import { useId } from 'react';
import { describeFigure, parseFigure, type Figure as FigureData } from '@/domain/puzzles/formats/figure';
import { parseCells, type Cell } from '@/domain/puzzles/formats/cells';

const SIDES: Record<string, number> = { triangle: 3, square: 4, pentagon: 5, hexagon: 6 };

function polygon(sides: number, cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides + (sides === 4 ? Math.PI / 4 : 0);
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function positions(count: number): [number, number][] {
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const inRow = Math.min(cols, count - r * cols);
    const c = i % cols;
    const x = 50 + (c - (inRow - 1) / 2) * (90 / cols);
    const y = 50 + (r - (rows - 1) / 2) * (90 / Math.max(rows, 2));
    out.push([x, y]);
  }
  return out;
}

export function FigureSvg({ code, size = 72, label }: { code: string; size?: number; label?: string }) {
  const pid = useId().replace(/:/g, '');
  let f: FigureData;
  try {
    f = parseFigure(code);
  } catch {
    return <span>{code}</span>;
  }
  const cell = 90 / (f.count <= 1 ? 1.6 : f.count <= 4 ? 2.4 : 3.4);
  const r = cell * [0.3, 0.43, 0.56][f.size]!;
  const fill = f.fill === 2 ? 'currentColor' : f.fill === 1 ? `url(#h${pid})` : 'none';
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={label ?? describeFigure(f)} className="text-[var(--text)]">
      <defs>
        <pattern id={`h${pid}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" strokeWidth="2" />
        </pattern>
      </defs>
      {positions(f.count).map(([x, y], i) =>
        f.shape === 'arrow' ? (
          <g key={i} transform={`translate(${x} ${y}) rotate(${f.rot * 45})`}>
            <path
              d={`M0 ${-r} L${r * 0.75} 0 L${r * 0.3} 0 L${r * 0.3} ${r} L${-r * 0.3} ${r} L${-r * 0.3} 0 L${-r * 0.75} 0 Z`}
              fill={fill}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </g>
        ) : (
          <polygon key={i} points={polygon(SIDES[f.shape] ?? 4, x, y, r)} fill={fill} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        ),
      )}
    </svg>
  );
}

/** A cell set drawn on a grid. With `grid`, cells keep their exact positions on a grid×grid board. */
export function CellsSvg({
  cells,
  grid,
  size = 72,
  holes = false,
  label,
  labels,
  shade,
}: {
  cells: string | Cell[];
  grid?: number;
  size?: number;
  /** Draw the board filled and the cells as punched holes. */
  holes?: boolean;
  label: string;
  /** Text drawn in each cell, by index. */
  labels?: string[];
  /** Cells drawn shaded (e.g. the folded-away part of a sheet). */
  shade?: Cell[];
}) {
  const list = typeof cells === 'string' ? parseCells(cells) : cells;
  const rows = grid ?? Math.max(1, ...list.map((c) => c[0] + 1));
  const cols = grid ?? Math.max(1, ...list.map((c) => c[1] + 1));
  const n = Math.max(rows, cols);
  const u = 100 / n;
  const ox = ((n - cols) * u) / 2;
  const oy = ((n - rows) * u) / 2;
  const key = (r: number, c: number) => `${r},${c}`;
  const shaded = new Set((shade ?? []).map((c) => key(c[0], c[1])));
  const all: Cell[] = [];
  if (grid !== undefined) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) all.push([r, c]);
  return (
    <svg viewBox="-2 -2 104 104" width={size} height={size} role="img" aria-label={label}>
      {all.map(([r, c]) => (
        <rect
          key={`g${r}-${c}`}
          x={ox + c * u}
          y={oy + r * u}
          width={u}
          height={u}
          fill={holes ? (shaded.has(key(r, c)) ? 'var(--muted)' : 'var(--surface-2)') : shaded.has(key(r, c)) ? 'var(--muted)' : 'none'}
          stroke="var(--grid)"
          strokeWidth="1"
        />
      ))}
      {list.map(([r, c], i) =>
        holes ? (
          <circle key={`h${i}`} cx={ox + c * u + u / 2} cy={oy + r * u + u / 2} r={u * 0.28} fill="var(--bg)" stroke="var(--text)" strokeWidth="1.5" />
        ) : (
          <g key={`c${i}`}>
            <rect x={ox + c * u + 1} y={oy + r * u + 1} width={u - 2} height={u - 2} rx="2" fill="var(--accent)" stroke="var(--text)" strokeWidth="1" />
            {labels?.[i] && (
              <text x={ox + c * u + u / 2} y={oy + r * u + u / 2} dominantBaseline="central" textAnchor="middle" fontSize={u * 0.5} fill="var(--on-accent)" fontWeight="700">
                {labels[i]}
              </text>
            )}
          </g>
        ),
      )}
    </svg>
  );
}
