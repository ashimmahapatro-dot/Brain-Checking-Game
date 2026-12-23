// Puzzle engine: runs a template with deterministic seeds and keeps only
// puzzles that pass independent validation. Used by the bank builder and at play time.
import type { CategoryId, Level, Puzzle, ValidationStatus } from '@/domain/types';
import { validatePuzzle } from '@/domain/validation/validate';
import { RetryError, type PuzzleDraft, type Template } from './draft';
import { LOGICAL_TEMPLATES } from './logical';
import { MEMORY_TEMPLATES } from './memory';
import { NUMERICAL_TEMPLATES } from './numerical';
import { PATTERN_TEMPLATES } from './pattern';
import { createRng, hashSeed } from './rng';
import { SPATIAL_TEMPLATES } from './spatial';
import { VERBAL_TEMPLATES } from './verbal';
import { ATTENTION_TEMPLATES } from './attention';
import { MATH_TEMPLATES } from './math';
import { CRITICAL_TEMPLATES } from './critical';
import { SPEED_TEMPLATES } from './speed';

export const TEMPLATES: Record<CategoryId, Template[]> = {
  logical: LOGICAL_TEMPLATES,
  numerical: NUMERICAL_TEMPLATES,
  pattern: PATTERN_TEMPLATES,
  memory: MEMORY_TEMPLATES,
  spatial: SPATIAL_TEMPLATES,
  verbal: VERBAL_TEMPLATES,
  attention: ATTENTION_TEMPLATES,
  math: MATH_TEMPLATES,
  critical: CRITICAL_TEMPLATES,
  speed: SPEED_TEMPLATES,
};

export interface GenerateStats {
  attempts: number;
  retries: number;
  rejected: number;
  lastErrors: string[];
}

export function toPuzzle(draft: PuzzleDraft, id: string, signature: string, status: ValidationStatus): Puzzle {
  const p: Puzzle = {
    id,
    category: draft.category,
    subtype: draft.subtype,
    difficulty: draft.difficulty,
    question: draft.question,
    correctAnswer: draft.correctAnswer,
    explanation: draft.explanation,
    solvingMethod: draft.solvingMethod,
    estimatedDifficulty: draft.estimatedDifficulty,
    validationStatus: status,
    signature,
    data: draft.data,
  };
  if (draft.options) p.options = draft.options;
  if (draft.timeLimit !== undefined) p.timeLimit = draft.timeLimit;
  return p;
}

/**
 * Generates one validated puzzle. Tries successive derived seeds; a draft that
 * the generator abandons (RetryError) or that fails validation is discarded.
 */
export function generatePuzzle(
  template: Template,
  level: Level,
  seed: number,
  opts: { maxAttempts?: number; status?: ValidationStatus } = {},
): { puzzle: Puzzle | null; stats: GenerateStats } {
  const stats: GenerateStats = { attempts: 0, retries: 0, rejected: 0, lastErrors: [] };
  if (!template.levels.includes(level)) return { puzzle: null, stats };
  const max = opts.maxAttempts ?? 400;
  for (let attempt = 0; attempt < max; attempt++) {
    stats.attempts++;
    const rng = createRng(hashSeed(template.id, level, seed, attempt));
    let draft: PuzzleDraft;
    try {
      draft = template.generate(rng, level);
    } catch (err) {
      if (err instanceof RetryError) {
        stats.retries++;
        continue;
      }
      throw err;
    }
    const res = validatePuzzle(draft);
    if (!res.ok) {
      stats.rejected++;
      stats.lastErrors = [...stats.lastErrors.slice(-4), ...res.errors.slice(0, 2)];
      continue;
    }
    const id = `${template.category}-${template.id}-L${level}-${seed}-${attempt}`;
    return { puzzle: toPuzzle(draft, id, res.signature, opts.status ?? 'runtime-validated'), stats };
  }
  return { puzzle: null, stats };
}
