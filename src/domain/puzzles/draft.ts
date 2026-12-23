// Generator-side puzzle types. A generator returns a PuzzleDraft; the bank
// builder or runtime validates it (src/domain/validation) before use.
import type { CategoryId, ExplanationStep, Level } from '@/domain/types';
import type { Rng } from './rng';

export interface PuzzleDraft {
  category: CategoryId;
  subtype: string;
  /** Generator's own template id (informational; signatures come from the solver). */
  template: string;
  difficulty: Level;
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: ExplanationStep[];
  solvingMethod: string;
  estimatedDifficulty: number;
  timeLimit?: number;
  /** Machine-readable problem statement, read by solvers and renderers. */
  data: unknown;
}

export interface Template {
  id: string;
  category: CategoryId;
  subtype: string;
  levels: readonly Level[];
  generate(rng: Rng, level: Level): PuzzleDraft;
}

/** Thrown when random parameters are unsuitable; the caller retries with another seed. */
export class RetryError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'RetryError';
  }
}

export function retry(reason: string): never {
  throw new RetryError(reason);
}

/** Correct answer plus distinct distractors, shuffled. Retries if too few distinct options. */
export function makeOptions(rng: Rng, correct: string, distractors: string[], count = 4): string[] {
  const unique = [...new Set(distractors.filter((d) => d !== correct))];
  if (unique.length < count - 1) retry(`only ${unique.length} distinct distractors`);
  return rng.shuffle([correct, ...rng.sample(unique, count - 1)]);
}

export const TIME_BY_LEVEL: Record<Level, number> = { 1: 45, 2: 60, 3: 75, 4: 90, 5: 120 };

export function step(text: string, check?: ExplanationStep['check']): ExplanationStep {
  return check ? { text, check } : { text };
}
