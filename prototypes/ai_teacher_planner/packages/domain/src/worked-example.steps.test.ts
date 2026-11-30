import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import {
  featureFile,
  paceWorld,
  SEED_TIMETABLE,
  shortWorld,
  withDisruptions,
} from "@planner/fixtures";
import { expect } from "vitest";
import { catchUpOptions } from "./catchup.ts";
import { type CheckpointParity, parity } from "./parity.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { freshOnHead } from "./revisions.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

const GROUPS = ["13 1", "13 3", "13 5"];
/** 13 3's lesson on Tuesday 17 November 2026, period 5, lost to a closure. */
const CLOSURE: Disruption = {
  id: "closure",
  scope: { kind: "group", groupId: "13 3" },
  from: "2026-11-17",
  to: "2026-11-17",
  periods: [5],
  effect: "cancelled",
  reason: "Closure",
  source: "teacher",
};

const sparesBeforeA1 = (s: PlanSnapshot, groupId: string) =>
  s.placements.filter((p) => p.lessonId.startsWith(`flex:${groupId}:cp:a1#`))
    .length;

/**
 * The parity tracker as the API opens it: the plan sequenced from today's
 * inputs on top of the head she accepted.
 */
function openTracker(head: PlanSnapshot, inputs: PlanInputs): CheckpointParity {
  const [report] = parity({
    snapshot: freshOnHead(inputs, head),
    inputs,
    timetable: SEED_TIMETABLE,
    unitOf: () => "u1",
  });
  const a1 = report?.checkpoints.find((c) => c.checkpoint.id === "cp:a1");
  if (!a1) throw new Error("no parity at a1");
  return a1;
}

const feature = await loadFeature(featureFile("06-worked-example"));
describeFeature(feature, ({ Scenario }) => {
  Scenario(
    "A group with no spare lesson loses a lesson and is one short",
    ({ Given, When, Then, And }) => {
      let world: PlanInputs;
      let head: PlanSnapshot;
      let afterClosure: PlanInputs;
      let a1: CheckpointParity;

      Given(
        "the three groups are planned to finish a topic before a dated assessment",
        () => {
          world = shortWorld();
          head = sequence(world);
          expect(head.checkpoints[0]?.id).toBe("cp:a1");
          expect(
            head.overflow.filter((o) => o.checkpointId === "cp:a1"),
          ).toEqual([]);
        },
      );
      And("13 3 has no spare lesson in that window", () => {
        expect(GROUPS.map((g) => sparesBeforeA1(head, g))).toEqual([1, 0, 0]);
      });
      When("13 3 loses a lesson to a closure", () => {
        afterClosure = withDisruptions(world, [CLOSURE]);
      });
      And("I open the parity tracker", () => {
        a1 = openTracker(head, afterClosure);
      });
      Then("13 3 shows as one lesson short before that assessment", () => {
        expect(a1.slack).toEqual({ "13 1": 1, "13 3": -1, "13 5": 0 });
        expect(a1.lessonsShort["13 3"]).toEqual(["c2#3"]);
      });
      And("I am offered at least one catch-up option", () => {
        const options = catchUpOptions({
          planId: afterClosure.courseId,
          baseRevisionId: null,
          head,
          inputs: afterClosure,
          timetable: SEED_TIMETABLE,
          groupId: "13 3",
          checkpointId: "cp:a1",
        });
        // at least one that closes the gap, beside "wait"
        expect(options.length).toBeGreaterThan(1);
        expect(
          options.some((o) => o.change !== null && o.shortAfter === 0),
        ).toBe(true);
      });
    },
  );

  Scenario(
    "With a spare lesson in the window, the spare lesson is lost instead",
    ({ Given, When, Then, And }) => {
      let world: PlanInputs;
      let head: PlanSnapshot;
      let afterClosure: PlanInputs;
      let a1: CheckpointParity;

      Given(
        "the three groups are planned to finish a topic before a dated assessment",
        () => {
          world = paceWorld();
          head = sequence(world);
          expect(head.checkpoints[0]?.id).toBe("cp:a1");
        },
      );
      And("13 3 has a spare lesson in that window", () => {
        expect(sparesBeforeA1(head, "13 3")).toBe(1);
      });
      When("13 3 loses a lesson to a closure", () => {
        afterClosure = withDisruptions(world, [CLOSURE]);
      });
      And("I open the parity tracker", () => {
        a1 = openTracker(head, afterClosure);
      });
      Then(
        "the spare lesson is lost and nobody is short before that assessment",
        () => {
          expect(a1.slack).toEqual({ "13 1": 0, "13 3": 0, "13 5": 0 });
          expect(a1.lessonsShort).toEqual({
            "13 1": [],
            "13 3": [],
            "13 5": [],
          });
        },
      );
    },
  );
});
