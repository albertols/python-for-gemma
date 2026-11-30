import {
  paceWorld,
  SEED_TIMETABLE,
  shortWorld,
  withDisruptions,
} from "@planner/fixtures";
import fc from "fast-check";
import { expect, test } from "vitest";
import { windowSpareCheckpoint } from "./lessons.ts";
import { parity } from "./parity.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

// Worlds: paceWorld or shortWorld with some of the Year 13 lessons before
// Christmas cancelled. No spare lesson is edited here: an edited spare keeps
// its slot, so it is slack even in a window where the group is short.
const base = paceWorld();
const GROUPS = base.groups.map((g) => g.id);
const CANDIDATES = base.slots
  .filter(
    (s) =>
      GROUPS.includes(s.groupId) &&
      s.status === "open" &&
      s.date >= base.today &&
      s.date <= "2026-12-18",
  )
  .map((s) => s.key)
  .sort();

const cancel = (key: string): Disruption => {
  const [groupId = "", date = "", period = "0"] = key.split("|");
  return {
    id: `c:${key}`,
    scope: { kind: "group", groupId },
    from: date,
    to: date,
    periods: [Number(period) as 1],
    effect: "cancelled",
    reason: "Cancelled",
    source: "teacher",
  };
};

const worlds = fc
  .record({
    short: fc.boolean(),
    cancelled: fc.uniqueArray(fc.constantFrom(...CANDIDATES), {
      maxLength: 6,
    }),
  })
  .map(({ short, cancelled }) =>
    withDisruptions(short ? shortWorld() : paceWorld(), cancelled.map(cancel)),
  );

const reportOf = (world: ReturnType<typeof paceWorld>) => {
  const snapshot = sequence(world);
  const [r] = parity({
    snapshot,
    inputs: world,
    timetable: SEED_TIMETABLE,
    unitOf: () => "u1",
  });
  if (!r) throw new Error("no report");
  return { snapshot, r };
};

test("slack is negative exactly when lessonsShort is not empty", () => {
  fc.assert(
    fc.property(worlds, (world) => {
      const { r } = reportOf(world);
      for (const cp of r.checkpoints)
        for (const g of r.groupIds)
          expect((cp.slack[g] ?? 0) < 0).toBe(
            (cp.lessonsShort[g] ?? []).length > 0,
          );
    }),
    { numRuns: 40 },
  );
});

test("the sum of positive slack over a window equals that window's spare lessons", () => {
  fc.assert(
    fc.property(worlds, (world) => {
      const { snapshot, r } = reportOf(world);
      for (const cp of r.checkpoints) {
        const positive = r.groupIds.reduce(
          (n, g) => n + Math.max(cp.slack[g] ?? 0, 0),
          0,
        );
        const spares = snapshot.placements.filter(
          (p) =>
            p.state === "planned" &&
            p.purpose !== "revision" &&
            windowSpareCheckpoint(p.lessonId, p.groupId) === cp.checkpoint.id,
        ).length;
        expect(positive).toBe(spares);
      }
    }),
    { numRuns: 40 },
  );
});
