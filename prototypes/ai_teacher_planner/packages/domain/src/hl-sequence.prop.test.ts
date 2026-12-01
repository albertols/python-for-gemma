import { ibWorld, withDisruptions } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { coreFinish, eligibleAt } from "./hl.ts";
import { expandLessons, parseLessonId } from "./lessons.ts";
import { finalContentIndex } from "./pace.ts";
import type { Pin, PlanInputs, PlanSnapshot } from "./plan.ts";
import { freshOnHead } from "./revisions.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import { bySlotOrder, type Disruption, type Slot } from "./slots.ts";

// Task 4.2 (M4 pre-flight finding 3): the HL fill's invariants. Worlds: ibWorld
// with the core and HL lesson counts, the HL items' prerequisites and their
// "available from" dates varied, up to two of her slot pins on IB H, and (for
// the last property) one to three IB S lessons cancelled.
const base = ibWorld();
const CORE = ["k1", "k2", "k3"];
const HL = ["h1", "h2", "p3"];
const UNTIL = "2027-02-26";
const usable = (s: Slot, today: string) =>
  (s.status === "open" || s.status === "cover") && s.date >= today;
const CORE_SLOTS = base.slots
  .filter(
    (s) => s.groupId === "IB S" && usable(s, base.today) && s.date <= UNTIL,
  )
  .map((s) => s.key)
  .sort();
const HL_SLOTS = base.slots
  .filter(
    (s) => s.groupId === "IB H" && usable(s, base.today) && s.date <= UNTIL,
  )
  .sort(bySlotOrder)
  .map((s) => s.key);

/** Every school day with a lesson for either IB group, after today and up to February. */
const LATER = [
  ...new Set(
    base.slots
      .filter(
        (s) =>
          (s.groupId === "IB S" || s.groupId === "IB H") &&
          s.date > base.today &&
          s.date <= UNTIL,
      )
      .map((s) => s.date),
  ),
].sort();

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

const hlItem = fc.record({
  lessons: fc.integer({ min: 1, max: 6 }),
  needs: fc.subarray(CORE),
  from: fc.constantFrom<string | null>(null, null, "2026-12-07", "2027-01-11"),
});
const cases = fc.record({
  core: fc.tuple(
    fc.integer({ min: 1, max: 14 }),
    fc.integer({ min: 1, max: 14 }),
    fc.integer({ min: 1, max: 14 }),
  ),
  hl: fc.tuple(hlItem, hlItem, hlItem),
  pins: fc.array(
    fc.record({ lesson: fc.nat(30), slot: fc.constantFrom(...HL_SLOTS) }),
    { maxLength: 2 },
  ),
  cancelled: fc.uniqueArray(fc.constantFrom(...CORE_SLOTS), {
    minLength: 1,
    maxLength: 3,
  }),
});
type Case = typeof cases extends fc.Arbitrary<infer T> ? T : never;

function worldOf(c: Case): PlanInputs {
  const w = ibWorld();
  w.items = w.items.map((i): SowItem => {
    const k = CORE.indexOf(i.id);
    if (k >= 0) return { ...i, lessons: c.core[k] ?? i.lessons };
    const h = HL.indexOf(i.id);
    const v = c.hl[h];
    return v
      ? {
          ...i,
          lessons: v.lessons,
          prerequisites: [...v.needs],
          availableFrom: v.from,
        }
      : i;
  });
  const lessons = expandLessons(w.items, [], "IB H", "hl").map((l) => l.id);
  w.pins = c.pins.map(
    (p, n): Pin => ({
      id: `p${n}`,
      groupId: "IB H",
      lessonId: lessons[p.lesson % lessons.length] ?? "h1#1",
      kind: "slot",
      slotKey: p.slot,
    }),
  );
  return w;
}

/** What one plan says about IB H, read the way the properties need it. */
function read(w: PlanInputs, s: PlanSnapshot) {
  const slotOf = new Map(w.slots.map((x) => [x.key, x]));
  const itemOf = new Map(w.items.map((i) => [i.id, i]));
  const order = new Map(
    w.slots
      .filter((x) => x.groupId === "IB H")
      .sort(bySlotOrder)
      .map((x, i) => [x.key, i]),
  );
  const at = (key: string | null) =>
    key === null ? -1 : (order.get(key) ?? -1);
  const mine = s.placements.filter((p) => p.groupId === "IB H");
  /** The fill's own lessons: planned on a slot, not pinned, not a spare lesson. */
  const filled = mine
    .filter(
      (p) =>
        p.slotKey !== null &&
        p.state === "planned" &&
        !p.pinned &&
        parseLessonId(p.lessonId).kind === "lesson",
    )
    .sort((a, b) => at(a.slotKey) - at(b.slotKey));
  const itemIdOf = (lessonId: string) => {
    const x = parseLessonId(lessonId);
    return x.kind === "lesson" || x.kind === "extra" ? x.itemId : "";
  };
  const has = new Set(mine.map((p) => p.lessonId));
  const neverPlaced = s.overflow
    .filter((o) => o.groupId === "IB H")
    .flatMap((o) => o.lessonIds)
    .filter((id) => !has.has(id));
  return { slotOf, itemOf, at, mine, filled, itemIdOf, neverPlaced };
}

const run = { numRuns: 35 };

describe("HL fill properties", () => {
  test("within an HL item, lessons are in order (pins excepted)", () =>
    fc.assert(
      fc.property(cases, (c) => {
        const w = worldOf(c);
        const { filled } = read(w, sequence(w));
        for (const itemId of HL) {
          const ns = filled
            .map((p) => parseLessonId(p.lessonId))
            .flatMap((x) =>
              x.kind === "lesson" && x.itemId === itemId ? [x.n] : [],
            );
          expect(ns).toEqual([...ns].sort((a, b) => a - b));
        }
      }),
      run,
    ));

  test("an unpinned, unfrozen HL lesson is only on a slot where its item is eligible", () =>
    fc.assert(
      fc.property(cases, (c) => {
        const w = worldOf(c);
        const s = sequence(w);
        const { slotOf, itemOf, filled, itemIdOf } = read(w, s);
        const finish = coreFinish(s, w.slots, "IB S", w.items);
        for (const p of filled) {
          const item = itemOf.get(itemIdOf(p.lessonId));
          const slot = slotOf.get(p.slotKey ?? "");
          expect(item && slot && eligibleAt(item, slot, finish)).toBe(true);
        }
      }),
      run,
    ));

  test("a later item or a spare lesson only where no earlier item with lessons left was eligible, unless it continues the item in progress", () =>
    fc.assert(
      fc.property(cases, (c) => {
        const w = worldOf(c);
        const s = sequence(w);
        const { slotOf, itemOf, at, mine, filled, itemIdOf, neverPlaced } =
          read(w, s);
        const finish = coreFinish(s, w.slots, "IB S", w.items);
        const final = s.checkpoints[finalContentIndex(s.checkpoints)]?.id;
        const cpIndex = new Map(s.checkpoints.map((cp, i) => [cp.id, i]));
        const finalIndex =
          final === undefined ? -1 : (cpIndex.get(final) ?? -1);
        const prefix = "flex:IB H:";
        // the slots the fill chose for: its lessons, and the spare lessons up to the final content checkpoint
        const fillSpare = (lessonId: string, purpose: string | undefined) => {
          if (!lessonId.startsWith(prefix) || purpose === "revision")
            return false;
          const cp = lessonId.slice(prefix.length, lessonId.lastIndexOf("#"));
          return (cpIndex.get(cp) ?? Number.POSITIVE_INFINITY) <= finalIndex;
        };
        const chosen = mine
          .filter(
            (p) =>
              p.slotKey !== null &&
              p.state === "planned" &&
              (filled.includes(p) || fillSpare(p.lessonId, p.purpose)),
          )
          .sort((a, b) => at(a.slotKey) - at(b.slotKey));
        const hlOrder = HL.map((id) => itemOf.get(id)).filter(
          (i): i is SowItem => i !== undefined,
        );
        const leftAfter = (itemId: string, slotIndex: number) =>
          filled.some(
            (p) => itemIdOf(p.lessonId) === itemId && at(p.slotKey) > slotIndex,
          ) || neverPlaced.some((id) => itemIdOf(id) === itemId);
        let inProgress: string | null = null;
        for (const p of chosen) {
          const slot = slotOf.get(p.slotKey ?? "");
          if (!slot) continue;
          const here = at(p.slotKey);
          const spare = p.lessonId.startsWith(prefix);
          const itemId = spare ? null : itemIdOf(p.lessonId);
          const rank = spare
            ? hlOrder.length
            : hlOrder.findIndex((i) => i.id === itemId);
          if (spare || itemId !== inProgress)
            for (const earlier of hlOrder.slice(0, rank))
              expect(
                leftAfter(earlier.id, here) &&
                  eligibleAt(earlier, slot, finish),
              ).toBe(false);
          if (!spare) inProgress = itemId;
        }
      }),
      run,
    ));

  test("placed plus overflow equals the HL total", () =>
    fc.assert(
      fc.property(cases, (c) => {
        const w = worldOf(c);
        const s = sequence(w);
        const { mine } = read(w, s);
        const total = expandLessons(w.items, [], "IB H", "hl").length;
        const placed = mine.filter(
          (p) => !p.lessonId.startsWith("flex:") && p.state !== "declared",
        ).length;
        const declared = mine.filter((p) => p.state === "declared").length;
        const overflow = s.overflow
          .filter((o) => o.groupId === "IB H")
          .flatMap((o) => o.lessonIds);
        // an HL lesson is placed or overflow, never both, and listed once
        const has = new Set(mine.map((p) => p.lessonId));
        expect(overflow.filter((id) => has.has(id))).toEqual([]);
        expect(new Set(overflow).size).toBe(overflow.length);
        expect(placed + declared + overflow.length).toBe(total);
        expect(s.absorbed.filter((a) => a.groupId === "IB H")).toEqual([]);
      }),
      run,
    ));

  // Spec 10.14: "Delaying core content never makes an HL item eligible
  // earlier." Read on the fill: after IB S loses lessons, no HL lesson is on a
  // slot where its item was not yet eligible before. (A prerequisite-free item
  // can move earlier when a topic before it in her order waits longer, so
  // "never earlier" holds per item's eligibility, not per lesson.)
  test("cancelling a core slot never places an HL lesson before its item could be taught", () =>
    fc.assert(
      fc.property(cases, (c) => {
        const w = worldOf(c);
        const before = sequence(w);
        const finishBefore = coreFinish(before, w.slots, "IB S", w.items);
        const after = withDisruptions(w, c.cancelled.map(cancel));
        const { slotOf, itemOf, filled, itemIdOf } = read(
          after,
          sequence(after),
        );
        for (const p of filled) {
          const item = itemOf.get(itemIdOf(p.lessonId));
          const slot = slotOf.get(p.slotKey ?? "");
          expect(item && slot && eligibleAt(item, slot, finishBefore)).toBe(
            true,
          );
        }
      }),
      run,
    ));

  // Fix round 1 of Task 4.2: a topic in progress before the replan stays in
  // progress, so an accepted plan's HL lessons do not move just because days
  // pass. Spare lessons are compared as spare lessons: their numbers restart
  // once earlier spares are behind her. Since Task 4.2a `isUpToDate` compares
  // them by slot, window and purpose (its property covers ibWorld). It is not
  // asserted here: her pins in these cases may sit on a slot that is behind her
  // on the later day, and such a pin's conflict changes kind as days pass
  // (pin-slot-unavailable, then pin-frozen), reported in task 4.2a.
  test("replanning on a later day on top of the accepted head, with nothing else changed, keeps the future HL lessons", () =>
    fc.assert(
      fc.property(cases, fc.constantFrom(...LATER), (c, today) => {
        const w = worldOf(c);
        const head = sequence(w);
        const fresh = freshOnHead({ ...w, today }, head);
        const future = (x: PlanSnapshot) =>
          x.placements
            .filter(
              (p) =>
                p.groupId === "IB H" &&
                p.state === "planned" &&
                p.slotKey !== null &&
                p.slotKey.split("|")[1] !== undefined &&
                (p.slotKey.split("|")[1] ?? "") >= today,
            )
            .map((p) => [
              p.slotKey,
              p.lessonId.startsWith("flex:")
                ? `spare ${p.purpose ?? ""}`
                : p.lessonId,
              p.pinned,
              p.mergedInto,
            ])
            .sort((a, b) =>
              String(a[0]) < String(b[0])
                ? -1
                : String(a[0]) > String(b[0])
                  ? 1
                  : String(a[1]) < String(b[1])
                    ? -1
                    : 1,
            );
        expect(future(fresh)).toEqual(future(head));
        expect(fresh.overflow.filter((o) => o.groupId === "IB H")).toEqual(
          head.overflow.filter((o) => o.groupId === "IB H"),
        );
      }),
      run,
    ));
});
