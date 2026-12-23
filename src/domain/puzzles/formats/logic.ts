// Formal problem formats for logical-reasoning puzzles, plus text rendering.
// Solvers read the formal spec; the question text is rendered from it here.

// ---------- Linear ordering ----------
export type OrderConstraint =
  | { t: 'before'; a: number; b: number } // a ranks ahead of b
  | { t: 'immediately'; a: number; b: number } // a directly ahead of b
  | { t: 'adjacent'; a: number; b: number }
  | { t: 'not-adjacent'; a: number; b: number }
  | { t: 'at'; a: number; pos: number }
  | { t: 'not-at'; a: number; pos: number };

export interface OrderTheme {
  id: string;
  intro: (names: string) => string;
  before: string; // "finished ahead of"
  immediately: string; // "finished directly ahead of"
  adjacent: string; // "finished next to"
  notAdjacent: string;
  pos: (p: number, n: number) => string; // "first", "third"
  isAt: string; // "finished"
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const ordinalPos = (p: number, n: number) => (p === n - 1 && n > 3 ? 'last' : ORDINALS[p]!);

export const ORDER_THEMES: Record<string, OrderTheme> = {
  race: {
    id: 'race',
    intro: (names) => `${names} ran a race. There were no ties.`,
    before: 'finished ahead of',
    immediately: 'finished directly ahead of',
    adjacent: 'finished next to (directly before or after)',
    notAdjacent: 'did not finish next to',
    pos: ordinalPos,
    isAt: 'finished',
  },
  queue: {
    id: 'queue',
    intro: (names) => `${names} stand in a single queue, one behind another. Position one is the front.`,
    before: 'stands ahead of',
    immediately: 'stands directly ahead of',
    adjacent: 'stands next to (directly ahead or behind)',
    notAdjacent: 'does not stand next to',
    pos: (p, n) => (p === 0 ? 'at the front' : p === n - 1 ? 'at the back' : `in position ${p + 1}`),
    isAt: 'is',
  },
  height: {
    id: 'height',
    intro: (names) => `${names} line up from tallest to shortest. No two are the same height.`,
    before: 'is taller than',
    immediately: 'is the next tallest after (directly taller than)',
    adjacent: 'stands next to (in the height order)',
    notAdjacent: 'does not stand next to (in the height order)',
    pos: (p, n) => (p === 0 ? 'the tallest' : p === n - 1 ? 'the shortest' : `${ORDINALS[p]} tallest`),
    isAt: 'is',
  },
};

export interface OrderSpec {
  kind: 'order';
  theme: string;
  entities: string[];
  constraints: OrderConstraint[];
  query: { type: 'who-at'; pos: number } | { type: 'must-be-true'; options: Record<string, OrderConstraint> };
}

export function renderOrderConstraint(c: OrderConstraint, names: string[], themeId: string): string {
  const th = ORDER_THEMES[themeId]!;
  const n = names.length;
  switch (c.t) {
    case 'before':
      return `${names[c.a]} ${th.before} ${names[c.b]}.`;
    case 'immediately':
      return `${names[c.a]} ${th.immediately} ${names[c.b]}.`;
    case 'adjacent':
      return `${names[c.a]} ${th.adjacent} ${names[c.b]}.`;
    case 'not-adjacent':
      return `${names[c.a]} ${th.notAdjacent} ${names[c.b]}.`;
    case 'at':
      return `${names[c.a]} ${th.isAt} ${th.pos(c.pos, n)}.`;
    case 'not-at':
      return `${names[c.a]} was not ${th.pos(c.pos, n)}.`.replace(' was not ', themeId === 'race' ? ' did not finish ' : ' is not ');
  }
}

export function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ---------- Syllogisms ----------
export type Quantifier = 'all' | 'some' | 'no' | 'some-not';
export interface CatStatement {
  q: Quantifier;
  s: number;
  p: number;
}
export interface SyllogismSpec {
  kind: 'syllogism';
  terms: string[]; // plural nouns
  premises: CatStatement[];
  options: Record<string, CatStatement>;
}

export function renderCat(c: CatStatement, terms: string[]): string {
  const s = terms[c.s]!;
  const p = terms[c.p]!;
  switch (c.q) {
    case 'all':
      return `All ${s} are ${p}.`;
    case 'some':
      return `Some ${s} are ${p}.`;
    case 'no':
      return `No ${s} are ${p}.`;
    case 'some-not':
      return `Some ${s} are not ${p}.`;
  }
}

// ---------- Propositional logic ----------
export type Formula =
  | { t: 'atom'; i: number }
  | { t: 'not'; f: Formula }
  | { t: 'and'; a: Formula; b: Formula }
  | { t: 'or'; a: Formula; b: Formula }
  | { t: 'imp'; a: Formula; b: Formula }
  | { t: 'iff'; a: Formula; b: Formula };

export interface Atom {
  pos: string; // "the alarm rings"
  neg: string; // "the alarm does not ring"
}
export interface PropSpec {
  kind: 'prop';
  atoms: Atom[];
  premises: Formula[];
  options: Record<string, Formula>;
}

export function renderFormula(f: Formula, atoms: Atom[]): string {
  switch (f.t) {
    case 'atom':
      return atoms[f.i]!.pos;
    case 'not':
      return f.f.t === 'atom' ? atoms[f.f.i]!.neg : `it is not the case that ${renderFormula(f.f, atoms)}`;
    case 'and':
      return `${renderFormula(f.a, atoms)} and ${renderFormula(f.b, atoms)}`;
    case 'or':
      return `${renderFormula(f.a, atoms)} or ${renderFormula(f.b, atoms)} (or both)`;
    case 'imp':
      return `if ${renderFormula(f.a, atoms)}, then ${renderFormula(f.b, atoms)}`;
    case 'iff':
      return `${renderFormula(f.a, atoms)} if and only if ${renderFormula(f.b, atoms)}`;
  }
}

export function sentence(s: string): string {
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

// ---------- Knights and knaves ----------
export type KClaim =
  | { t: 'knight'; p: number }
  | { t: 'knave'; p: number }
  | { t: 'not'; f: KClaim }
  | { t: 'and'; a: KClaim; b: KClaim }
  | { t: 'or'; a: KClaim; b: KClaim }
  | { t: 'same'; a: number; b: number } // a and b are the same type
  | { t: 'count'; n: number }; // exactly n of the people are knights

export interface KnightsSpec {
  kind: 'kk';
  people: string[];
  statements: { speaker: number; claim: KClaim }[];
  /** Option text -> assignment (true = knight), one entry per person. */
  options: Record<string, boolean[]>;
}

export function renderClaim(c: KClaim, people: string[], speaker: number): string {
  const who = (p: number) => (p === speaker ? 'I' : people[p]!);
  const am = (p: number) => (p === speaker ? 'am' : 'is');
  switch (c.t) {
    case 'knight':
      return `${who(c.p)} ${am(c.p)} a knight`;
    case 'knave':
      return `${who(c.p)} ${am(c.p)} a knave`;
    case 'not':
      return `it is not true that ${renderClaim(c.f, people, speaker)}`;
    case 'and':
      return `${renderClaim(c.a, people, speaker)} and ${renderClaim(c.b, people, speaker)}`;
    case 'or':
      return `${renderClaim(c.a, people, speaker)} or ${renderClaim(c.b, people, speaker)}`;
    case 'same': {
      if (c.a === speaker || c.b === speaker) return `${people[c.a === speaker ? c.b : c.a]} and I are the same type`;
      return `${people[c.a]} and ${people[c.b]} are the same type`;
    }
    case 'count':
      return `exactly ${c.n === 0 ? 'none' : c.n === 1 ? 'one' : c.n === 2 ? 'two' : 'three'} of us ${c.n === 1 ? 'is a knight' : 'are knights'}`;
  }
}

export function renderAssignment(a: boolean[], people: string[]): string {
  return a.map((k, i) => `${people[i]} is a ${k ? 'knight' : 'knave'}`).join(', ');
}

// ---------- Assignment grid ----------
export type AssignClue =
  | { t: 'is'; p: number; c: number; v: number }
  | { t: 'not'; p: number; c: number; v: number }
  | { t: 'link'; c1: number; v1: number; c2: number; v2: number } // whoever has v1 (cat c1) has v2 (cat c2)
  | { t: 'unlink'; c1: number; v1: number; c2: number; v2: number };
export interface AssignSpec {
  kind: 'assign';
  people: string[];
  categories: { name: string; values: string[] }[];
  clues: AssignClue[];
  query: { type: 'value-of'; p: number; c: number } | { type: 'who-has'; c: number; v: number };
}

// ---------- Circular seating ----------
/**
 * Convention: n people sit evenly around a round table facing the centre.
 * Seats are numbered clockwise as seen from above. The person immediately
 * to X's LEFT sits in seat(X) + 1 (mod n); immediately to X's RIGHT is seat(X) - 1.
 */
export type CircleClue =
  | { t: 'opposite'; a: number; b: number }
  | { t: 'left'; a: number; b: number } // a is immediately to b's left
  | { t: 'next'; a: number; b: number }
  | { t: 'not-next'; a: number; b: number };
export interface CircleSpec {
  kind: 'circle';
  people: string[];
  clues: CircleClue[];
  query: { type: 'opposite-of'; p: number } | { type: 'left-of'; p: number };
}

export function renderCircleClue(c: CircleClue, people: string[]): string {
  switch (c.t) {
    case 'opposite':
      return `${people[c.a]} sits directly opposite ${people[c.b]}.`;
    case 'left':
      return `${people[c.a]} sits immediately to ${people[c.b]}'s left.`;
    case 'next':
      return `${people[c.a]} sits next to ${people[c.b]}.`;
    case 'not-next':
      return `${people[c.a]} does not sit next to ${people[c.b]}.`;
  }
}

export type LogicSpec = OrderSpec | SyllogismSpec | PropSpec | KnightsSpec | AssignSpec | CircleSpec;
