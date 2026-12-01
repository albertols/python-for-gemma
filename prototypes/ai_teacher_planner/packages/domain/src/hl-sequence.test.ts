import { ibWorld, paceWorld, withDisruptions } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { coreFinish } from "./hl.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import { type ChangePlan, previewChange } from "./reflow.ts";
import { diffSnapshots, freshOnHead, isUpToDate } from "./revisions.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import type { Disruption, Slot } from "./slots.ts";

// Task 4.2: the HL group (IB H) is planned slot by slot with the first topic in
// her HL order that is eligible on that date, from the core group's (IB S) plan.

const slotOrder = (w: PlanInputs) => {
  const at = new Map(
    [...w.slots]
      .sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : a.period - b.period,
      )
      .map((s, i) => [s.key, i]),
  );
  return (key: string | null) => (key === null ? -1 : (at.get(key) ?? -1));
};

/** The lessons the plan puts in IB H's slots, spare lessons left out, in slot order. */
const hlPlan = (w: PlanInputs = ibWorld(), s: PlanSnapshot = sequence(w)) => {
  const order = slotOrder(w);
  return s.placements
    .filter(
      (p) =>
        p.groupId === "IB H" &&
        p.slotKey !== null &&
        p.state === "planned" &&
        p.mergedInto === null &&
        !p.lessonId.startsWith("flex:"),
    )
    .sort((a, b) => order(a.slotKey) - order(b.slotKey))
    .map((p) => [p.lessonId, p.slotKey]);
};

/** The lesson in a slot (a merged pair's first lesson), or undefined. */
const lessonAt = (s: PlanSnapshot, slotKey: string) =>
  s.placements.find((p) => p.slotKey === slotKey && p.mergedInto === null)
    ?.lessonId;

const withPin = (
  w: PlanInputs,
  pin: { lessonId: string; slotKey: string },
): PlanInputs => ({
  ...w,
  pins: [...w.pins, { id: "pin1", groupId: "IB H", kind: "slot", ...pin }],
});

const withItem = (
  w: PlanInputs,
  id: string,
  patch: Partial<SowItem>,
): PlanInputs => ({
  ...w,
  items: w.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
});

const withItems = (w: PlanInputs, more: SowItem[]): PlanInputs => ({
  ...w,
  items: [...w.items, ...more],
});

const hlAssessment = (
  id: string,
  order: number,
  slotUse: "whole" | "in-lesson",
): SowItem => ({
  id,
  courseId: "ib-business",
  order,
  kind: "assessment",
  title: id,
  lessons: 0,
  track: "hl",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: {
    date: null,
    type: "mock",
    marks: null,
    durationMinutes: null,
    slotUse,
    status: "planned",
    covers: [],
  },
  provenance: TEACHER,
});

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

const PLAN = [
  ["h2#1", "IB H|2026-11-23|1"],
  ["h2#2", "IB H|2026-11-23|2"],
  ["p3#1", "IB H|2026-11-30|1"],
  ["p3#2", "IB H|2026-11-30|2"],
  ["p3#3", "IB H|2026-12-07|1"],
  ["p3#4", "IB H|2026-12-07|2"],
  ["h1#1", "IB H|2026-12-14|1"],
  ["h1#2", "IB H|2026-12-14|2"],
];

describe("sequencing the HL track", () => {
  test("the HL plan takes what is eligible, in her order", () =>
    expect(hlPlan()).toEqual(PLAN));

  test("slots with nothing eligible and nothing left are spare lessons", () => {
    const s = sequence(ibWorld());
    expect(lessonAt(s, "IB H|2026-12-21|1")).toMatch(/^flex:IB H:/);
    expect(lessonAt(s, "IB H|2026-12-21|2")).toMatch(/^flex:IB H:/);
    // numbered by the window's checkpoint, as every spare lesson is
    expect(lessonAt(s, "IB H|2026-12-21|1")).toBe("flex:IB H:cp:block:T1b#1");
    expect(lessonAt(s, "IB H|2026-12-21|2")).toBe("flex:IB H:cp:block:T1b#2");
    expect(s.overflow.filter((o) => o.groupId === "IB H")).toEqual([]);
    expect(s.conflicts.filter((c) => c.kind === "hl-prerequisite")).toEqual([]);
  });

  test("an item in progress is finished before a newly eligible one starts", () => {
    // k1 at one lesson: k2 finishes on 3 Dec, so h1 (first in her order) is
    // eligible on 7 Dec. p3, started on 30 Nov, keeps 7 Dec; h1 waits for 14 Dec.
    const w = withItem(ibWorld(), "k1", { lessons: 1 });
    expect(coreFinish(sequence(w), w.slots, "IB S", w.items).k2?.slotKey).toBe(
      "IB S|2026-12-03|1",
    );
    expect(hlPlan(w)).toEqual(PLAN);
  });

  test("scenario 10: an HL topic pinned before its prerequisite finishes is flagged", () => {
    const s = sequence(
      withPin(ibWorld(), { lessonId: "h1#1", slotKey: "IB H|2026-11-30|1" }),
    );
    expect(s.conflicts).toContainEqual({
      kind: "hl-prerequisite",
      groupId: "IB H",
      lessonId: "h1#1",
      prerequisiteItemId: "k2",
      finishesOn: "2026-12-09",
    });
    expect(lessonAt(s, "IB H|2026-11-30|1")).toBe("h1#1"); // her pin is kept, and flagged
    expect(lessonAt(s, "IB H|2026-11-30|2")).toBe("p3#1");
    expect(lessonAt(s, "IB H|2026-12-14|1")).toBe("p3#4");
    expect(lessonAt(s, "IB H|2026-12-14|2")).toBe("h1#2");
  });

  test("a pin on a slot where its topic is eligible is not flagged", () => {
    const s = sequence(
      withPin(ibWorld(), { lessonId: "h1#1", slotKey: "IB H|2026-12-21|1" }),
    );
    expect(lessonAt(s, "IB H|2026-12-21|1")).toBe("h1#1");
    expect(s.conflicts.filter((c) => c.kind === "hl-prerequisite")).toEqual([]);
  });

  test("a frozen HL lesson that is not eligible on its slot is flagged, and stays", () => {
    // h1#1 pinned on today's lesson is accepted; then the pin is removed: the
    // lesson is frozen (today is in the horizon), so it stays and is flagged.
    const pinned = withPin(ibWorld(), {
      lessonId: "h1#1",
      slotKey: "IB H|2026-11-23|1",
    });
    const head = sequence(pinned);
    const s = sequence({ ...ibWorld(), previous: head });
    expect(lessonAt(s, "IB H|2026-11-23|1")).toBe("h1#1");
    expect(s.conflicts).toContainEqual({
      kind: "hl-prerequisite",
      groupId: "IB H",
      lessonId: "h1#1",
      prerequisiteItemId: "k2",
      finishesOn: "2026-12-09",
    });
  });

  test("when IB S loses a lesson, the HL topic that depended on it moves later and the preview shows it", () => {
    const w = ibWorld();
    const head = sequence(w);
    const finishOf = (x: PlanInputs, s: PlanSnapshot) =>
      coreFinish(s, x.slots, "IB S", x.items).k2?.date;
    const preview = (keys: string[]) => {
      const after = withDisruptions(w, keys.map(cancel));
      const plan: ChangePlan = {
        planId: "ib-business",
        baseRevisionId: "r1",
        head,
        inputsBefore: w,
        inputsAfter: after,
      };
      const p = previewChange({
        change: {
          kind: "add-disruption",
          input: {
            scope: "groups",
            groupIds: ["IB S"],
            from: "2026-12-02",
            to: "2026-12-09",
            periods: null,
            reason: "Cancelled",
          },
          coverChoices: [],
        },
        plans: [plan],
      });
      return { after, proposal: p.proposals[0] };
    };

    // one lesson lost: k2 now finishes on 10 Dec; h1 is still on 14 Dec
    const one = preview(["IB S|2026-12-03|1"]);
    const oneCandidate = one.proposal?.candidate;
    if (!oneCandidate) throw new Error("no proposal");
    expect(finishOf(one.after, oneCandidate)).toBe("2026-12-10");
    expect(lessonAt(oneCandidate, "IB H|2026-12-14|1")).toBe("h1#1");
    expect(lessonAt(oneCandidate, "IB H|2026-12-14|2")).toBe("h1#2");
    expect(
      one.proposal?.diff.entries.filter((e) => e.groupId === "IB H"),
    ).toEqual([]);

    // every IB S lesson on 2, 3 and 9 Dec lost: k2 finishes on 17 Dec, so h1
    // moves to 21 Dec, 14 Dec becomes two spare lessons, and the diff lists h1
    const four = preview([
      "IB S|2026-12-02|5",
      "IB S|2026-12-03|1",
      "IB S|2026-12-03|2",
      "IB S|2026-12-09|5",
    ]);
    const candidate = four.proposal?.candidate;
    if (!candidate) throw new Error("no proposal");
    expect(finishOf(four.after, candidate)).toBe("2026-12-17");
    expect(lessonAt(candidate, "IB H|2026-12-14|1")).toMatch(/^flex:IB H:/);
    expect(lessonAt(candidate, "IB H|2026-12-14|2")).toMatch(/^flex:IB H:/);
    expect(lessonAt(candidate, "IB H|2026-12-21|1")).toBe("h1#1");
    expect(lessonAt(candidate, "IB H|2026-12-21|2")).toBe("h1#2");
    expect(
      four.proposal?.diff.entries
        .filter((e) => e.groupId === "IB H")
        .map((e) => [e.lessonId, e.change, e.from, e.to]),
    ).toEqual([
      ["h1#1", "moved", "IB H|2026-12-14|1", "IB H|2026-12-21|1"],
      ["h1#2", "moved", "IB H|2026-12-14|2", "IB H|2026-12-21|2"],
    ]);
    // unpinned lessons simply move: only pins and frozen lessons are flagged
    expect(
      candidate.conflicts.filter((c) => c.kind === "hl-prerequisite"),
    ).toEqual([]);
  });

  test("the core plan is the same with or without an HL group", () => {
    const w = ibWorld();
    const without: PlanInputs = {
      ...w,
      groups: w.groups.filter((g) => g.id !== "IB H"),
      positions: w.positions.filter((p) => p.groupId !== "IB H"),
    };
    const core = (s: PlanSnapshot) => ({
      placements: s.placements.filter((p) => p.groupId === "IB S"),
      overflow: s.overflow.filter((o) => o.groupId === "IB S"),
      conflicts: s.conflicts.filter(
        (c) => "groupId" in c && c.groupId === "IB S",
      ),
    });
    expect(core(sequence(w))).toEqual(core(sequence(without)));
  });

  test("an IAL plan, with no HL group, is unchanged by this task", () => {
    // FNV-1a of the paceWorld snapshot, recorded on 3502b3a before the HL fill
    const fnv1a = (text: string) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h.toString(16);
    };
    expect(fnv1a(JSON.stringify(sequence(paceWorld())))).toBe("65c212be");
  });

  test("an accepted IB plan is up to date when nothing changed: frozen HL lessons leave the fill as it was", () => {
    const w = ibWorld();
    const head = sequence(w);
    const fresh = freshOnHead(w, head);
    expect(hlPlan(w, fresh)).toEqual(PLAN);
    expect(
      isUpToDate({ head, fresh, slots: w.slots, flexEdits: w.flexEdits }),
    ).toBe(true);
    expect(diffSnapshots(head, fresh, w.slots).entries).toEqual([]);
  });

  test("a topic in progress before the replan is finished first: the accepted plan stays up to date on later days", () => {
    // p3 at 6 lessons: the head (23 Nov) has p3 on 30 Nov, 7 Dec and 14 Dec, h1 on 21 Dec.
    // Replanned on 7 Dec (7 Dec frozen) or 8 Dec (7 Dec assumed), p3 is in
    // progress from its history and frozen rows, so h1 does not cut in on 14 Dec.
    const w = withItem(ibWorld(), "p3", { lessons: 6 });
    const head = sequence(w);
    expect(lessonAt(head, "IB H|2026-12-14|1")).toBe("p3#5");
    expect(lessonAt(head, "IB H|2026-12-21|1")).toBe("h1#1");
    for (const today of ["2026-12-07", "2026-12-08"]) {
      const later = { ...w, today };
      const fresh = freshOnHead(later, head);
      expect(lessonAt(fresh, "IB H|2026-12-14|1")).toBe("p3#5");
      expect(lessonAt(fresh, "IB H|2026-12-14|2")).toBe("p3#6");
      expect(lessonAt(fresh, "IB H|2026-12-21|1")).toBe("h1#1");
      expect(
        isUpToDate({
          head,
          fresh,
          slots: later.slots,
          flexEdits: later.flexEdits,
        }),
      ).toBe(true);
    }
  });

  test("a pin is never the topic in progress", () => {
    // h2 also needs k2, and her pin puts h2#1 on 7 Dec P2. The head: p3#5 on
    // 7 Dec P1, p3#6 and h1#1 on 14 Dec, h1#2 and h2#2 on 21 Dec. Replanned on
    // 7 Dec, the latest HL lesson before the fill is the frozen pin h2#1; it
    // does not count, so p3 (frozen p3#5) is in progress and 14 Dec P1 stays p3#6.
    const w = withPin(
      withItem(withItem(ibWorld(), "p3", { lessons: 6 }), "h2", {
        prerequisites: ["k2"],
      }),
      { lessonId: "h2#1", slotKey: "IB H|2026-12-07|2" },
    );
    const head = sequence(w);
    expect(lessonAt(head, "IB H|2026-12-07|1")).toBe("p3#5");
    expect(lessonAt(head, "IB H|2026-12-14|1")).toBe("p3#6");
    expect(lessonAt(head, "IB H|2026-12-14|2")).toBe("h1#1");
    expect(lessonAt(head, "IB H|2026-12-21|2")).toBe("h2#2");
    const later = { ...w, today: "2026-12-07" };
    const fresh = freshOnHead(later, head);
    expect(lessonAt(fresh, "IB H|2026-12-14|1")).toBe("p3#6");
    expect(
      isUpToDate({
        head,
        fresh,
        slots: later.slots,
        flexEdits: later.flexEdits,
      }),
    ).toBe(true);
  });
});

describe("her decisions on IB H lessons", () => {
  test("homework on an IB H lesson frees its slot for the next eligible topic", () => {
    const w: PlanInputs = {
      ...ibWorld(),
      homework: [{ groupId: "IB H", lessonId: "h2#1" }],
    };
    const s = sequence(w);
    expect(
      s.placements.find((p) => p.groupId === "IB H" && p.lessonId === "h2#1"),
    ).toMatchObject({ state: "homework", slotKey: null });
    expect(hlPlan(w, s)).toEqual([
      ["h2#2", "IB H|2026-11-23|1"],
      ["p3#1", "IB H|2026-11-23|2"],
      ["p3#2", "IB H|2026-11-30|1"],
      ["p3#3", "IB H|2026-11-30|2"],
      ["p3#4", "IB H|2026-12-07|1"],
      ["h1#1", "IB H|2026-12-14|1"],
      ["h1#2", "IB H|2026-12-14|2"],
    ]);
    expect(lessonAt(s, "IB H|2026-12-07|2")).toMatch(/^flex:IB H:/);
  });

  test("a cover swap of an IB H lesson places it once, under cover, and the fill flows on", () => {
    const slot = "IB H|2026-11-30|1";
    const base = ibWorld();
    const w: PlanInputs = {
      ...base,
      slots: base.slots.map((s) =>
        s.key === slot ? { ...s, status: "cover" as const } : s,
      ),
      coverChoices: [{ slotKey: slot, choice: "swap", swapLessonId: "p3#4" }],
    };
    const s = sequence(w);
    const p34 = s.placements.filter(
      (p) => p.groupId === "IB H" && p.lessonId === "p3#4",
    );
    expect(p34).toEqual([
      expect.objectContaining({ slotKey: slot, viaCover: true, pinned: false }),
    ]);
    expect(hlPlan(w, s)).toEqual([
      ["h2#1", "IB H|2026-11-23|1"],
      ["h2#2", "IB H|2026-11-23|2"],
      ["p3#4", slot],
      ["p3#1", "IB H|2026-11-30|2"],
      ["p3#2", "IB H|2026-12-07|1"],
      ["p3#3", "IB H|2026-12-07|2"],
      ["h1#1", "IB H|2026-12-14|1"],
      ["h1#2", "IB H|2026-12-14|2"],
    ]);
  });
});

describe("what the HL fill does around its rules", () => {
  test("an HL topic whose prerequisite is not in the plan is never placed, and overflows at the final content checkpoint", () => {
    const w = withItem(ibWorld(), "k2", { lessons: 400 });
    const s = sequence(w);
    expect(hlPlan(w, s).map(([id]) => id)).not.toContain("h1#1");
    expect(s.overflow).toContainEqual({
      checkpointId: "cp:revision",
      groupId: "IB H",
      lessonIds: ["h1#1", "h1#2"],
    });
  });

  test("IB S already past k2: h1 is taught first, on 23 November", () => {
    const w: PlanInputs = {
      ...ibWorld(),
      positions: ibWorld().positions.map((p) =>
        p.groupId === "IB S" ? { ...p, nextLessonId: "k3#1" } : p,
      ),
    };
    expect(hlPlan(w).slice(0, 2)).toEqual([
      ["h1#1", "IB H|2026-11-23|1"],
      ["h1#2", "IB H|2026-11-23|2"],
    ]);
  });

  test("a topic available from 7 December is not taken before it", () => {
    const w = withItem(ibWorld(), "p3", { availableFrom: "2026-12-07" });
    const s = sequence(w);
    expect(lessonAt(s, "IB H|2026-11-30|1")).toMatch(/^flex:IB H:/);
    expect(lessonAt(s, "IB H|2026-11-30|2")).toMatch(/^flex:IB H:/);
    expect(hlPlan(w, s)).toEqual([
      ["h2#1", "IB H|2026-11-23|1"],
      ["h2#2", "IB H|2026-11-23|2"],
      ["p3#1", "IB H|2026-12-07|1"],
      ["p3#2", "IB H|2026-12-07|2"],
      ["p3#3", "IB H|2026-12-14|1"],
      ["p3#4", "IB H|2026-12-14|2"],
      ["h1#1", "IB H|2026-12-21|1"],
      ["h1#2", "IB H|2026-12-21|2"],
    ]);
  });

  test("a merged pair is one entry and takes one slot", () => {
    const w: PlanInputs = {
      ...ibWorld(),
      merges: [{ id: "m1", groupId: "IB H", first: "h2#1", second: "h2#2" }],
    };
    const s = sequence(w);
    expect(
      s.placements.find((p) => p.lessonId === "h2#2" && p.groupId === "IB H"),
    ).toMatchObject({ slotKey: "IB H|2026-11-23|1", mergedInto: "h2#1" });
    expect(hlPlan(w, s)).toEqual([
      ["h2#1", "IB H|2026-11-23|1"],
      ["p3#1", "IB H|2026-11-23|2"],
      ["p3#2", "IB H|2026-11-30|1"],
      ["p3#3", "IB H|2026-11-30|2"],
      ["p3#4", "IB H|2026-12-07|1"],
      ["h1#1", "IB H|2026-12-14|1"],
      ["h1#2", "IB H|2026-12-14|2"],
    ]);
    expect(lessonAt(s, "IB H|2026-12-07|2")).toMatch(/^flex:IB H:/);
  });

  test("an undated whole-slot HL assessment comes once every HL topic before it in her order is placed", () => {
    // her order: h1, h2, the mock, p3. h1 is placed on 14 Dec, so the mock takes 21 Dec P1.
    const w = withItems(ibWorld(), [hlAssessment("m3", 5.5, "whole")]);
    const s = sequence(w);
    expect(s.assessments).toContainEqual({
      groupId: "IB H",
      itemId: "m3",
      slotKey: "IB H|2026-12-21|1",
      slotUse: "whole",
    });
    expect(hlPlan(w, s)).toEqual(PLAN);
    expect(lessonAt(s, "IB H|2026-12-21|2")).toMatch(/^flex:IB H:/);
  });

  test("an undated in-lesson HL assessment sits in the lesson the fill placed before it", () => {
    // in scheme order the lesson before it would be h2#2 on 23 Nov; it waits for h1, taught on 14 Dec
    const w = withItems(ibWorld(), [hlAssessment("q1", 5.5, "in-lesson")]);
    const s = sequence(w);
    expect(s.assessments).toContainEqual({
      groupId: "IB H",
      itemId: "q1",
      slotKey: "IB H|2026-12-14|2",
      slotUse: "in-lesson",
    });
    expect(hlPlan(w, s)).toEqual(PLAN);
  });

  test("an HL-only dated assessment does not rename IB S's spare lessons", () => {
    const mock = {
      ...hlAssessment("m3", 7, "whole"),
      assessment: {
        ...(hlAssessment("m3", 7, "whole").assessment as NonNullable<
          SowItem["assessment"]
        >),
        date: "2026-12-21",
      },
    };
    const w = withItems(ibWorld(), [mock]);
    const s = sequence(w);
    const spares = (x: PlanSnapshot) =>
      x.placements
        .filter((p) => p.groupId === "IB S" && p.lessonId.startsWith("flex:"))
        .map((p) => [p.lessonId, p.slotKey]);
    expect(spares(s)).toEqual(spares(sequence(ibWorld())));
    // the mock is still a course-wide checkpoint, and anchors on IB H's 21 Dec P1
    expect(s.checkpoints.map((c) => c.id)).toContain("cp:m3");
    expect(s.assessments).toContainEqual({
      groupId: "IB H",
      itemId: "m3",
      slotKey: "IB H|2026-12-21|1",
      slotUse: "whole",
    });
    expect(hlPlan(w, s)).toEqual(PLAN);
  });

  test("with two HL groups the HL set is planned on the pace line as before", () => {
    const w = ibWorld();
    const ibH = w.groups.find((g) => g.id === "IB H");
    if (!ibH) throw new Error("no IB H");
    const twin = (s: Slot): Slot => ({
      ...s,
      groupId: "IB H2",
      key: s.key.replace("IB H|", "IB H2|"),
    });
    const two: PlanInputs = {
      ...w,
      groups: [...w.groups, { ...ibH, id: "IB H2" }],
      slots: [
        ...w.slots,
        ...w.slots.filter((s) => s.groupId === "IB H").map(twin),
      ],
      positions: [
        ...w.positions,
        {
          groupId: "IB H2",
          nextLessonId: "h1#1",
          doneItemIds: [],
          asOf: w.today,
        },
      ],
    };
    const s = sequence(two);
    // no eligibility on the pace line: h1 comes first, in scheme order
    expect(lessonAt(s, "IB H|2026-11-23|1")).toBe("h1#1");
    expect(lessonAt(s, "IB H2|2026-11-23|1")).toBe("h1#1");
  });
});
