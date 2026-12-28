import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG contrast of the theme colours in globals.css: 4.5:1 for text, 3:1 for
// control edges and puzzle ink.
const css = readFileSync('src/app/globals.css', 'utf8').replaceAll('\r\n', '\n');

function tokens(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1]!, m[2]!]));
}
const roots = [...css.matchAll(/:root \{([^}]*)\}/g)].map((m) => tokens(m[1]!));
const dark = roots[0]!;
const themes = { dark, light: { ...dark, ...roots[1]! } };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe.each(Object.entries(themes))('%s theme contrast', (_name, t) => {
  it.each([
    ['text', 'bg'],
    ['text', 'surface'],
    ['muted', 'bg'],
    ['muted', 'surface'],
    ['on-accent', 'accent'],
    ['danger', 'surface'],
    ['good', 'surface'],
  ])('%s on %s is readable text', (fg, bg) => {
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['bg', 'surface', 'surface-2'])('control borders stand out on %s', (bg) => {
    expect(t['control-border']).toBeDefined();
    expect(contrast(t['control-border']!, t[bg]!)).toBeGreaterThanOrEqual(3);
  });

  it.each(['red', 'green', 'blue', 'yellow'])('%s puzzle ink is visible on a card', (ink) => {
    // An ink passes on its own, or through the outline drawn around it.
    const colours = [t[`ink-${ink}`], t[`ink-${ink}-edge`]].filter((c) => c !== undefined);
    expect(colours.length).toBeGreaterThan(0);
    expect(Math.max(...colours.map((c) => contrast(c, t.surface!)))).toBeGreaterThanOrEqual(3);
  });
});
