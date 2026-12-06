import { coverageWorld, withDisruptions } from "@planner/fixtures";
import fc from "fast-check";
import { expect, test } from "vitest";
import { COVERAGE_STATES, coverage } from "./coverage.ts";
import { addDays, type IsoDate } from "./dates.ts";
import type { LessonLogEntry } from "./plan.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

// Spec section 10.14: every in-scope spec point is in exactly one coverage
// state. Worlds: coverageWorld with some Year 13 lessons before Christmas
// cancelled, some chapters left out of the scheme, and some past lessons she
// logged as taught, cover or homework (never skipped or half done, so a later
// day can only add delivered lessons).
const base = coverageWorld();
const GROUPS = base.groups.map((g) => g.id);
const CANDIDATES = base.slots
  .filter(
    (s) =>
      GROUPS.includes(s.groupId) &&
      s.status === "open" &&
      s.date > "2026-11-10" &&
      s.date <= "2026-12-18",
  )
  .map((s) => s.key)
  .sort();
const CHAPTERS = ["ch1", "ch2", "ch3", "ch4"];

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

interface Case {
  cancelled: string[];
  dropped: string[];
  groupId: string;
  logged: { n: number; outcome: "taught" | "cover" | "homework" }[];
  /** Days after 9 Nov: the first day coverage is read on, and how many days later the second. */
  first: number;
  later: number;
}
const OUTCOMES = ["taught", "cover", "homework"] as const;
const cases: fc.Arbitrary<Case> = fc.record({
  cancelled: fc.uniqueArray(fc.constantFrom(...CANDIDATES), { maxLength: 6 }),
  dropped: fc.subarray(CHAPTERS, { maxLength: 2 }),
  groupId: fc.constantFrom(...GROUPS),
  logged: fc.array(
    fc.record({
      n: fc.nat({ max: 40 }),
      outcome: fc.constantFrom(...OUTCOMES),
    }),
    { maxLength: 5 },
  ),
  first: fc.nat({ max: 70 }),
  later: fc.nat({ max: 40 }),
});

const run = (c: Case) => {
  const w = coverageWorld();
  w.slots = withDisruptions(w, c.cancelled.map(cancel)).slots;
  w.items = w.items.filter((i) => !c.dropped.includes(i.id));
  const head = sequence(w);
  const placed = head.placements.filter(
    (p) => p.groupId === c.groupId && p.slotKey !== null,
  );
  const log: LessonLogEntry[] = c.logged.flatMap(({ n, outcome }, i) => {
    const p = placed[n % Math.max(placed.length, 1)];
    return p
      ? [
          {
            seq: i + 1,
            groupId: p.groupId,
            lessonId: p.lessonId,
            slotKey: p.slotKey,
            outcome,
            recordedOn: "2026-11-09",
            note: null,
          },
        ]
      : [];
  });
  const on = (today: IsoDate) =>
    coverage({
      pack: base.pack,
      items: w.items,
      head,
      log,
      slots: w.slots,
      groups: w.groups,
      overrides: w.overrides,
      groupId: c.groupId,
      today,
      sittings: [],
    });
  const d1 = addDays("2026-11-09", c.first);
  return { first: on(d1), second: on(addDays(d1, c.later)) };
};

test("every spec point appears exactly once, in exactly one state", () => {
  fc.assert(
    fc.property(cases, (c) => {
      const { first } = run(c);
      expect(first.map((r) => r.specPointId).sort()).toEqual(
        base.pack.specPoints.map((p) => p.id).sort(),
      );
      for (const r of first) expect(COVERAGE_STATES).toContain(r.state);
    }),
    { numRuns: 30 },
  );
});

test("deliveredItems is a subset of linkedItems, and only a taught point that nothing assessed is flagged", () => {
  fc.assert(
    fc.property(cases, (c) => {
      const { first } = run(c);
      for (const r of first) {
        for (const id of r.deliveredItems) expect(r.linkedItems).toContain(id);
        if (r.flag !== null) {
          expect(r.state).toBe("taught");
          expect(r.assessedBy).toEqual([]);
        }
        if (r.state === "taught")
          expect(r.deliveredItems).toEqual(r.linkedItems);
        if (r.state === "not-in-scheme") expect(r.linkedItems).toEqual([]);
      }
    }),
    { numRuns: 30 },
  );
});

test("moving today later never turns taught back into partial when the log skipped nothing", () => {
  fc.assert(
    fc.property(cases, (c) => {
      const { first, second } = run(c);
      for (const r of first) {
        const later = second.find((x) => x.specPointId === r.specPointId);
        if (r.state === "taught") expect(later?.state).toBe("taught");
        for (const id of r.deliveredItems)
          expect(later?.deliveredItems).toContain(id);
      }
    }),
    { numRuns: 30 },
  );
});
