import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { coverageWorld, featureFile } from "@planner/fixtures";
import { expect } from "vitest";
import { coverage, type SpecCoverage } from "./coverage.ts";
import { sequence } from "./sequence.ts";
import { itemSpans } from "./views.ts";

const TODAY = "2026-12-16";

const feature = await loadFeature(featureFile("11-coverage"));
describeFeature(feature, ({ Scenario }) => {
  Scenario("Taught, never assessed", ({ Given, And, Then }) => {
    const world = coverageWorld();
    const head = sequence(world);
    let rows: SpecCoverage[] = [];
    const row = (id: string) => rows.find((r) => r.specPointId === id);

    Given("a unit has ended for 13 1", () => {
      // every chapter of u1 in the scheme (ch1 to ch4) is delivered for 13 1
      const spans = itemSpans(head, world.items, world.groups, TODAY).filter(
        (s) => s.groupId === "13 1",
      );
      expect(spans.map((s) => s.itemId)).toEqual(["ch1", "ch2", "ch3", "ch4"]);
      for (const s of spans) expect(s.delivered).toBe(s.lessons);
      rows = coverage({
        pack: world.pack,
        items: world.items,
        head,
        log: [],
        slots: world.slots,
        groups: world.groups,
        overrides: world.overrides,
        groupId: "13 1",
        today: TODAY,
        sittings: [],
      });
    });
    And("one of its spec points has no sat assessment", () => {
      // sp4 is ch4's, and no assessment covers ch4
      expect(row("sp4")).toMatchObject({
        unitId: "u1",
        linkedItems: ["ch4"],
        assessedBy: [],
      });
    });
    Then('that point shows "taught, never assessed"', () => {
      expect(row("sp4")).toMatchObject({
        state: "taught",
        flag: "taught-never-assessed",
      });
    });
    And(
      "a point of the same unit that a sat assessment covers is not flagged",
      () => {
        expect(row("sp1")).toMatchObject({
          unitId: "u1",
          state: "taught",
          assessedBy: [{ itemId: "a-ch2", confirmed: false }],
          flag: null,
        });
      },
    );
  });
});
