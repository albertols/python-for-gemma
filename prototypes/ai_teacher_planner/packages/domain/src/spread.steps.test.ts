import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { featureFile, SPREAD_ROWS, spreadWorld } from "@planner/fixtures";
import { expect } from "vitest";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import { parseLessonId } from "./lessons.ts";
import { type PlanInputs, type PlanSnapshot, spreadOf } from "./plan.ts";
import { sequence } from "./sequence.ts";
import { spareCounts } from "./spread.ts";

const GROUPS = ["13 1", "13 3", "13 5"];

/** Each item's extras in the plan's summary, by its title. */
function givenByTitle(w: PlanInputs, s: PlanSnapshot): Record<string, number> {
  const title = new Map(w.items.map((i) => [i.id, i.title]));
  return Object.fromEntries(
    (spreadOf(s)?.given ?? []).map((g) => [title.get(g.itemId), g.extras]),
  );
}

const herYear = await loadFeature(featureFile("m2c-her-year"));
describeFeature(herYear, ({ Scenario }) => {
  Scenario(
    "Spare lessons go to the topics on my list, and my buffer stays",
    ({ Given, And, When, Then }) => {
      let w: PlanInputs;
      let s: PlanSnapshot;
      Given(
        "my Unit 4 scheme from Topic 27 to Topic 34, with Assessment 30 on 8 March",
        () => {
          w = spreadWorld();
          const teaching = w.items
            .filter((i) => i.kind === "teaching" && i.order >= 27)
            .sort((a, b) => a.order - b.order)
            .map((i) => i.title);
          expect(teaching).toEqual([
            "Topic 27",
            "Topic 28",
            "Topic 29",
            "Topic 30",
            "Topic 31",
            "Topic 32",
            "Topic 33",
            "Topic 34",
          ]);
          expect(w.items.find((i) => i.id === "a30")?.assessment?.date).toBe(
            "2027-03-08",
          );
        },
      );
      And(
        "the plan leaves 14, 10 and 12 spare lessons before revision for 13 1, 13 3 and 13 5",
        () => {
          const without = sequence({ ...w, spread: null });
          expect(
            spareCounts(without, freezeHorizonEnd(w.today, w.slots)),
          ).toEqual({ "13 1": 14, "13 3": 10, "13 5": 12 });
        },
      );
      And(
        "my locked list: Topic 28 and Topic 29 first, up to 2 each; Topic 30, 32, 33 and 34 next, 1 each; Topic 27 and 31 last, 1 each",
        () =>
          expect(
            w.spread?.rows.map((r) => [r.itemId, r.priority, r.cap]),
          ).toEqual(SPREAD_ROWS.map((r) => [r.itemId, r.priority, r.cap])),
      );
      And("a buffer of 2 spare lessons per group", () =>
        expect(w.spread?.buffer).toBe(2),
      );
      When("the planner plans on 30 November 2026", () => {
        expect(w.today).toBe("2026-11-30");
        s = sequence(w);
      });
      Then(
        "8 spare lessons are used for extra time: Topic 28 +2, Topic 29 +2, Topic 30 +1, Topic 32 +1, Topic 33 +1, Topic 34 +1",
        () => {
          expect(givenByTitle(w, s)).toEqual({
            "Topic 28": 2,
            "Topic 29": 2,
            "Topic 30": 1,
            "Topic 32": 1,
            "Topic 33": 1,
            "Topic 34": 1,
          });
          expect(spreadOf(s)?.budget).toBe(8);
        },
      );
      And(
        "13 1, 13 3 and 13 5 keep 6, 2 and 4 spare lessons before revision",
        () =>
          expect(spareCounts(s, freezeHorizonEnd(w.today, w.slots))).toEqual({
            "13 1": 6,
            "13 3": 2,
            "13 5": 4,
          }),
      );
      And("no extra lesson is in the revision weeks", () => {
        const revision = s.checkpoints.find((c) => c.id === "cp:revision");
        for (const g of GROUPS) {
          const from = revision?.perGroupDate?.[g] as string;
          expect(from).toBeDefined();
          const extras = s.placements.filter(
            (p) =>
              p.groupId === g && parseLessonId(p.lessonId).kind === "extra",
          );
          expect(extras.length).toBe(8);
          for (const p of extras) {
            expect(slotDate(p.slotKey ?? "") < from).toBe(true);
            expect(p.purpose).toBeUndefined();
          }
        }
      });
    },
  );

  Scenario(
    "A bigger buffer takes the lowest priority first",
    ({ When, Then }) => {
      let before: Record<string, number>;
      let after: Record<string, number>;
      When("I raise the buffer to 4", () => {
        const w = spreadWorld();
        before = givenByTitle(w, sequence(w));
        const raised = spreadWorld({ buffer: 4 });
        after = givenByTitle(raised, sequence(raised));
      });
      Then(
        "Topic 33 and Topic 34 lose their extra lesson and the others keep theirs",
        () => {
          const { "Topic 33": a, "Topic 34": b, ...others } = before;
          expect([a, b]).toEqual([1, 1]);
          expect(after).toEqual(others);
        },
      );
    },
  );
});
