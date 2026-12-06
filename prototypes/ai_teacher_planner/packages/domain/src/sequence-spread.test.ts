import { SPREAD_ROWS, spreadWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { reportKey } from "./assessment-rule.ts";
import type { ExtraHeldBack, ExtraTimeRow } from "./extra-time.ts";
import { freezeHorizonEnd, isHistory, slotDate } from "./history.ts";
import { parseLessonId, windowSpareCheckpoint } from "./lessons.ts";
import {
  editedSpareId,
  type FlexEdit,
  type Placement,
  type PlanInputs,
  type PlanSnapshot,
  spreadOf,
} from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import {
  belowBufferSentence,
  guardStands,
  heldBackSentence,
  newlyLate,
  spareCounts,
} from "./spread.ts";

// Task 2c.3: the sequencer spreads the extras (Contract corrections 3 to 5 and 10).

const GROUPS = ["13 1", "13 3", "13 5"];
const w = spreadWorld();
const s = sequence(w);
const end = freezeHorizonEnd(w.today, w.slots);

const bySlot = (a: string, b: string) =>
  slotDate(a).localeCompare(slotDate(b)) ||
  Number(a.split("|")[2]) - Number(b.split("|")[2]);

/** Each item's extras in the plan's summary. */
const given = (x: PlanSnapshot): Record<string, number> =>
  Object.fromEntries(
    (spreadOf(x)?.given ?? []).map((g) => [g.itemId, g.extras]),
  );

const isExtra = (p: Placement) => parseLessonId(p.lessonId).kind === "extra";
const isContent = (p: Placement) => {
  const kind = parseLessonId(p.lessonId).kind;
  return kind === "lesson" || kind === "extra";
};

/** The group's content lessons (her own and extras) on a slot, in slot order. */
function contentInOrder(x: PlanSnapshot, groupId: string): Placement[] {
  return x.placements
    .filter((p) => p.groupId === groupId && p.slotKey !== null && isContent(p))
    .sort((a, b) => bySlot(a.slotKey as string, b.slotKey as string));
}

/** Each group's last content lesson, by slot. */
const lastContent = (x: PlanSnapshot) =>
  Object.fromEntries(
    GROUPS.map((g) => [g, contentInOrder(x, g).at(-1)?.slotKey]),
  );

/** Each group's slot for one assessment. */
const slotsOf = (x: PlanSnapshot, itemId: string) =>
  Object.fromEntries(
    x.assessments
      .filter((a) => a.itemId === itemId)
      .map((a) => [a.groupId, a.slotKey]),
  );

/** Lessons each group could not place at all (overflow with no placement). */
function neverPlaced(x: PlanSnapshot): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const g of GROUPS) {
    const has = new Set(
      x.placements.filter((p) => p.groupId === g).map((p) => p.lessonId),
    );
    const never = [
      ...new Set(
        x.overflow
          .filter((o) => o.groupId === g)
          .flatMap((o) => o.lessonIds)
          .filter((id) => !has.has(id)),
      ),
    ];
    if (never.length > 0) out[g] = never;
  }
  return out;
}

/** The group's window spares after the horizon, in slot order. */
function windowSpares(x: PlanSnapshot, groupId: string): string[] {
  return x.placements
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

describe("her case", () => {
  test("her case: 8 extras by priority, scheme order within a priority", () => {
    expect(given(s)).toEqual({
      c28: 2,
      c29: 2,
      c30: 1,
      c32: 1,
      c33: 1,
      c34: 1,
    });
    expect(spreadOf(s)).toMatchObject({
      buffer: 2,
      budget: 8,
      heldBack: [],
      belowBuffer: [],
    });
    expect(spreadOf(s)?.given[0]).toEqual({
      itemId: "c28",
      extras: 2,
      kept: false,
      reason: "applies two invented models",
    });
    expect(spreadOf(s)?.given.map((g) => g.itemId)).toEqual([
      "c28",
      "c29",
      "c30",
      "c32",
      "c33",
      "c34",
    ]);
    expect(spreadOf(s)?.given[1]?.reason).toBe(
      "applies an invented matrix; set in most invented past papers",
    );
  });

  test("each group teaches the extras after the item's own lessons, and keeps its buffer", () => {
    for (const g of GROUPS) {
      const ids = contentInOrder(s, g).map((p) => p.lessonId);
      const at = ids.indexOf("c28#5");
      expect(at).toBeGreaterThanOrEqual(0);
      expect(ids.slice(at + 1, at + 3)).toEqual(["x:c28#1", "x:c28#2"]);
      expect(ids.filter((id) => id.startsWith("x:"))).toHaveLength(8);
    }
    expect(spareCounts(s, end)).toEqual({ "13 1": 6, "13 3": 2, "13 5": 4 });
    expect(lastContent(s)).toEqual({
      "13 1": "13 1|2027-05-10|5",
      "13 3": "13 3|2027-05-11|5",
      "13 5": "13 5|2027-05-11|2",
    });
    expect(slotsOf(s, "a30")).toEqual({
      "13 1": "13 1|2027-03-08|5",
      "13 3": "13 3|2027-03-09|5",
      "13 5": "13 5|2027-03-08|6",
    });
    expect(neverPlaced(s)).toEqual({});
    expect(s.overflow).toEqual([]);
  });

  test("a buffer of 4 gives 6: Topic 33 and Topic 34 go first", () => {
    const b = sequence(spreadWorld({ buffer: 4 }));
    expect(given(b)).toEqual({ c28: 2, c29: 2, c30: 1, c32: 1 });
    expect(spareCounts(b, end)).toEqual({ "13 1": 8, "13 3": 4, "13 5": 6 });
    expect(spreadOf(b)?.budget).toBe(6);
  });
});

describe("held back before an earlier deadline", () => {
  test("Assessment 30 on 1 March holds back Topic 27, Topic 29 and Topic 30's extras, and Topic 31 gets one", () => {
    const h = sequence(spreadWorld({ a30: "2027-03-01" }));
    expect(given(h)).toEqual({ c28: 2, c31: 1, c32: 1, c33: 1, c34: 1 });
    // Pre-flight finding 12: a guard carries its date, for the block-end sentence.
    const all = ["13 1", "13 3", "13 5"];
    const guard = {
      kind: "assessment",
      label: "Assessment 30",
      date: "2027-03-01",
      itemId: "a30",
    };
    expect(spreadOf(h)?.heldBack).toEqual([
      { itemId: "c27", count: 1, guard, groupIds: all },
      { itemId: "c29", count: 2, guard, groupIds: all },
      { itemId: "c30", count: 1, guard, groupIds: all },
    ]);
    expect(
      heldBackSentence(spreadOf(h)?.heldBack[1] as ExtraHeldBack, "Topic 29"),
    ).toBe(
      '2 extra lessons held back for Topic 29: they would make the assessment "Assessment 30" late for 13 1, 13 3 and 13 5.',
    );
    expect(h.overflow).toEqual([]);
  });

  test("an extra that would drop her buffer lesson is held back", () => {
    const base = spreadWorld({ a30: "2027-03-01" });
    const c30 = base.items.find((i) => i.id === "c30") as SowItem;
    const b1: SowItem = {
      ...c30,
      id: "b1",
      kind: "buffer",
      order: 30.4,
      lessons: 1,
      title: "Buffer",
    };
    const inputs: PlanInputs = { ...base, items: [...base.items, b1] };
    const without = sequence({ ...inputs, spread: null });
    expect(without.absorbed).toEqual([]);
    const x = sequence(inputs);
    expect(x.absorbed).toEqual([]);
    expect(x.overflow).toEqual([]);
    // c28's first extra fits; every other extra before Assessment 30 would drop "Buffer"
    expect(given(x)).toEqual({ c28: 1, c31: 1, c32: 1, c33: 1, c34: 1 });
    const guard = {
      kind: "buffer",
      label: "Buffer",
      date: "2027-03-01",
      itemId: "b1",
    };
    const all = ["13 1", "13 3", "13 5"];
    expect(spreadOf(x)?.heldBack).toEqual([
      { itemId: "c27", count: 1, guard, groupIds: all },
      { itemId: "c28", count: 1, guard, groupIds: all },
      { itemId: "c29", count: 2, guard, groupIds: all },
      { itemId: "c30", count: 1, guard, groupIds: all },
    ]);
    expect(
      heldBackSentence(spreadOf(x)?.heldBack[1] as ExtraHeldBack, "Topic 28"),
    ).toBe(
      '1 extra lesson held back for Topic 28: it would use your buffer lesson "Buffer" for 13 1, 13 3 and 13 5.',
    );
  });

  test("cancelling 13 3's last four spare lessons leaves Topic 28 and Topic 29 only", () => {
    const base = sequence({ ...w, spread: null });
    const lastFour = windowSpares(base, "13 3").slice(-4);
    expect(lastFour).toHaveLength(4);
    const cancelled: PlanInputs = {
      ...spreadWorld(),
      slots: w.slots.map((x) =>
        lastFour.includes(x.key) ? { ...x, status: "cancelled" } : x,
      ),
    };
    const c = sequence(cancelled);
    expect(spreadOf(c)?.budget).toBe(4);
    expect(given(c)).toEqual({ c28: 2, c29: 2 });
    expect(spareCounts(c, end)["13 3"]).toBe(2);
  });

  test("an edited spare of 13 3 is not counted, keeps its slot, and the budget is 7", () => {
    const base = sequence({ ...w, spread: null });
    const slot = windowSpares(base, "13 3")[0] as string;
    const edit: FlexEdit = {
      slotKey: slot,
      title: "Past paper",
      purpose: "exam-practice",
    };
    const e = sequence({ ...spreadWorld(), flexEdits: [edit] });
    expect(spreadOf(e)?.budget).toBe(7);
    expect(given(e)).toEqual({ c28: 2, c29: 2, c30: 1, c32: 1, c33: 1 });
    expect(
      e.placements.filter((p) => p.slotKey === slot).map((p) => p.lessonId),
    ).toEqual([editedSpareId(slot)]);
  });

  test("a group with 0 lessons of Topic 33 gets no extra of it", () => {
    const o = sequence({
      ...spreadWorld(),
      overrides: [{ groupId: "13 5", itemId: "c33", lessons: 0 }],
    });
    const has = (g: string) =>
      o.placements.some((p) => p.groupId === g && p.lessonId === "x:c33#1");
    expect(has("13 5")).toBe(false);
    expect(has("13 1")).toBe(true);
    expect(has("13 3")).toBe(true);
    expect(given(o)).toEqual(given(s));
  });
});

describe("started items keep their extras", () => {
  test("on 14 Dec Topic 28 has started: a buffer of 8 keeps its 2 extras and gives no new ones", () => {
    const later = sequence({
      ...spreadWorld({ buffer: 8 }),
      today: "2026-12-14",
      previous: s,
    });
    expect(spreadOf(later)?.given).toEqual([
      {
        itemId: "c28",
        extras: 2,
        kept: true,
        reason: "applies two invented models",
      },
    ]);
    expect(
      later.placements.filter((p) => {
        const x = parseLessonId(p.lessonId);
        return x.kind === "extra" && x.itemId === "c28";
      }).length,
    ).toBe(6);
    expect(later.placements.filter(isExtra)).toHaveLength(6);
  });

  test("kept extras below the buffer: no new extras, and the proposal says so", () => {
    const later = sequence({
      ...spreadWorld({ buffer: 9 }),
      today: "2026-12-14",
      previous: s,
    });
    const summary = spreadOf(later);
    expect(given(later)).toEqual({ c28: 2 });
    expect(summary?.budget).toBe(0);
    expect(summary?.belowBuffer).toEqual([{ groupId: "13 3", spares: 8 }]);
    expect(
      belowBufferSentence(
        summary?.belowBuffer[0] as { groupId: string; spares: number },
        9,
      ),
    ).toBe(
      "13 3 has 8 spare lessons left, below your buffer of 9: extra lessons already started are kept.",
    );
  });

  test("a started item keeps its extras when a newly locked list drops it, with the reason the head gave", () => {
    const later = sequence({
      ...spreadWorld({ rows: SPREAD_ROWS.filter((r) => r.itemId !== "c28") }),
      today: "2026-12-14",
      previous: s,
    });
    expect(spreadOf(later)?.given[0]).toEqual({
      itemId: "c28",
      extras: 2,
      kept: true,
      reason: "applies two invented models",
    });
  });

  test("a buffer too big for any extra, with nothing kept, says nothing about the buffer", () => {
    const big = sequence(spreadWorld({ buffer: 12 }));
    expect(spreadOf(big)).toMatchObject({
      budget: 0,
      given: [],
      heldBack: [],
      belowBuffer: [],
    });
  });
});

describe("off", () => {
  test("off is exactly M2b", () => {
    const off = sequence({ ...spreadWorld(), spread: null });
    expect(spreadOf(off)).toBeNull();
    expect(off.placements.some(isExtra)).toBe(false);
    const none = sequence(spreadWorld({ rows: [] }));
    expect(spreadOf(none)).toBeNull();
    // equal plans; their report matches key different inputs (Task 4.2b)
    const { reportMatch: _a, ...nonePlan } = none;
    const { reportMatch: _b, ...offPlan } = off;
    expect(nonePlan).toEqual(offPlan);
  });

  test("off removes future extras only: taught and frozen extras stay, with their count and reason", () => {
    // Pre-flight finding 5 and the amended contract correction 10.
    const firstExtra = Object.fromEntries(
      GROUPS.map((g) => [
        g,
        s.placements.find((p) => p.groupId === g && p.lessonId === "x:c28#1")
          ?.slotKey as string,
      ]),
    );
    // the day of 13 1's x:c28#1: it is frozen then, and nothing else of c28's extras is behind any group
    const today = slotDate(firstExtra["13 1"] as string);
    const off = sequence({
      ...spreadWorld(),
      spread: null,
      today,
      previous: s,
    });
    const extras = off.placements.filter(isExtra);
    expect(extras.length).toBeGreaterThan(0);
    for (const p of extras) {
      expect(
        isHistory(p) ||
          slotDate(p.slotKey ?? "") <=
            (freezeHorizonEnd(
              today,
              w.slots.filter((x) => GROUPS.includes(x.groupId)),
            ) ?? ""),
      ).toBe(true);
      expect(s.placements).toContainEqual(
        expect.objectContaining({ groupId: p.groupId, lessonId: p.lessonId }),
      );
    }
    // 13 1's two extras are frozen (8 and 11 Jan); 13 3's and 13 5's are still to come, so they go
    expect(extras.map((p) => [p.groupId, p.lessonId])).toEqual([
      ["13 1", "x:c28#1"],
      ["13 1", "x:c28#2"],
    ]);
    const ids = new Set(extras.map((p) => p.lessonId));
    expect(spreadOf(off)).toEqual({
      buffer: 0,
      budget: 0,
      given: [
        {
          itemId: "c28",
          extras: ids.size,
          kept: true,
          reason: "applies two invented models",
        },
      ],
      heldBack: [],
      belowBuffer: [],
    });
    // switched on with no locked rows is off too: no buffer warning, though every group has fewer than 20 spares
    const empty = sequence({
      ...spreadWorld({ rows: [], buffer: 20 }),
      today,
      previous: s,
    });
    expect(spreadOf(empty)).toMatchObject({
      buffer: 20,
      budget: 0,
      given: spreadOf(off)?.given,
      belowBuffer: [],
    });
    // the next run, with this plan behind it, says the same
    const again = sequence({
      ...spreadWorld(),
      spread: null,
      today,
      previous: off,
    });
    expect(spreadOf(again)).toEqual(spreadOf(off));
  });
});

describe("pure and order-free", () => {
  test("the spread does not depend on the order of the rows or the items", () => {
    const h = spreadWorld({ a30: "2027-03-01" });
    const shuffled: PlanInputs = {
      ...h,
      items: [...h.items].reverse(),
      groups: [...h.groups].reverse(),
      spread: {
        rows: [...(h.spread?.rows ?? [])].reverse() as ExtraTimeRow[],
        buffer: 2,
      },
    };
    expect(sequence(shuffled)).toEqual(sequence(h));
    expect(sequence({ ...w, items: [...w.items].reverse() })).toEqual(s);
  });
});

describe("fix round 1", () => {
  /** spreadWorld without Assessment 30, and her undated a4 (order 29.5) linked to Report 3. */
  function linkedWorld(): PlanInputs {
    const base = spreadWorld({ a30: null });
    const report = base.drafting?.reports[2];
    expect(report).toBeDefined();
    const a4: SowItem = {
      ...(base.items.find((i) => i.id === "c29") as SowItem),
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
        covers: ["c27", "c28", "c29"],
        forReport: reportKey(report as NonNullable<typeof report>),
      },
    };
    return { ...base, items: [...base.items, a4] };
  }

  test("a new extra that would pass her report-linked assessment is held back, and the sentence names it", () => {
    const x = sequence(linkedWorld());
    for (const g of GROUPS) {
      const at = x.assessments.find((a) => a.groupId === g && a.itemId === "a4")
        ?.slotKey as string;
      expect(at).toBeDefined();
      // every lesson and extra of Topic 27 to 29 is before a4's slot
      for (const p of contentInOrder(x, g)) {
        const item = (parseLessonId(p.lessonId) as { itemId: string }).itemId;
        if (["c27", "c28", "c29"].includes(item))
          expect(bySlot(p.slotKey as string, at)).toBeLessThan(0);
      }
    }
    // c29's second extra would pass a4 in every group: held back; budget 7, 7 given
    expect(given(x)).toEqual({
      c28: 2,
      c29: 1,
      c30: 1,
      c32: 1,
      c33: 1,
      c34: 1,
    });
    expect(spreadOf(x)?.heldBack).toEqual([
      {
        itemId: "c29",
        count: 1,
        guard: {
          kind: "report",
          label: "Linked test",
          date: "2027-02-12",
          itemId: "a4",
        },
        groupIds: GROUPS,
      },
    ]);
    expect(
      heldBackSentence(spreadOf(x)?.heldBack[0] as ExtraHeldBack, "Topic 29"),
    ).toBe(
      '1 extra lesson held back for Topic 29: it would make the assessment "Linked test" late for 13 1, 13 3 and 13 5.',
    );
  });

  test("the buffer warning names only groups the kept extras pushed below it", () => {
    // 13 3 has no Topic 28, in the head and in the replan: it has no extras at all
    const zero = [{ groupId: "13 3", itemId: "c28", lessons: 0 }];
    const head = sequence({ ...spreadWorld(), overrides: zero });
    const later = sequence({
      ...spreadWorld({ buffer: 16 }),
      overrides: zero,
      today: "2026-12-14",
      previous: head,
    });
    expect(spreadOf(later)?.belowBuffer).toEqual([]);
  });

  test("a group already below the buffer without the kept extras is not named", () => {
    // 14 Dec, buffer 12: 13 3 has 8 (10 without the kept extras: below 12 either way);
    // 13 5 has 10, and 12 without them, so the kept extras pushed it below
    const later = sequence({
      ...spreadWorld({ buffer: 12 }),
      today: "2026-12-14",
      previous: s,
    });
    expect(spareCounts(later, end)).toEqual({
      "13 1": 12,
      "13 3": 8,
      "13 5": 10,
    });
    expect(spreadOf(later)?.belowBuffer).toEqual([
      { groupId: "13 5", spares: 10 },
    ]);
  });
});

describe("newlyLate", () => {
  const ref = sequence({ ...w, spread: null });
  const cpA30 = ref.checkpoints.find((c) => c.id === "cp:a30");

  test("nothing new is late: null", () =>
    expect(newlyLate({ trial: s, ref, inputs: w })).toBeNull());

  test("lateness that already exists never holds an extra back", () => {
    const shortRef: PlanSnapshot = {
      ...ref,
      overflow: [
        { checkpointId: "cp:a30", groupId: "13 3", lessonIds: ["c30#5"] },
      ],
    };
    expect(newlyLate({ trial: shortRef, ref: shortRef, inputs: w })).toBeNull();
  });

  test("a lesson newly short at a checkpoint is late there, for every group broken there", () => {
    const trial: PlanSnapshot = {
      ...ref,
      overflow: [
        { checkpointId: "cp:a30", groupId: "13 5", lessonIds: ["x:c29#1"] },
        { checkpointId: "cp:a30", groupId: "13 1", lessonIds: ["c30#5"] },
      ],
    };
    expect(newlyLate({ trial, ref, inputs: w })).toEqual({
      kind: "assessment",
      label: "Assessment 30",
      date: cpA30?.date,
      itemId: "a30",
      groupIds: ["13 1", "13 5"],
    });
  });

  test("the first broken checkpoint wins, by checkpoint order", () => {
    const block = ref.checkpoints.find((c) => c.kind === "block-end");
    const revision = ref.checkpoints.find((c) => c.kind === "revision");
    expect(block && revision).toBeTruthy();
    const trial: PlanSnapshot = {
      ...ref,
      overflow: [
        { checkpointId: "cp:revision", groupId: "13 1", lessonIds: ["c34#4"] },
        {
          checkpointId: block?.id ?? "",
          groupId: "13 3",
          lessonIds: ["c27#4"],
        },
      ],
    };
    expect(newlyLate({ trial, ref, inputs: w })).toMatchObject({
      kind: "block-end",
      label: block?.label,
      date: block?.date,
      groupIds: ["13 3"],
    });
  });

  test("a buffer lesson newly absorbed gives the buffer guard, with the item's title", () => {
    const c30 = w.items.find((i) => i.id === "c30") as SowItem;
    const inputs: PlanInputs = {
      ...w,
      items: [
        ...w.items,
        {
          ...c30,
          id: "b1",
          kind: "buffer",
          order: 30.4,
          lessons: 1,
          title: "Buffer",
        },
      ],
    };
    const trial: PlanSnapshot = {
      ...ref,
      absorbed: [{ groupId: "13 3", lessonId: "b1#1", checkpointId: "cp:a30" }],
    };
    expect(newlyLate({ trial, ref, inputs })).toEqual({
      kind: "buffer",
      label: "Buffer",
      date: cpA30?.date,
      itemId: "b1",
      groupIds: ["13 3"],
    });
  });

  test("a lesson that was before her report-linked item and no longer is gives the report guard", () => {
    // her undated a4 linked to a report, anchored on 13 1's slot 1 March
    const a30 = w.items.find((i) => i.id === "a30") as SowItem;
    const forReport = w.drafting?.reports[3];
    expect(forReport).toBeDefined();
    const a4: SowItem = {
      ...a30,
      id: "a4",
      order: 29.5,
      title: "Linked test",
      assessment: {
        ...(a30.assessment as NonNullable<SowItem["assessment"]>),
        date: null,
        forReport: reportKey(forReport as NonNullable<typeof forReport>),
      },
    };
    const inputs: PlanInputs = { ...w, items: [...w.items, a4] };
    const at = "13 1|2027-03-01|1";
    const lesson = (slotKey: string): Placement => ({
      groupId: "13 1",
      lessonId: "c29#5",
      slotKey,
      state: "planned",
      pinned: false,
      mergedInto: null,
      viaCover: false,
    });
    const anchored: PlanSnapshot = {
      ...ref,
      placements: [
        ...ref.placements.filter(
          (p) => !(p.groupId === "13 1" && p.lessonId === "c29#5"),
        ),
        lesson("13 1|2027-02-26|1"),
      ],
      assessments: [
        ...ref.assessments,
        { groupId: "13 1", itemId: "a4", slotKey: at, slotUse: "whole" },
      ],
    };
    const moved: PlanSnapshot = {
      ...anchored,
      placements: [
        ...anchored.placements.filter(
          (p) => !(p.groupId === "13 1" && p.lessonId === "c29#5"),
        ),
        lesson("13 1|2027-03-02|1"),
      ],
    };
    expect(newlyLate({ trial: anchored, ref: anchored, inputs })).toBeNull();
    expect(newlyLate({ trial: moved, ref: anchored, inputs })).toEqual({
      kind: "report",
      label: "Linked test",
      date: "2027-03-01",
      itemId: "a4",
      groupIds: ["13 1"],
    });
  });
});

describe("guardStands (Task 4.2b): a held-back note follows her assessment by its id", () => {
  const a30 = w.items.find((i) => i.id === "a30") as SowItem;
  const guard = {
    kind: "assessment" as const,
    label: "Assessment 30",
    date: "2027-03-01",
    itemId: "a30",
  };

  test("it stands while the item is hers, whatever its title", () => {
    expect(a30.title).toBe("Assessment 30");
    expect(guardStands(guard, w.items)).toBe(true);
    const renamed = w.items.map((i) =>
      i === a30 ? { ...i, title: "Mock paper" } : i,
    );
    expect(guardStands(guard, renamed)).toBe(true);
  });

  test("another assessment with the same title does not stand in for it", () => {
    const other = w.items.map((i) => (i === a30 ? { ...i, id: "a31" } : i));
    expect(guardStands(guard, other)).toBe(false);
    expect(
      guardStands(
        guard,
        w.items.filter((i) => i !== a30),
      ),
    ).toBe(false);
  });

  test("a report guard needs the item still linked to a report (undated, with a report)", () => {
    const report = { ...guard, kind: "report" as const };
    expect(guardStands(report, w.items)).toBe(false);
    const linked = w.items.map((i) =>
      i === a30 && i.assessment
        ? { ...i, assessment: { ...i.assessment, date: null, forReport: "r" } }
        : i,
    );
    expect(guardStands(report, linked as SowItem[])).toBe(true);
  });

  test("a block end, the revision block, an exam and her buffer lesson always stand; a guard stored without an id goes", () => {
    for (const kind of ["block-end", "revision", "exam", "buffer"] as const)
      expect(guardStands({ kind, label: "x", date: "2027-03-01" }, [])).toBe(
        true,
      );
    const { itemId: _id, ...old } = guard;
    expect(guardStands(old, w.items)).toBe(false);
  });
});

describe("the sentences", () => {
  const h = (over: Partial<ExtraHeldBack>): ExtraHeldBack => ({
    itemId: "c29",
    count: 2,
    guard: { kind: "assessment", label: "Assessment 30", date: "2027-03-01" },
    groupIds: ["13 1", "13 3", "13 5"],
    ...over,
  });

  test("held back: one lesson, a block end, revision and the exam, a buffer, a report", () => {
    expect(
      heldBackSentence(h({ count: 1, groupIds: ["13 5"] }), "Topic 29"),
    ).toBe(
      '1 extra lesson held back for Topic 29: it would make the assessment "Assessment 30" late for 13 5.',
    );
    expect(
      heldBackSentence(
        h({
          guard: {
            kind: "block-end",
            label: "End of block T2a",
            date: "2027-02-12",
          },
          groupIds: ["13 1", "13 3"],
        }),
        "Topic 29",
      ),
    ).toBe(
      "2 extra lessons held back for Topic 29: they would make the end of the block on Fri 12 Feb late for 13 1 and 13 3.",
    );
    for (const kind of ["revision", "exam"] as const)
      expect(
        heldBackSentence(
          h({ guard: { kind, label: "Before revision", date: "2027-05-18" } }),
          "Topic 29",
        ),
      ).toBe(
        "2 extra lessons held back for Topic 29: they would make the end of content before revision late for 13 1, 13 3 and 13 5.",
      );
    expect(
      heldBackSentence(
        h({
          guard: { kind: "buffer", label: "Buffer", date: "2027-03-01" },
          groupIds: ["13 3"],
        }),
        "Topic 29",
      ),
    ).toBe(
      '2 extra lessons held back for Topic 29: they would use your buffer lesson "Buffer" for 13 3.',
    );
    expect(
      heldBackSentence(
        h({
          guard: { kind: "report", label: "Linked test", date: "2027-03-01" },
        }),
        "Topic 29",
      ),
    ).toBe(
      '2 extra lessons held back for Topic 29: they would make the assessment "Linked test" late for 13 1, 13 3 and 13 5.',
    );
  });

  test("below the buffer, one lesson and more", () => {
    expect(belowBufferSentence({ groupId: "13 3", spares: 1 }, 2)).toBe(
      "13 3 has 1 spare lesson left, below your buffer of 2: extra lessons already started are kept.",
    );
    expect(belowBufferSentence({ groupId: "13 3", spares: 0 }, 2)).toBe(
      "13 3 has 0 spare lessons left, below your buffer of 2: extra lessons already started are kept.",
    );
  });
});
