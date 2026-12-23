// Validation-side types. Deliberately independent of generator code.
import type { CategoryId, ExplanationStep } from '@/domain/types';

/** Anything shaped like a puzzle (draft or bank entry). */
export interface PuzzleLike {
  category: CategoryId;
  subtype: string;
  difficulty: number;
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: ExplanationStep[];
  solvingMethod: string;
  estimatedDifficulty: number;
  timeLimit?: number;
  data?: unknown;
}

export interface SolveResult {
  /** MC: every option that satisfies the problem. Free entry: the computed answer(s). */
  answers: string[];
  /** Structural signature derived from the problem data (numbers and names abstracted). */
  signature: string;
  /** Set when the problem itself admits more than one defensible answer. */
  ambiguity?: string;
}

export interface Solver {
  solve(data: unknown, options: string[] | undefined): SolveResult;
}

/** Recomputes the value an explanation step claims. */
export type CheckFn = (input: unknown) => unknown;

export class SolverError extends Error {}
