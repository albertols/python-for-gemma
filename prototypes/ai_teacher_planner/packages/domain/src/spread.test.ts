import { SPREAD_ROWS, spreadWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import type { ExtraTimeRow } from "./extra-time.ts";
import { fitFor } from "./fit.ts";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import { parseLessonId, windowSpareCheckpoint } from "./lessons.ts";
import {
  draftsOf,
  editedSpareId,
  type FlexEdit,
  type Placement,
  type PlanInputs,
  type PlanSnapshot,
  spreadOf,
} from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import {
  extraTotals,
  fillOrder,
  keptExtras,
  spareCounts,
  spreadBudget,
  startedItems,
} from "./spread.ts";

const w = spreadWorld();
const base = sequence({ ...w, spread: null });
const today = w.today;
const end = freezeHorizonEnd(today, w.slots);
const items = w.items;
const LISTED = SPREAD_ROWS.map((r) => r.itemId);

const bySlot = (a: string, b: string) =>
  slotDate(a).localeCompare(slotDate(b)) ||
  Number(a.split("|")[2]) - Number(b.split("|")[2]);

/** The group's window spares after the horizon, in slot order. */
function windowSpares(s: PlanSnapshot, groupId: string): string[] {
  return s.placements
    .filter(
      (p) =>
        p.groupId === groupId &&
        p.state === "planned" &&
        p.slotKey !== null &&
        windowSpareCheckpoint(p.lessonId, groupId) !== null &&
        p.purpose !== "revision" &&
        slotDate(p.slotKey) > (end ?? ""),
    )
    .map((p) => p.slotKey as string)
    .sort(bySlot);
}

const extra = (
  groupId: string,
  lessonId: string,
  slotKey: string | null,
  state: Placement["state"] = "planned",
): Placement => ({
  groupId,
  lessonId,
  slotKey,
  state,
  pinned: false,
  mergedInto: null,
  viaCover: false,
});

test("the horizon on 30 November ends on 1 December", () =>
  expect(end).toBe("2026-12-01"));

describe("spareCounts", () => {
  test("spreadWorld's plan without extras leaves 14, 10 and 12 spare lessons before revision", () =>
    expect(spareCounts(base, end)).toEqual({
      "13 1": 14,
      "13 3": 10,
      "13 5": 12,
    }));

  test("spreadWorld drafts nothing and nothing is short", () => {
    expect(draftsOf(base)).toEqual([]);
    expect(base.overflow).toEqual([]);
  });

  test("revision-block spares, spares after the final content checkpoint, and frozen spares are not counted", () => {
    const all = base.placements.filter(
      (p) => p.groupId === "13 3" && p.lessonId.startsWith("flex:"),
    );
    // the plan has more spares than it counts: the block, after the exam
    expect(all.length).toBeGreaterThan(10);
    expect(all.some((p) => p.purpose === "revision")).toBe(true);
    // with a horizon that reaches past every lesson, nothing is counted
    expect(spareCounts(base, "2099-12-31")).toEqual({
      "13 1": 0,
      "13 3": 0,
      "13 5": 0,
    });
    // a null horizon freezes everything from today on (as carryHistory reads it)
    expect(spareCounts(base, null)).toEqual({
      "13 1": 0,
      "13 3": 0,
      "13 5": 0,
    });
  });

  test("a window spare's checkpoint, and none for an edited spare or a lesson", () => {
    expect(windowSpareCheckpoint("flex:13 3:cp:revision#2", "13 3")).toBe(
      "cp:revision",
    );
    expect(windowSpareCheckpoint("flex:13 3:a30#1", "13 3")).toBe("a30");
    expect(
      windowSpareCheckpoint(editedSpareId("13 3|2026-12-14|4"), "13 3"),
    ).toBeNull();
    expect(windowSpareCheckpoint("flex:13 3:a30#1", "13 1")).toBeNull();
    expect(windowSpareCheckpoint("flex:13 3:a30#0", "13 3")).toBeNull();
    expect(windowSpareCheckpoint("c28#1", "13 3")).toBeNull();
    expect(windowSpareCheckpoint("x:c28#1", "13 3")).toBeNull();
  });
});

describe("an edited spare is not counted", () => {
  const slot = windowSpares(base, "13 3")[0] as string;
  const edit: FlexEdit = {
    slotKey: slot,
    title: "Past paper",
    purpose: "exam-practice",
  };
  const inputs: PlanInputs = { ...w, spread: null, flexEdits: [edit] };
  const edited = sequence(inputs);

  test("by spareCounts: 13 3 counts 9, and keeps her spare on its slot", () => {
    expect(
      edited.placements
        .filter((p) => p.slotKey === slot)
        .map((p) => p.lessonId),
    ).toEqual([editedSpareId(slot)]);
    expect(spareCounts(edited, end)).toEqual({
      "13 1": 14,
      "13 3": 9,
      "13 5": 12,
    });
  });

  test("by the budget: 13 3 has 7, and the budget is 7", () =>
    expect(
      spreadBudget({
        base: edited,
        inputs: { ...spreadWorld(), flexEdits: [edit] },
        horizonEnd: end,
        kept: new Map(),
      }),
    ).toEqual({ perGroup: { "13 1": 12, "13 3": 7, "13 5": 10 }, budget: 7 }));

  test("by fitFor: her edited spare is not room for content", () => {
    const before = fitFor({ ...w, spread: null });
    const after = fitFor(inputs);
    const of = (f: typeof before, g: string) => f.find((x) => x.groupId === g);
    expect(of(after, "13 3")?.slotsLeft).toBe(
      (of(before, "13 3")?.slotsLeft ?? 0) - 1,
    );
    expect(of(after, "13 3")?.lessonsLeft).toBe(
      of(before, "13 3")?.lessonsLeft,
    );
    for (const g of ["13 1", "13 5"])
      expect(of(after, g)).toEqual(of(before, g));
  });
});

describe("spreadBudget", () => {
  test("the budget is the smallest group's spares minus the buffer: 8", () =>
    expect(
      spreadBudget({
        base,
        inputs: spreadWorld(),
        horizonEnd: end,
        kept: new Map(),
      }),
    ).toEqual({ perGroup: { "13 1": 12, "13 3": 8, "13 5": 10 }, budget: 8 }));

  test("a buffer of 12 floors the budget at 0", () =>
    expect(
      spreadBudget({
        base,
        inputs: spreadWorld({ buffer: 12 }),
        horizonEnd: end,
        kept: new Map(),
      }),
    ).toEqual({ perGroup: { "13 1": 2, "13 3": -2, "13 5": 0 }, budget: 0 }));

  test("a group that teaches none of the listed items is not counted", () => {
    const none: PlanInputs = {
      ...spreadWorld(),
      overrides: LISTED.map((itemId) => ({
        groupId: "13 3",
        itemId,
        lessons: 0,
      })),
    };
    const b = spreadBudget({
      base,
      inputs: none,
      horizonEnd: end,
      kept: new Map(),
    });
    // 13 3 still has its count, but the minimum is over 13 1 and 13 5: min(14, 12) - 2
    expect(b).toEqual({
      perGroup: { "13 1": 12, "13 3": 8, "13 5": 10 },
      budget: 10,
    });
  });

  test("no list, or no group that teaches a listed item, gives 0", () => {
    expect(
      spreadBudget({
        base,
        inputs: spreadWorld({ rows: [] }),
        horizonEnd: end,
        kept: new Map(),
      }).budget,
    ).toBe(0);
    const gone: PlanInputs = {
      ...spreadWorld(),
      overrides: ["13 1", "13 3", "13 5"].flatMap((groupId) =>
        LISTED.map((itemId) => ({ groupId, itemId, lessons: 0 })),
      ),
    };
    expect(
      spreadBudget({ base, inputs: gone, horizonEnd: end, kept: new Map() })
        .budget,
    ).toBe(0);
  });

  test("kept extras still to teach come out of each group's spares", () => {
    const kept = new Map([["c28", 2]]);
    expect(
      spreadBudget({ base, inputs: spreadWorld(), horizonEnd: end, kept }),
    ).toEqual({ perGroup: { "13 1": 10, "13 3": 6, "13 5": 8 }, budget: 6 });
  });

  test("a kept extra already taught, declared or frozen is not taken again", () => {
    const later: PlanSnapshot = {
      ...base,
      placements: [
        ...base.placements,
        extra("13 3", "x:c28#1", "13 3|2026-11-26|4", "taught"),
        extra("13 5", "x:c28#1", null, "declared"),
        extra("13 5", "x:c28#2", "13 5|2026-12-01|2"),
        // a planned extra after the horizon is not frozen: it is still to teach
        extra("13 1", "x:c28#1", "13 1|2027-02-01|2"),
      ],
    };
    const kept = new Map([["c28", 2]]);
    expect(
      spreadBudget({
        base: later,
        inputs: spreadWorld(),
        horizonEnd: end,
        kept,
      }),
    ).toEqual({ perGroup: { "13 1": 10, "13 3": 7, "13 5": 10 }, budget: 7 });
  });

  test("a kept extra of an item the group does not teach takes nothing from it", () => {
    const inputs: PlanInputs = {
      ...spreadWorld(),
      overrides: [{ groupId: "13 3", itemId: "c28", lessons: 0 }],
    };
    expect(
      spreadBudget({
        base,
        inputs,
        horizonEnd: end,
        kept: new Map([["c28", 2]]),
      }).perGroup,
    ).toEqual({ "13 1": 10, "13 3": 8, "13 5": 8 });
  });
});

describe("fillOrder", () => {
  test("priority 1 to its caps in scheme order, then 2, then 3", () =>
    expect(fillOrder(SPREAD_ROWS, items, new Set())).toEqual([
      "c28",
      "c28",
      "c29",
      "c29",
      "c30",
      "c32",
      "c33",
      "c34",
      "c27",
      "c31",
    ]));

  test("a started item is not in the order", () =>
    expect(fillOrder(SPREAD_ROWS, items, new Set(["c28"]))[0]).toBe("c29"));

  test("the order does not depend on the order of the rows or the items", () =>
    expect(
      fillOrder([...SPREAD_ROWS].reverse(), [...items].reverse(), new Set()),
    ).toEqual(fillOrder(SPREAD_ROWS, items, new Set())));

  test("a row that is not a core teaching item of the scheme is never given an extra", () => {
    const hl: SowItem = {
      ...(items.find((i) => i.id === "c31") as SowItem),
      id: "h1",
      track: "hl",
      provenance: TEACHER,
    };
    const buffer: SowItem = {
      ...(items.find((i) => i.id === "c31") as SowItem),
      id: "b1",
      kind: "buffer",
    };
    const row = (itemId: string): ExtraTimeRow => ({
      ...(SPREAD_ROWS[0] as ExtraTimeRow),
      itemId,
    });
    expect(
      fillOrder(
        [row("c99"), row("a30"), row("h1"), row("b1"), row("c28")],
        [...items, hl, buffer],
        new Set(),
      ),
    ).toEqual(["c28", "c28"]);
  });
});

describe("startedItems", () => {
  test("on 30 November only c1 and c2 have started", () =>
    expect([...startedItems(base, null, end)].sort()).toEqual(["c1", "c2"]));

  test("a lesson only planned inside the horizon has not started: Topic 27 is on 30 Nov or 1 Dec, with no accepted plan", () => {
    const soon = base.placements.filter(
      (p) =>
        p.lessonId === "c27#1" &&
        p.slotKey !== null &&
        slotDate(p.slotKey) <= (end ?? ""),
    );
    expect(soon.map((p) => p.groupId)).toEqual(["13 1", "13 3", "13 5"]);
    expect(startedItems(base, null, end).has("c27")).toBe(false);
  });

  test("a lesson frozen from the accepted plan has started", () => {
    const again = sequence({ ...w, spread: null, previous: base });
    expect([...startedItems(again, base, end)].sort()).toEqual([
      "c1",
      "c2",
      "c27",
    ]);
  });

  test("on 14 December Topic 27 and Topic 28 have started", () => {
    const later = { ...w, spread: null, today: "2026-12-14", previous: base };
    const s = sequence(later);
    const e = freezeHorizonEnd(later.today, later.slots);
    expect([...startedItems(s, base, e)].sort()).toEqual([
      "c1",
      "c2",
      "c27",
      "c28",
    ]);
  });

  test("an extra in history starts its item; spares and exam ids start nothing", () => {
    const s: PlanSnapshot = {
      ...base,
      placements: [
        ...base.placements,
        extra("13 3", "x:c30#1", "13 3|2026-11-26|4", "taught"),
        extra("13 3", "x:wbs14", "13 3|2026-11-25|4", "taught"),
        extra("13 3", "flex:13 3:a1#1", "13 3|2026-11-24|4", "assumed"),
      ],
    };
    expect([...startedItems(s, null, end)].sort()).toEqual(["c1", "c2", "c30"]);
  });
});

describe("keptExtras", () => {
  const groups = ["13 1", "13 3", "13 5"];
  const previous: PlanSnapshot = {
    ...base,
    placements: [
      ...base.placements,
      ...groups.flatMap((g, i) => [
        extra(g, "x:c28#1", `${g}|2027-01-0${4 + i}|1`),
        extra(g, "x:c28#2", `${g}|2027-01-0${4 + i}|2`),
      ]),
      extra("13 1", "x:c29#1", "13 1|2027-02-01|1"),
      extra("13 1", "x:wbs14", "13 1|2027-02-02|1"),
    ],
  };

  test("a started item keeps the extras the accepted plan gave it", () => {
    expect(keptExtras(previous, new Set(["c28"]))).toEqual(
      new Map([["c28", 2]]),
    );
    expect(keptExtras(previous, new Set())).toEqual(new Map());
  });

  test("a started item with no extras is left out, never 0", () =>
    expect(keptExtras(previous, new Set(["c1", "c2", "c28", "c29"]))).toEqual(
      new Map([
        ["c28", 2],
        ["c29", 1],
      ]),
    ));

  test("no accepted plan keeps nothing", () =>
    expect(keptExtras(null, new Set(["c28"]))).toEqual(new Map()));

  test("extras are counted by distinct id, not by group", () => {
    const one: PlanSnapshot = {
      ...base,
      placements: [
        ...base.placements,
        extra("13 1", "x:c28#1", "13 1|2027-01-04|1"),
        extra("13 3", "x:c28#2", "13 3|2027-01-05|1"),
      ],
    };
    expect(keptExtras(one, new Set(["c28"]))).toEqual(new Map([["c28", 2]]));
  });

  test("parseLessonId tells an extra from an exam id", () => {
    expect(parseLessonId("x:c28#2")).toEqual({
      kind: "extra",
      itemId: "c28",
      n: 2,
    });
    expect(parseLessonId("x:wbs14").kind).toBe("other");
  });
});

describe("extraTotals", () => {
  test("a plan's summary names how many extras each item has and why", () => {
    const withExtras = sequence(w);
    const totals = extraTotals(withExtras);
    const given = spreadOf(withExtras)?.given ?? [];
    expect(given.length).toBeGreaterThan(0);
    for (const g of given)
      expect(totals.get(g.itemId)).toEqual({
        count: g.extras,
        reason: g.reason,
      });
    expect([...totals.keys()].sort()).toEqual(
      given.map((g) => g.itemId).sort(),
    );
  });

  test("a plan with extras but no summary counts the highest number placed, and says 'extra time'", () => {
    const plan = {
      spread: null,
      placements: [
        extra("13 1", "x:c28#1", "13 1|2027-02-01|5"),
        extra("13 1", "x:c28#2", "13 1|2027-02-03|2"),
        extra("13 1", "c28#1", "13 1|2027-01-25|2"),
        // an official exam id starts with "x:" too, and is not an extra
        extra("13 1", "x:WBS14", "13 1|2027-06-01|1"),
      ],
    };
    expect(extraTotals(plan)).toEqual(
      new Map([["c28", { count: 2, reason: "extra time" }]]),
    );
  });

  test("a plan with no extras has none", () => {
    expect(extraTotals(sequence({ ...w, spread: null })).size).toBe(0);
  });
});
