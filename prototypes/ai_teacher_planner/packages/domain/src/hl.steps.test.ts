import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { featureFile, ibWorld } from "@planner/fixtures";
import { expect } from "vitest";
import { coreFinish } from "./hl.ts";
import { teachableAt } from "./hl-helper.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { sequence } from "./sequence.ts";

const feature = await loadFeature(featureFile("10-hl-prerequisites"));
describeFeature(feature, ({ Scenario }) => {
  Scenario(
    "An HL topic placed before its prerequisite finishes is flagged",
    ({ Given, When, Then, And }) => {
      let world: PlanInputs;
      let plan: PlanSnapshot;

      Given(
        "the HL-only topic h1 needs the core topic k2, which IB S finishes on 9 December",
        () => {
          world = ibWorld();
          const h1 = world.items.find((i) => i.id === "h1");
          expect(h1).toMatchObject({ track: "hl", prerequisites: ["k2"] });
          const finish = coreFinish(
            sequence(world),
            world.slots,
            "IB S",
            world.items,
          );
          expect(finish.k2).toMatchObject({ done: false, date: "2026-12-09" });
        },
      );
      When("I place h1 in the IB H lesson on Monday 30 November", () => {
        plan = sequence({
          ...world,
          pins: [
            {
              id: "pin-h1",
              groupId: "IB H",
              lessonId: "h1#1",
              kind: "slot",
              slotKey: "IB H|2026-11-30|1",
            },
          ],
        });
      });
      Then("h1 is flagged as needing k2, which finishes on 9 December", () => {
        expect(
          plan.placements.find((p) => p.slotKey === "IB H|2026-11-30|1"),
        ).toMatchObject({ lessonId: "h1#1", pinned: true });
        expect(plan.conflicts).toContainEqual({
          kind: "hl-prerequisite",
          groupId: "IB H",
          lessonId: "h1#1",
          prerequisiteItemId: "k2",
          finishesOn: "2026-12-09",
        });
      });
      And("I am shown what is teachable instead", () => {
        expect(
          teachableAt({
            slotKey: "IB H|2026-11-30|1",
            items: world.items,
            snapshot: plan,
            slots: world.slots,
            coreGroupId: "IB S",
            hlGroupId: "IB H",
          }).map((t) => [t.itemId, t.title, t.why]),
        ).toEqual([["p3", "Paper 3 preparation", ["No prerequisites"]]]);
      });
    },
  );
});
