import { paceWorld, paceWorldOn, withDisruptions } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { addDays } from "./dates.ts";
import { type DisruptionInput, disruptionsOf } from "./disruptions.ts";
import { isHistory } from "./history.ts";
import type {
  CoverChoice,
  Placement,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import { partRuns, shardedBy } from "./prop-shards.ts";
import {
  type ChangePlan,
  changeCorrections,
  type PlanChange,
  previewChange,
} from "./reflow.ts";
import { sequence } from "./sequence.ts";
import type { Period } from "./timetable.ts";

const shardedTest = shardedBy(test);

const worlds = () => [
  paceWorld(),
  paceWorldOn("ib-business", ["IB S", "IB H"]),
  paceWorldOn("igcse-business", ["11D"]),
];
const heads = new Map(worlds().map((w) => [w.courseId, sequence(w)]));
const ALL_GROUPS = worlds().flatMap((w) => w.groups.map((g) => g.id));

/** The API's overlay for an added disruption: its rows in the slots, her choices added. */
function after(world: PlanInputs, change: PlanChange): PlanInputs {
  if (change.kind !== "add-disruption") throw new Error(change.kind);
  return {
    ...withDisruptions(
      world,
      disruptionsOf(change.input, () => "new"),
    ),
    coverChoices: [...world.coverChoices, ...change.coverChoices],
  };
}
const planOf = (
  head: PlanSnapshot,
  world: PlanInputs,
  change: PlanChange,
): ChangePlan => ({
  planId: world.courseId,
  baseRevisionId: `r:${world.courseId}`,
  head,
  inputsBefore: world,
  inputsAfter: after(world, change),
});

const day = (offset: number) => addDays("2026-11-02", offset);
const periods = fc.option(
  fc.uniqueArray(fc.constantFrom<Period>(1, 2, 3, 4, 5, 6), {
    minLength: 1,
    maxLength: 6,
  }),
  { nil: null },
);
const dates = fc
  .record({ start: fc.integer({ min: 0, max: 45 }), length: fc.nat(3) })
  .map(({ start, length }) => ({
    from: day(start),
    to: day(start + length),
  }));

describe("previewChange properties", () => {
  shardedTest(
    "a change scoped to one group never produces a proposal for a plan that group is not in",
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...ALL_GROUPS),
          dates,
          periods,
          (groupId, { from, to }, ps) => {
            const change: PlanChange = {
              kind: "add-disruption",
              input: {
                scope: "groups",
                groupIds: [groupId],
                from,
                to,
                periods: ps,
                reason: "Trip",
              },
              coverChoices: [],
            };
            const p = previewChange({
              change,
              plans: worlds().map((w) =>
                planOf(heads.get(w.courseId) as PlanSnapshot, w, change),
              ),
            });
            const courseOf = new Map(
              worlds().flatMap((w) => w.groups.map((g) => [g.id, w.courseId])),
            );
            for (const proposal of p.proposals)
              expect(proposal.planId).toBe(courseOf.get(groupId));
            for (const a of p.affected) expect(a.groupId).toBe(groupId);
          },
        ),
        partRuns(40),
      );
    },
  );

  shardedTest(
    "for any change, history placements are deep-equal in head and candidate, except entries counted in corrections",
    () => {
      const first = heads.get("ial-business-u4") as PlanSnapshot;
      const TODAYS = ["2026-11-12", "2026-11-19", "2026-11-26", "2026-12-03"];
      const headOn = new Map(
        TODAYS.map((today) => [
          today,
          sequence({ ...paceWorld(), today, previous: first }),
        ]),
      );
      const IAL_SLOTS = paceWorld()
        .slots.filter((s) => s.groupId.startsWith("13 "))
        .filter((s) => s.date >= "2026-11-02" && s.date <= "2026-12-20")
        .map((s) => s.key);
      const scope = fc.constantFrom<DisruptionInput["scope"]>(
        "teacher",
        "year",
        "school",
        "groups",
      );
      const choice = fc.record({
        slotKey: fc.constantFrom(...IAL_SLOTS),
        choice: fc.constantFrom<CoverChoice["choice"]>("keep", "lost"),
        swapLessonId: fc.constant(null),
      });
      fc.assert(
        fc.property(
          fc.constantFrom(...TODAYS),
          scope,
          fc.boolean(),
          dates,
          periods,
          fc.array(choice, { maxLength: 4 }),
          (today, kind, cover, { from, to }, ps, coverChoices) => {
            const input: DisruptionInput = {
              scope: kind,
              yearGroup: 13,
              groupIds: ["13 3"],
              from,
              to,
              periods: ps,
              effect: kind === "teacher" && cover ? "cover" : "cancelled",
              reason: "Out",
            };
            const change: PlanChange = {
              kind: "add-disruption",
              input,
              coverChoices,
            };
            const head = headOn.get(today) as PlanSnapshot;
            const plan = planOf(head, { ...paceWorld(), today }, change);
            const corrected = new Set(
              changeCorrections(plan).map(
                (e) => `${e.groupId}|${e.lessonId}|${e.slotKey}`,
              ),
            );
            const kept = (s: PlanSnapshot) =>
              s.placements.filter(
                (p: Placement) =>
                  isHistory(p) &&
                  !corrected.has(`${p.groupId}|${p.lessonId}|${p.slotKey}`),
              );
            const p = previewChange({ change, plans: [plan] });
            expect(p.corrections).toBe(corrected.size);
            for (const proposal of p.proposals)
              expect(kept(proposal.candidate)).toEqual(kept(head));
          },
        ),
        partRuns(60),
      );
    },
  );
});
