// A value with its range on a 0–100 % track, drawn as plain SVG (design-system
// "range bar"). The aria label carries the same numbers as text.
const W = 200;
const H = 14;

export function RangeBar({ label, value, low, high, n }: { label: string; value: number; low: number; high: number; n: number }) {
  const x = (v: number) => Math.max(0, Math.min(1, v)) * W;
  const p = (v: number) => Math.round(v * 100);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${p(value)} % (range ${p(low)}–${p(high)} %, ${n} answers)`} className="h-4 w-full max-w-xs">
      <rect x={0} y={H / 2 - 1} width={W} height={2} fill="var(--grid)" />
      <rect x={x(low)} y={2} width={Math.max(1, x(high) - x(low))} height={H - 4} rx={3} fill="var(--accent)" opacity={0.35} />
      <rect x={x(value) - 1.5} y={0} width={3} height={H} fill="var(--accent)" />
    </svg>
  );
}
