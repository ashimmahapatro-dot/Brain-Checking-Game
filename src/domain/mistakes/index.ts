// Mistakes notebook: puzzles whose latest real answer (correct, wrong or
// timeout) was a mistake. A correct answer later clears it; a skip changes
// nothing. Assessment items are never listed (they are not practice puzzles).
import type { AnswerRecord, CategoryId } from "@/domain/types";

export interface MistakeEntry {
  puzzleId: string;
  category: CategoryId;
  /** Time of the most recent wrong or timed-out answer. */
  lastWrongAt: number;
  /** All wrong and timed-out answers to this puzzle. */
  times: number;
}

export const REVIEW_SIZE = 10;

export function mistakeList(answers: AnswerRecord[]): MistakeEntry[] {
  const latest = new Map<string, AnswerRecord>();
  const entries = new Map<string, MistakeEntry>();
  const real = answers
    .filter((a) => a.outcome !== "skip" && !a.puzzleId.startsWith("assess-"))
    .sort((a, b) => a.timestamp - b.timestamp);
  for (const a of real) {
    latest.set(a.puzzleId, a);
    if (a.outcome === "correct") continue;
    const e = entries.get(a.puzzleId);
    entries.set(a.puzzleId, {
      puzzleId: a.puzzleId,
      category: a.category,
      lastWrongAt: a.timestamp,
      times: (e?.times ?? 0) + 1,
    });
  }
  return [...entries.values()]
    .filter((e) => latest.get(e.puzzleId)?.outcome !== "correct")
    .sort((a, b) => b.lastWrongAt - a.lastWrongAt);
}

/** The puzzle ids for one review session: newest mistakes first, only those still in the bank. */
export function reviewItems(
  list: MistakeEntry[],
  inBank: (id: string) => boolean,
  size = REVIEW_SIZE,
): string[] {
  return list
    .filter((e) => inBank(e.puzzleId))
    .slice(0, size)
    .map((e) => e.puzzleId);
}
