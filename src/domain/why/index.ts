// "Why this puzzle" labels (smart features S1): one short line saying why a
// practice, workout or review puzzle was picked. Describes the puzzle and the
// practice plan only, never the person's ability.
import type { ReviewEntry } from '@/domain/mistakes/schedule';
import type { Level } from '@/domain/types';

export type WhyInput = {
  kind: 'workout' | 'practice' | 'review';
  difficulty: Level;
  currentLevel: Level;
  seenBefore: boolean;
  weak: boolean;
  review?: ReviewEntry;
  today: string;
};

const dayNumber = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
};

function ago(from: string, to: string): string {
  const n = Math.round(dayNumber(to) - dayNumber(from));
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

export function whyLabel(i: WhyInput): string {
  if (i.kind === 'review' && i.review) return `Review ${i.review.step + 1} of 3 · missed ${ago(i.review.lastWrongDay, i.today)}`;
  const level = i.difficulty < i.currentLevel ? 'Warm-up: below your level' : i.difficulty > i.currentLevel ? 'Stretch: above your level' : 'At your level';
  return `${i.weak && i.kind === 'workout' ? 'Weaker area · ' : ''}${level}${i.seenBefore ? ' · seen before' : ''}`;
}
