// Math problem-solving data format (encoding only).
// Every problem is a kind plus its named numeric givens; the UI shows `unit` after the answer.

export type MathKind =
  | 'percent-of'
  | 'percent-change'
  | 'reverse-percent'
  | 'successive-percent'
  | 'ratio-share'
  | 'ratio-scale'
  | 'inverse-proportion'
  | 'travel-time'
  | 'average-speed'
  | 'work-together'
  | 'meeting-time'
  | 'age-ratio'
  | 'age-sum'
  | 'profit-percent'
  | 'simple-interest'
  | 'compound-interest'
  | 'mixture'
  | 'average-missing'
  | 'average-new'
  | 'sum-difference'
  | 'consecutive-sum'
  | 'digit-reversal'
  | 'handshakes'
  | 'arrangements'
  | 'probability-one'
  | 'probability-two'
  | 'rectangle-area'
  | 'lcm-meet'
  | 'gcd-tiles'
  | 'clock-angle';

export interface MathSpec {
  kind: MathKind;
  p: Record<string, number>;
  unit?: string;
}

/** Subtype (puzzle family) of each kind of word problem. */
export const MATH_SUBTYPE: Record<MathKind, string> = {
  'percent-of': 'math-percent',
  'percent-change': 'math-percent',
  'reverse-percent': 'math-percent',
  'successive-percent': 'math-percent',
  'ratio-share': 'math-ratio-rate',
  'ratio-scale': 'math-ratio-rate',
  'inverse-proportion': 'math-ratio-rate',
  'travel-time': 'math-ratio-rate',
  'average-speed': 'math-ratio-rate',
  'work-together': 'math-ratio-rate',
  'meeting-time': 'math-ratio-rate',
  'age-ratio': 'math-algebra',
  'age-sum': 'math-algebra',
  'sum-difference': 'math-algebra',
  'consecutive-sum': 'math-algebra',
  'digit-reversal': 'math-algebra',
  'profit-percent': 'math-money',
  'simple-interest': 'math-money',
  'compound-interest': 'math-money',
  mixture: 'math-average',
  'average-missing': 'math-average',
  'average-new': 'math-average',
  handshakes: 'math-counting',
  arrangements: 'math-counting',
  'probability-one': 'math-counting',
  'probability-two': 'math-counting',
  'rectangle-area': 'math-geometry-time',
  'lcm-meet': 'math-geometry-time',
  'gcd-tiles': 'math-geometry-time',
  'clock-angle': 'math-geometry-time',
};
