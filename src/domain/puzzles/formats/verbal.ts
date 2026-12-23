// Verbal puzzle data format (encoding only; no puzzle logic).

export type AnalogyRelation =
  | 'category'
  | 'synonym'
  | 'antonym'
  | 'young'
  | 'sound'
  | 'home'
  | 'group'
  | 'part-whole'
  | 'function'
  | 'worker-tool'
  | 'worker-place'
  | 'measure'
  | 'degree';

export type CodeFamily = 'shift' | 'reverse' | 'reverse-shift' | 'atbash' | 'swap-pairs';

export type VerbalSpec =
  | { kind: 'analogy'; a: string; b: string; c: string }
  | { kind: 'odd-word'; words: string[] }
  | { kind: 'vocab'; mode: 'synonym' | 'antonym'; word: string }
  | { kind: 'relation-id'; a: string; b: string }
  | { kind: 'code'; example: [string, string]; word: string }
  | { kind: 'anagram'; scrambled: string; category: string }
  | { kind: 'alpha-order'; words: string[]; position: number };

/** Option text for each relation in "how are these related" questions. {a}/{b} are filled in. */
export const RELATION_LABELS: Record<AnalogyRelation, string> = {
  category: '{a} is a kind of {b}',
  synonym: '{a} and {b} mean almost the same',
  antonym: '{a} and {b} are opposites',
  young: 'a {b} is a young {a}',
  sound: 'a {a} makes the sound "{b}"',
  home: 'a {a} lives in a {b}',
  group: 'a group of {a}s is called a {b}',
  'part-whole': 'a {a} is part of a {b}',
  function: 'a {a} is used to {b}',
  'worker-tool': 'a {a} works with a {b}',
  'worker-place': 'a {a} works in a {b}',
  measure: 'a {a} measures {b}',
  degree: '{b} is a stronger form of {a}',
};

export function relationLabel(r: AnalogyRelation, a: string, b: string): string {
  return RELATION_LABELS[r].replace('{a}', a).replace('{b}', b);
}

export const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
