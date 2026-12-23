// Generic explanation checks: arithmetic and number properties.
import { evaluate } from '../expr';
import type { CheckFn } from '../types';

export function isPrime(n: number): boolean {
  if (!Number.isInteger(n) || n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

export function digits(n: number): number[] {
  return String(Math.abs(n)).split('').map(Number);
}

function nums(input: unknown): number[] {
  if (!Array.isArray(input) || !input.every((x) => typeof x === 'number')) throw new Error('expected number[]');
  return input as number[];
}

export const commonChecks: Record<string, CheckFn> = {
  /** { expr, vars? } -> numeric value */
  expr: (input) => {
    const { expr, vars } = input as { expr: string; vars?: Record<string, number> };
    return evaluate(expr, vars ?? {});
  },
  differences: (input) => {
    const t = nums(input);
    return t.slice(1).map((v, i) => v - t[i]!);
  },
  ratios: (input) => {
    const t = nums(input);
    return t.slice(1).map((v, i) => v / t[i]!);
  },
  'digit-sum': (input) => digits(input as number).reduce((a, b) => a + b, 0),
  'digit-product': (input) => digits(input as number).reduce((a, b) => a * b, 1),
  'digit-reverse': (input) => Number(String(input as number).split('').reverse().join('')),
  'next-prime': (input) => {
    let n = (input as number) + 1;
    while (!isPrime(n)) n++;
    return n;
  },
  'all-prime': (input) => nums(input).every(isPrime),
  /** { values, expr } evaluates expr with x bound to each value */
  map: (input) => {
    const { values, expr } = input as { values: number[]; expr: string };
    return values.map((x) => evaluate(expr, { x }));
  },
};
