import { SPREAD_ROWS, spreadWorld } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { reportKey } from "./assessment-rule.ts";
import { addDays, type IsoDate } from "./dates.ts";
import type { ExtraTimeRow } from "./extra-time.ts";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import { expandLessons, parseLessonId } from "./lessons.ts";
import { type PlanInputs, type PlanSnapshot, spreadOf } from "./plan.ts";
import { partRuns, shardedBy } from "./prop-shards.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import {
  fillOrder,
  keptExtras,
  spareCounts,
  spreadBudget,
  startedItems,
} from "./spread.ts";

const shardedTest = shardedBy(test);

// Task 2c.3: the spread's properties (spec "Tests"; Contract corrections 3 to 5),
// and the M2 and M2b sequencer properties with the spread on.

const world = spreadWorld();
const GROUPS = world.groups.map((g) => g.id).sort();
const TODAY = world.today;
/** Year 13 slots from today: up to 10% of them may be cancelled. */
const OPEN = world.slots
  .filter(
    (s) => GROUPS.includes(s.groupId) && s.status === "open" && s.date >= TODAY,
  )
  .map((s) => s.key);
const LISTED = SPREAD_ROWS.map((r) => r.itemId);
/** Listed items a group may have none of: not Topic 27, where every position is. */
const ZEROABLE = LISTED.filter((id) => id !== "c27");

interface Scenario {
  buffer: number;
  rows: { index: number; priority: 1 | 2 | 3; cap: 1 | 2 }[];
  /** Days after 15 Feb 2027 (to 19 Mar), or null for no Assessment 30. */
  a30: number | null;
  cancelled: string[];
  zero: { groupId: string; itemId: string }[];
  /** Days after 30 Nov 2026 for the replan (to 1 Feb 2027). */
  replan: number;
  /** Her undated a4 (order 29.5, after Topic 29) linked to Report 3. */
  linked: boolean;
  seed: number;
}

const scenario: fc.Arbitrary<Scenario> = fc.record({
  buffer: fc.integer({ min: 0, max: 12 }),
  rows: fc.uniqueArray(
    fc.record({
      index: fc.integer({ min: 0, max: SPREAD_ROWS.length - 1 }),
      priority: fc.constantFrom(1 as const, 2 as const, 3 as const),
      cap: fc.constantFrom(1 as const, 2 as const),
    }),
    { selector: (r) => r.index, maxLength: SPREAD_ROWS.length },
  ),
  a30: fc.option(fc.integer({ min: 0, max: 32 }), { nil: null }),
  cancelled: fc.uniqueArray(fc.constantFrom(...OPEN), {
    maxLength: Math.floor(OPEN.length / 10),
  }),
  zero: fc.uniqueArray(
    fc.record({
      groupId: fc.constantFrom(...GROUPS),
      itemId: fc.constantFrom(...ZEROABLE),
    }),
    { selector: (z) => `${z.groupId}|${z.itemId}`, maxLength: 3 },
  ),
  replan: fc.integer({ min: 0, max: 63 }),
  linked: fc.boolean(),
  seed: fc.integer({ min: 0, max: 1_000_000 }),
});

function rowsOf(sc: Scenario): ExtraTimeRow[] {
  return sc.rows.map((r) => ({
    ...(SPREAD_ROWS[r.index] as ExtraTimeRow),
    priority: r.priority,
    cap: r.cap,
  }));
}

function build(sc: Scenario, buffer = sc.buffer): PlanInputs {
  const w = spreadWorld({
    buffer,
    rows: rowsOf(sc),
    a30: sc.a30 === null ? null : addDays("2027-02-15", sc.a30),
  });
  return {
    ...w,
    slots: w.slots.map((s) =>
      sc.cancelled.includes(s.key) ? { ...s, status: "cancelled" } : s,
    ),
    overrides: sc.zero.map((z) => ({ ...z, lessons: 0 })),
    items: sc.linked ? [...w.items, linkedA4(w)] : w.items,
  };
}

function linkedA4(w: PlanInputs): SowItem {
  const report = w.drafting?.reports[2];
  if (!report) throw new Error("spreadWorld has Report 3");
  return {
    ...(w.items.find((i) => i.id === "c29") as SowItem),
    id: "a4",
    kind: "assessment",
    order: 29.5,
    lessons: 0,
    title: "Linked test",
    assessment: {
      date: null,
      type: "Test",
      marks: 20,
      durationMinutes: 30,
      slotUse: "whole",
      status: "planned",
      covers: [],
      forReport: reportKey(report),
    },
  };
}

/** The same world, replanned later on top of the plan made on 30 Nov. */
function replanned(sc: Scenario, head: PlanSnapshot): PlanInputs {
  return { ...build(sc), today: addDays(TODAY, sc.replan), previous: head };
}

/** The plan with only the kept extras: a buffer no group can keep stops the walk before it starts. */
const refOf = (w: PlanInputs) =>
  sequence({ ...w, spread: w.spread && { ...w.spread, buffer: 99 } });
/** The plan without extras of its own (taught and frozen ones stay). */
const withoutOf = (w: PlanInputs) => sequence({ ...w, spread: null });
/** The course's freeze horizon: its own groups' slots only (the mocks cancel only Year 13's). */
const horizonOf = (w: PlanInputs) =>
  freezeHorizonEnd(
    w.today,
    w.slots.filter((s) => GROUPS.includes(s.groupId)),
  );

const givenMap = (s: PlanSnapshot) =>
  new Map((spreadOf(s)?.given ?? []).map((g) => [g.itemId, g.extras]));
const newExtras = (s: PlanSnapshot): Record<string, number> =>
  Object.fromEntries(
    (spreadOf(s)?.given ?? [])
      .filter((g) => !g.kept)
      .map((g) => [g.itemId, g.extras]),
  );

/**
 * The extras the plan kept from the head (Task 4.2b): a started item's count,
 * and, while her buffer is the head's, each other item's head count as far as
 * the plan still gives it (the walk only adds after those).
 */
function keptOf(w: PlanInputs, s: PlanSnapshot): Map<string, number> {
  const started = startedItems(withoutOf(w), w.previous, horizonOf(w));
  const kept = keptExtras(w.previous, started);
  const head = w.previous;
  if (head === null || spreadOf(head)?.buffer !== (w.spread?.buffer ?? 0))
    return kept;
  const given = givenMap(s);
  for (const [id, n] of keptExtras(head, new Set(w.items.map((i) => i.id)))) {
    if (started.has(id)) continue;
    const k = Math.min(n, given.get(id) ?? 0);
    if (k > 0) kept.set(id, k);
  }
  return kept;
}
/** The extras beyond the kept ones: what the walk gave from the budget. */
const beyondKept = (w: PlanInputs, s: PlanSnapshot): number => {
  const kept = keptOf(w, s);
  let n = 0;
  for (const [id, extras] of givenMap(s))
    n += Math.max(0, extras - (kept.get(id) ?? 0));
  return n;
};

/** Groups of the course that teach at least one listed item. */
function teachingListed(w: PlanInputs): string[] {
  const listed = new Set((w.spread?.rows ?? []).map((r) => r.itemId));
  return w.groups
    .filter((g) =>
      expandLessons(w.items, w.overrides, g.id, g.track).some((l) =>
        listed.has(l.itemId),
      ),
    )
    .map((g) => g.id);
}

function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let x = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) % 2147483648;
    const j = x % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

const run = partRuns(40);
const slotBefore = (a: string, b: string) =>
  slotDate(a) < slotDate(b) ||
  (slotDate(a) === slotDate(b) &&
    Number(a.split("|")[2]) < Number(b.split("|")[2]));
/** The two plans each property looks at: 30 Nov, and the replan on top of it. */
function both(sc: Scenario): { w: PlanInputs; s: PlanSnapshot }[] {
  const w = build(sc);
  const s = sequence(w);
  const later = replanned(sc, s);
  return [
    { w, s },
    { w: later, s: sequence(later) },
  ];
}

describe("the spread's properties", () => {
  shardedTest("1. the buffer holds for new extras", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        for (const { w, s } of both(sc)) {
          // Task 4.2b: kept extras may sit below the buffer (belowBuffer says
          // so); the buffer holds whenever the walk gives new ones
          if (w.previous !== null && beyondKept(w, s) === 0) continue;
          const end = horizonOf(w);
          const final = spareCounts(s, end);
          const ref = spareCounts(refOf(w), end);
          const buffer = w.spread?.buffer ?? 0;
          for (const g of teachingListed(w))
            expect(final[g] ?? 0).toBeGreaterThanOrEqual(
              Math.min(buffer, ref[g] ?? 0),
            );
        }
      }),
      run,
    ),
  );

  shardedTest("2. never in the revision block", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        for (const { s } of both(sc)) {
          const revision = s.checkpoints.find((c) => c.id === "cp:revision");
          for (const p of s.placements) {
            if (parseLessonId(p.lessonId).kind !== "extra") continue;
            expect(p.purpose).toBeUndefined();
            const from = revision?.perGroupDate?.[p.groupId];
            if (from !== undefined && p.slotKey !== null)
              expect(slotDate(p.slotKey) < from).toBe(true);
          }
        }
      }),
      run,
    ),
  );

  shardedTest("3. a started item's extras never change", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const head = sequence(build(sc));
        const w = replanned(sc, head);
        const s = sequence(w);
        const end = horizonOf(w);
        const started = startedItems(withoutOf(w), head, end);
        const kept = keptExtras(head, started);
        const now = givenMap(s);
        for (const [itemId, count] of kept) {
          expect(now.get(itemId)).toBe(count);
          expect(
            spreadOf(s)?.given.find((g) => g.itemId === itemId)?.kept,
          ).toBe(true);
        }
        // no started item gains extras it did not have
        for (const itemId of started)
          if (!kept.has(itemId)) expect(now.has(itemId)).toBe(false);
      }),
      run,
    ),
  );

  shardedTest("4. the budget is a ceiling", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        for (const { w, s } of both(sc)) {
          const summary = spreadOf(s);
          if (summary === null) continue;
          const without = withoutOf(w);
          const end = horizonOf(w);
          const { budget } = spreadBudget({
            base: without,
            inputs: w,
            horizonEnd: end,
            kept: keptOf(w, s),
          });
          if ((w.spread?.rows.length ?? 0) > 0)
            expect(summary.budget).toBe(budget);
          expect(beyondKept(w, s)).toBeLessThanOrEqual(summary.budget);
        }
      }),
      run,
    ),
  );

  shardedTest("5. lowest priority goes first", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const w = build(sc);
        const s = sequence(w);
        const summary = spreadOf(s);
        const mine = newExtras(s);
        const spent = Object.values(mine).reduce((a, b) => a + b, 0);
        // pre-flight finding 3: only when the walk spent the whole budget
        if (
          summary === null ||
          summary.budget === 0 ||
          spent !== summary.budget
        )
          return;
        const order = fillOrder(
          w.spread?.rows ?? [],
          w.items,
          startedItems(withoutOf(w), null, horizonOf(w)),
        );
        // an item's extras are tried one after another: the given ones come first
        const seen = new Map<string, number>();
        let last: string | null = null;
        for (const itemId of order) {
          const n = (seen.get(itemId) ?? 0) + 1;
          seen.set(itemId, n);
          if (n <= (mine[itemId] ?? 0)) last = itemId;
        }
        expect(last).not.toBeNull();
        const expected = {
          ...mine,
          [last as string]: (mine[last as string] ?? 0) - 1,
        };
        if (expected[last as string] === 0) delete expected[last as string];
        expect(newExtras(sequence(build(sc, sc.buffer + 1)))).toEqual(expected);
      }),
      run,
    ),
  );

  shardedTest("6. never late", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        for (const { w, s } of both(sc)) {
          const ref = refOf(w);
          const before = new Set(
            ref.overflow.flatMap((o) =>
              o.lessonIds.map((id) => `${o.groupId}|${o.checkpointId}|${id}`),
            ),
          );
          const isNew = (id: string) => {
            const x = parseLessonId(id);
            if (x.kind !== "extra") return false;
            const kept = spreadOf(s)?.given.find((g) => g.itemId === x.itemId);
            return kept?.kept !== true;
          };
          for (const o of s.overflow)
            for (const id of o.lessonIds) {
              expect(isNew(id)).toBe(false);
              expect(before.has(`${o.groupId}|${o.checkpointId}|${id}`)).toBe(
                true,
              );
            }
        }
      }),
      run,
    ),
  );

  shardedTest("6b. no new extra passes her report-linked assessment", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        if (!sc.linked) return;
        for (const { w, s } of both(sc)) {
          const ref = refOf(w);
          const earlier = new Set(
            w.items.filter((i) => i.order < 29.5).map((i) => i.id),
          );
          for (const a of s.assessments.filter((x) => x.itemId === "a4"))
            for (const p of s.placements) {
              const x = parseLessonId(p.lessonId);
              if (p.groupId !== a.groupId || p.slotKey === null) continue;
              if (x.kind !== "extra" || !earlier.has(x.itemId)) continue;
              if (slotBefore(p.slotKey, a.slotKey)) continue;
              // after it: only a kept extra that ref already had there
              expect(
                ref.placements.some(
                  (r) =>
                    r.groupId === p.groupId &&
                    r.lessonId === p.lessonId &&
                    r.slotKey !== null &&
                    !slotBefore(r.slotKey, a.slotKey),
                ),
              ).toBe(true);
            }
        }
      }),
      run,
    ),
  );

  shardedTest("7. none without lessons", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        for (const { s } of both(sc))
          for (const z of sc.zero)
            expect(
              s.placements.some((p) => {
                const x = parseLessonId(p.lessonId);
                return (
                  p.groupId === z.groupId &&
                  x.kind === "extra" &&
                  x.itemId === z.itemId
                );
              }),
            ).toBe(false);
      }),
      run,
    ),
  );
});

describe("8. the M2 and M2b sequencer properties hold with the spread on", () => {
  const isSpare = (id: string) => parseLessonId(id).kind === "spare";

  shardedTest(
    "each lesson is placed at most once, and a slot holds one lesson unless a merged pair",
    () =>
      fc.assert(
        fc.property(scenario, (sc) => {
          for (const { s } of both(sc)) {
            const seen = new Set<string>();
            for (const p of s.placements) {
              const k = `${p.groupId}|${p.lessonId}`;
              expect(seen.has(k)).toBe(false);
              seen.add(k);
            }
            const owners = new Map<string, number>();
            for (const p of s.placements)
              if (p.slotKey && p.mergedInto === null)
                owners.set(p.slotKey, (owners.get(p.slotKey) ?? 0) + 1);
            for (const n of owners.values()) expect(n).toBe(1);
          }
        }),
        run,
      ),
  );

  shardedTest(
    "no placement is on a cancelled slot, a past slot or another group's slot",
    () =>
      fc.assert(
        fc.property(scenario, (sc) => {
          const w = build(sc);
          const s = sequence(w);
          const byKey = new Map(w.slots.map((x) => [x.key, x]));
          for (const p of s.placements) {
            if (p.slotKey === null) continue;
            const slot = byKey.get(p.slotKey);
            expect(slot?.status).toBe("open");
            expect(slot?.groupId).toBe(p.groupId);
            expect((slot?.date ?? "") >= w.today).toBe(true);
          }
        }),
        run,
      ),
  );

  shardedTest(
    "her lessons and the extras appear in scheme order when read in slot order",
    () =>
      fc.assert(
        fc.property(scenario, (sc) => {
          const w = build(sc);
          const s = sequence(w);
          const extras = givenMap(s);
          for (const g of GROUPS) {
            const order = new Map(
              expandLessons(w.items, w.overrides, g, "core", extras).map(
                (l, i) => [l.id, i],
              ),
            );
            const read = s.placements
              .filter(
                (p) =>
                  p.groupId === g &&
                  p.slotKey !== null &&
                  !p.pinned &&
                  p.mergedInto === null &&
                  !isSpare(p.lessonId),
              )
              .sort(
                (a, b) =>
                  slotDate(a.slotKey as string).localeCompare(
                    slotDate(b.slotKey as string),
                  ) ||
                  Number((a.slotKey as string).split("|")[2]) -
                    Number((b.slotKey as string).split("|")[2]),
              )
              .map((p) => order.get(p.lessonId) ?? -1);
            expect(read).not.toContain(-1);
            expect(read).toEqual([...read].sort((a, b) => a - b));
          }
        }),
        run,
      ),
  );

  shardedTest(
    "planned, declared, absorbed and never-placed lessons add up to the scheme with its extras",
    () =>
      fc.assert(
        fc.property(scenario, (sc) => {
          const w = build(sc);
          const s = sequence(w);
          const extras = givenMap(s);
          for (const g of GROUPS) {
            const total = expandLessons(
              w.items,
              w.overrides,
              g,
              "core",
              extras,
            ).length;
            const mine = s.placements.filter((p) => p.groupId === g);
            const has = new Set(mine.map((p) => p.lessonId));
            const planned = mine.filter((p) => !isSpare(p.lessonId)).length;
            const never = new Set(
              s.overflow
                .filter((o) => o.groupId === g)
                .flatMap((o) => o.lessonIds)
                .filter((id) => !has.has(id)),
            );
            const absorbed = s.absorbed.filter((a) => a.groupId === g).length;
            expect(planned + never.size + absorbed).toBe(total);
          }
        }),
        run,
      ),
  );

  shardedTest("no lesson shares a slot with a whole-slot assessment", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        for (const { s } of both(sc)) {
          const whole = s.assessments
            .filter((a) => a.slotUse === "whole")
            .map((a) => a.slotKey);
          expect(new Set(whole).size).toBe(whole.length);
          for (const k of whole)
            expect(s.placements.some((p) => p.slotKey === k)).toBe(false);
        }
      }),
      run,
    ),
  );

  shardedTest(
    "shuffling items, slots, groups, positions and rows gives a deep-equal snapshot",
    () =>
      fc.assert(
        fc.property(scenario, (sc) => {
          const w = build(sc);
          const shuffled: PlanInputs = {
            ...w,
            groups: shuffle(w.groups, sc.seed),
            items: shuffle(w.items, sc.seed + 1),
            slots: shuffle(w.slots, sc.seed + 2),
            positions: shuffle(w.positions, sc.seed + 3),
            spread: w.spread && {
              ...w.spread,
              rows: shuffle(w.spread.rows, sc.seed + 4),
            },
          };
          expect(sequence(shuffled)).toEqual(sequence(w));
        }),
        run,
      ),
  );

  shardedTest("the replan keeps history and the frozen days as they were", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const head = sequence(build(sc));
        const w = replanned(sc, head);
        const s = sequence(w);
        const end = horizonOf(w) as IsoDate;
        for (const p of head.placements) {
          if (p.slotKey === null) continue;
          const date = slotDate(p.slotKey);
          if (date < w.today && !isSpare(p.lessonId))
            expect(s.placements).toContainEqual({
              ...p,
              state: p.state === "planned" ? "assumed" : p.state,
            });
          const usable = w.slots.find((x) => x.key === p.slotKey);
          if (
            date >= w.today &&
            date <= end &&
            usable?.status === "open" &&
            !isSpare(p.lessonId)
          )
            expect(s.placements).toContainEqual(p);
        }
      }),
      run,
    ),
  );
});
