// Builds the frozen puzzle bank (pure: no file access). Every (template, level)
// pair contributes one puzzle; further seeds are tried only to add puzzles with
// new structural signatures, until the category reaches its signature target.
import { generatePuzzle, TEMPLATES } from '@/domain/puzzles/engine';
import type { CategoryId, Level, Puzzle } from '@/domain/types';

export const SIGNATURE_TARGET = 24;
const EXTRA_ROUNDS = 12;

export interface CategoryReport {
  category: CategoryId;
  puzzles: number;
  signatures: number;
  perLevel: Record<Level, number>;
  failures: string[];
}

export function buildCategory(category: CategoryId): { puzzles: Puzzle[]; report: CategoryReport } {
  const templates = TEMPLATES[category];
  if (!templates) throw new Error(`no templates for ${category}`);
  const puzzles: Puzzle[] = [];
  const signatures = new Set<string>();
  const failures: string[] = [];
  const add = (p: Puzzle) => {
    puzzles.push({ ...p, id: p.id.replace(/-\d+$/, ''), validationStatus: 'validated' });
    signatures.add(p.signature);
  };

  for (const t of templates) {
    for (const level of t.levels) {
      const { puzzle, stats } = generatePuzzle(t, level, 0);
      if (puzzle) add(puzzle);
      else failures.push(`${t.id} L${level}: no valid puzzle in ${stats.attempts} attempts (${stats.lastErrors.join('; ')})`);
    }
  }
  for (let round = 1; round <= EXTRA_ROUNDS && signatures.size < SIGNATURE_TARGET; round++) {
    for (const t of templates) {
      for (const level of t.levels) {
        if (signatures.size >= SIGNATURE_TARGET) break;
        const { puzzle } = generatePuzzle(t, level, round, { maxAttempts: 60 });
        if (puzzle && !signatures.has(puzzle.signature)) add(puzzle);
      }
    }
  }
  const perLevel = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<Level, number>;
  for (const p of puzzles) perLevel[p.difficulty]++;
  puzzles.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { puzzles, report: { category, puzzles: puzzles.length, signatures: signatures.size, perLevel, failures } };
}
