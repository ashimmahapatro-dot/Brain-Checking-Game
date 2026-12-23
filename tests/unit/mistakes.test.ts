import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mistakeList, REVIEW_SIZE, reviewItems } from "@/domain/mistakes";
import type {
  AnswerOutcome,
  AnswerRecord,
  Puzzle,
  SessionRecord,
} from "@/domain/types";
import { memoryRepository } from "@/persistence/repository";
import { saveAnswer } from "@/lib/flow";
import { makeAnswer } from "../fixtures/seed";

let n = 0;
const rec =
  (outcome: AnswerOutcome) =>
  (puzzleId: string, timestamp: number): AnswerRecord => ({
    ...makeAnswer(++n),
    id: `m${n}`,
    puzzleId,
    category: "pattern",
    outcome,
    timestamp,
  });
const w = rec("wrong");
const c = rec("correct");
const t = rec("timeout");
const s = rec("skip");

describe("mistakeList", () => {
  it("lists a puzzle whose latest answer was wrong", () =>
    expect(mistakeList([w("p1", 1)])).toEqual([
      { puzzleId: "p1", category: "pattern", lastWrongAt: 1, times: 1 },
    ]));
  it("a later correct answer clears it", () =>
    expect(mistakeList([w("p1", 1), c("p1", 2)])).toEqual([]));
  it("a later wrong answer lists it again", () =>
    expect(
      mistakeList([c("p1", 1), w("p1", 2)]).map((e) => e.puzzleId),
    ).toEqual(["p1"]));
  it("a timeout counts as a mistake", () =>
    expect(mistakeList([t("p1", 1)])).toHaveLength(1));
  it("a skip alone is not a mistake", () =>
    expect(mistakeList([s("p1", 1)])).toEqual([]));
  it("a skip does not clear a mistake", () =>
    expect(mistakeList([w("p1", 1), s("p1", 2)])).toHaveLength(1));
  it("assessment items are left out", () =>
    expect(mistakeList([w("assess-A-1", 1)])).toEqual([]));
  it("newest mistake first", () =>
    expect(
      mistakeList([w("p1", 1), w("p2", 5)]).map((e) => e.puzzleId),
    ).toEqual(["p2", "p1"]));
  it("counts every wrong and timeout answer, uses timestamps not input order", () =>
    expect(mistakeList([w("p1", 9), c("p1", 3), t("p1", 1)])).toEqual([
      { puzzleId: "p1", category: "pattern", lastWrongAt: 9, times: 2 },
    ]));
});

describe("reviewItems", () => {
  it("leaves out puzzles no longer in the bank", () =>
    expect(
      reviewItems(
        mistakeList([w("p1", 1), w("gone", 2)]),
        (id) => id !== "gone",
      ),
    ).toEqual(["p1"]));
  it("takes at most REVIEW_SIZE (10)", () => {
    const list12 = mistakeList(
      Array.from({ length: 12 }, (_, i) => w(`q${i}`, i)),
    );
    expect(REVIEW_SIZE).toBe(10);
    expect(reviewItems(list12, () => true)).toHaveLength(10);
    expect(reviewItems(list12, () => true)[0]).toBe("q11");
  });
});

describe("review sessions do not change levels", () => {
  const root = path.resolve(__dirname, "../..");
  const bank = (
    JSON.parse(
      readFileSync(path.join(root, "content/bank/pattern.json"), "utf8"),
    ) as { puzzles: Puzzle[] }
  ).puzzles;
  it("saveAnswer stores the answer but writes no level and no decision", async () => {
    const repo = memoryRepository();
    const p = bank[0]!;
    const session: SessionRecord = {
      id: "r1",
      kind: "practice",
      category: "pattern",
      review: true,
      status: "in-progress",
      startedAt: 1,
      itemIds: [p.id],
      position: 0,
      decisions: [],
    };
    await repo.put("sessions", session);
    const res = await saveAnswer(repo, session, p, "wrong", 1500, 2, () => p);
    expect(res.session.decisions).toEqual([]);
    expect(res.decision).toBeNull();
    expect(await repo.getAll("levels")).toEqual([]);
    expect(await repo.getAll("answers")).toHaveLength(1);
    expect(res.session.status).toBe("complete");
  });
});
