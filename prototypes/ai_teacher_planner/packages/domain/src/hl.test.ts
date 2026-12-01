import {
  ibWorld,
  SEED_TERMS,
  SEED_TIMETABLE,
  syntheticRows,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { toCalendarDays } from "./calendar.ts";
import { coreFinish, coreFinishOf, eligibleAt, hlStatus } from "./hl.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { type SowItem, validateScheme } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import { buildSlots, type Slot } from "./slots.ts";

const finishOf = (w: PlanInputs, s: PlanSnapshot = sequence(w)) =>
  coreFinish(s, w.slots, "IB S", w.items);

const statusesOn = (on: string, w: PlanInputs, s: PlanSnapshot = sequence(w)) =>
  hlStatus({
    on,
    items: w.items,
    snapshot: s,
    slots: w.slots,
    coreGroupId: "IB S",
    hlGroupId: "IB H",
  });

const statusOf = (
  itemId: string,
  on: string,
  w: PlanInputs,
  s?: PlanSnapshot,
) => {
  const found = statusesOn(on, w, s).find((x) => x.itemId === itemId);
  if (!found) throw new Error(`no status for ${itemId}`);
  return found;
};

const slotOf = (w: PlanInputs, key: string): Slot => {
  const found = w.slots.find((s) => s.key === key);
  if (!found) throw new Error(`no slot ${key}`);
  return found;
};

const itemOf = (w: PlanInputs, id: string): SowItem => {
  const found = w.items.find((i) => i.id === id);
  if (!found) throw new Error(`no item ${id}`);
  return found;
};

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

describe("when a core item finishes in the core group's plan", () => {
  test("k2 finishes on 9 December in the core plan", () => {
    const finish = finishOf(ibWorld());
    expect(finish.k2).toMatchObject({ done: false, date: "2026-12-09" });
    expect(finish.k2?.slotKey).toBe("IB S|2026-12-09|5");
    expect(finish.k1).toEqual({
      done: false,
      slotKey: "IB S|2026-11-26|2",
      date: "2026-11-26",
    });
    expect(finish.k3?.slotKey).toBe("IB S|2026-12-16|5");
  });

  test("only core teaching items are listed", () => {
    expect(Object.keys(finishOf(ibWorld())).sort()).toEqual(["k1", "k2", "k3"]);
  });

  test("coreFinish reads the snapshot's placements, as coreFinishOf does", () => {
    const w = ibWorld();
    const s = sequence(w);
    expect(coreFinish(s, w.slots, "IB S", w.items)).toEqual(
      coreFinishOf(s.placements, w.slots, "IB S", w.items),
    );
  });

  test("an item whose lessons are all behind the group is done, with no slot", () => {
    const finish = finishOf(standingAt(ibWorld(), "IB S", "k3#1"));
    expect(finish.k1).toEqual({ done: true, slotKey: null, date: null });
    expect(finish.k2).toEqual({ done: true, slotKey: null, date: null });
    expect(finish.k3?.done).toBe(false);
  });

  test("an item with a lesson left unplaced has no finishing slot", () => {
    const finish = finishOf(withItem(ibWorld(), "k2", { lessons: 400 }));
    expect(finish.k2).toEqual({ done: false, slotKey: null, date: null });
    expect(finish.k1?.date).toBe("2026-11-26");
  });

  test("an item with no lessons is not in the plan", () => {
    const finish = finishOf(withItem(ibWorld(), "k2", { lessons: 0 }));
    expect(finish.k2).toEqual({ done: false, slotKey: null, date: null });
  });

  test("a merged second lesson counts at its first lesson's slot", () => {
    const w = {
      ...ibWorld(),
      merges: [{ id: "m", groupId: "IB S", first: "k2#3", second: "k2#4" }],
    };
    const s = sequence(w);
    expect(s.placements.find((p) => p.lessonId === "k2#4")?.mergedInto).toBe(
      "k2#3",
    );
    expect(finishOf(w, s).k2?.slotKey).toBe("IB S|2026-12-03|2");
    // a hand-made snapshot whose second lesson carries no slot of its own
    const bare = s.placements.map((p) =>
      p.lessonId === "k2#4" ? { ...p, slotKey: null } : p,
    );
    expect(coreFinishOf(bare, w.slots, "IB S", w.items).k2?.slotKey).toBe(
      "IB S|2026-12-03|2",
    );
  });

  test("an extra lesson of a core item is part of teaching it: the item finishes at its last lesson or extra", () => {
    const w = ibWorld();
    const s = sequence(w);
    const placements = [
      ...s.placements,
      {
        groupId: "IB S",
        lessonId: "x:k2#1",
        slotKey: "IB S|2026-12-16|5",
        state: "planned" as const,
        pinned: false,
        mergedInto: null,
        viaCover: false,
      },
    ];
    expect(coreFinishOf(placements, w.slots, "IB S", w.items).k2).toEqual({
      done: false,
      slotKey: "IB S|2026-12-16|5",
      date: "2026-12-16",
    });
    // her own lessons all behind her, but the extra is still to teach: not done
    const behind = placements.map((p) =>
      p.groupId === "IB S" && /^k2#/.test(p.lessonId)
        ? { ...p, state: "taught" as const }
        : p,
    );
    expect(coreFinishOf(behind, w.slots, "IB S", w.items).k2).toMatchObject({
      done: false,
      date: "2026-12-16",
    });
    const allTaught = behind.map((p) =>
      p.lessonId === "x:k2#1" ? { ...p, state: "taught" as const } : p,
    );
    expect(coreFinishOf(allTaught, w.slots, "IB S", w.items).k2).toEqual({
      done: true,
      slotKey: null,
      date: null,
    });
  });
});

describe("when an HL item can be taught", () => {
  test("on 23 November h2 is teachable, h1 unlocks on 14 December", () => {
    const w = ibWorld();
    expect(statusOf("h2", "2026-11-23", w)).toMatchObject({
      status: "teachable",
      unlocksOn: null,
      waitingFor: [],
      why: ["No prerequisites"],
    });
    expect(statusOf("h1", "2026-11-23", w)).toMatchObject({
      status: "unlocks",
      unlocksOn: "2026-12-14",
      waitingFor: [{ itemId: "k2", finishesOn: "2026-12-09" }],
      why: ["Needs k2, which IB S finishes on 9 December"],
    });
  });

  test("the statuses are the HL topics in her order; core items and assessments are left out", () => {
    const w = ibWorld();
    w.items.push({
      ...itemOf(w, "h2"),
      id: "m3",
      order: 7,
      kind: "assessment",
      lessons: 0,
      assessment: {
        date: "2026-12-21",
        type: "Mock",
        marks: 40,
        durationMinutes: 60,
        slotUse: "whole",
        status: "planned",
        covers: [],
      },
    });
    expect(statusesOn("2026-11-23", w).map((x) => x.itemId)).toEqual([
      "h1",
      "h2",
      "p3",
    ]);
  });

  test("on 14 December h1 is teachable and says when its prerequisite finished", () => {
    expect(statusOf("h1", "2026-12-14", ibWorld())).toMatchObject({
      status: "teachable",
      unlocksOn: null,
      waitingFor: [],
      why: ["Needs k2, which IB S finished on 9 December"],
    });
  });

  test("a prerequisite that finishes on the same day in an earlier period counts", () => {
    // IB H also teaches W2 Thursday P5; hk needs k1, which ends at IB S Thursday 26 Nov P2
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
        { ...itemOf(base, "h2"), id: "hk", order: 7, prerequisites: ["k1"] },
      ],
    };
    const s = sequence(w);
    const finish = finishOf(w, s);
    expect(finish.k1?.slotKey).toBe("IB S|2026-11-26|2");
    const p5 = slotOf(w, "IB H|2026-11-26|5");
    expect(eligibleAt(itemOf(w, "hk"), p5, finish)).toBe(true);
    // the same day before P2 does not count
    expect(eligibleAt(itemOf(w, "hk"), { ...p5, period: 1 }, finish)).toBe(
      false,
    );
    expect(eligibleAt(itemOf(w, "hk"), { ...p5, period: 2 }, finish)).toBe(
      false,
    );
    expect(statusOf("hk", "2026-11-24", w, s)).toMatchObject({
      status: "teachable",
    });
  });

  test("a prerequisite already taught counts as finished", () => {
    const w = standingAt(ibWorld(), "IB S", "k3#1");
    expect(
      eligibleAt(itemOf(w, "h1"), slotOf(w, "IB H|2026-11-23|1"), finishOf(w)),
    ).toBe(true);
    expect(statusOf("h1", "2026-11-23", w)).toMatchObject({
      status: "teachable",
      waitingFor: [],
      why: ["Needs k2, which IB S has taught"],
    });
  });

  test("a prerequisite that is not in the plan blocks the topic and says why", () => {
    // k2 given 400 lessons so it overflows
    const w = withItem(ibWorld(), "k2", { lessons: 400 });
    const h1 = statusOf("h1", "2026-11-23", w);
    expect(h1).toMatchObject({
      status: "blocked",
      unlocksOn: null,
      waitingFor: [{ itemId: "k2", finishesOn: null }],
    });
    expect(h1.why[0]).toContain("is not in the plan");
    expect(h1.why[0]).toBe("Needs k2, which is not in the plan");
  });

  test("a prerequisite that is no longer in the scheme blocks the topic too", () => {
    const w = withItem(ibWorld(), "h1", { prerequisites: ["gone"] });
    expect(statusOf("h1", "2026-11-23", w)).toMatchObject({
      status: "blocked",
      unlocksOn: null,
      waitingFor: [{ itemId: "gone", finishesOn: null }],
      why: ["Needs gone, which is not in the plan"],
    });
  });

  test("a prerequisite that finishes after the group's last HL lesson blocks the topic", () => {
    const w = ibWorld();
    const s = sequence(w);
    const slots = w.slots.filter(
      (x) => x.groupId !== "IB H" || x.date < "2026-12-08",
    );
    const h1 = hlStatus({
      on: "2026-11-23",
      items: w.items,
      snapshot: s,
      slots,
      coreGroupId: "IB S",
      hlGroupId: "IB H",
    }).find((x) => x.itemId === "h1");
    expect(h1).toMatchObject({
      status: "blocked",
      unlocksOn: null,
      waitingFor: [{ itemId: "k2", finishesOn: "2026-12-09" }],
      why: [
        "Needs k2, which IB S finishes on 9 December, after the last IB H lesson",
      ],
    });
  });

  test("availableFrom holds a topic back until its date", () => {
    // p3 available from 2026-12-07: not eligible on 30 Nov
    const w = withItem(ibWorld(), "p3", { availableFrom: "2026-12-07" });
    const finish = finishOf(w);
    const p3 = itemOf(w, "p3");
    expect(eligibleAt(p3, slotOf(w, "IB H|2026-11-30|1"), finish)).toBe(false);
    expect(eligibleAt(p3, slotOf(w, "IB H|2026-12-07|1"), finish)).toBe(true);
    expect(statusOf("p3", "2026-11-30", w)).toMatchObject({
      status: "unlocks",
      unlocksOn: "2026-12-07",
      waitingFor: [],
      why: ["Available from 7 December"],
    });
    expect(statusOf("p3", "2026-12-07", w)).toMatchObject({
      status: "teachable",
      why: ["No prerequisites"],
    });
  });

  test("a finished HL topic is done", () => {
    const w = standingAt(ibWorld(), "IB H", "h2#1");
    expect(statusOf("h1", "2026-11-23", w)).toEqual({
      itemId: "h1",
      status: "done",
      unlocksOn: null,
      waitingFor: [],
      why: ["All 2 lessons taught"],
    });
    expect(statusOf("h2", "2026-11-23", w).status).toBe("teachable");
  });

  test("a cancelled HL lesson is never the one a topic unlocks on", () => {
    // both IB H lessons on 14 Dec cancelled: the next usable one after 9 Dec is 21 Dec
    const w = ibWorld();
    w.slots = w.slots.map((x) =>
      x.key === "IB H|2026-12-14|1" || x.key === "IB H|2026-12-14|2"
        ? { ...x, status: "cancelled" }
        : x,
    );
    expect(statusOf("h1", "2026-11-23", w)).toMatchObject({
      status: "unlocks",
      unlocksOn: "2026-12-21",
    });
  });
});

describe("each group's own lesson counts", () => {
  test("an IB S override lowering k2 to 3 lessons makes k2 finish on its third lesson, and h1 unlock after it", () => {
    const w: PlanInputs = {
      ...ibWorld(),
      overrides: [{ groupId: "IB S", itemId: "k2", lessons: 3 }],
    };
    const s = sequence(w);
    expect(coreFinish(s, w.slots, "IB S", w.items, w.overrides).k2).toEqual({
      done: false,
      slotKey: "IB S|2026-12-03|2",
      date: "2026-12-03",
    });
    expect(
      coreFinishOf(s.placements, w.slots, "IB S", w.items, w.overrides).k2
        ?.slotKey,
    ).toBe("IB S|2026-12-03|2");
    const h1 = hlStatus({
      on: "2026-11-23",
      items: w.items,
      snapshot: s,
      slots: w.slots,
      coreGroupId: "IB S",
      hlGroupId: "IB H",
      overrides: w.overrides,
    }).find((x) => x.itemId === "h1");
    expect(h1).toMatchObject({
      status: "unlocks",
      unlocksOn: "2026-12-07",
      waitingFor: [{ itemId: "k2", finishesOn: "2026-12-03" }],
      why: ["Needs k2, which IB S finishes on 3 December"],
    });
    // without the overrides, k2#4 looks unplaced
    expect(statusOf("h1", "2026-11-23", w, s).status).toBe("blocked");
  });

  test("an IB H override counts for done", () => {
    const w: PlanInputs = {
      ...standingAt(ibWorld(), "IB H", "h2#1"),
      overrides: [{ groupId: "IB H", itemId: "h1", lessons: 1 }],
    };
    const h1 = hlStatus({
      on: "2026-11-23",
      items: w.items,
      snapshot: sequence(w),
      slots: w.slots,
      coreGroupId: "IB S",
      hlGroupId: "IB H",
      overrides: w.overrides,
    }).find((x) => x.itemId === "h1");
    expect(h1).toMatchObject({ status: "done", why: ["Its lesson is taught"] });
  });
});

describe("the order of the checks", () => {
  test("a finished HL topic is done even when its prerequisite is not in the plan", () => {
    const w = standingAt(
      withItem(ibWorld(), "k2", { lessons: 400 }),
      "IB H",
      "h2#1",
    );
    expect(statusOf("h1", "2026-11-23", w).status).toBe("done");
  });

  test("a prerequisite not in the plan blocks before availableFrom holds back", () => {
    const w = withItem(withItem(ibWorld(), "k2", { lessons: 400 }), "h1", {
      availableFrom: "2026-12-07",
    });
    expect(statusOf("h1", "2026-11-23", w)).toMatchObject({
      status: "blocked",
      why: ["Needs k2, which is not in the plan"],
    });
  });

  test("past the last HL lesson, a prerequisite already taught is not said to come late", () => {
    const w = standingAt(ibWorld(), "IB S", "k3#1");
    const s = sequence(w);
    const h1 = hlStatus({
      on: "2026-11-23",
      items: w.items,
      snapshot: s,
      slots: w.slots.filter((x) => x.groupId !== "IB H"),
      coreGroupId: "IB S",
      hlGroupId: "IB H",
    }).find((x) => x.itemId === "h1");
    expect(h1).toMatchObject({
      status: "blocked",
      unlocksOn: null,
      why: ["Needs k2, which IB S has taught", "No IB H lesson is left"],
    });
  });
});

describe("validateScheme and the prerequisite map", () => {
  test("ibWorld's scheme is valid", () => {
    expect(validateScheme(ibWorld().items)).toEqual([]);
  });

  test("a loop in the map is refused and named", () => {
    const items = ibWorld().items;
    const withLoop = items.map((i) =>
      i.id === "k1"
        ? { ...i, prerequisites: ["k2"] }
        : i.id === "k2"
          ? { ...i, prerequisites: ["k1"] }
          : i,
    );
    expect(validateScheme(withLoop)[0]).toMatch(/h1.*h1|loop/);
    expect(validateScheme(withLoop)).toEqual([
      "These topics need each other in a loop: k1, k2.",
    ]);
  });

  test("a longer loop is named once, in her order", () => {
    const items = ibWorld().items.map((i) =>
      i.id === "k1"
        ? { ...i, prerequisites: ["k3"] }
        : i.id === "k2"
          ? { ...i, prerequisites: ["k1"] }
          : i.id === "k3"
            ? { ...i, prerequisites: ["k2"] }
            : i,
    );
    expect(validateScheme(items)).toEqual([
      "These topics need each other in a loop: k1, k2, k3.",
    ]);
  });

  test("a topic that needs itself is refused", () => {
    const items = ibWorld().items.map((i) =>
      i.id === "k1" ? { ...i, prerequisites: ["k1"] } : i,
    );
    expect(validateScheme(items)).toEqual(['"k1" needs itself first.']);
  });

  test("a prerequisite on an HL topic is refused", () => {
    const items = ibWorld().items.map((i) =>
      i.id === "h1" ? { ...i, prerequisites: ["h2"] } : i,
    );
    expect(validateScheme(items)).toEqual([
      '"h1" needs "h2" first, and only core topics can be needed first.',
    ]);
  });

  test("a prerequisite on an assessment is refused", () => {
    const w = ibWorld();
    const items: SowItem[] = [
      ...w.items.map((i) =>
        i.id === "h1" ? { ...i, prerequisites: ["a1"] } : i,
      ),
      {
        ...itemOf(w, "k1"),
        id: "a1",
        order: 9,
        kind: "assessment",
        lessons: 0,
        assessment: {
          date: null,
          type: "Test",
          marks: 20,
          durationMinutes: null,
          slotUse: "whole",
          status: "planned",
          covers: [],
        },
      },
    ];
    expect(validateScheme(items)).toEqual([
      '"h1" needs "a1" first, and only core topics can be needed first.',
    ]);
  });

  test("HL topics that need each other are refused for needing an HL topic, not as a loop", () => {
    const items = ibWorld().items.map((i) =>
      i.id === "h1"
        ? { ...i, prerequisites: ["h2"] }
        : i.id === "h2"
          ? { ...i, prerequisites: ["h1"] }
          : i,
    );
    expect(validateScheme(items)).toEqual([
      '"h1" needs "h2" first, and only core topics can be needed first.',
      '"h2" needs "h1" first, and only core topics can be needed first.',
    ]);
  });
});
