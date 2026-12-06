import { paceWorld, SYNTHETIC_TERMS, syntheticRows } from "@planner/fixtures";
import { beforeEach, describe, expect, test } from "vitest";
import { toCalendarDays } from "./calendar.ts";
import type { LessonLogEntry, Placement, PlanSnapshot } from "./plan.ts";
import { sequence } from "./sequence.ts";
import { itemSpans, monthCells } from "./views.ts";

const world = paceWorld();
const snapshot = sequence(world);
let log: LessonLogEntry[] = [];
// the world's own today, 9 November: nothing is behind her yet
const TODAY = world.today;
const spans = (s: PlanSnapshot = snapshot) =>
  itemSpans(s, world.items, world.groups, TODAY, log);
const span = (itemId: string, groupId: string, s?: PlanSnapshot) =>
  spans(s).find((x) => x.itemId === itemId && x.groupId === groupId);

const placement = (over: Partial<Placement>): Placement => ({
  groupId: "13 1",
  lessonId: "c1#1",
  slotKey: null,
  state: "planned",
  pinned: false,
  mergedInto: null,
  viaCover: false,
  ...over,
});
const withPlacements = (placements: Placement[]): PlanSnapshot => ({
  ...snapshot,
  placements,
});

describe("itemSpans", () => {
  beforeEach(() => {
    log = [];
  });

  test("an item's span runs from its first to its last lesson for each group", () =>
    expect(span("c2", "13 3")).toMatchObject({
      from: "2026-11-17",
      to: "2026-11-19",
      lessons: 3,
      delivered: 0,
      declared: false,
    }));

  test("a row for each group of the item's track, none for an assessment", () => {
    const all = spans();
    expect(all.filter((s) => s.itemId === "c1").map((s) => s.groupId)).toEqual([
      "13 1",
      "13 3",
      "13 5",
    ]);
    expect(all.some((s) => s.itemId === "a1")).toBe(false);
  });

  test("a declared item has no dates and is marked declared", () => {
    const s = withPlacements([
      placement({ lessonId: "c1#1", state: "declared" }),
      placement({ lessonId: "c1#2", state: "declared" }),
      placement({ lessonId: "c1#3", state: "declared" }),
    ]);
    expect(span("c1", "13 1", s)).toEqual({
      itemId: "c1",
      groupId: "13 1",
      from: null,
      to: null,
      lessons: 3,
      delivered: 3,
      declared: true,
      basis: ["declared"],
    });
  });

  test("an item split across a break still has one span", () => {
    const s = withPlacements([
      placement({ lessonId: "c1#1", slotKey: "13 1|2026-12-21|5" }),
      placement({ lessonId: "c1#2", slotKey: "13 1|2027-01-11|5" }),
      placement({ lessonId: "c1#3", slotKey: "13 1|2027-01-13|2" }),
    ]);
    const rows = spans(s).filter(
      (x) => x.itemId === "c1" && x.groupId === "13 1",
    );
    expect(rows).toEqual([
      expect.objectContaining({
        from: "2026-12-21",
        to: "2027-01-13",
        lessons: 3,
      }),
    ]);
  });

  test("delivered counts taught, cover and homework lessons, not skipped ones", () => {
    const s = withPlacements([
      placement({
        lessonId: "c1#1",
        slotKey: "13 1|2026-11-09|5",
        state: "taught",
      }),
      placement({ lessonId: "c1#2", state: "homework" }),
      placement({
        lessonId: "c1#3",
        slotKey: "13 1|2026-11-13|2",
        state: "skipped",
      }),
    ]);
    expect(span("c1", "13 1", s)).toMatchObject({
      from: "2026-11-09",
      to: "2026-11-13",
      lessons: 3,
      delivered: 2,
      declared: false,
    });
  });

  test("a half-done lesson taught again is one lesson, done only when the second one is", () => {
    const half = placement({
      lessonId: "c1#1",
      slotKey: "13 1|2026-11-09|5",
      state: "half",
    });
    const again = placement({
      lessonId: "c1#1",
      slotKey: "13 1|2026-11-18|2",
    });
    expect(span("c1", "13 1", withPlacements([half, again]))).toMatchObject({
      lessons: 1,
      delivered: 0,
    });
    expect(
      span("c1", "13 1", withPlacements([half, { ...again, state: "taught" }])),
    ).toMatchObject({ lessons: 1, delivered: 1 });
  });

  test("delivered follows the board: a past planned lesson is assumed, her log comes first, a future lesson is not done", () => {
    const s = withPlacements([
      placement({ lessonId: "c1#1", slotKey: "13 1|2026-11-09|5" }),
      placement({ lessonId: "c1#2", slotKey: "13 1|2026-11-11|2" }),
      placement({ lessonId: "c1#3", slotKey: "13 1|2026-11-25|2" }),
    ]);
    log = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "c1#2",
        slotKey: "13 1|2026-11-11|2",
        outcome: "skipped",
        recordedOn: "2026-11-11",
        note: null,
      },
    ];
    expect(
      itemSpans(s, world.items, world.groups, "2026-11-20", log).find(
        (x) => x.itemId === "c1" && x.groupId === "13 1",
      ),
    ).toMatchObject({ lessons: 3, delivered: 1 });
  });

  test("the basis says how the delivered lessons were delivered, sorted, each once", () => {
    const s = withPlacements([
      placement({ lessonId: "c1#1", state: "declared" }),
      placement({ lessonId: "c1#2", slotKey: "13 1|2026-11-11|2" }),
      placement({ lessonId: "c1#3", slotKey: "13 1|2026-11-13|2" }),
      placement({ lessonId: "c2#1", slotKey: "13 1|2026-11-16|5" }),
      placement({
        lessonId: "c2#2",
        slotKey: "13 1|2026-11-18|2",
        viaCover: true,
      }),
      placement({ lessonId: "c2#3", state: "homework" }),
      placement({ lessonId: "c3#1", slotKey: "13 1|2026-11-25|2" }),
    ]);
    log = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "c1#3",
        slotKey: "13 1|2026-11-13|2",
        outcome: "taught",
        recordedOn: "2026-11-13",
        note: null,
      },
      {
        seq: 2,
        groupId: "13 1",
        lessonId: "c2#1",
        slotKey: "13 1|2026-11-16|5",
        outcome: "cover",
        recordedOn: "2026-11-16",
        note: null,
      },
    ];
    const at = (itemId: string) =>
      itemSpans(s, world.items, world.groups, "2026-11-20", log).find(
        (x) => x.itemId === itemId && x.groupId === "13 1",
      )?.basis;
    // c1: declared, assumed (a past planned lesson), logged (her log says taught)
    expect(at("c1")).toEqual(["assumed", "declared", "logged"]);
    // c2: cover (logged as cover), cover (on a cover slot), homework
    expect(at("c2")).toEqual(["cover", "homework"]);
    // c3: nothing delivered yet
    expect(at("c3")).toEqual([]);
  });

  test("extra lessons count in the item and spare lessons do not", () => {
    const s = withPlacements([
      placement({ lessonId: "c1#1", slotKey: "13 1|2026-11-09|5" }),
      placement({ lessonId: "x:c1#1", slotKey: "13 1|2026-11-11|2" }),
      placement({
        lessonId: "flex:13 1:cp:a1#1",
        slotKey: "13 1|2026-11-13|2",
      }),
    ]);
    expect(span("c1", "13 1", s)).toMatchObject({
      to: "2026-11-11",
      lessons: 2,
    });
  });
});

describe("monthCells", () => {
  const days = toCalendarDays(syntheticRows(), SYNTHETIC_TERMS);
  const slots = world.slots;

  test("a month holds every day of the month, with the label and lesson counts", () => {
    const dec = monthCells("2026-12", days, slots);
    expect(dec).toHaveLength(31);
    expect(dec[0]?.date).toBe("2026-12-01");
    expect(dec.find((c) => c.date === "2026-12-22")).toMatchObject({
      weekLabel: "W2",
      dayKind: "pupil",
    });
    expect(dec.find((c) => c.date === "2026-12-23")).toMatchObject({
      weekLabel: null,
      lessons: [],
    });
  });

  test("a lesson count is per group, from open slots, in group order", () => {
    const nov = monthCells("2026-11", days, slots);
    const day = nov.find((c) => c.date === "2026-11-17");
    const here = slots.filter(
      (s) =>
        s.date === "2026-11-17" &&
        (s.status === "open" || s.status === "cover"),
    );
    expect(day?.lessons.length).toBeGreaterThan(0);
    expect(day?.lessons.reduce((n, l) => n + l.count, 0)).toBe(here.length);
    const ids = day?.lessons.map((l) => l.groupId) ?? [];
    expect(ids).toEqual([...ids].sort());
  });

  test("cancelled slots are not counted", () => {
    const one = slots.find((s) => s.date === "2026-11-17");
    if (!one) throw new Error("no slot");
    const before = monthCells("2026-11", days, slots).find(
      (c) => c.date === one.date,
    );
    const after = monthCells(
      "2026-11",
      days,
      slots.map((s) =>
        s === one ? { ...s, status: "cancelled" as const } : s,
      ),
    ).find((c) => c.date === one.date);
    const total = (c: typeof before) =>
      c?.lessons.reduce((n, l) => n + l.count, 0) ?? 0;
    expect(total(after)).toBe(total(before) - 1);
  });

  test("a day off carries its reason and no lessons", () => {
    const dec = monthCells("2026-12", days, slots);
    const off = dec.filter((c) => c.dayKind !== "pupil" && c.reason !== null);
    expect(off.length).toBeGreaterThan(0);
    for (const c of off) expect(c.lessons).toEqual([]);
    expect(dec.find((c) => c.date === "2026-12-22")?.reason).toBeNull();
  });
});
