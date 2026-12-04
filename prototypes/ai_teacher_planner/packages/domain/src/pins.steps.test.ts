import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { featureFile, paceWorld, withDisruptions } from "@planner/fixtures";
import { expect, test } from "vitest";
import { type DisruptionInput, disruptionsOf } from "./disruptions.ts";
import { moveChange, outOfOrder } from "./moves.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { type PlanChange, previewChange } from "./reflow.ts";
import { sequence } from "./sequence.ts";

// Scenario 9 on paceWorld, today 9 November 2026: 13 1's c3#1 (planned on
// 23 November, period 5) is moved to Wednesday 25 November, period 2.
const IAL = "ial-business-u4";
const PINNED_SLOT = "13 1|2026-11-25|2";

const move = moveChange({
  courseId: IAL,
  groupId: "13 1",
  lessonId: "c3#1",
  toSlotKey: PINNED_SLOT,
  pins: [],
});
const pinsOf = (change: PlanChange) =>
  change.kind === "decisions" ? (change.pins ?? []) : [];

/** 13 1's lesson cancelled on one day, period 2, as she enters it. */
const closure = (date: string): DisruptionInput => ({
  scope: "groups",
  groupIds: ["13 1"],
  from: date,
  to: date,
  periods: [2],
  effect: "cancelled",
  reason: "Closure",
});

/** The move previewed on the first plan and accepted: the head and the inputs it was made from. */
function moved(): { head: PlanSnapshot; inputs: PlanInputs } {
  const before = paceWorld();
  const inputs = { ...before, pins: pinsOf(move) };
  const preview = previewChange({
    change: move,
    plans: [
      {
        planId: IAL,
        baseRevisionId: "r1",
        head: sequence(before),
        inputsBefore: before,
        inputsAfter: inputs,
      },
    ],
  });
  const [proposal] = preview.proposals;
  if (!proposal) throw new Error("the move changes the plan");
  expect(proposal.conflicts).toEqual([]);
  return { head: proposal.candidate, inputs };
}

/** A closure on 13 1's period 2 that day, previewed on the moved plan. */
function closed(date: string, on: { head: PlanSnapshot; inputs: PlanInputs }) {
  const input = closure(date);
  return previewChange({
    change: { kind: "add-disruption", input, coverChoices: [] },
    plans: [
      {
        planId: IAL,
        baseRevisionId: "r2",
        head: on.head,
        inputsBefore: on.inputs,
        inputsAfter: withDisruptions(
          on.inputs,
          disruptionsOf(input, () => "closure"),
        ),
      },
    ],
  });
}

const feature = await loadFeature(featureFile("09-pins-survive"));
describeFeature(feature, ({ Scenario }) => {
  Scenario("Pins survive", ({ Given, When, Then }) => {
    let start: { head: PlanSnapshot; inputs: PlanInputs };
    let reflowed: PlanSnapshot;

    Given("I moved a lesson to a chosen slot", () => {
      start = moved();
      expect(start.head.placements).toContainEqual(
        expect.objectContaining({
          groupId: "13 1",
          lessonId: "c3#1",
          slotKey: PINNED_SLOT,
          pinned: true,
        }),
      );
    });
    When("a later closure triggers a reflow", () => {
      const preview = closed("2026-11-18", start);
      const [proposal] = preview.proposals;
      if (!proposal) throw new Error("the closure changes the plan");
      // the closure moves the lessons after 18 November on
      expect(proposal.diff.entries).toContainEqual(
        expect.objectContaining({ lessonId: "c2#2", change: "moved" }),
      );
      reflowed = proposal.candidate;
    });
    Then("that lesson stays where I put it", () => {
      expect(
        reflowed.placements.filter(
          (p) => p.groupId === "13 1" && p.lessonId === "c3#1",
        ),
      ).toEqual([
        expect.objectContaining({ slotKey: PINNED_SLOT, pinned: true }),
      ]);
      expect(reflowed.conflicts).toEqual([]);
    });
  });
});

test("a closure on the pinned slot itself is a conflict she sees, not a silent move", () => {
  const preview = closed("2026-11-25", moved());
  expect(preview.proposals[0]?.conflicts).toContainEqual(
    expect.objectContaining({
      kind: "pin-slot-unavailable",
      lessonId: "c3#1",
      pinId: "move:13 1:c3#1",
      slotKey: PINNED_SLOT,
    }),
  );
});

test("the lesson moved to 25 November is still after every earlier lesson, so nothing is out of order", () => {
  const { head, inputs } = moved();
  expect(outOfOrder(head, inputs.slots, inputs.items, "13 1", "c3#1")).toEqual(
    [],
  );
});
