import {
  ibWorld,
  SEED_TERMS,
  SEED_TIMETABLE,
  syntheticRows,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { type Fortnight, fortnights, toCalendarDays } from "./calendar.ts";
import {
  nextFortnight,
  notReadyAt,
  runway,
  slotsBeforeAssessment,
  teachableAt,
} from "./hl-helper.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import { freshOnHead } from "./revisions.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import { buildSlots } from "./slots.ts";

// Task 4.3: what the HL helper shows for IB H, read from a plan snapshot.

const argsOf = (w: PlanInputs, snapshot: PlanSnapshot = sequence(w)) => ({
  items: w.items,
  snapshot,
  slots: w.slots,
  coreGroupId: "IB S",
  hlGroupId: "IB H",
  overrides: w.overrides,
});
const args = argsOf(ibWorld());

const withItem = (w: PlanInputs, id: string, patch: Partial<SowItem>) => ({
  ...w,
  items: w.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
});

const standingAt = (w: PlanInputs, groupId: string, nextLessonId: string) => ({
  ...w,
  positions: w.positions.map((p) =>
    p.groupId === groupId ? { ...p, nextLessonId } : p,
  ),
});

const mock = (date: string | null): SowItem => ({
  id: "m3",
  courseId: "ib-business",
  order: 7,
  kind: "assessment",
  title: "Paper 3 mock",
  lessons: 0,
  track: "hl",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: {
    date,
    type: "mock",
    marks: null,
    durationMinutes: null,
    slotUse: "whole",
    status: "planned",
    covers: [],
  },
  provenance: TEACHER,
});

const THIRTIETH: Fortnight = {
  w1: "2026-11-30",
  w2: "2026-12-07",
  breakBefore: false,
};

const runwayWithoutPool = (() => {
  const base = ibWorld();
  const w = { ...base, items: base.items.filter((i) => i.id !== "p3") };
  return runway({ ...argsOf(w), fortnight: THIRTIETH });
})();

describe("what is teachable in an IB H lesson", () => {
  test("on 30 November the pool is what is teachable, and the reason is given", () =>
    expect(
      teachableAt({ ...args, slotKey: "IB H|2026-11-30|1" }).map((t) => [
        t.itemId,
        t.why[0],
      ]),
    ).toEqual([["p3", "No prerequisites"]]));

  test("each teachable topic has its title, lessons left and rank", () =>
    expect(teachableAt({ ...args, slotKey: "IB H|2026-11-30|1" })).toEqual([
      {
        itemId: "p3",
        title: "Paper 3 preparation",
        lessonsLeft: 4,
        rank: 1,
        why: ["No prerequisites"],
      },
    ]));

  test("on 14 December h1 ranks first because it follows on from k2", () => {
    expect(
      teachableAt({ ...args, slotKey: "IB H|2026-12-14|1" })[0],
    ).toMatchObject({
      itemId: "h1",
      why: expect.arrayContaining(["Follows on from k2, taught last week"]),
    });
  });

  test("h1 on 14 December: lessons left, and every fact about its prerequisite", () =>
    expect(teachableAt({ ...args, slotKey: "IB H|2026-12-14|1" })).toEqual([
      {
        itemId: "h1",
        title: "h1",
        lessonsLeft: 2,
        rank: 1,
        why: [
          "Follows on from k2, taught last week",
          "Needs k2, which IB S finished on 9 December",
        ],
      },
    ]));

  test("a lesson placed before the slot is not left; one on the slot itself is", () =>
    expect(
      teachableAt({ ...args, slotKey: "IB H|2026-11-30|2" }).map((t) => [
        t.itemId,
        t.lessonsLeft,
      ]),
    ).toEqual([["p3", 3]]));

  test("an item in progress ranks first", () => {
    // k1 at one lesson: k2 finishes on 3 Dec, so h1 (first in her order) is
    // eligible on 7 Dec. p3, started on 30 Nov, is in progress there.
    const w = withItem(ibWorld(), "k1", { lessons: 1 });
    expect(teachableAt({ ...argsOf(w), slotKey: "IB H|2026-12-07|1" })).toEqual(
      [
        {
          itemId: "p3",
          title: "Paper 3 preparation",
          lessonsLeft: 2,
          rank: 1,
          why: ["In progress: 2 of 4 taught", "No prerequisites"],
        },
        {
          itemId: "h1",
          title: "h1",
          lessonsLeft: 2,
          rank: 2,
          why: [
            "Follows on from k2, taught last week",
            "Needs k2, which IB S finished on 3 December",
          ],
        },
      ],
    );
  });

  test("her mid-item position makes that item in progress", () => {
    // IB H stands at p3#2: h1, h2 and p3#1 are declared
    const w = standingAt(ibWorld(), "IB H", "p3#2");
    expect(teachableAt({ ...argsOf(w), slotKey: "IB H|2026-11-23|1" })).toEqual(
      [
        {
          itemId: "p3",
          title: "Paper 3 preparation",
          lessonsLeft: 3,
          rank: 1,
          why: ["In progress: 1 of 4 taught", "No prerequisites"],
        },
      ],
    );
  });

  test("a pinned lesson never makes its item in progress", () => {
    // her pin puts p3#1 on 23 Nov P1; at 23 Nov P2 the only lesson before the
    // slot is that pin, so p3 is not in progress and her order decides
    const pinned: PlanInputs = {
      ...ibWorld(),
      pins: [
        {
          id: "pin1",
          groupId: "IB H",
          lessonId: "p3#1",
          kind: "slot",
          slotKey: "IB H|2026-11-23|1",
        },
      ],
    };
    const s = sequence(pinned);
    expect(
      s.placements.find((p) => p.slotKey === "IB H|2026-11-23|2")?.lessonId,
    ).toBe("h2#1");
    expect(
      teachableAt({ ...argsOf(pinned, s), slotKey: "IB H|2026-11-23|2" }).map(
        (t) => [t.itemId, t.lessonsLeft, t.why[0]],
      ),
    ).toEqual([
      ["h2", 2, "No prerequisites"],
      ["p3", 3, "No prerequisites"],
    ]);
  });

  test("a topic following on from a prerequisite finished two weeks ago says so", () => {
    // p3 at 6 lessons: h1 is on 21 Dec; k2 finished on 9 Dec, the week before last
    const w = withItem(ibWorld(), "p3", { lessons: 6 });
    expect(teachableAt({ ...argsOf(w), slotKey: "IB H|2026-12-21|1" })).toEqual(
      [
        expect.objectContaining({
          itemId: "h1",
          why: [
            "Follows on from k2, taught two weeks ago",
            "Needs k2, which IB S finished on 9 December",
          ],
        }),
      ],
    );
  });

  test("a prerequisite already taught still dates its finish from her history", () => {
    // replanned on 16 Dec: k2's lessons are behind IB S (assumed), so k2 is done
    const w = withItem(ibWorld(), "p3", { lessons: 6 });
    const head = sequence(w);
    const later = { ...w, today: "2026-12-16" };
    const fresh = freshOnHead(later, head);
    expect(
      teachableAt({ ...argsOf(later, fresh), slotKey: "IB H|2026-12-21|1" }),
    ).toEqual([
      expect.objectContaining({
        itemId: "h1",
        why: [
          "Follows on from k2, taught two weeks ago",
          "Needs k2, which IB S finished on 9 December",
        ],
      }),
    ]);
  });

  test("a prerequisite finished more than 14 days before does not make a topic follow on", () => {
    // p3 at 10 lessons: h1 waits until 4 Jan; k2 finished on 9 Dec, 26 days before
    const w = withItem(ibWorld(), "p3", { lessons: 10 });
    const s = sequence(w);
    const key = s.placements.find((p) => p.lessonId === "h1#1")?.slotKey ?? "";
    expect(key > "IB H|2026-12-23").toBe(true);
    const list = teachableAt({ ...argsOf(w, s), slotKey: key });
    expect(list.find((t) => t.itemId === "h1")?.why).toEqual([
      "Needs k2, which IB S finished on 9 December",
    ]);
  });

  test("a prerequisite finished earlier this week says this week, and its topic ranks before her order", () => {
    // IB H also teaches W2 Thursday P5; hk (after p3 in her order) needs k1,
    // which ends at IB S Thursday 26 Nov P2
    const base = ibWorld();
    const days = toCalendarDays(syntheticRows(), SEED_TERMS);
    const timetable = {
      ...SEED_TIMETABLE,
      entries: [
        ...SEED_TIMETABLE.entries,
        {
          week: "W2" as const,
          weekday: 4 as const,
          period: 5 as const,
          groupId: "IB H",
          room: "605",
        },
      ],
    };
    const h2 = base.items.find((i) => i.id === "h2") as SowItem;
    const w: PlanInputs = {
      ...base,
      slots: buildSlots({
        days,
        timetables: [timetable],
        groups: base.groups,
        disruptions: [],
      }),
      items: [
        ...base.items,
        { ...h2, id: "hk", title: "hk", order: 7, prerequisites: ["k1"] },
      ],
    };
    expect(
      teachableAt({ ...argsOf(w), slotKey: "IB H|2026-11-26|5" }).map((t) => [
        t.itemId,
        t.why,
      ]),
    ).toEqual([
      [
        "hk",
        [
          "Follows on from k1, taught this week",
          "Needs k1, which IB S finished on 26 November",
        ],
      ],
      ["p3", ["No prerequisites"]],
    ]);
  });

  test("topics are named by title", () => {
    const w = {
      ...withItem(ibWorld(), "k2", { title: "Marketing mix" }),
    };
    expect(
      teachableAt({ ...argsOf(w), slotKey: "IB H|2026-12-14|1" })[0]?.why,
    ).toEqual([
      "Follows on from Marketing mix, taught last week",
      "Needs Marketing mix, which IB S finished on 9 December",
    ]);
  });

  test("each group's own lesson counts: an IB H override changes lessons left", () => {
    const w: PlanInputs = {
      ...ibWorld(),
      overrides: [{ groupId: "IB H", itemId: "p3", lessons: 3 }],
    };
    expect(
      teachableAt({ ...argsOf(w), slotKey: "IB H|2026-11-30|1" }).map((t) => [
        t.itemId,
        t.lessonsLeft,
      ]),
    ).toEqual([["p3", 3]]);
  });

  test("a slot that is not one of the HL group's gives nothing", () => {
    expect(teachableAt({ ...args, slotKey: "IB S|2026-12-02|5" })).toEqual([]);
    expect(teachableAt({ ...args, slotKey: "IB H|2026-11-24|1" })).toEqual([]);
  });
});

describe("what is not ready yet in an IB H lesson", () => {
  test("on 30 November h1 is not ready: it needs k2, which IB S finishes on 9 December", () =>
    expect(notReadyAt({ ...args, slotKey: "IB H|2026-11-30|1" })).toEqual([
      {
        itemId: "h1",
        title: "h1",
        lessonsLeft: 2,
        why: ["Needs k2, which IB S finishes on 9 December"],
      },
    ]));

  test("a topic with no lesson left at the slot is not listed, nor is one ready to teach", () => {
    // h2 is placed on 23 November, before the slot; p3 is ready to teach
    const ids = notReadyAt({ ...args, slotKey: "IB H|2026-11-30|1" }).map(
      (t) => t.itemId,
    );
    expect(ids).not.toContain("h2");
    expect(ids).not.toContain("p3");
  });

  test("once k2 has finished h1 is ready, so nothing is left that is not ready", () =>
    expect(notReadyAt({ ...args, slotKey: "IB H|2026-12-14|1" })).toEqual([]));

  test("a topic available from a later date says so", () => {
    const w = withItem(ibWorld(), "p3", { availableFrom: "2026-12-07" });
    expect(
      notReadyAt({ ...argsOf(w), slotKey: "IB H|2026-11-30|1" }).find(
        (t) => t.itemId === "p3",
      )?.why,
    ).toEqual(["Available from 7 December"]);
  });

  test("a prerequisite that is not in the plan is named as such", () => {
    const w = withItem(ibWorld(), "k2", { lessons: 400 });
    expect(
      notReadyAt({ ...argsOf(w), slotKey: "IB H|2026-11-30|1" }).find(
        (t) => t.itemId === "h1",
      )?.why,
    ).toEqual(["Needs k2, which is not in the plan"]);
  });

  test("a slot that is not one of the HL group's gives nothing", () =>
    expect(notReadyAt({ ...args, slotKey: "IB S|2026-12-02|5" })).toEqual([]));
});

describe("the runway for a fortnight", () => {
  test("the runway for the fortnight of 30 November: four slots, four eligible lessons, enough", () =>
    expect(runway({ ...args, fortnight: THIRTIETH })).toMatchObject({
      hlSlots: 4,
      eligibleLessons: 4,
      enough: true,
    }));

  test("with the pool removed the runway is short", () =>
    expect(runwayWithoutPool).toMatchObject({
      hlSlots: 4,
      eligibleLessons: 0,
      enough: false,
    }));

  test("the runway names its fortnight", () =>
    expect(runway({ ...args, fortnight: THIRTIETH }).fortnight).toEqual(
      THIRTIETH,
    ));

  test("a cancelled IB H lesson is not a usable slot", () => {
    const w = ibWorld();
    const slots = w.slots.map((s) =>
      s.key === "IB H|2026-12-07|2"
        ? { ...s, status: "cancelled" as const }
        : s,
    );
    expect(
      runway({ ...argsOf({ ...w, slots }), fortnight: THIRTIETH }),
    ).toMatchObject({ hlSlots: 3 });
  });

  test("a fortnight with one week counts that week only", () =>
    expect(
      runway({
        ...args,
        fortnight: { w1: null, w2: "2026-12-21", breakBefore: false },
      }),
    ).toMatchObject({ hlSlots: 2, eligibleLessons: 0, enough: false }));

  test("the next fortnight is the first whose first Monday is after today", () => {
    const all = fortnights(toCalendarDays(syntheticRows(), SEED_TERMS));
    expect(nextFortnight(all, "2026-11-23")).toEqual(THIRTIETH);
    expect(nextFortnight(all, "2026-11-20")).toEqual(THIRTIETH);
    // a Monday is not after itself
    expect(nextFortnight(all, "2026-11-30")?.w1).toBe("2026-12-14");
    expect(nextFortnight([], "2026-11-23")).toBeNull();
  });
});

describe("IB H lessons before the Paper 3 mock", () => {
  test("slots before a dated Paper 3 mock are counted from today", () => {
    // mock dated 2026-12-21: 8 slots from 23 Nov
    const base = ibWorld();
    const w = { ...base, items: [...base.items, mock("2026-12-21")] };
    expect(
      slotsBeforeAssessment(sequence(w), w.slots, "IB H", "m3", "2026-11-23"),
    ).toBe(8);
    expect(
      slotsBeforeAssessment(sequence(w), w.slots, "IB H", "m3", "2026-12-01"),
    ).toBe(4);
  });

  test("an undated mock gives null", () => {
    const base = ibWorld();
    const w = { ...base, items: [...base.items, mock(null)] };
    expect(
      slotsBeforeAssessment(sequence(w), w.slots, "IB H", "m3", "2026-11-23"),
    ).toBeNull();
  });

  test("an item that is not one of the plan's assessments gives null", () => {
    expect(
      slotsBeforeAssessment(
        args.snapshot,
        args.slots,
        "IB H",
        "h1",
        "2026-11-23",
      ),
    ).toBeNull();
  });
});
