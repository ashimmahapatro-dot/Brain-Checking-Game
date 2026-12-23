// A short celebration: 16 small pieces fly outwards once and fade (CSS only,
// about 900 ms, no timers). Shown only when animations are on.
const COLOURS = [
  "var(--accent)",
  "var(--good)",
  "var(--text)",
  "var(--danger)",
];

export function Burst() {
  return (
    <div className="burst" data-testid="burst" aria-hidden>
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          style={
            {
              "--a": `${i * 22.5}deg`,
              "--c": COLOURS[i % COLOURS.length],
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
