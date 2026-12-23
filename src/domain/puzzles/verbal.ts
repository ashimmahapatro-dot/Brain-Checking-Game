// Verbal puzzle generators, built on the project-owned lexicon.
import { LEXICON, RELATION_NAMES, type RelationName } from '@/domain/lexicon';
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type Template } from './draft';
import { ORDINALS, relationLabel, type AnalogyRelation, type CodeFamily, type VerbalSpec } from './formats/verbal';
import type { Rng } from './rng';

const CAT = 'verbal' as const;
const OPTS: Record<Level, number> = { 1: 4, 2: 4, 3: 4, 4: 5, 5: 5 };

// ---- generator-side views of the lexicon ----
const categoryOf = new Map<string, string>();
for (const c of LEXICON.categories) for (const w of c.words) categoryOf.set(w, c.name);
const synGroups = LEXICON.concepts.flatMap((c) => [c.words, c.opposite]);
const oppositeOf = new Map<string[], string[]>();
for (const c of LEXICON.concepts) {
  oppositeOf.set(c.words, c.opposite);
  oppositeOf.set(c.opposite, c.words);
}

/** Pairs (a, b) for every relation the analogy generator can use. */
function pairsFor(r: AnalogyRelation): [string, string][] {
  if (r === 'category') return LEXICON.categories.flatMap((c) => c.words.map((w) => [w, c.name] as [string, string]));
  if (r === 'synonym') return synGroups.flatMap((g) => g.flatMap((a) => g.filter((b) => b !== a).map((b) => [a, b] as [string, string])));
  if (r === 'antonym')
    return LEXICON.concepts.flatMap((c) => c.words.flatMap((a) => c.opposite.map((b) => [a, b] as [string, string])));
  return LEXICON.relations[r as RelationName];
}
const ALL_REL: AnalogyRelation[] = ['category', 'synonym', 'antonym', ...RELATION_NAMES];
/** Every word that stands in some relation with w (as first element), with that relation. */
function partnersOf(w: string): { r: AnalogyRelation; b: string }[] {
  return ALL_REL.flatMap((r) => pairsFor(r).filter((p) => p[0] === w).map((p) => ({ r, b: p[1] })));
}

const ALL_WORDS = [...new Set([...categoryOf.keys(), ...synGroups.flat(), ...RELATION_NAMES.flatMap((r) => LEXICON.relations[r].flat())])];

// ---- analogies ----
const ANALOGY_LEVELS: Record<AnalogyRelation, Level[]> = {
  category: [1, 2],
  antonym: [1, 2, 3],
  young: [1, 2, 3],
  sound: [1, 2, 3],
  synonym: [2, 3, 4],
  home: [2, 3, 4],
  function: [2, 3, 4],
  'part-whole': [3, 4, 5],
  measure: [3, 4, 5],
  group: [3, 4, 5],
  'worker-place': [3, 4, 5],
  'worker-tool': [4, 5],
  degree: [4, 5],
};

function analogyTemplate(rel: AnalogyRelation): Template {
  return {
    id: `analogy-${rel}`,
    category: CAT,
    subtype: 'analogy',
    levels: ANALOGY_LEVELS[rel],
    generate(rng, level) {
      const pairs = pairsFor(rel);
      const [a, b] = rng.pick(pairs);
      const others = pairs.filter((p) => p[0] !== a && p[1] !== b && p[0] !== b && p[1] !== a);
      if (others.length === 0) retry('no second pair');
      const [c, d] = rng.pick(others);
      // near-miss distractors: other words linked to C, and answers of the same relation
      const nearMiss = partnersOf(c)
        .filter((x) => x.r !== rel)
        .map((x) => x.b);
      const sameKind = pairs.filter((p) => p[0] !== c).map((p) => p[1]);
      const random = rng.sample(ALL_WORDS, 12);
      const n = OPTS[level];
      const pool = level >= 3 ? [...rng.shuffle(nearMiss).slice(0, 2), ...rng.shuffle(sameKind)] : [...rng.shuffle(sameKind).slice(0, 2), ...random];
      const distractors = [...new Set(pool.filter((x) => x !== d && x !== a && x !== b && x !== c))].slice(0, n - 1);
      const options = makeOptions(rng, d, distractors, n);
      const spec: VerbalSpec = { kind: 'analogy', a, b, c };
      return {
        category: CAT,
        subtype: 'analogy',
        template: `analogy-${rel}`,
        difficulty: level,
        question: `${a} is to ${b} as ${c} is to …?`,
        options,
        correctAnswer: d,
        explanation: [
          step(`The link between the first pair: ${relationLabel(rel, a, b)}.`, { kind: 'verbal-relations', input: { a, b }, expected: [rel] }),
          step(`Apply the same link to ${c}: ${relationLabel(rel, c, d)}.`, { kind: 'verbal-solve', input: { spec, options }, expected: d }),
        ],
        solvingMethod: 'Name the exact relationship in the first pair, then find the option with the same relationship to the third word.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// ---- odd word out ----
function oddWordTemplate(mode: 'far' | 'near'): Template {
  return {
    id: `odd-word-${mode}`,
    category: CAT,
    subtype: 'odd-word',
    levels: mode === 'far' ? [1, 2, 3] : [3, 4, 5],
    generate(rng, level) {
      const withParent = LEXICON.categories.filter((c) => c.words.length >= 4);
      const main = rng.pick(mode === 'near' ? withParent.filter((c) => c.parent) : withParent);
      const odds =
        mode === 'near'
          ? LEXICON.categories.filter((c) => c !== main && c.parent === main.parent)
          : LEXICON.categories.filter((c) => c.parent !== main.parent || c.parent === null).filter((c) => c !== main);
      if (odds.length === 0) retry('no odd category');
      const oddCat = rng.pick(odds);
      const odd = rng.pick(oddCat.words);
      const words = rng.shuffle([...rng.sample(main.words, 4), odd]);
      const spec: VerbalSpec = { kind: 'odd-word', words };
      return {
        category: CAT,
        subtype: 'odd-word',
        template: `odd-word-${mode}`,
        difficulty: level,
        question: `Which word does not belong to the same group as the others? ${words.join(', ')}`,
        options: words,
        correctAnswer: odd,
        explanation: [
          step(`Four of the words are each a kind of ${main.name}.`),
          step(`${odd} is a kind of ${oddCat.name}${mode === 'near' ? `: close (both are kinds of ${main.parent}), but a different group` : ''}.`, {
            kind: 'verbal-solve',
            input: { spec, options: words },
            expected: odd,
          }),
        ],
        solvingMethod: 'Find the most specific group that four of the words share, then the word outside it.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// ---- vocabulary ----
function vocabTemplate(mode: 'synonym' | 'antonym'): Template {
  return {
    id: `vocab-${mode}`,
    category: CAT,
    subtype: 'vocab',
    levels: [1, 2, 3, 4],
    generate(rng, level) {
      const group = rng.pick(synGroups);
      const word = rng.pick(group);
      const opposite = oppositeOf.get(group)!;
      const answer = mode === 'synonym' ? rng.pick(group.filter((w) => w !== word)) : rng.pick(opposite);
      if (!answer) retry('group too small');
      const trap = mode === 'synonym' ? rng.pick(opposite) : rng.pick(group.filter((w) => w !== word).concat([]));
      const unrelated = rng.sample(synGroups.filter((g) => g !== group && g !== opposite).flat(), 6);
      const n = OPTS[level];
      const distractors = (trap ? [trap] : []).concat(unrelated);
      const options = makeOptions(rng, answer, distractors.slice(0, n - 1), n);
      const spec: VerbalSpec = { kind: 'vocab', mode, word };
      return {
        category: CAT,
        subtype: 'vocab',
        template: `vocab-${mode}`,
        difficulty: level,
        question: mode === 'synonym' ? `Which word is closest in meaning to "${word}"?` : `Which word is most nearly opposite in meaning to "${word}"?`,
        options,
        correctAnswer: answer,
        explanation: [
          step(
            mode === 'synonym' ? `"${answer}" means almost the same as "${word}".` : `"${answer}" means the opposite of "${word}".`,
            { kind: 'verbal-solve', input: { spec, options }, expected: answer },
          ),
        ],
        solvingMethod: mode === 'synonym' ? 'Watch for the opposite: it is often offered as a trap.' : 'Watch for a word with the same meaning: it is often offered as a trap.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// ---- name the relationship ----
const relationIdTemplate: Template = {
  id: 'relation-id',
  category: CAT,
  subtype: 'relation-id',
  levels: [2, 3, 4],
  generate(rng, level) {
    const rel = rng.pick(ALL_REL.filter((r) => r !== 'synonym'));
    const [a, b] = rng.pick(pairsFor(rel));
    const others = rng.sample(
      ALL_REL.filter((r) => r !== rel),
      OPTS[level] - 1,
    );
    const answer = relationLabel(rel, a, b);
    const options = rng.shuffle([answer, ...others.map((r) => relationLabel(r, a, b))]);
    const spec: VerbalSpec = { kind: 'relation-id', a, b };
    return {
      category: CAT,
      subtype: 'relation-id',
      template: 'relation-id',
      difficulty: level,
      question: `Which statement describes how "${a}" and "${b}" are related?`,
      options,
      correctAnswer: answer,
      explanation: [step(`The true statement is: ${answer}.`, { kind: 'verbal-solve', input: { spec, options }, expected: answer })],
      solvingMethod: 'Test each statement against the two words; only one is true.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: spec,
    };
  },
};

// ---- letter codes ----
const A = 'a'.charCodeAt(0);
const shiftWord = (w: string, k: number) => [...w].map((ch) => String.fromCharCode(((((ch.charCodeAt(0) - A + k) % 26) + 26) % 26) + A)).join('');
function applyCode(f: CodeFamily, k: number, w: string): string {
  switch (f) {
    case 'shift':
      return shiftWord(w, k).toUpperCase();
    case 'reverse':
      return [...w].reverse().join('').toUpperCase();
    case 'reverse-shift':
      return shiftWord([...w].reverse().join(''), k).toUpperCase();
    case 'atbash':
      return [...w].map((ch) => String.fromCharCode(25 - (ch.charCodeAt(0) - A) + A)).join('').toUpperCase();
    case 'swap-pairs': {
      const c = [...w];
      for (let i = 0; i + 1 < c.length; i += 2) [c[i], c[i + 1]] = [c[i + 1]!, c[i]!];
      return c.join('').toUpperCase();
    }
  }
}
const CODE_LEVELS: Record<CodeFamily, Level[]> = { shift: [2, 3, 4], reverse: [1, 2], 'swap-pairs': [3, 4], atbash: [4, 5], 'reverse-shift': [4, 5] };
const CODE_TEXT: Record<CodeFamily, (k: number) => string> = {
  shift: (k) => `each letter moves ${Math.abs(k)} place${Math.abs(k) > 1 ? 's' : ''} ${k > 0 ? 'forward' : 'back'} in the alphabet`,
  reverse: () => 'the letters are written in reverse order',
  'reverse-shift': (k) => `the word is reversed and each letter moves ${Math.abs(k)} place${Math.abs(k) > 1 ? 's' : ''} ${k > 0 ? 'forward' : 'back'}`,
  atbash: () => 'each letter is swapped with its mirror in the alphabet (A↔Z, B↔Y, …)',
  'swap-pairs': () => 'each pair of neighbouring letters swaps places (1st↔2nd, 3rd↔4th, …)',
};
const codeWords = ALL_WORDS.filter((w) => /^[a-z]{4,7}$/.test(w));

function codeTemplate(f: CodeFamily): Template {
  return {
    id: `code-${f}`,
    category: CAT,
    subtype: 'letter-code',
    levels: CODE_LEVELS[f],
    generate(rng, level) {
      const k = f === 'shift' || f === 'reverse-shift' ? rng.pick(level >= 4 ? [-3, -2, 2, 3, 4] : [1, 2, 3]) : 0;
      const [ex, word] = rng.sample(codeWords, 2) as [string, string];
      if (ex.length < 5 || new Set(ex).size < 4) retry('example too short to pin down the code');
      const coded = applyCode(f, k, ex);
      if (coded === ex.toUpperCase()) retry('code leaves example unchanged');
      const answer = applyCode(f, k, word);
      const wrong = [
        applyCode('shift', k + 1, word),
        applyCode('shift', k - 1 || 1, word),
        applyCode('reverse', 0, word),
        applyCode('reverse-shift', k || 1, word),
        applyCode('atbash', 0, word),
        applyCode('swap-pairs', 0, word),
        applyCode('shift', k || 1, word),
      ];
      const n = OPTS[level];
      const options = makeOptions(rng, answer, rng.shuffle(wrong), n);
      const spec: VerbalSpec = { kind: 'code', example: [ex, coded], word };
      return {
        category: CAT,
        subtype: 'letter-code',
        template: `code-${f}`,
        difficulty: level,
        question: `In a code, ${ex.toUpperCase()} is written as ${coded}. How is ${word.toUpperCase()} written in the same code?`,
        options,
        correctAnswer: answer,
        explanation: [
          step(`Compare ${ex.toUpperCase()} with ${coded}: ${CODE_TEXT[f](k)}.`),
          step(`Doing the same to ${word.toUpperCase()} gives ${answer}.`, { kind: 'verbal-solve', input: { spec, options }, expected: answer }),
        ],
        solvingMethod: 'Line the example word up with its code letter by letter to find the rule, then apply it.',
        estimatedDifficulty: level,
        timeLimit: TIME_BY_LEVEL[level],
        data: spec,
      };
    },
  };
}

// ---- anagrams ----
const anagramTemplate: Template = {
  id: 'anagram',
  category: CAT,
  subtype: 'anagram',
  levels: [2, 3, 4, 5],
  generate(rng, level) {
    const cat = rng.pick(LEXICON.categories);
    const minLen = level <= 2 ? 4 : level <= 4 ? 5 : 7;
    const candidates = cat.words.filter((w) => /^[a-z]+$/.test(w) && w.length >= minLen);
    if (candidates.length === 0) retry('no long enough word');
    const word = rng.pick(candidates);
    let scrambled = word;
    for (let i = 0; i < 10 && (scrambled === word || cat.words.includes(scrambled)); i++) scrambled = rng.shuffle([...word]).join('');
    if (scrambled === word) retry('could not scramble');
    const n = OPTS[level];
    const options = makeOptions(rng, word, rng.shuffle(cat.words.filter((w) => w !== word)), n);
    const spec: VerbalSpec = { kind: 'anagram', scrambled: scrambled.toUpperCase(), category: cat.name };
    return {
      category: CAT,
      subtype: 'anagram',
      template: 'anagram',
      difficulty: level,
      question: `Rearrange the letters ${scrambled.toUpperCase()} to make a ${cat.name}.`,
      options,
      correctAnswer: word,
      explanation: [
        step(`${word} uses exactly the letters ${scrambled.toUpperCase()}, and it is a ${cat.name}.`, {
          kind: 'verbal-solve',
          input: { spec, options },
          expected: word,
        }),
      ],
      solvingMethod: 'Check each option letter by letter against the scrambled letters.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: spec,
    };
  },
};

// ---- alphabetical order ----
const alphaTemplate: Template = {
  id: 'alpha-order',
  category: CAT,
  subtype: 'alpha-order',
  levels: [1, 2, 3, 4],
  generate(rng: Rng, level) {
    const letters = [...new Set(codeWords.map((w) => w[0]!))];
    let words: string[];
    if (level >= 3) {
      // shared first letter(s) force a deeper comparison
      const first = rng.pick(letters);
      const same = codeWords.filter((w) => w[0] === first);
      if (same.length < 5) retry('not enough words with that letter');
      words = rng.sample(same, 5);
    } else {
      words = rng.sample(codeWords, 5);
    }
    if (new Set(words).size < 5) retry('repeated word');
    const position = rng.int(1, 3);
    const answer = [...words].sort()[position]!;
    const spec: VerbalSpec = { kind: 'alpha-order', words, position };
    return {
      category: CAT,
      subtype: 'alpha-order',
      template: 'alpha-order',
      difficulty: level,
      question: `Put these words in alphabetical order. Which word is ${ORDINALS[position]}? ${words.join(', ')}`,
      options: words,
      correctAnswer: answer,
      explanation: [
        step(`In alphabetical order: ${[...words].sort().join(', ')}.`),
        step(`The ${ORDINALS[position]} word is ${answer}.`, { kind: 'verbal-solve', input: { spec, options: words }, expected: answer }),
      ],
      solvingMethod: 'Compare first letters; where they match, compare the next letter, and so on.',
      estimatedDifficulty: level,
      timeLimit: TIME_BY_LEVEL[level],
      data: spec,
    };
  },
};

export const VERBAL_TEMPLATES: Template[] = [
  ...ALL_REL.map(analogyTemplate),
  oddWordTemplate('far'),
  oddWordTemplate('near'),
  vocabTemplate('synonym'),
  vocabTemplate('antonym'),
  relationIdTemplate,
  ...(['shift', 'reverse', 'reverse-shift', 'atbash', 'swap-pairs'] as CodeFamily[]).map(codeTemplate),
  anagramTemplate,
  alphaTemplate,
];
