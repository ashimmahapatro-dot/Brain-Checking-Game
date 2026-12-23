// Validates a puzzle independently of the code that generated it:
//  1. a separate solver checks every option and confirms exactly one fits;
//  2. every explanation check is recomputed, and the last one must equal the answer;
//  3. basic metadata and option sanity.
import { CATEGORY_IDS } from '@/domain/types';
import { CHECKS, SOLVERS } from './registry';
import type { PuzzleLike } from './types';

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  /** category:structure, used for duplicate detection. Empty if the solver failed. */
  signature: string;
}

export function canonical(v: unknown): string {
  return JSON.stringify(sortKeys(v));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

export function validatePuzzle(p: PuzzleLike): ValidationResult {
  const errors: string[] = [];
  let signature = '';

  // Metadata
  if (!(CATEGORY_IDS as readonly string[]).includes(p.category)) errors.push(`unknown category ${p.category}`);
  if (!Number.isInteger(p.difficulty) || p.difficulty < 1 || p.difficulty > 5) errors.push('difficulty must be 1-5');
  if (!(p.estimatedDifficulty >= 1 && p.estimatedDifficulty <= 5)) errors.push('estimatedDifficulty must be 1-5');
  if (!p.question.trim()) errors.push('empty question');
  if (!p.solvingMethod.trim()) errors.push('empty solvingMethod');
  if (!p.correctAnswer) errors.push('empty correctAnswer');
  if (p.timeLimit !== undefined && !(p.timeLimit > 0)) errors.push('timeLimit must be positive');

  // Options
  if (p.options) {
    if (p.options.length < 3 || p.options.length > 6) errors.push(`expected 3-6 options, got ${p.options.length}`);
    if (new Set(p.options).size !== p.options.length) errors.push('duplicate options');
    if (!p.options.includes(p.correctAnswer)) errors.push('correctAnswer is not one of the options');
  }

  // Independent solver
  const solver = SOLVERS[p.subtype];
  if (!solver) {
    errors.push(`no solver for subtype ${p.subtype}`);
  } else {
    try {
      const res = solver.solve(p.data, p.options);
      signature = `${p.category}:${res.signature}`;
      if (res.ambiguity) errors.push(`ambiguous: ${res.ambiguity}`);
      if (res.answers.length === 0) errors.push('solver found no valid answer');
      else if (res.answers.length > 1) errors.push(`more than one valid answer: ${res.answers.join(' | ')}`);
      else if (res.answers[0] !== p.correctAnswer) errors.push(`solver answer "${res.answers[0]}" differs from key "${p.correctAnswer}"`);
    } catch (err) {
      errors.push(`solver error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Explanation
  if (p.explanation.length === 0) errors.push('empty explanation');
  p.explanation.forEach((s, i) => {
    if (!s.text.trim()) errors.push(`explanation step ${i + 1} has no text`);
    if (!s.check) return;
    const fn = CHECKS[s.check.kind];
    if (!fn) {
      errors.push(`explanation step ${i + 1}: unknown check kind ${s.check.kind}`);
      return;
    }
    try {
      const got = fn(s.check.input);
      if (canonical(got) !== canonical(s.check.expected)) {
        errors.push(`explanation step ${i + 1} claims ${canonical(s.check.expected)} but recomputes to ${canonical(got)}`);
      }
    } catch (err) {
      errors.push(`explanation step ${i + 1} check error: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  const last = p.explanation[p.explanation.length - 1];
  if (last && !last.check) errors.push('last explanation step has no check');
  if (last?.check && String(last.check.expected) !== p.correctAnswer) {
    errors.push(`explanation ends at "${String(last.check.expected)}", not the answer "${p.correctAnswer}"`);
  }

  return { ok: errors.length === 0, errors, signature };
}
