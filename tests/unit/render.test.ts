import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { hasStudy, optionVisual, promptOf, Stimulus, Study } from '@/components/puzzle/Stimulus';
import { PuzzlePlayer } from '@/components/puzzle/PuzzlePlayer';
import { CATEGORY_IDS, type Puzzle } from '@/domain/types';

// Every banked puzzle and every assessment form item must render without throwing.
const root = path.resolve(__dirname, '../..');
const read = (f: string) => JSON.parse(readFileSync(path.join(root, 'content/bank', f), 'utf8'));
const puzzles: Puzzle[] = [
  ...CATEGORY_IDS.flatMap((c) => (read(`${c}.json`) as { puzzles: Puzzle[] }).puzzles),
  ...Object.values((read('assessment.json') as { items: Record<string, Puzzle[]> }).items).flat(),
];

const VISUAL_KINDS = ['figure-analogy', 'figure-sequence', 'matrix', 'mental-rotation', 'shape-transform', 'piece-fit', 'paper-fold', 'diff', 'count', 'scan', 'stroop', 'table'];

describe('puzzle renderers', () => {
  it(`render all ${puzzles.length} puzzles (stimulus, options, prompt, study, player)`, () => {
    for (const p of puzzles) {
      const html = renderToStaticMarkup(createElement(Stimulus, { puzzle: p }));
      const kind = (p.data as { kind?: string }).kind ?? '';
      if (VISUAL_KINDS.includes(kind)) expect(html.length, `${p.id} stimulus`).toBeGreaterThan(0);
      p.options?.forEach((o, i) => {
        const v = optionVisual(p, o, i);
        if (v) renderToStaticMarkup(v);
      });
      expect(promptOf(p).length, p.id).toBeGreaterThan(5);
      if (hasStudy(p)) expect(renderToStaticMarkup(createElement(Study, { puzzle: p, onDone: () => {} }))).toContain('Remember');
      renderToStaticMarkup(
        createElement(PuzzlePlayer, { puzzle: p, timed: true, showFeedback: true, onSubmit: async () => ({ outcome: 'correct' as const, points: 0, level: 1 as const }), onNext: () => {} }),
      );
    }
  }, 60_000);

  it('drops inline stimulus copies from the prompt only where a renderer shows them', () => {
    const flanker = puzzles.find((p) => (p.data as { kind: string }).kind === 'flanker')!;
    expect(promptOf(flanker).endsWith('?')).toBe(true);
    expect(promptOf(flanker)).not.toMatch(/[←→↑↓]{3}/);
    const logical = puzzles.find((p) => p.category === 'logical')!;
    expect(promptOf(logical)).toBe(logical.question);
  });

  it('numerical number grids are not drawn as memory grids', () => {
    const numGrid = puzzles.find((p) => p.category === 'numerical' && (p.data as { kind: string }).kind === 'grid')!;
    expect(renderToStaticMarkup(createElement(Stimulus, { puzzle: numGrid }))).toBe('');
    expect(hasStudy(numGrid)).toBe(false);
  });
});
