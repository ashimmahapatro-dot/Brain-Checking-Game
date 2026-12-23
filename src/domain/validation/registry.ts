// Maps subtypes to their independent solvers and check kinds to checkers.
import { commonChecks } from './checks/common';
import { LOGICAL_CHECKS, LOGICAL_SOLVERS } from './solvers/logical';
import { MEMORY_CHECKS, MEMORY_SOLVERS } from './solvers/memory';
import { NUMERICAL_SOLVERS } from './solvers/numerical';
import { PATTERN_CHECKS, PATTERN_SOLVERS } from './solvers/pattern';
import { SPATIAL_CHECKS, SPATIAL_SOLVERS } from './solvers/spatial';
import { VERBAL_CHECKS, VERBAL_SOLVERS } from './solvers/verbal';
import { ATTENTION_CHECKS, ATTENTION_SOLVERS } from './solvers/attention';
import { MATH_CHECKS, MATH_SOLVERS } from './solvers/math';
import { CRITICAL_CHECKS, CRITICAL_SOLVERS } from './solvers/critical';
import { SPEED_CHECKS, SPEED_SOLVERS } from './solvers/speed';
import type { CheckFn, Solver } from './types';

function merge<T>(...maps: Record<string, T>[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const m of maps) {
    for (const [k, v] of Object.entries(m)) {
      if (k in out) throw new Error(`duplicate registry key ${k}`);
      out[k] = v;
    }
  }
  return out;
}

export const SOLVERS: Record<string, Solver> = merge(NUMERICAL_SOLVERS, LOGICAL_SOLVERS, PATTERN_SOLVERS, MEMORY_SOLVERS, SPATIAL_SOLVERS, VERBAL_SOLVERS, ATTENTION_SOLVERS, MATH_SOLVERS, CRITICAL_SOLVERS, SPEED_SOLVERS);
export const CHECKS: Record<string, CheckFn> = merge(commonChecks, LOGICAL_CHECKS, PATTERN_CHECKS, MEMORY_CHECKS, SPATIAL_CHECKS, VERBAL_CHECKS, ATTENTION_CHECKS, MATH_CHECKS, CRITICAL_CHECKS, SPEED_CHECKS);
