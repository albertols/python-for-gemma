import type { Placement } from "@planner/domain";
import { expect, test } from "vitest";
import {
  OUT_OF_DATE,
  strandedSentence,
  strandedSlotsOf,
  undone,
} from "./PlanNotices.tsx";

const stranded = (groupId: string, slotKey: string | null): Placement => ({
  groupId,
  lessonId: "ch3#3",
  slotKey,
  state: "planned",
  pinned: false,
  mergedInto: null,
  viaCover: false,
});

test("the banner counts the lessons that need a decision", () => {
  expect(strandedSentence(1)).toBe("1 lesson is marked Needs a decision.");
  expect(strandedSentence(5)).toBe("5 lessons are marked Needs a decision.");
});

test("the slots of every plan's stranded lessons, once each", () => {
  expect(
    [
      ...strandedSlotsOf([
        { stranded: [stranded("13 3", "13 3|2026-11-24|5")] },
        undefined,
        {
          stranded: [
            stranded("13 5", "13 5|2026-11-24|2"),
            stranded("13 5", null),
          ],
        },
      ]),
    ].sort(),
  ).toEqual(["13 3|2026-11-24|5", "13 5|2026-11-24|2"]);
});

test("the banner's reason fits an absence or a cancellation, not only the calendar", () => {
  expect(OUT_OF_DATE).toContain(
    "something changed after this plan was accepted",
  );
  expect(OUT_OF_DATE).toContain("a cancellation or your absence");
  expect(OUT_OF_DATE).toContain("Nothing moves until you accept a new plan.");
});

test("the undo line says choices were taken back only when undo put some back", () => {
  expect(undone("Re-plan on 2026-11-20", 0)).toBe(
    "Undid: Re-plan on 2026-11-20. It stays in the plan's history; cancelled lessons and what you logged are kept.",
  );
  expect(undone("Plan decisions", 1)).toBe(
    "Undid: Plan decisions. It stays in the plan's history; the choice it stored is taken back, and cancelled lessons and what you logged are kept.",
  );
  expect(undone("Plan decisions", 3)).toBe(
    "Undid: Plan decisions. It stays in the plan's history; the 3 choices it stored are taken back, and cancelled lessons and what you logged are kept.",
  );
});
