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
// Christmas cancelled and, for the first property, some of those slots kept
// as spare lessons she edited (an edited spare keeps its slot, so it can make
// a group short). The second property compares with window spares only, so
// its worlds have no edits.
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
/** After the freeze horizon (today 9 Nov, next teaching day 10 Nov), where an edit reserves its slot. */
const EDITABLE = CANDIDATES.filter(
  (k) => (k.split("|")[1] ?? "") > "2026-11-10",
);
const worldsWithEdits = fc
  .record({
    world: worlds,
    edited: fc.uniqueArray(fc.constantFrom(...EDITABLE), { maxLength: 5 }),
  })
  .map(({ world, edited }) => ({
    ...world,
    flexEdits: edited.map((slotKey) => ({
      slotKey,
      title: null,
      purpose: null,
    })),
  }));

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

test("slack is negative exactly when lessonsShort is not empty, and then it is minus the lessons short", () => {
  fc.assert(
    fc.property(worldsWithEdits, (world) => {
      const { r } = reportOf(world);
      for (const cp of r.checkpoints)
        for (const g of r.groupIds) {
          const short = (cp.lessonsShort[g] ?? []).length;
          expect((cp.slack[g] ?? 0) < 0).toBe(short > 0);
          if (short > 0) expect(cp.slack[g]).toBe(-short);
        }
    }),
    { numRuns: 60 },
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
