// Critical-thinking data format (encoding and text rendering only; no solving).

export interface Item {
  name: string;
  attrs: Record<string, number>;
}

export type Rule =
  | { op: 'and' | 'or'; args: Rule[] }
  | { op: 'not'; arg: Rule }
  | { op: 'ge' | 'lt'; attr: string; value: number }
  | { op: 'is'; attr: string }; // boolean attribute stored as 0/1

export type Claim =
  | { t: 'greater-every'; a: string; b: string }
  | { t: 'total-greater'; a: string; b: string }
  | { t: 'rose-every'; a: string }
  | { t: 'highest-in'; a: string; col: string };

export type Constraint =
  | { t: 'multiple'; m: number }
  | { t: 'remainder'; m: number; r: number }
  | { t: 'gt'; v: number }
  | { t: 'lt'; v: number }
  | { t: 'digit-sum'; s: number }
  | { t: 'even' }
  | { t: 'odd' }
  | { t: 'square' };

export interface Table {
  rows: string[];
  cols: string[];
  values: number[][];
}

export type CriticalSpec =
  | {
      kind: 'decision';
      items: Item[];
      rule:
        | { q: 'filter-best'; need: { attr: string; op: 'at-most' | 'at-least'; value: number }[]; goal: { attr: string; best: 'highest' | 'lowest' } }
        | { q: 'weighted'; weights: Record<string, number> }
        | { q: 'dominated' };
    }
  | { kind: 'break-even'; a: { fixed: number; per: number }; b: { fixed: number; per: number } }
  | { kind: 'schedule'; tasks: { name: string; dur: number; after: string[] }[]; q: { q: 'total' } | { q: 'earliest-start'; task: string } }
  | { kind: 'deadlines'; jobs: { name: string; dur: number; due: number }[]; orders: Record<string, string[]> }
  | { kind: 'table'; table: Table; q: { q: 'max-change' } | { q: 'share'; row: string } | { q: 'consistent'; min: number } | { q: 'average-max' } }
  | { kind: 'eligibility'; people: Item[]; rule: Rule; q: 'who' | 'count' }
  | { kind: 'diagnose'; factors: string[]; cases: { name: string; present: string[]; affected: boolean }[] }
  | { kind: 'claim'; table: Table; claims: Record<string, Claim> }
  | { kind: 'route'; edges: [string, string, number][]; from: string; to: string; via?: string }
  | { kind: 'budget'; budget: number; items: { name: string; cost: number; value: number }[] }
  | { kind: 'sets'; total: number; a: number; b: number; both: number; labels: [string, string]; q: 'neither' | 'only-one' }
  | { kind: 'sufficiency'; lo: number; hi: number; s1: Constraint; s2: Constraint };

export const SUFFICIENCY_OPTIONS = {
  one: 'Statement 1 alone is enough, but statement 2 alone is not',
  two: 'Statement 2 alone is enough, but statement 1 alone is not',
  both: 'Both statements together are enough, but neither alone is',
  each: 'Each statement alone is enough',
  neither: 'Even both statements together are not enough',
} as const;

export const ATTR_TEXT: Record<string, string> = {
  age: 'age',
  spent: 'amount spent (₹)',
  visits: 'visits this year',
  member: 'member',
  student: 'student',
};

export function renderRule(r: Rule): string {
  switch (r.op) {
    case 'and':
      return r.args.map((a) => (a.op === 'or' ? `(${renderRule(a)})` : renderRule(a))).join(' AND ');
    case 'or':
      return r.args.map((a) => (a.op === 'and' ? `(${renderRule(a)})` : renderRule(a))).join(' OR ');
    case 'not':
      return `NOT (${renderRule(r.arg)})`;
    case 'ge':
    case 'lt': {
      const at = r.op === 'ge' ? 'at least' : 'under';
      if (r.attr === 'age') return `is aged ${at} ${r.value}`;
      if (r.attr === 'spent') return `has spent ${at} ₹${r.value}`;
      if (r.attr === 'visits') return `has made ${at} ${r.value} visits`;
      return `has ${ATTR_TEXT[r.attr] ?? r.attr} ${at} ${r.value}`;
    }
    case 'is':
      return `is a ${ATTR_TEXT[r.attr] ?? r.attr}`;
  }
}

export function renderClaim(c: Claim): string {
  switch (c.t) {
    case 'greater-every':
      return `${c.a} sold more than ${c.b} in every month.`;
    case 'total-greater':
      return `Over all the months, ${c.a} sold more in total than ${c.b}.`;
    case 'rose-every':
      return `${c.a}'s sales rose every month.`;
    case 'highest-in':
      return `${c.a} was the best seller in ${c.col}.`;
  }
}

export function renderConstraint(c: Constraint): string {
  switch (c.t) {
    case 'multiple':
      return `x is a multiple of ${c.m}.`;
    case 'remainder':
      return `x leaves a remainder of ${c.r} when divided by ${c.m}.`;
    case 'gt':
      return `x is greater than ${c.v}.`;
    case 'lt':
      return `x is less than ${c.v}.`;
    case 'digit-sum':
      return `The digits of x add up to ${c.s}.`;
    case 'even':
      return 'x is even.';
    case 'odd':
      return 'x is odd.';
    case 'square':
      return 'x is a perfect square.';
  }
}

export function renderTable(t: Table): string {
  return `${['', ...t.cols].join(' | ')} / ${t.rows.map((r, i) => [r, ...t.values[i]!].join(' | ')).join(' / ')}`;
}
