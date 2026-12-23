// Read-only access to the bundled, project-owned lexicon (content/lexicon/).
// Data only: generators and the validator each do their own lookups.
import raw from '../../../content/lexicon/lexicon.json';

export interface LexCategory {
  name: string;
  parent: string | null;
  words: string[];
}
export interface LexConcept {
  words: string[];
  opposite: string[];
}
export const RELATION_NAMES = [
  'young',
  'sound',
  'home',
  'group',
  'part-whole',
  'function',
  'worker-tool',
  'worker-place',
  'measure',
  'degree',
] as const;
export type RelationName = (typeof RELATION_NAMES)[number];

export interface Lexicon {
  format: string;
  version: number;
  categories: LexCategory[];
  concepts: LexConcept[];
  relations: Record<RelationName, [string, string][]>;
}

export const LEXICON = raw as unknown as Lexicon;
