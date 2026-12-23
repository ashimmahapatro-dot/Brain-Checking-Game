// Speed-round data format (encoding only).

export type SpeedKind =
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'
  | 'precedence'
  | 'square'
  | 'percent'
  | 'sum-list'
  | 'complement-100'
  | 'double-chain'
  | 'round'
  | 'fraction-compare'
  | 'product-compare'
  | 'letter-step'
  | 'true-product'
  | 'true-sum'
  | 'estimate-product'
  | 'clock-add'
  | 'clock-diff'
  | 'same-pairs'
  | 'operator'
  | 'count-even';

export interface SpeedSpec {
  kind: SpeedKind;
  /** numeric givens */
  n: Record<string, number>;
  /** list or text givens (number lists, letter runs, string pairs) */
  list?: (number | string)[];
}

export const EQUAL_TEXT = 'they are equal';
export const OPERATORS = ['+', '−', '×', '÷'];
export const hhmm = (minutes: number) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Subtype of each speed item: rapid calculation, quick pattern recognition, timed reasoning. */
export const SPEED_SUBTYPE: Record<SpeedKind, string> = {
  add: 'speed-calculation',
  subtract: 'speed-calculation',
  multiply: 'speed-calculation',
  divide: 'speed-calculation',
  precedence: 'speed-calculation',
  square: 'speed-calculation',
  percent: 'speed-calculation',
  'sum-list': 'speed-calculation',
  'complement-100': 'speed-calculation',
  'double-chain': 'speed-calculation',
  round: 'speed-calculation',
  'letter-step': 'speed-pattern',
  'same-pairs': 'speed-pattern',
  'count-even': 'speed-pattern',
  'true-product': 'speed-pattern',
  'true-sum': 'speed-pattern',
  'fraction-compare': 'speed-reasoning',
  'product-compare': 'speed-reasoning',
  'estimate-product': 'speed-reasoning',
  'clock-add': 'speed-reasoning',
  'clock-diff': 'speed-reasoning',
  operator: 'speed-reasoning',
};
