// Data format for pattern figures. Shared by generators, solvers and renderers.
// Contains encoding only: no puzzle or answer logic.

export const SHAPES = ['triangle', 'square', 'pentagon', 'hexagon'] as const; // ordered by sides
export const FILLS = ['empty', 'striped', 'solid'] as const;
export const SIZES = ['small', 'medium', 'large'] as const;
export const MAX_COUNT = 6;
/** Arrow orientation in 45° steps, 0 = pointing up, clockwise. */
export const ROTATIONS = 8;

export type Shape = (typeof SHAPES)[number] | 'arrow';
export interface Figure {
  shape: Shape;
  count: number;
  fill: number; // index into FILLS
  size: number; // index into SIZES
  rot: number; // 0..7, meaningful for arrows
}

export const ATTRS = ['shape', 'count', 'fill', 'size', 'rot'] as const;
export type Attr = (typeof ATTRS)[number];

export function encodeFigure(f: Figure): string {
  return `${f.shape}|${f.count}|${f.fill}|${f.size}|${f.rot}`;
}

export function parseFigure(s: string): Figure {
  const [shape, count, fill, size, rot] = s.split('|');
  if (!shape || count === undefined || fill === undefined || size === undefined || rot === undefined) {
    throw new Error(`Bad figure encoding: ${s}`);
  }
  return { shape: shape as Shape, count: Number(count), fill: Number(fill), size: Number(size), rot: Number(rot) };
}

/** Numeric value of an attribute (shape -> index in SHAPES, arrow -> -1). */
export function attrValue(f: Figure, a: Attr): number {
  if (a === 'shape') return f.shape === 'arrow' ? -1 : SHAPES.indexOf(f.shape);
  return f[a];
}

export function describeFigure(f: Figure): string {
  const plural = f.count > 1 ? 's' : '';
  const base = `${f.count} ${SIZES[f.size]} ${FILLS[f.fill]}`;
  if (f.shape === 'arrow') {
    const dir = ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'][f.rot];
    return `${base} arrow${plural} pointing ${dir}`;
  }
  return `${base} ${f.shape}${plural}`;
}
