import { paceWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  canMove,
  changePinConflicts,
  HISTORY_CANNOT_MOVE,
  HORIZON_TARGET,
  moveChange,
  moveTargets,
  outOfOrder,
  outOfOrderAhead,
  pinRefusal,
  placementRefusalFor,
} from "./moves.ts";
import type { Pin, PlanInputs } from "./plan.ts";
import { sequence } from "./sequence.ts";

// paceWorld, today Monday 9 November 2026: 13 1 has c1#1 on 9 Nov P5, c1#2 on
// 11 Nov P2, …, c3#1 on 23 Nov P5, c3#2 on 25 Nov P2 and the whole-slot a1 on
// 27 Nov P6. The freeze horizon runs to Tuesday 10 November.
const IAL = "ial-business-u4";
const TODAY = "2026-11-09";
const FROZEN =
  "This lesson is in the next two teaching days, so it stays where it is.";

const slotPin = (
  id: string,
  lessonId: string,
  slotKey: string,
  groupId = "13 1",
): Pin => ({ id, groupId, lessonId, kind: "slot", slotKey });

function planned(change: (w: PlanInputs) => PlanInputs = (w) => w) {
  const world = change(paceWorld());
  return { world, head: sequence(world) };
}

const targetsFor = (lessonId: string, w = planned(), groupId = "13 1") =>
  moveTargets({
    head: w.head,
    slots: w.world.slots,
    today: TODAY,
    groupId,
    lessonId,
  });

describe("canMove", () => {
  test("a planned lesson can move; a taught one cannot, and says why", () => {
    const { world, head } = planned();
    expect(
      canMove({
        head,
        slots: world.slots,
        today: TODAY,
        groupId: "13 1",
        lessonId: "c3#1",
      }),
    ).toEqual({ ok: true });
    // a week later c1#1 is taught
    const later = sequence({
      ...world,
      today: "2026-11-16",
      previous: head,
      log: [
        {
          seq: 1,
          groupId: "13 1",
          lessonId: "c1#1",
          slotKey: "13 1|2026-11-09|5",
          outcome: "taught",
          recordedOn: "2026-11-09",
          note: null,
        },
      ],
    });
    expect(later.placements).toContainEqual(
      expect.objectContaining({ lessonId: "c1#1", state: "taught" }),
    );
    expect(
      canMove({
        head: later,
        slots: world.slots,
        today: "2026-11-16",
        groupId: "13 1",
        lessonId: "c1#1",
      }),
    ).toEqual({ ok: false, reason: HISTORY_CANNOT_MOVE });
    expect(HISTORY_CANNOT_MOVE).toBe(
      "This lesson is in the past. Use the check-in to correct what happened.",
    );
  });

  test("a lesson still planned on a past day of a head that is not up to date is in the past too", () => {
    const { world, head } = planned();
    expect(
      canMove({
        head,
        slots: world.slots,
        today: "2026-11-16",
        groupId: "13 1",
        lessonId: "c1#2",
      }),
    ).toEqual({ ok: false, reason: HISTORY_CANNOT_MOVE });
  });

  test("today's and the next teaching day's lessons stay where they are", () => {
    const { world, head } = planned();
    for (const [groupId, lessonId] of [
      ["13 1", "c1#1"],
      ["13 3", "c1#1"],
    ] as const)
      expect(
        canMove({ head, slots: world.slots, today: TODAY, groupId, lessonId }),
      ).toEqual({ ok: false, reason: FROZEN });
  });

  test("extras, assessments, drafts and lessons not in the plan cannot move, each with its reason", () => {
    const { world, head } = planned();
    const reason = (lessonId: string) => {
      const out = canMove({
        head,
        slots: world.slots,
        today: TODAY,
        groupId: "13 1",
        lessonId,
      });
      return out.ok ? null : out.reason;
    };
    expect(reason("x:c3#1")).toBe(
      "An extra lesson goes where the plan has room; move one of the chapter's own lessons instead.",
    );
    expect(reason("a1")).toBe("Change its date in the scheme of work.");
    expect(reason("draft:ial-business-u4:autumn")).toBe("Make it mine first.");
    expect(reason("c9#1")).toBe("This lesson is not in the plan.");
  });

  test("a spare lesson can move; one in the revision block cannot", () => {
    const { world, head } = planned();
    const at = (lessonId: string) =>
      canMove({
        head,
        slots: world.slots,
        today: TODAY,
        groupId: "13 1",
        lessonId,
      });
    expect(at("flex:13 1:cp:block:T1b#1")).toEqual({ ok: true });
    expect(at("flex:13 1:cp:revision#33")).toEqual({
      ok: false,
      reason: "The revision block is all spare lessons already.",
    });
  });

  test("the second lesson of a merged pair answers for its first", () => {
    const merge = { id: "m", groupId: "13 3", first: "c2#2", second: "c2#3" };
    const { world, head } = planned((w) => ({ ...w, merges: [merge] }));
    expect(head.placements).toContainEqual(
      expect.objectContaining({ lessonId: "c2#3", mergedInto: "c2#2" }),
    );
    expect(
      canMove({
        head,
        slots: world.slots,
        today: TODAY,
        groupId: "13 3",
        lessonId: "c2#3",
      }),
    ).toEqual({ ok: true });
    // her merge of today's lesson with the next: the second is frozen with its first
    const early = { id: "e", groupId: "13 1", first: "c1#1", second: "c1#2" };
    const frozen = planned((w) => ({ ...w, merges: [early] }));
    expect(
      canMove({
        head: frozen.head,
        slots: world.slots,
        today: TODAY,
        groupId: "13 1",
        lessonId: "c1#2",
      }),
    ).toEqual({ ok: false, reason: FROZEN });
  });
});

describe("moveTargets", () => {
  test("targets are this group's slots from today on, in date order", () => {
    const targets = targetsFor("c3#1");
    expect(targets.length).toBeGreaterThan(20);
    expect(
      targets.every(
        (t) => t.slotKey.startsWith("13 1|") && t.date >= "2026-11-09",
      ),
    ).toBe(true);
    const keys = targets.map((t) => `${t.date}|${t.period}`);
    expect(keys).toEqual([...keys].sort());
    expect(targets.slice(0, 4)).toEqual([
      {
        slotKey: "13 1|2026-11-09|5",
        date: "2026-11-09",
        period: 5,
        holds: "c1#1",
        allowed: false,
        reason: HORIZON_TARGET,
      },
      {
        slotKey: "13 1|2026-11-11|2",
        date: "2026-11-11",
        period: 2,
        holds: "c1#2",
        allowed: true,
        reason: null,
      },
      expect.objectContaining({ slotKey: "13 1|2026-11-13|6", allowed: true }),
      expect.objectContaining({ slotKey: "13 1|2026-11-16|5", allowed: true }),
    ]);
    expect(HORIZON_TARGET).toBe(
      'This is today or the next teaching day, so it stays as planned. Use "A lesson was lost" if it cannot happen.',
    );
  });

  test("each period of a double is a target of its own", () => {
    const keys = targetsFor("c3#1", planned(), "13 3").map((t) => t.slotKey);
    expect(keys).toContain("13 3|2026-11-12|3");
    expect(keys).toContain("13 3|2026-11-12|4");
  });

  test("the slot of a whole-slot assessment is not a target, and says why", () => {
    const target = (key: string) =>
      targetsFor("c3#1").find((t) => t.slotKey === key);
    expect(target("13 1|2026-11-27|6")).toMatchObject({
      allowed: false,
      reason: "An assessment is in this lesson",
      holds: "a1",
    });
  });

  test("the lesson's own slot says it is there already", () => {
    expect(
      targetsFor("c3#1").find((t) => t.slotKey === "13 1|2026-11-23|5"),
    ).toMatchObject({
      allowed: false,
      reason: "This lesson is here already.",
    });
  });

  test("a slot holding another pinned lesson is not a target", () => {
    const w = planned((x) => ({
      ...x,
      pins: [slotPin("move:13 1:c4#1", "c4#1", "13 1|2026-11-30|5")],
    }));
    const targets = moveTargets({
      head: w.head,
      slots: w.world.slots,
      today: TODAY,
      groupId: "13 1",
      lessonId: "c3#1",
      titleOf: (id) => (id === "c4#1" ? "Markets" : id),
    });
    expect(
      targets.find((t) => t.slotKey === "13 1|2026-11-30|5"),
    ).toMatchObject({
      holds: "c4#1",
      allowed: false,
      reason: "You put Markets here. Unpin it first.",
    });
    // a slot holding a lesson that is not pinned is allowed: that lesson flows on
    expect(
      targets.find((t) => t.slotKey === "13 1|2026-11-25|2"),
    ).toMatchObject({ holds: "c3#2", allowed: true, reason: null });
  });

  test("cancelled and cover slots, her edited spare and the days from the official exam are not targets", () => {
    const w = planned((x) => ({
      ...x,
      slots: x.slots.map((s) =>
        s.key === "13 3|2026-11-17|5"
          ? {
              ...s,
              status: "cancelled" as const,
              reasons: [
                {
                  disruptionId: "d",
                  text: "Trip",
                  source: "teacher" as const,
                },
              ],
            }
          : s.key === "13 3|2026-11-24|5"
            ? { ...s, status: "cover" as const }
            : s,
      ),
      // no revision block, so the exam on 10 December does not pull it over her edit
      revisionWeeks: 0,
      flexEdits: [
        { slotKey: "13 3|2026-11-26|4", title: "Past paper", purpose: null },
      ],
      exams: [
        {
          id: "e1",
          code: "WBS14",
          title: "Unit 4",
          date: "2026-12-10",
          session: "morning",
          durationMinutes: 90,
          groupIds: ["13 3"],
          source: null,
        },
      ],
    }));
    const targets = moveTargets({
      head: w.head,
      slots: w.world.slots,
      today: TODAY,
      groupId: "13 3",
      lessonId: "c1#2",
      exams: w.world.exams,
    });
    const reasonAt = (key: string) =>
      targets.find((t) => t.slotKey === key)?.reason;
    expect(reasonAt("13 3|2026-11-17|5")).toBe("Trip");
    expect(reasonAt("13 3|2026-11-24|5")).toBe("You are away for this lesson.");
    expect(reasonAt("13 3|2026-11-26|4")).toBe(
      "You named this spare lesson, so it keeps this slot.",
    );
    expect(reasonAt("13 3|2026-12-10|3")).toBe("After the official exam");
    expect(reasonAt("13 3|2026-12-15|5")).toBe("After the official exam");
  });

  test("a spare lesson cannot go into the revision block", () => {
    const targets = targetsFor("flex:13 1:cp:block:T1b#1");
    expect(
      targets.find((t) => t.slotKey === "13 1|2027-06-21|5"),
    ).toMatchObject({
      allowed: false,
      reason: "The revision block is all spare lessons already.",
    });
    expect(
      targetsFor("c3#1").find((t) => t.slotKey === "13 1|2027-06-21|5"),
    ).toMatchObject({ allowed: true });
  });

  test("a lesson that cannot move has no target it may go to", () => {
    const targets = targetsFor("c1#1");
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((t) => !t.allowed && t.reason === FROZEN)).toBe(true);
  });
});

describe("moveChange", () => {
  test("a move is one slot pin named after the lesson", () => {
    expect(
      moveChange({
        courseId: IAL,
        groupId: "13 1",
        lessonId: "c3#1",
        toSlotKey: "13 1|2026-11-25|2",
        pins: [],
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      pins: [slotPin("move:13 1:c3#1", "c3#1", "13 1|2026-11-25|2")],
      removePinIds: [],
    });
  });

  test("moving a lesson a second time leaves one pin, not two", () => {
    const stored = [
      slotPin("move:13 1:c3#1", "c3#1", "13 1|2026-11-25|2"),
      slotPin("hl-slot:13 1|2026-11-30|5", "c3#1", "13 1|2026-11-30|5"),
      // another lesson's pin, and a not-after pin of this one, stay
      slotPin("move:13 1:c4#1", "c4#1", "13 1|2026-12-07|5"),
      {
        id: "finish",
        groupId: "13 1",
        lessonId: "c3#1",
        kind: "not-after" as const,
        date: "2026-12-11",
      },
    ];
    const change = moveChange({
      courseId: IAL,
      groupId: "13 1",
      lessonId: "c3#1",
      toSlotKey: "13 1|2026-11-16|5",
      pins: stored,
    });
    expect(change).toEqual({
      kind: "decisions",
      courseId: IAL,
      pins: [slotPin("move:13 1:c3#1", "c3#1", "13 1|2026-11-16|5")],
      removePinIds: ["hl-slot:13 1|2026-11-30|5"],
    });
    // the stored pins as a change leaves them: replaced by id, others removed
    if (change.kind !== "decisions") throw new Error("a decisions change");
    const gone = new Set(change.removePinIds);
    const after = [
      ...stored.filter((p) => p.id !== "move:13 1:c3#1" && !gone.has(p.id)),
      ...(change.pins ?? []),
    ];
    const plan = sequence({ ...paceWorld(), pins: after });
    expect(
      plan.placements.filter(
        (p) => p.lessonId === "c3#1" && p.groupId === "13 1",
      ),
    ).toEqual([
      expect.objectContaining({ slotKey: "13 1|2026-11-16|5", pinned: true }),
    ]);
    expect(
      after.filter((p) => p.kind === "slot" && p.lessonId === "c3#1"),
    ).toHaveLength(1);
  });

  test("a spare lesson's move names the spare and its target; the planner moves her edit", () => {
    expect(
      moveChange({
        courseId: IAL,
        groupId: "13 3",
        lessonId: "flex:13 3|2026-11-26|4",
        toSlotKey: "13 3|2026-12-03|4",
        pins: [],
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      moveSpare: {
        lessonId: "flex:13 3|2026-11-26|4",
        to: "13 3|2026-12-03|4",
      },
    });
    // a spare she never edited is named by its own id too
    expect(
      moveChange({
        courseId: IAL,
        groupId: "13 3",
        lessonId: "flex:13 3:cp:a1#1",
        toSlotKey: "13 3|2026-12-03|4",
        pins: [],
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      moveSpare: { lessonId: "flex:13 3:cp:a1#1", to: "13 3|2026-12-03|4" },
    });
  });
});

describe("placementRefusalFor", () => {
  test("a lesson the head places in history or inside the horizon cannot take a new decision; any kind of lesson otherwise, and one the head does not place", () => {
    const { world, head } = planned();
    const at = (lessonId: string, groupId = "13 1") =>
      placementRefusalFor({
        head,
        slots: world.slots,
        today: TODAY,
        groupId,
        lessonId,
      });
    expect(at("c1#1")).toBe(FROZEN);
    expect(at("c3#1")).toBeNull();
    expect(at("x:c3#1")).toBeNull();
    expect(at("c9#1")).toBeNull();
    expect(
      placementRefusalFor({
        head,
        slots: world.slots,
        today: "2026-11-16",
        groupId: "13 1",
        lessonId: "c1#2",
      }),
    ).toBe(HISTORY_CANNOT_MOVE);
  });
});

describe("outOfOrder", () => {
  test("moving c3#1 to 11 November is allowed and reported as out of order", () => {
    const w = planned();
    expect(
      targetsFor("c3#1", w).find((t) => t.slotKey === "13 1|2026-11-11|2"),
    ).toMatchObject({ allowed: true, holds: "c1#2" });
    const change = moveChange({
      courseId: IAL,
      groupId: "13 1",
      lessonId: "c3#1",
      toSlotKey: "13 1|2026-11-11|2",
      pins: [],
    });
    if (change.kind !== "decisions") throw new Error("a decisions change");
    const candidate = sequence({
      ...w.world,
      pins: change.pins ?? [],
      previous: w.head,
    });
    const { slots, items } = w.world;
    expect(outOfOrder(candidate, slots, items, "13 1", "c3#1")).toEqual([
      "c1#2",
      "c1#3",
      "c2#1",
      "c2#2",
      "c2#3",
    ]);
    // the plan as it was has nothing out of order
    expect(outOfOrder(w.head, slots, items, "13 1", "c3#1")).toEqual([]);
  });

  test("moving a lesson later puts nothing earlier after it", () => {
    const w = planned((x) => ({
      ...x,
      pins: [slotPin("m", "c1#2", "13 1|2026-11-30|5")],
    }));
    expect(
      outOfOrder(w.head, w.world.slots, w.world.items, "13 1", "c1#2"),
    ).toEqual([]);
    // but c1#3 to c3#2 are now before c1#2: each names c1#2 as out of order
    expect(
      outOfOrder(w.head, w.world.slots, w.world.items, "13 1", "c2#1"),
    ).toEqual(["c1#2"]);
  });
});

describe("outOfOrderAhead", () => {
  test("moving a lesson later lists the later lessons now taught before it", () => {
    const w = planned((x) => ({
      ...x,
      pins: [slotPin("m", "c1#2", "13 1|2026-11-30|5")],
    }));
    const { slots, items } = w.world;
    const ahead = outOfOrderAhead(w.head, slots, items, "13 1", "c1#2");
    expect(ahead[0]).toBe("c1#3");
    expect(ahead).toContain("c2#1");
    expect(ahead).not.toContain("c1#1");
    // each of them is in the other list's sense out of order against c1#2
    expect(outOfOrder(w.head, slots, items, "13 1", "c1#2")).toEqual([]);
  });

  test("nothing moved: nothing is ahead", () => {
    const w = planned();
    expect(
      outOfOrderAhead(w.head, w.world.slots, w.world.items, "13 1", "c1#2"),
    ).toEqual([]);
  });

  test("moving a lesson earlier lists none", () => {
    const w = planned();
    const change = moveChange({
      courseId: IAL,
      groupId: "13 1",
      lessonId: "c3#1",
      toSlotKey: "13 1|2026-11-11|2",
      pins: [],
    });
    if (change.kind !== "decisions") throw new Error("a decisions change");
    const candidate = sequence({
      ...w.world,
      pins: change.pins ?? [],
      previous: w.head,
    });
    expect(
      outOfOrderAhead(candidate, w.world.slots, w.world.items, "13 1", "c3#1"),
    ).toEqual([]);
  });
});

describe("pinRefusal", () => {
  const refusal = (
    pin: Pin,
    w = planned(),
    replacing: Pin[] = [],
    today = TODAY,
  ) =>
    pinRefusal({
      head: w.head,
      slots: w.world.slots,
      today,
      pin,
      replacing,
      exams: w.world.exams,
    });

  test("a pin onto a free lesson slot, or a lesson's own slot, is not refused", () => {
    expect(refusal(slotPin("m", "c3#1", "13 1|2026-11-25|2"))).toBeNull();
    expect(refusal(slotPin("m", "c3#1", "13 1|2026-11-23|5"))).toBeNull();
    // a pin of a lesson the plan does not place yet is the engine's to judge
    expect(refusal(slotPin("m", "c9#1", "13 1|2026-11-25|2"))).toBeNull();
    // a not-after pin is never refused here
    expect(
      refusal({
        id: "n",
        groupId: "13 1",
        lessonId: "c1#1",
        kind: "not-after",
        date: "2026-11-09",
      }),
    ).toBeNull();
  });

  test("the engine moves the assessment off its slot with no conflict, so the pin is refused", () => {
    expect(refusal(slotPin("m", "c3#1", "13 1|2026-11-27|6"))).toBe(
      "An assessment is in this lesson",
    );
  });

  test("a frozen lesson, a lesson in the past, a slot in the horizon and no lesson at all are refused", () => {
    expect(refusal(slotPin("m", "c1#1", "13 1|2026-11-25|2"))).toBe(FROZEN);
    expect(refusal(slotPin("m", "c3#1", "13 1|2026-11-09|5"))).toBe(
      HORIZON_TARGET,
    );
    expect(refusal(slotPin("m", "c3#1", "13 1|2026-11-10|1"))).toBe(
      "There is no lesson of 13 1 then.",
    );
    expect(refusal(slotPin("m", "c3#1", "13 3|2026-11-24|5"))).toBe(
      "There is no lesson of 13 1 then.",
    );
    expect(
      refusal(
        slotPin("m", "c1#2", "13 1|2026-11-30|5"),
        planned(),
        [],
        "2026-11-16",
      ),
    ).toBe(HISTORY_CANNOT_MOVE);
  });

  test("a slot holding another pinned lesson is refused unless the change replaces that pin", () => {
    const other = slotPin(
      "hl-slot:13 1|2026-11-30|5",
      "c4#1",
      "13 1|2026-11-30|5",
    );
    const w = planned((x) => ({ ...x, pins: [other] }));
    const pin = slotPin(
      "hl-slot:13 1|2026-11-30|5",
      "c3#1",
      "13 1|2026-11-30|5",
    );
    expect(
      refusal(slotPin("move:13 1:c3#1", "c3#1", "13 1|2026-11-30|5"), w),
    ).toBe("You put c4#1 here. Unpin it first.");
    expect(refusal(pin, w, [other])).toBeNull();
  });
});

test("changePinConflicts keeps the pin conflicts that name a pin of the change", () => {
  const conflicts = [
    {
      kind: "pin-slot-unavailable" as const,
      pinId: "a",
      groupId: "13 1",
      lessonId: "c3#1",
      slotKey: "13 1|2026-11-25|2",
    },
    {
      kind: "pin-frozen" as const,
      pinId: "b",
      groupId: "13 1",
      lessonId: "c1#1",
      slotKey: "13 1|2026-11-25|2",
    },
    {
      kind: "hl-prerequisite" as const,
      groupId: "IB H",
      lessonId: "h1#1",
      prerequisiteItemId: "k2",
      finishesOn: null,
    },
  ];
  expect(changePinConflicts(["b", "c"], conflicts)).toEqual([conflicts[1]]);
  expect(changePinConflicts([], conflicts)).toEqual([]);
});
