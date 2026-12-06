import { ibWorld, paceWorld, ruleWorld, spreadWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { slotDate } from "./history.ts";
import { parseLessonId } from "./lessons.ts";
import {
  draftsOf,
  type LessonLogEntry,
  type Pin,
  type PlanInputs,
  type PlanSnapshot,
  spreadOf,
} from "./plan.ts";
import {
  acceptProposal,
  diffSnapshots,
  freshOnHead,
  headSnapshot,
  isUpToDate,
  neverPlaced,
  type PlanChain,
  planMetrics,
  propose,
  redo,
  sameExceptHistoryStates,
  snapshotKey,
  undo,
} from "./revisions.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";

const world = paceWorld();
const first = sequence(world);
const meta = (id: string) => ({ id, createdAt: "2026-11-09T09:00:00Z" });
const cancel = (w: PlanInputs, key: string): PlanInputs => {
  const slots = w.slots.map((s) =>
    s.key === key ? { ...s, status: "cancelled" as const } : s,
  );
  return { ...w, slots };
};
const exam = (date: string) => ({
  id: "x1",
  code: "WBS14 01",
  title: "Unit 4",
  date,
  session: "morning" as const,
  durationMinutes: 120,
  groupIds: ["13 1", "13 3", "13 5"],
  source: null,
});
const onChain = (snapshot: PlanSnapshot): PlanChain => ({
  planId: "ial-business-u4",
  headId: "r1",
  revisions: {
    r1: {
      id: "r1",
      planId: "ial-business-u4",
      parentId: null,
      label: "First plan",
      createdAt: "2026-11-09T09:00:00Z",
      snapshot,
    },
  },
});
const propose2 = (inputs: PlanInputs, head: PlanSnapshot | null = first) =>
  propose({
    planId: "ial-business-u4",
    baseRevisionId: head ? "r1" : null,
    head,
    inputs,
    label: "A change",
  });

describe("the diff", () => {
  test("the first proposal has no before and lists every planned lesson as added", () => {
    const p = propose({
      planId: "ial-business-u4",
      baseRevisionId: null,
      head: null,
      inputs: world,
      label: "First plan",
    });
    expect(p.before).toBeNull();
    expect(p.candidate).toEqual(first);
    // 3 groups x 12 lessons; spare lessons are counted in the metrics, not listed.
    expect(p.diff.entries).toHaveLength(36);
    expect(p.diff.entries.every((e) => e.change === "added")).toBe(true);
    expect(p.diff.changedByGroup).toEqual({
      "13 1": 12,
      "13 3": 12,
      "13 5": 12,
    });
  });

  test("cancelling a slot moves the lessons after it and marks the one that was hit", () => {
    const { diff } = propose2(cancel(world, "13 1|2026-11-18|2"));
    expect(diff.entries.find((e) => e.lessonId === "c2#2")).toMatchObject({
      change: "moved",
      from: "13 1|2026-11-18|2",
      to: "13 1|2026-11-20|6",
      hitByDisruption: true,
    });
    expect(diff.entries[0]?.hitByDisruption).toBe(true);
    expect(diff.entries.filter((e) => e.hitByDisruption)).toHaveLength(1);
    // The groups share one pace line, so 13 3 and 13 5 move too, but only 13 1 was hit.
    expect(
      diff.entries.filter((e) => e.groupId !== "13 1").length,
    ).toBeGreaterThan(0);
    expect(
      diff.entries.every((e) => e.groupId === "13 1" || !e.hitByDisruption),
    ).toBe(true);
    // c1 lessons are before the cancelled slot and never move.
    expect(diff.entries.some((e) => e.lessonId.startsWith("c1#"))).toBe(false);
    expect(diff.changedByGroup["13 1"]).toBe(
      diff.entries.filter((e) => e.groupId === "13 1").length,
    );
  });

  test("a lesson whose slot no longer exists is hit, marked as gone, and listed first", () => {
    // a correction made 18 Nov a day without lessons: 13 1's slot that day is not there at all
    const gone = "13 1|2026-11-18|2";
    const w = { ...world, slots: world.slots.filter((s) => s.key !== gone) };
    const { entries } = propose2(w).diff;
    expect(entries[0]).toMatchObject({
      groupId: "13 1",
      lessonId: "c2#2",
      from: gone,
      hitByDisruption: true,
      slotGone: true,
    });
    expect(entries.filter((e) => e.slotGone)).toHaveLength(1);
    // a cancelled slot is still there: hit, but not gone
    const cancelled = propose2(cancel(world, gone)).diff.entries[0];
    expect(cancelled).toMatchObject({ hitByDisruption: true, slotGone: false });
  });

  test("every hit lesson is listed before every other change, whatever the dates", () => {
    // 13 3 loses a slot on 24 Nov and 13 1 one on 7 Dec. Lessons that only shift in 13 3 and
    // 13 5 in between are dated before 13 1's hit lesson, but still come after it.
    const w = cancel(cancel(world, "13 3|2026-11-24|5"), "13 1|2026-12-07|5");
    const { entries } = propose2(w).diff;
    const hits = entries.filter((e) => e.hitByDisruption);
    expect(hits.map((e) => `${e.groupId} ${e.lessonId}`)).toEqual([
      "13 3 c3#1",
      "13 1 c4#2",
    ]);
    expect(entries.slice(0, 2)).toEqual(hits);
    const lastHit = slotDate(hits[1]?.to ?? "");
    expect(
      entries.slice(2).some((e) => slotDate(e.to ?? e.from ?? "") < lastHit),
    ).toBe(true);
  });

  test("entries after the hit one are in date order", () => {
    const { entries } = propose2(cancel(world, "13 1|2026-11-18|2")).diff;
    const dates = entries.map((e) => slotDate(e.to ?? e.from ?? ""));
    expect(dates.slice(1)).toEqual([...dates.slice(1)].sort());
  });

  test("history, pinned lessons and dated assessments never appear in a diff", () => {
    // history: a week later c1 lessons are assumed, and that is not a change.
    const later = propose2({ ...world, today: "2026-11-16" });
    const lessons = later.diff.entries.map((e) => e.lessonId);
    expect(lessons).not.toContain("c1#1");
    expect(
      later.candidate.placements.find((p) => p.lessonId === "c1#1"),
    ).toMatchObject({
      state: "assumed",
    });

    // pinned: a lesson pinned to one slot and then pinned to another is not listed.
    const pin = (slotKey: string): Pin => ({
      id: "p1",
      groupId: "13 1",
      lessonId: "c3#3",
      kind: "slot",
      slotKey,
    });
    const pinnedFirst = sequence({
      ...world,
      pins: [pin("13 1|2026-12-09|2")],
    });
    const repinned = propose2(
      { ...world, pins: [pin("13 1|2026-12-11|6")] },
      pinnedFirst,
    );
    const c33 = (s: PlanSnapshot) =>
      s.placements.find((p) => p.groupId === "13 1" && p.lessonId === "c3#3");
    expect(c33(pinnedFirst)).toMatchObject({
      slotKey: "13 1|2026-12-09|2",
      pinned: true,
    });
    expect(c33(repinned.candidate)).toMatchObject({
      slotKey: "13 1|2026-12-11|6",
      pinned: true,
    });
    expect(repinned.diff.entries.some((e) => e.lessonId === "c3#3")).toBe(
      false,
    );

    // dated assessment: cancelling a1's slot moves it, and the diff lists lessons only.
    const hit = propose2(cancel(world, "13 1|2026-11-27|6"));
    const a1 = (s: PlanSnapshot) =>
      s.assessments.find((a) => a.groupId === "13 1");
    expect(a1(hit.candidate)?.slotKey).not.toBe(a1(first)?.slotKey);
    expect(hit.diff.entries.some((e) => e.lessonId === "a1")).toBe(false);
    expect(hit.diff.entries.every((e) => !e.lessonId.startsWith("flex:"))).toBe(
      true,
    );
  });

  test("a past lesson later logged as skipped appears as a correction", () => {
    const log: LessonLogEntry[] = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "c1#3",
        slotKey: "13 1|2026-11-13|6",
        outcome: "skipped",
        recordedOn: "2026-11-20",
        note: null,
      },
    ];
    const { diff } = propose2({ ...world, today: "2026-11-20", log });
    const entry = diff.entries.find((e) => e.lessonId === "c1#3");
    expect(entry).toMatchObject({
      groupId: "13 1",
      change: "correction",
      from: "13 1|2026-11-13|6",
      to: "13 1|2026-11-25|2",
      fromState: "planned",
      toState: "skipped",
      hitByDisruption: false,
    });
    expect(diff.entries.filter((e) => e.lessonId === "c1#3")).toHaveLength(1);
    // c1#1 and c1#2 were only assumed: history, not listed.
    expect(diff.entries.some((e) => e.lessonId === "c1#1")).toBe(false);
  });

  test("a lesson count cut shows the lessons that left the plan as removed", () => {
    const items = world.items.map((i) =>
      i.id === "c4" ? { ...i, lessons: 0 } : i,
    );
    const { diff } = propose2({ ...world, items });
    const removed = diff.entries.filter((e) => e.change === "removed");
    expect(removed.map((e) => `${e.groupId} ${e.lessonId}`).sort()).toEqual(
      ["13 1", "13 3", "13 5"]
        .flatMap((g) => [`${g} c4#1`, `${g} c4#2`])
        .sort(),
    );
    expect(removed[0]).toMatchObject({ to: null, toState: null });
    expect(removed[0]?.from).not.toBeNull();
  });

  test("a lesson she took back from skipped is listed as state, and an assumed one that is now skipped as a correction", () => {
    const after: PlanSnapshot = {
      ...first,
      placements: first.placements.map((p) =>
        p.groupId === "13 1" && p.lessonId === "c3#1"
          ? { ...p, state: "assumed" }
          : p,
      ),
    };
    const before: PlanSnapshot = {
      ...first,
      placements: first.placements.map((p) =>
        p.groupId === "13 1" && p.lessonId === "c3#1"
          ? { ...p, state: "skipped" }
          : p,
      ),
    };
    // history that is now skipped is a correction; it is the only history change listed
    const live = diffSnapshots(after, before, world.slots);
    expect(live.entries).toHaveLength(1);
    expect(live.entries[0]).toMatchObject({
      change: "correction",
      from: "13 1|2026-11-23|5",
      fromState: "assumed",
      toState: "skipped",
    });
    const reversed = diffSnapshots(before, first, world.slots);
    expect(reversed.entries).toHaveLength(1);
    expect(reversed.entries[0]).toMatchObject({
      change: "state",
      fromState: "skipped",
      toState: "planned",
    });
  });

  test("an earlier answer she changes (skipped to taught) is a correction, and confirming an assumed lesson is not a change", () => {
    const slotKey = "13 1|2026-11-23|5";
    const withState = (state: "skipped" | "taught"): PlanSnapshot => ({
      ...first,
      placements: first.placements.map((p) =>
        p.groupId === "13 1" && p.lessonId === "c3#1" ? { ...p, state } : p,
      ),
    });
    const diff = diffSnapshots(
      withState("skipped"),
      withState("taught"),
      world.slots,
    );
    expect(diff.entries).toHaveLength(1);
    expect(diff.entries[0]).toMatchObject({
      groupId: "13 1",
      lessonId: "c3#1",
      change: "correction",
      from: slotKey,
      fromState: "skipped",
      toState: "taught",
    });
    // a confirmation of what was only assumed is not a change to the plan
    expect(
      diffSnapshots(
        {
          ...first,
          placements: first.placements.map((p) =>
            p.groupId === "13 1" && p.lessonId === "c3#1"
              ? { ...p, state: "assumed" }
              : p,
          ),
        },
        withState("taught"),
        world.slots,
      ).entries,
    ).toEqual([]);
  });

  test("identical snapshots give an empty diff", () =>
    expect(diffSnapshots(first, first, world.slots).entries).toEqual([]));
});

describe("the metrics", () => {
  test("metrics count placed and overflow per group, and say when the last content lesson is", () =>
    // `spare` is a whole-year count here (82 slots from 9 Nov, minus 12 lessons and 1 assessment, is 69 for 13 3 at HEAD), so it is not asserted
    expect(planMetrics(first, world.slots).perGroup["13 3"]).toMatchObject({
      placed: 12,
      overflow: 0,
      lastContentDate: "2026-12-10",
    }));

  test("spare counts the spare lessons of the whole plan outside the revision block; revision counts the block", () => {
    const flex = first.placements.filter(
      (p) => p.groupId === "13 3" && p.lessonId.startsWith("flex:"),
    );
    const block = flex.filter((p) => p.purpose === "revision").length;
    expect(flex.length - block).toBeGreaterThan(5);
    expect(block).toBeGreaterThan(0);
    expect(planMetrics(first, world.slots).perGroup["13 3"]).toMatchObject({
      spare: flex.length - block,
      revision: block,
    });
  });

  test("13 3 has 5 spare lessons dated before 23 December 2026", () => {
    const spare = first.placements.filter(
      (p) =>
        p.groupId === "13 3" &&
        p.lessonId.startsWith("flex:") &&
        slotDate(p.slotKey ?? "") < "2026-12-23",
    );
    expect(spare).toHaveLength(5);
    expect(spare.map((p) => p.slotKey).sort()).toEqual([
      "13 3|2026-11-26|4",
      "13 3|2026-12-15|5",
      "13 3|2026-12-17|3",
      "13 3|2026-12-17|4",
      "13 3|2026-12-22|5",
    ]);
  });

  test("the official exam is in the metrics", () => {
    const withExam = sequence({ ...world, exams: [exam("2027-06-01")] });
    expect(
      planMetrics(withExam, world.slots).perGroup["13 3"]?.officialExam,
    ).toEqual({
      code: "WBS14 01",
      date: "2027-06-01",
    });
    expect(
      planMetrics(first, world.slots).perGroup["13 3"]?.officialExam,
    ).toBeNull();
  });

  test("lessons after the official exam are counted for the proposal summary", () => {
    // An exam on 3 Dec: 13 3 has no lesson from that day, and its revision block (the last
    // two weeks before it, 24 and 26 Nov) takes 3 spare lessons. c1 and c2 fit before
    // that; c3 and c4 (6 lessons) are never placed, so they are the lessons after the exam.
    const early = propose2({ ...world, exams: [exam("2026-12-03")] }, null);
    const g = early.after.perGroup["13 3"];
    expect(g).toMatchObject({
      placed: 6,
      overflow: 6,
      officialExam: { code: "WBS14 01", date: "2026-12-03" },
    });
    expect(g ? g.placed + g.overflow : 0).toBe(12);
  });

  test("overflow counts a lesson once, however many checkpoints list it", () => {
    const listed: PlanSnapshot = {
      ...first,
      placements: first.placements.filter(
        (p) => !(p.groupId === "13 3" && p.lessonId === "c4#2"),
      ),
      overflow: [
        { checkpointId: "cp:a1", groupId: "13 3", lessonIds: ["c4#2", "c3#1"] },
        { checkpointId: "cp:block:T1b", groupId: "13 3", lessonIds: ["c4#2"] },
      ],
    };
    // c3#1 is listed late but is placed; c4#2 is listed twice and is never placed.
    expect(planMetrics(listed, world.slots).perGroup["13 3"]).toMatchObject({
      placed: 11,
      overflow: 1,
    });
    // the proposal names the same lessons it counts
    expect(neverPlaced(listed)).toEqual({ "13 3": ["c4#2"] });
    expect(neverPlaced(first)).toEqual({});
  });

  test("a skipped lesson that was not placed again is not placed", () => {
    const s: PlanSnapshot = {
      ...first,
      placements: first.placements.map((p) =>
        p.groupId === "13 3" && p.lessonId === "c1#1"
          ? { ...p, state: "skipped" }
          : p,
      ),
      overflow: [
        { checkpointId: "cp:a1", groupId: "13 3", lessonIds: ["c1#1"] },
      ],
    };
    expect(planMetrics(s, world.slots).perGroup["13 3"]).toMatchObject({
      placed: 11,
      overflow: 1,
    });
  });
});

describe("same except history states", () => {
  const later = sequence({ ...world, today: "2026-11-16", previous: first });
  test("sameExceptHistoryStates ignores a history state change and nothing else", () => {
    const changed = (
      fn: (p: PlanSnapshot["placements"][number]) => object,
    ) => ({
      ...later,
      placements: later.placements.map((p) => ({ ...p, ...fn(p) })),
    });
    const isC11 = (p: { groupId: string; lessonId: string }) =>
      p.groupId === "13 1" && p.lessonId === "c1#1";
    expect(later.placements.find(isC11)?.state).toBe("assumed");
    const taught = changed((p) => (isC11(p) ? { state: "taught" } : {}));
    expect(taught.placements.find(isC11)?.state).toBe("taught");
    expect(sameExceptHistoryStates(later, taught)).toBe(true);
    expect(snapshotKey(later)).not.toBe(snapshotKey(taught));

    const moved = changed((p) =>
      p.groupId === "13 1" && p.lessonId === "c3#1"
        ? { slotKey: "13 1|2026-12-21|5" }
        : {},
    );
    expect(sameExceptHistoryStates(later, moved)).toBe(false);
    const planned = changed((p) =>
      p.groupId === "13 1" && p.lessonId === "c3#1" ? { state: "assumed" } : {},
    );
    // a lesson that was still ahead of her becoming history is a real change
    expect(sameExceptHistoryStates(later, planned)).toBe(false);
    const todayChanged = { ...later, today: "2026-11-17" };
    expect(sameExceptHistoryStates(later, todayChanged)).toBe(false);
  });
});

describe("a skip is a real change", () => {
  test("sameExceptHistoryStates sees a lone skip: skipped is not just another history state", () => {
    const later = sequence({ ...world, today: "2026-11-16", previous: first });
    const isC11 = (p: { groupId: string; lessonId: string }) =>
      p.groupId === "13 1" && p.lessonId === "c1#1";
    expect(later.placements.find(isC11)?.state).toBe("assumed");
    const skipped = {
      ...later,
      placements: later.placements.map((p) =>
        isC11(p) ? { ...p, state: "skipped" as const } : p,
      ),
    };
    expect(sameExceptHistoryStates(later, skipped)).toBe(false);
    expect(sameExceptHistoryStates(skipped, later)).toBe(false);
    // and the other history states still count as the same
    const cover = {
      ...later,
      placements: later.placements.map((p) =>
        isC11(p) ? { ...p, state: "cover" as const } : p,
      ),
    };
    expect(sameExceptHistoryStates(later, cover)).toBe(true);
  });
});

describe("is the plan up to date", () => {
  const at = (today: string, over: Partial<PlanInputs> = {}) =>
    sequence({ ...world, today, previous: first, ...over });
  const check = (fresh: PlanSnapshot, slots = world.slots) =>
    isUpToDate({ head: first, fresh, slots, flexEdits: [] });
  const c11 = first.placements.find(
    (p) => p.groupId === "13 1" && p.lessonId === "c1#1",
  );

  test("a week later with nothing changed it is up to date: lessons in the past are only assumed", () => {
    expect(check(at("2026-11-16"))).toBe(true);
  });

  test("after the assessment date, marked sat or not, past spare lessons and checkpoints are not changes", () => {
    const items = world.items.map((i) =>
      i.assessment
        ? { ...i, assessment: { ...i.assessment, status: "sat" as const } }
        : i,
    );
    // every group has sat a1 by 2 Dec (13 3 on 1 Dec), and 13 3's spare lesson on
    // 26 Nov is in the past, so a new plan drops it
    expect(
      first.placements.some(
        (p) =>
          p.lessonId.startsWith("flex:13 3:cp:a1") &&
          slotDate(p.slotKey ?? "") < "2026-12-02",
      ),
    ).toBe(true);
    expect(check(at("2026-12-02", { items }))).toBe(true);
    // still planned, the past assessment is carried as history (M6 gate fix):
    // it has its slot, so it is no conflict; whether each group sat it is asked
    // in the check-in and stored as a sitting, which the plan never reads
    expect(check(at("2026-12-02"))).toBe(true);
  });

  test("a lesson logged as taught or cover keeps it up to date", () => {
    const log = (outcome: LessonLogEntry["outcome"]): LessonLogEntry[] => [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "c1#1",
        slotKey: c11?.slotKey ?? null,
        outcome,
        recordedOn: "2026-11-16",
        note: null,
      },
    ];
    expect(check(at("2026-11-16", { log: log("taught") }))).toBe(true);
    expect(check(at("2026-11-16", { log: log("cover") }))).toBe(true);
  });

  test("a lone skip makes it out of date", () => {
    const log: LessonLogEntry[] = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "c1#1",
        slotKey: c11?.slotKey ?? null,
        outcome: "skipped",
        recordedOn: "2026-11-16",
        note: null,
      },
    ];
    expect(check(at("2026-11-16", { log }))).toBe(false);
  });

  test("a head lesson on a slot that is no longer usable makes it out of date, even before a new plan moves it", () => {
    const fresh = at("2026-11-16");
    const ahead = first.placements.find(
      (p) => p.groupId === "13 1" && p.lessonId === "c3#1",
    );
    const cancelled = cancel(world, ahead?.slotKey ?? "");
    expect(check(fresh, cancelled.slots)).toBe(false);
    expect(
      check(at("2026-11-16", { slots: cancelled.slots }), cancelled.slots),
    ).toBe(false);
  });

  test("conflicts and absorbed buffer lessons are seen as of today: a missed deadline on a lesson now behind her is not a change", () => {
    // c3#1 must be taught by 10 Nov and is planned for 23 Nov: a not-after-missed conflict
    const pinned: PlanInputs = {
      ...world,
      pins: [
        {
          id: "na",
          groupId: "13 1",
          lessonId: "c3#1",
          kind: "not-after",
          date: "2026-11-10",
        },
      ],
    };
    const head = sequence(pinned);
    expect(head.conflicts).toEqual([
      expect.objectContaining({
        kind: "not-after-missed",
        lessonId: "c3#1",
        plannedDate: "2026-11-23",
      }),
    ]);
    const items = world.items.map((i) =>
      i.assessment
        ? { ...i, assessment: { ...i.assessment, status: "sat" as const } }
        : i,
    );
    // by 2 Dec c3#1 is in the past: a new plan says nothing about its deadline
    const fresh = sequence({
      ...pinned,
      items,
      today: "2026-12-02",
      previous: head,
    });
    expect(fresh.conflicts).toEqual([]);
    const ok = (h: PlanSnapshot, f: PlanSnapshot) =>
      isUpToDate({ head: h, fresh: f, slots: world.slots, flexEdits: [] });
    expect(ok(head, fresh)).toBe(true);
    // before the lesson, the deadline is still missed, and the conflict is the same in both
    const before = sequence({ ...pinned, today: "2026-11-16", previous: head });
    expect(before.conflicts).toEqual(head.conflicts);
    expect(ok(head, before)).toBe(true);

    // buffer lessons dropped before a checkpoint that is still ahead stay dropped a week later
    const withBuffer: PlanInputs = {
      ...world,
      items: [
        ...world.items,
        {
          ...(world.items.find((i) => i.id === "c2") as SowItem),
          id: "b1",
          kind: "buffer",
          order: 2.5,
          lessons: 4,
          title: "b1",
        },
      ],
    };
    const bufferHead = sequence(withBuffer);
    expect(bufferHead.absorbed.length).toBeGreaterThan(0);
    const weekLater = sequence({
      ...withBuffer,
      today: "2026-11-16",
      previous: bufferHead,
    });
    expect(weekLater.absorbed).toEqual(bufferHead.absorbed);
    expect(ok(bufferHead, weekLater)).toBe(true);
  });
});

describe("accept and undo", () => {
  test("accept sets the head and keeps the parent", () => {
    const chain = onChain(first);
    const p = propose2(cancel(world, "13 1|2026-11-18|2"));
    const out = acceptProposal(chain, p, meta("r2"));
    if (!out.ok) throw new Error("refused");
    expect(out.chain.headId).toBe("r2");
    expect(out.chain.revisions.r2).toMatchObject({
      id: "r2",
      planId: "ial-business-u4",
      parentId: "r1",
      label: "A change",
      createdAt: "2026-11-09T09:00:00Z",
    });
    expect(out.chain.revisions.r1).toBe(chain.revisions.r1);
    expect(headSnapshot(out.chain)).toEqual(p.candidate);
    expect(chain.headId).toBe("r1");
    expect(Object.keys(chain.revisions)).toEqual(["r1"]);
  });

  test("the first proposal on an empty chain is accepted", () => {
    const empty: PlanChain = {
      planId: "ial-business-u4",
      headId: null,
      revisions: {},
    };
    const out = acceptProposal(empty, propose2(world, null), meta("r1"));
    if (!out.ok) throw new Error("refused");
    expect(out.chain.revisions.r1?.parentId).toBeNull();
    expect(headSnapshot(out.chain)).toEqual(first);
    expect(headSnapshot(empty)).toBeNull();
  });

  test("accepting a proposal based on an older head is refused", () => {
    const old = propose2(cancel(world, "13 1|2026-11-18|2"));
    const accepted = acceptProposal(onChain(first), old, meta("r2"));
    if (!accepted.ok) throw new Error("refused");
    const chainWithNewerHead = accepted.chain;
    expect(acceptProposal(chainWithNewerHead, old, meta("r3"))).toEqual({
      ok: false,
      reason: "stale",
    });
    expect(
      acceptProposal(chainWithNewerHead, propose2(world, null), meta("r3")),
    ).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  test("undo returns to the parent and keeps the undone revision in the chain", () => {
    const p = propose2(cancel(world, "13 1|2026-11-18|2"));
    const accepted = acceptProposal(onChain(first), p, meta("r2"));
    if (!accepted.ok) throw new Error("refused");
    const undone = undo(accepted.chain);
    if (!undone.ok) throw new Error("refused");
    expect(undone.chain.headId).toBe("r1");
    expect(headSnapshot(undone.chain)).toEqual(first);
    expect(undone.chain.revisions.r2).toEqual(accepted.chain.revisions.r2);
    // a new proposal on the restored head is accepted, and branches from r1
    const again = acceptProposal(undone.chain, propose2(world), meta("r3"));
    if (!again.ok) throw new Error("refused");
    expect(again.chain.revisions.r3?.parentId).toBe("r1");
  });

  test("redo after undo puts back exactly the head she had", () => {
    const p = propose2(cancel(world, "13 1|2026-11-18|2"));
    const accepted = acceptProposal(onChain(first), p, meta("r2"));
    if (!accepted.ok) throw new Error("refused");
    const undone = undo(accepted.chain);
    if (!undone.ok) throw new Error("refused");
    const redone = redo(undone.chain, "r2");
    if (!redone.ok) throw new Error("refused");
    expect(redone.chain).toEqual(accepted.chain);
    expect(headSnapshot(redone.chain)).toEqual(p.candidate);
    // the chain given is never changed
    expect(undone.chain.headId).toBe("r1");
  });

  test("redo is refused once the head is no longer the undone revision's parent", () => {
    const accepted = acceptProposal(
      onChain(first),
      propose2(cancel(world, "13 1|2026-11-18|2")),
      meta("r2"),
    );
    if (!accepted.ok) throw new Error("refused");
    // not undone: the head is r2 itself
    expect(redo(accepted.chain, "r2")).toEqual({
      ok: false,
      reason: "not-undone",
    });
    const undone = undo(accepted.chain);
    if (!undone.ok) throw new Error("refused");
    // something newer was accepted after the undo
    const newer = acceptProposal(undone.chain, propose2(world), meta("r3"));
    if (!newer.ok) throw new Error("refused");
    expect(redo(newer.chain, "r2")).toEqual({
      ok: false,
      reason: "not-undone",
    });
    // a revision the chain does not have
    expect(redo(undone.chain, "r9")).toEqual({
      ok: false,
      reason: "not-undone",
    });
  });

  test("undo with one revision or none says there is nothing to undo", () => {
    expect(undo(onChain(first))).toEqual({
      ok: false,
      reason: "nothing-to-undo",
    });
    expect(undo({ planId: "p", headId: null, revisions: {} })).toEqual({
      ok: false,
      reason: "nothing-to-undo",
    });
  });
});

describe("snapshotKey", () => {
  test("key order does not matter and a changed value does", () => {
    const reordered = JSON.parse(
      JSON.stringify(first, (_k, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).reverse())
          : v,
      ),
    );
    expect(snapshotKey(reordered)).toBe(snapshotKey(first));
    const changed = { ...first, today: "2026-11-10" };
    expect(snapshotKey(changed)).not.toBe(snapshotKey(first));
    const swapped = { ...first, placements: [...first.placements].reverse() };
    expect(snapshotKey(swapped)).not.toBe(snapshotKey(first));
  });
});

// Task 2c.4: proposals, the up-to-date check and the metrics know the extra lessons.
describe("extra lessons (M2c)", () => {
  const w = spreadWorld();
  const s = sequence(w);
  const off = sequence({ ...w, spread: null });
  const GROUPS = ["13 1", "13 3", "13 5"];
  const isExtra = (id: string) => parseLessonId(id).kind === "extra";

  test("the diff lists each new extra with its number and reason", () => {
    const entries = diffSnapshots(off, s, w.slots).entries;
    expect(entries).toContainEqual(
      expect.objectContaining({
        groupId: "13 1",
        lessonId: "x:c28#1",
        change: "added",
        extra: { n: 1, of: 2, reason: "applies two invented models" },
      }),
    );
    expect(entries).toContainEqual(
      expect.objectContaining({
        groupId: "13 3",
        lessonId: "x:c29#2",
        change: "added",
        extra: {
          n: 2,
          of: 2,
          reason:
            "applies an invented matrix; set in most invented past papers",
        },
      }),
    );
    // 8 extras for each of the 3 groups, every one with its numbers; her lessons have none
    const extras = entries.filter((e) => isExtra(e.lessonId));
    expect(extras).toHaveLength(24);
    for (const e of extras) {
      expect(e.change).toBe("added");
      expect(e.extra).toBeDefined();
    }
    for (const e of entries.filter((x) => !isExtra(x.lessonId)))
      expect(e.extra).toBeUndefined();
  });

  test("a bigger buffer removes Topic 33 and Topic 34's extras in the diff", () => {
    const bigger = sequence(spreadWorld({ buffer: 4 }));
    const removed = diffSnapshots(s, bigger, w.slots).entries.filter((e) =>
      isExtra(e.lessonId),
    );
    const mix = { n: 1, of: 1, reason: "applies the invented mix" };
    expect(
      removed
        .map((e) => [e.groupId, e.lessonId, e.change, e.to, e.extra])
        .sort(
          (a, b) =>
            String(a[1]).localeCompare(String(b[1])) ||
            String(a[0]).localeCompare(String(b[0])),
        ),
    ).toEqual(
      ["x:c33#1", "x:c34#1"].flatMap((id) =>
        GROUPS.map((g) => [g, id, "removed", null, mix]),
      ),
    );
    // each removed one says where it was
    for (const e of removed)
      expect(e.from).toBe(
        s.placements.find(
          (p) => p.groupId === e.groupId && p.lessonId === e.lessonId,
        )?.slotKey,
      );
  });

  test("with Assessment 30 on 1 March, the diff names the extras held back, given and moved", () => {
    const h = sequence(spreadWorld({ a30: "2027-03-01" }));
    const entries = diffSnapshots(s, h, w.slots).entries;
    const find = (g: string, id: string) =>
      entries.find((e) => e.groupId === g && e.lessonId === id);
    expect(find("13 1", "x:c29#2")).toMatchObject({
      change: "removed",
      from: "13 1|2027-02-10|2",
      extra: {
        n: 2,
        of: 2,
        reason: "applies an invented matrix; set in most invented past papers",
      },
    });
    expect(find("13 1", "x:c31#1")).toMatchObject({
      change: "added",
      to: "13 1|2027-03-12|6",
      extra: { n: 1, of: 1, reason: "covers many invented points" },
    });
    expect(find("13 3", "x:c32#1")).toMatchObject({
      change: "moved",
      from: "13 3|2027-04-15|3",
      to: "13 3|2027-04-08|4",
      extra: { n: 1, of: 1, reason: "applies the invented mix" },
    });
    // Topic 28 keeps both extras on the same slots: not listed
    expect(find("13 1", "x:c28#1")).toBeUndefined();
  });

  test("time passing is not a change: on 14 Dec the plan of 30 Nov is up to date", () => {
    const fresh = sequence({ ...w, today: "2026-12-14", previous: s });
    // the budget fell and Topic 28 started: neither is a change by itself
    expect(spreadOf(fresh)?.budget).not.toBe(spreadOf(s)?.budget);
    expect(spreadOf(fresh)?.given[0]?.kept).toBe(true);
    expect(isUpToDate({ head: s, fresh, slots: w.slots, flexEdits: [] })).toBe(
      true,
    );
    for (const today of ["2027-01-11", "2027-02-01"])
      expect(
        isUpToDate({
          head: s,
          fresh: sequence({ ...w, today, previous: s }),
          slots: w.slots,
          flexEdits: [],
        }),
      ).toBe(true);
  });

  test("what the extras are, or what is held back, is a change", () => {
    const with4 = sequence({
      ...spreadWorld({ buffer: 4 }),
      today: "2026-12-14",
      previous: s,
    });
    expect(
      isUpToDate({ head: s, fresh: with4, slots: w.slots, flexEdits: [] }),
    ).toBe(false);
    const summary = spreadOf(s);
    if (summary === null) throw new Error("no summary");
    const held = {
      ...s,
      spread: {
        ...summary,
        heldBack: [
          {
            itemId: "c27",
            count: 1,
            guard: {
              kind: "assessment" as const,
              label: "Assessment 30",
              date: "2027-03-08",
            },
            groupIds: GROUPS,
          },
        ],
      },
    };
    expect(sameExceptHistoryStates(held, s)).toBe(false);
    const fewer = {
      ...s,
      spread: { ...summary, given: summary.given.slice(1) },
    };
    expect(sameExceptHistoryStates(fewer, s)).toBe(false);
    // the budget, the kept flag, the reason and the buffer warning are not compared
    const told = {
      ...s,
      spread: {
        ...summary,
        budget: 0,
        given: summary.given.map((g) => ({ ...g, kept: true, reason: "x" })),
        belowBuffer: [{ groupId: "13 3", spares: 1 }],
      },
    };
    expect(sameExceptHistoryStates(told, s)).toBe(true);
    // a missing summary equals null, and a summary is not null
    const { spread: _gone, ...stored } = off;
    expect(sameExceptHistoryStates(stored as PlanSnapshot, off)).toBe(true);
    expect(sameExceptHistoryStates({ ...s, spread: null }, s)).toBe(false);
  });

  test("metrics: spare lessons and extras apart", () => {
    const m = planMetrics(s, w.slots).perGroup;
    const was = planMetrics(off, w.slots).perGroup;
    expect(m["13 3"]).toMatchObject({ placed: 43, spare: 2, extra: 8 });
    for (const g of GROUPS) {
      // her scheme's lessons are as without extras
      expect(m[g]?.placed).toBe(was[g]?.placed);
      expect(m[g]?.extra).toBe(8);
      expect(was[g]?.extra).toBe(0);
    }
    expect(Object.fromEntries(GROUPS.map((g) => [g, m[g]?.spare]))).toEqual({
      "13 1": 6,
      "13 3": 2,
      "13 5": 4,
    });
    // the last content lesson is the last one taught, an extra included
    expect(m["13 3"]?.lastContentDate).toBe("2027-05-11");
  });

  test("metrics: an extra already taught is history, not counted as placed extra time", () => {
    const today = "2027-01-13";
    const later = sequence({ ...w, today, previous: s });
    const m = planMetrics(later, w.slots).perGroup;
    for (const g of GROUPS) {
      const ahead = later.placements.filter(
        (p) =>
          p.groupId === g &&
          isExtra(p.lessonId) &&
          p.state === "planned" &&
          p.slotKey !== null,
      ).length;
      expect(m[g]?.extra).toBe(ahead);
    }
    // 13 1 had both of Topic 28's extras on 8 and 11 Jan; 13 3 and 13 5 the first on 12 Jan
    expect(Object.fromEntries(GROUPS.map((g) => [g, m[g]?.extra]))).toEqual({
      "13 1": 6,
      "13 3": 7,
      "13 5": 7,
    });
    for (const g of GROUPS) expect(m[g]?.placed).toBe(43);
  });
});

describe("a plan stays up to date as days pass", () => {
  /** Every school day after the world's today that has a slot. */
  const laterDays = (w: PlanInputs) =>
    [...new Set(w.slots.map((s) => s.date))].filter((d) => d > w.today).sort();
  /** The world on `today`, with nothing changed. */
  const on = (w: PlanInputs, today: string): PlanInputs => ({ ...w, today });
  const upToDate = (w: PlanInputs, head: PlanSnapshot, today: string) => {
    const later = on(w, today);
    return isUpToDate({
      head,
      fresh: freshOnHead(later, head),
      slots: later.slots,
      flexEdits: later.flexEdits,
    });
  };
  /** paceWorld with no dated assessment: a dated one past its date is a conflict until she says it was sat. */
  const undatedOnly = (w: PlanInputs): PlanInputs => ({
    ...w,
    items: w.items.filter((i) => i.assessment?.date == null),
  });
  /**
   * Like her IAL plan: spare lessons in the T1b and T2a windows, the Year 13
   * mocks (18 to 29 Jan 2027) cancelled, and an undated in-lesson assessment
   * after c3 (in 13 1's lesson of 30 Nov).
   */
  const herLikeWorld = (): PlanInputs => {
    const w = undatedOnly(paceWorld());
    const groupIds = new Set(w.groups.map((g) => g.id));
    const c = w.items.find((i) => i.id === "c4") as SowItem;
    const quiz: SowItem = {
      ...c,
      id: "q1",
      kind: "assessment",
      lessons: 0,
      title: "q1",
      assessment: {
        date: null,
        type: "Quiz",
        marks: 10,
        durationMinutes: 15,
        slotUse: "in-lesson",
        status: "planned",
        covers: ["c3"],
      },
    };
    const items = [
      ...w.items.filter((i) => i.id !== "c4"),
      quiz,
      c,
      { ...c, id: "c5", title: "c5", lessons: 3 },
    ].map((i, n) => ({ ...i, order: n + 1 }));
    const slots = w.slots.map((s) =>
      groupIds.has(s.groupId) &&
      s.date >= "2027-01-18" &&
      s.date <= "2027-01-29"
        ? { ...s, status: "cancelled" as const }
        : s,
    );
    return { ...w, items, slots };
  };

  test("paceWorld: the accepted plan is up to date on every later day, though spare lessons renumber as earlier ones pass", () => {
    const w = undatedOnly(paceWorld());
    const head = sequence(w);
    const stale = laterDays(w).filter((d) => !upToDate(w, head, d));
    expect(stale).toEqual([]);
    // the spare numbers do restart in a new plan once earlier spares are behind her
    const fresh = freshOnHead(on(w, "2027-01-12"), head);
    const spareAt = (s: PlanSnapshot, key: string) =>
      s.placements.find((p) => p.slotKey === key)?.lessonId;
    expect(spareAt(head, "13 1|2027-01-15|6")).toBe("flex:13 1:cp:block:T2a#4");
    expect(spareAt(fresh, "13 1|2027-01-15|6")).toBe(
      "flex:13 1:cp:block:T2a#1",
    );
  });

  test("ibWorld: the accepted plan is up to date on every later day", () => {
    const w = ibWorld();
    const head = sequence(w);
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("a plan like hers (spares in two windows, a cancelled block, an undated in-lesson assessment) is up to date on every later day", () => {
    const w = herLikeWorld();
    const head = sequence(w);
    expect(head.assessments).toContainEqual({
      groupId: "13 1",
      itemId: "q1",
      slotKey: "13 1|2026-11-30|5",
      slotUse: "in-lesson",
    });
    const windows = new Set(
      head.placements
        .filter((p) => p.groupId === "13 1" && p.lessonId.startsWith("flex:"))
        .map((p) => p.lessonId.split("#")[0]),
    );
    expect(windows).toContain("flex:13 1:cp:block:T1b");
    expect(windows).toContain("flex:13 1:cp:block:T2a");
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("an undated assessment in a lesson behind her is not placed again; in a lesson she skipped it goes with the lesson", () => {
    const w = herLikeWorld();
    const head = sequence(w);
    const quizSlot = "13 1|2026-11-30|5";
    const lesson = head.placements.find(
      (p) => p.slotKey === quizSlot && !p.lessonId.startsWith("flex:"),
    );
    expect(lesson?.lessonId).toBe("c3#4");
    const today = "2026-12-01";
    const fresh = freshOnHead(on(w, today), head);
    // behind her for 13 1 (30 Nov): kept there as history, not placed again
    expect(fresh.assessments.filter((a) => a.itemId === "q1")).toEqual(
      head.assessments.filter((a) => a.itemId === "q1"),
    );
    expect(fresh.conflicts).toEqual([]);
    const log: LessonLogEntry[] = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "c3#4",
        slotKey: quizSlot,
        outcome: "skipped",
        recordedOn: today,
        note: null,
      },
    ];
    const skipped = freshOnHead({ ...on(w, today), log }, head);
    const again = skipped.placements.find(
      (p) =>
        p.groupId === "13 1" && p.lessonId === "c3#4" && p.state === "planned",
    );
    expect(again?.slotKey).toBeTruthy();
    expect(skipped.assessments).toContainEqual({
      groupId: "13 1",
      itemId: "q1",
      slotKey: again?.slotKey,
      slotUse: "in-lesson",
    });
  });

  test("a real change still makes it out of date: a spare lesson's slot cancelled, or a lesson skipped", () => {
    const w = undatedOnly(paceWorld());
    const head = sequence(w);
    const today = "2027-01-12";
    const spare = head.placements.find(
      (p) => p.slotKey === "13 1|2027-01-15|6",
    );
    expect(spare?.lessonId.startsWith("flex:")).toBe(true);
    // the spare's slot cancelled: the spares after it shift, and a lesson after them
    const cut = cancel(on(w, today), spare?.slotKey ?? "");
    expect(
      isUpToDate({
        head,
        fresh: freshOnHead(cut, head),
        slots: cut.slots,
        flexEdits: [],
      }),
    ).toBe(false);
    // a spare that becomes a lesson: the last content lesson skipped
    const last = head.placements
      .filter(
        (p) =>
          p.groupId === "13 1" &&
          !p.lessonId.startsWith("flex:") &&
          slotDate(p.slotKey ?? "") < today,
      )
      .at(-1);
    const log: LessonLogEntry[] = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: last?.lessonId ?? "",
        slotKey: last?.slotKey ?? null,
        outcome: "skipped",
        recordedOn: today,
        note: null,
      },
    ];
    const skipped = { ...on(w, today), log };
    const fresh = freshOnHead(skipped, head);
    expect(fresh.placements).toContainEqual(
      expect.objectContaining({
        lessonId: last?.lessonId,
        slotKey: "13 1|2027-01-15|6",
        state: "planned",
      }),
    );
    expect(
      isUpToDate({ head, fresh, slots: skipped.slots, flexEdits: [] }),
    ).toBe(false);
  });

  /**
   * ruleWorld (drafting on, Report 4 due 12 Mar 2027) with more teaching after
   * c4: c5 (`lessons`), her undated in-lesson quiz q1 on c5, then c6.
   */
  const ruleQuizWorld = (lessons: number): PlanInputs => {
    const w = ruleWorld();
    const c = w.items.find((i) => i.id === "c4") as SowItem;
    const quiz: SowItem = {
      ...c,
      id: "q1",
      kind: "assessment",
      lessons: 0,
      title: "q1",
      assessment: {
        date: null,
        type: "Quiz",
        marks: 10,
        durationMinutes: 15,
        slotUse: "in-lesson",
        status: "planned",
        covers: ["c5"],
      },
    };
    const items = [
      ...w.items,
      { ...c, id: "c5", title: "c5", lessons },
      quiz,
      { ...c, id: "c6", title: "c6", lessons: 8 },
    ].map((i, n) => ({ ...i, order: n + 1 }));
    return { ...w, items };
  };

  test("an assessment of hers behind her still covers its report: no new draft the day after it", () => {
    const w = ruleQuizWorld(16);
    const head = sequence(w);
    // q1 falls in Report 4's period (after 23 Feb, by 12 Mar): no draft for it
    expect(
      head.assessments
        .filter((a) => a.itemId === "q1")
        .map((a) => a.slotKey)
        .sort(),
    ).toEqual(["13 1|2027-03-01|5", "13 3|2027-03-02|5", "13 5|2027-03-02|2"]);
    expect(draftsOf(head)).toEqual([]);
    const fresh = freshOnHead(on(w, "2027-03-03"), head);
    expect(draftsOf(fresh)).toEqual([]);
    expect(fresh.conflicts).toEqual([]);
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("an assessment of hers behind her still counts in what a later draft covers", () => {
    // q1 (covers c5) on 10 to 12 Feb, before Report 4's drafts: they do not cover c5
    const w = ruleQuizWorld(12);
    const head = sequence(w);
    const covers = (s: PlanSnapshot) =>
      draftsOf(s).map((d) => [d.groupId, d.slotKey, d.covers]);
    expect(covers(head)).toEqual([
      ["13 1", "13 1|2027-03-05|6", ["c3", "c4"]],
      ["13 3", "13 3|2027-03-04|4", ["c3", "c4"]],
      ["13 5", "13 5|2027-03-05|4", ["c3", "c4"]],
    ]);
    const fresh = freshOnHead(on(w, "2027-02-22"), head);
    expect(covers(fresh)).toEqual(covers(head));
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  /** Accepts `fresh` as the new head, as `acceptProposal` stores it (plain JSON). */
  const accept = (fresh: PlanSnapshot): PlanSnapshot =>
    JSON.parse(JSON.stringify(fresh)) as PlanSnapshot;
  const withCount = (w: PlanInputs, itemId: string, add: number) => ({
    ...w,
    items: w.items.map((i) =>
      i.id === itemId ? { ...i, lessons: i.lessons + add } : i,
    ),
  });

  test("re-accepted after a real change on 1 Dec, the quiz behind her stays history and the new plan is up to date on every later day", () => {
    const w = herLikeWorld();
    const first = sequence(w);
    const quizzes = (s: PlanSnapshot) =>
      s.assessments
        .filter((a) => a.itemId === "q1")
        .map((a) => a.slotKey)
        .sort();
    expect(quizzes(first)).toEqual([
      "13 1|2026-11-30|5",
      "13 3|2026-12-01|5",
      "13 5|2026-11-30|6",
    ]);
    // a real change on 1 Dec: a February lesson of 13 1 cancelled
    const lesson = first.placements.find(
      (p) =>
        p.groupId === "13 1" &&
        !p.lessonId.startsWith("flex:") &&
        slotDate(p.slotKey ?? "") >= "2027-02-01",
    );
    const changed = cancel(on(w, "2026-12-01"), lesson?.slotKey ?? "");
    const head = accept(freshOnHead(changed, first));
    expect(quizzes(head)).toEqual(quizzes(first));
    const stale = laterDays(changed).filter((d) => !upToDate(changed, head, d));
    expect(stale).toEqual([]);
    expect(quizzes(freshOnHead(on(changed, "2026-12-02"), head))).toEqual(
      quizzes(first),
    );
  });

  test("the draft world re-accepted on 3 Mar: her quiz behind her still covers Report 4 after any number of plans", () => {
    const w = ruleQuizWorld(16);
    const first = sequence(w);
    const head = accept(freshOnHead(on(w, "2027-03-03"), first));
    expect(draftsOf(head)).toEqual([]);
    const again = accept(freshOnHead(on(w, "2027-03-09"), head));
    expect(draftsOf(again)).toEqual([]);
    expect(again.conflicts).toEqual([]);
    const after = (h: PlanSnapshot, from: string) =>
      laterDays(w)
        .filter((d) => d > from)
        .filter((d) => !upToDate(w, h, d));
    expect(after(head, "2027-03-03")).toEqual([]);
    expect(after(again, "2027-03-09")).toEqual([]);
  });

  test("her assessment linked to a report, once behind her, is not placed again and brings no draft conflict", () => {
    const base = ruleWorld();
    const a1 = base.items.find((i) => i.id === "a1") as SowItem;
    const report4 = Object.keys(base.drafting?.rule.choices ?? {}).find((k) =>
      k.endsWith("Report 4: Long"),
    ) as string;
    const a4: SowItem = {
      ...a1,
      id: "a4",
      title: "a4",
      assessment: {
        date: null,
        type: "Test",
        marks: 20,
        durationMinutes: 30,
        slotUse: "whole",
        status: "planned",
        covers: ["c3"],
        forReport: report4 as NonNullable<
          NonNullable<SowItem["assessment"]>["forReport"]
        >,
      },
    };
    const w = { ...base, items: [...base.items, a4] };
    const head = sequence(w);
    const linked = (s: PlanSnapshot) =>
      s.assessments
        .filter((a) => a.itemId === "a4")
        .map((a) => a.slotKey)
        .sort();
    const slots = linked(head);
    expect(slots).toHaveLength(3);
    expect(slots.every((k) => slotDate(k) < "2027-03-08")).toBe(true);
    for (const today of ["2027-03-08", "2027-03-15"]) {
      const fresh = freshOnHead(on(w, today), head);
      expect(linked(fresh)).toEqual(slots);
      expect(fresh.conflicts).toEqual([]);
    }
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
    // and after re-accepting on 8 Mar
    const again = accept(freshOnHead(on(w, "2027-03-08"), head));
    expect(linked(again)).toEqual(slots);
    expect(
      laterDays(w)
        .filter((d) => d > "2027-03-08")
        .filter((d) => !upToDate(w, again, d)),
    ).toEqual([]);
  });

  test("during the revision block, lessons that no longer fit (overflow at it) are a change", () => {
    const w = undatedOnly(paceWorld());
    const head = sequence(w);
    const revision = head.checkpoints.find((c) => c.kind === "revision");
    expect(revision?.date).toBe("2027-06-21");
    const today = "2027-06-24";
    expect(upToDate(w, head, today)).toBe(true);
    // c4 is behind her; three more lessons of it fit nowhere before the block
    const more = on(withCount(w, "c4", 3), today);
    const fresh = freshOnHead(more, head);
    expect(
      fresh.overflow.filter((o) => o.checkpointId === "cp:revision"),
    ).not.toEqual([]);
    expect(isUpToDate({ head, fresh, slots: more.slots, flexEdits: [] })).toBe(
      false,
    );
  });

  test("a real change with nothing cancelled is seen: one more lesson of an item ahead shifts the spares after it", () => {
    const w = undatedOnly(paceWorld());
    const head = sequence(w);
    const later = on(withCount(w, "c4", 1), "2026-11-16");
    expect(
      isUpToDate({
        head,
        fresh: freshOnHead(later, head),
        slots: later.slots,
        flexEdits: [],
      }),
    ).toBe(false);
  });

  test("what a report's drafts cover does not change as one group's draft passes", () => {
    // c5 (17 lessons) ends before 13 1's and 13 5's drafts on 5 Mar, but 13 3
    // loses 4 Mar P3 and ends c5 on 9 Mar, after its draft on 4 Mar: c5 is not covered
    const base = ruleWorld();
    const c4 = base.items.find((i) => i.id === "c4") as SowItem;
    const w = cancel(
      {
        ...base,
        items: [...base.items, { ...c4, id: "c5", title: "c5", lessons: 17 }],
      },
      "13 3|2027-03-04|3",
    );
    const head = sequence(w);
    const covers = (s: PlanSnapshot) =>
      draftsOf(s).map((d) => [d.groupId, d.slotKey, d.covers]);
    expect(covers(head)).toEqual([
      ["13 1", "13 1|2027-03-05|6", ["c3", "c4"]],
      ["13 3", "13 3|2027-03-04|4", ["c3", "c4"]],
      ["13 5", "13 5|2027-03-05|4", ["c3", "c4"]],
    ]);
    // on 5 Mar 13 3's draft is behind her; the others still cover what they did
    const fresh = freshOnHead(on(w, "2027-03-05"), head);
    expect(covers(fresh)).toEqual(covers(head));
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("a report with no lesson for one group's draft is moot once the report is due", () => {
    const w = ruleWorld();
    const first = sequence(w);
    // on 3 Mar 13 3's draft slot (4 Mar P4) is cancelled, and no other fits
    const changed = cancel(on(w, "2027-03-03"), "13 3|2027-03-04|4");
    const head = accept(freshOnHead(changed, first));
    expect(head.conflicts).toEqual([
      expect.objectContaining({ kind: "draft-no-lesson", groupId: "13 3" }),
    ]);
    // Report 4 is due 12 Mar: from then on a new plan says nothing about it
    expect(freshOnHead(on(changed, "2027-03-15"), head).conflicts).toEqual([]);
    expect(
      laterDays(changed).filter((d) => !upToDate(changed, head, d)),
    ).toEqual([]);
  });

  test("homework counts as done for a draft behind her: covers stay as one group's draft passes, also once accepted", () => {
    // 13 3 does c4#2 as homework; its draft (4 Mar) passes a day before the others
    const w = {
      ...ruleWorld(),
      homework: [{ groupId: "13 3", lessonId: "c4#2" }],
    };
    const head = sequence(w);
    const covers = (s: PlanSnapshot) =>
      draftsOf(s).map((d) => [d.groupId, d.covers]);
    const all = [
      ["13 1", ["c3", "c4"]],
      ["13 3", ["c3", "c4"]],
      ["13 5", ["c3", "c4"]],
    ];
    expect(covers(head)).toEqual(all);
    const fresh = freshOnHead(on(w, "2027-03-05"), head);
    expect(covers(fresh)).toEqual(all);
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
    // accepted on 5 Mar, the drafts keep c3 and c4 for good
    const again = accept(fresh);
    expect(covers(freshOnHead(on(w, "2027-03-15"), again))).toEqual(all);
  });

  test("with a needs-more-time list and her item linked to a report, the plan is up to date on every later day", () => {
    const base = spreadWorld({ a30: null });
    const report4 = Object.keys(base.drafting?.rule.choices ?? {}).find((k) =>
      k.endsWith("Report 4: Long"),
    ) as NonNullable<NonNullable<SowItem["assessment"]>["forReport"]>;
    const c27 = base.items.find((i) => i.id === "c27") as SowItem;
    const linked: SowItem = {
      ...c27,
      id: "aL",
      kind: "assessment",
      lessons: 0,
      title: "aL",
      order: 99,
      assessment: {
        date: null,
        type: "Test",
        marks: 20,
        durationMinutes: 30,
        slotUse: "whole",
        status: "planned",
        covers: ["c27"],
        forReport: report4,
      },
    };
    const w = { ...base, items: [...base.items, linked] };
    const head = sequence(w);
    const held = (s: PlanSnapshot) =>
      (spreadOf(s)?.heldBack ?? []).map((h) => h.itemId);
    // every extra is held back by her linked item
    expect(held(head)).toEqual([
      "c27",
      "c28",
      "c29",
      "c30",
      "c31",
      "c32",
      "c33",
      "c34",
    ]);
    // c27 starts on 30 Nov: it keeps the head's held-back entry, as it keeps its count
    expect(held(freshOnHead(on(w, "2026-12-01"), head))).toEqual(held(head));
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("an assessment behind her that she takes out of the scheme leaves the plan", () => {
    const w = herLikeWorld();
    const head = sequence(w);
    const later = {
      ...on(w, "2026-12-02"),
      items: w.items.filter((i) => i.id !== "q1"),
    };
    const fresh = freshOnHead(later, head);
    expect(fresh.assessments.filter((a) => a.itemId === "q1")).toEqual([]);
    // a real change, then settled once accepted
    expect(isUpToDate({ head, fresh, slots: later.slots, flexEdits: [] })).toBe(
      false,
    );
    const again = accept(fresh);
    expect(
      laterDays(later)
        .filter((d) => d > "2026-12-02")
        .filter((d) => !upToDate(later, again, d)),
    ).toEqual([]);
  });

  // Task 4.2b: accepted extras and assessment dates stay settled as days pass.
  const givenOf = (s: PlanSnapshot) =>
    Object.fromEntries(
      (spreadOf(s)?.given ?? []).map((g) => [g.itemId, g.extras]),
    );
  const heldOf = (s: PlanSnapshot) =>
    (spreadOf(s)?.heldBack ?? []).map((h) => [
      h.itemId,
      h.count,
      h.guard.label,
    ]);
  /** spreadWorld with every teaching item's lessons from `counts` (in turn). */
  const withCounts = (w: PlanInputs, counts: number[]): PlanInputs => {
    let n = 0;
    return {
      ...w,
      items: w.items.map((i) =>
        i.kind === "assessment"
          ? i
          : { ...i, lessons: counts[n++ % counts.length] ?? i.lessons },
      ),
    };
  };
  const linkedTo = (w: PlanInputs, id: string, report: string): SowItem => ({
    ...(w.items.find((i) => i.id === "c27") as SowItem),
    id,
    kind: "assessment",
    lessons: 0,
    title: id,
    order: 99,
    assessment: {
      date: null,
      type: "Test",
      marks: 20,
      durationMinutes: 30,
      slotUse: "whole",
      status: "planned",
      covers: ["c27"],
      forReport: report as NonNullable<
        NonNullable<SowItem["assessment"]>["forReport"]
      >,
    },
  });
  /** The item with its link to a report taken off. */
  const unlinked = (i: SowItem): SowItem => {
    const { forReport: _gone, ...rest } = i.assessment as NonNullable<
      SowItem["assessment"]
    >;
    return { ...i, assessment: rest };
  };
  const report4Of = (w: PlanInputs) =>
    Object.keys(w.drafting?.rule.choices ?? {}).find((k) =>
      k.endsWith("Report 4: Long"),
    ) as string;

  test("4.2b: with a buffer of 2, the head's extras stay as its buffer spares pass (c31's April extra on 21 Dec)", () => {
    // the measured case: no Assessment 30, these counts, two lessons cancelled, no revision weeks
    const base = withCounts(spreadWorld({ a30: null }), [3, 4, 6, 5, 5, 6]);
    const w = {
      ...cancel(cancel(base, "13 3|2027-03-02|5"), "13 5|2026-12-10|6"),
      revisionWeeks: 0,
    };
    const head = sequence(w);
    const all = {
      c27: 1,
      c28: 2,
      c29: 2,
      c30: 1,
      c31: 1,
      c32: 1,
      c33: 1,
      c34: 1,
    };
    expect(givenOf(head)).toEqual(all);
    const c31 = (s: PlanSnapshot) =>
      s.placements
        .filter((p) => p.lessonId === "x:c31#1")
        .map((p) => p.slotKey);
    expect(c31(head)).toEqual([
      "13 1|2027-04-14|2",
      "13 3|2027-04-15|3",
      "13 5|2027-04-15|6",
    ]);
    // 21 Dec: her buffer spares are behind her; the extras stay, and 13 3 is named below the buffer
    const fresh = freshOnHead(on(w, "2026-12-21"), head);
    expect(givenOf(fresh)).toEqual(all);
    expect(c31(fresh)).toEqual(c31(head));
    expect(spreadOf(fresh)?.belowBuffer).toEqual([
      { groupId: "13 3", spares: 1 },
    ]);
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("4.2b: a real loss still holds back the head's extras that make a group late, lowest priority first, and reads out of date", () => {
    const w = spreadWorld();
    const head = sequence(w);
    expect(givenOf(head)).toEqual({
      c28: 2,
      c29: 2,
      c30: 1,
      c32: 1,
      c33: 1,
      c34: 1,
    });
    // on 1 Dec 13 3 loses its first two lessons of February, before Assessment 30 (8 Mar)
    const keys = w.slots
      .filter(
        (s) =>
          s.groupId === "13 3" &&
          s.status === "open" &&
          s.date >= "2027-02-01" &&
          s.date < "2027-03-08",
      )
      .slice(0, 2)
      .map((s) => s.key);
    const lost = keys.reduce(cancel, on(w, "2026-12-01"));
    const fresh = freshOnHead(lost, head);
    // only the extras that make Assessment 30 late, and the lowest priority
    // of those first; c32 to c34 come after it and stay
    expect(heldOf(fresh)).toEqual([
      ["c29", 1, "Assessment 30"],
      ["c30", 1, "Assessment 30"],
    ]);
    expect(givenOf(fresh)).toEqual({ c28: 2, c29: 1, c32: 1, c33: 1, c34: 1 });
    expect(isUpToDate({ head, fresh, slots: lost.slots, flexEdits: [] })).toBe(
      false,
    );
  });

  test("4.2b: when content no longer fits before revision, the head's extras are dropped, with no held-back note", () => {
    const w = spreadWorld({ a30: null });
    const head = sequence(w);
    const keys = w.slots
      .filter(
        (s) =>
          ["13 1", "13 3", "13 5"].includes(s.groupId) &&
          s.status === "open" &&
          s.date >= "2027-03-22" &&
          s.date < "2027-05-14",
      )
      .filter((_, i) => i % 2 === 0)
      .slice(0, 24)
      .map((s) => s.key);
    const lost = keys.reduce(cancel, on(w, "2026-12-01"));
    const fresh = freshOnHead(lost, head);
    expect(givenOf(fresh)).toEqual({ c28: 2, c29: 1 });
    expect(heldOf(fresh)).toEqual([]);
    expect(isUpToDate({ head, fresh, slots: lost.slots, flexEdits: [] })).toBe(
      false,
    );
  });

  test("4.2b: her undated quiz counts for the report where the plan's extras put it, so Report 4's drafts do not change on 12 Feb", () => {
    // the measured case: spreadWorld (no buffer, no Assessment 30) from 11 Jan, a whole quiz after c29
    const base = withCounts(
      spreadWorld({ a30: null, buffer: 0 }),
      [1, 1, 1, 1, 3, 1],
    );
    const c29 = base.items.find((i) => i.id === "c29") as SowItem;
    const quiz: SowItem = {
      ...c29,
      id: "q1",
      kind: "assessment",
      lessons: 0,
      title: "q1",
      assessment: {
        date: null,
        type: "Quiz",
        marks: 10,
        durationMinutes: 15,
        slotUse: "whole",
        status: "planned",
        covers: ["c29"],
      },
    };
    const items = base.items.filter(
      (i) => !(i.assessment?.date != null && i.assessment.status === "planned"),
    );
    items.splice(items.indexOf(c29) + 1, 0, quiz);
    const w: PlanInputs = {
      ...base,
      today: "2027-01-11",
      revisionWeeks: 0,
      items: items.map((i, n) => ({ ...i, order: n + 1 })),
    };
    const quizAt = (s: PlanSnapshot) =>
      s.assessments
        .filter((a) => a.itemId === "q1")
        .map((a) => a.slotKey)
        .sort();
    // without extras q1 would sit on 4 and 5 Feb, before Report 3 (23 Feb);
    // the extras put it on 23 to 25 Feb, in Report 4's period: no Report 4 draft
    expect(quizAt(sequence({ ...w, spread: null }))).toEqual([
      "13 1|2027-02-05|6",
      "13 3|2027-02-04|4",
      "13 5|2027-02-04|6",
    ]);
    const head = sequence(w);
    expect(quizAt(head)).toEqual([
      "13 1|2027-02-24|2",
      "13 3|2027-02-25|3",
      "13 5|2027-02-23|1",
    ]);
    expect(draftsOf(head)).toEqual([]);
    expect(draftsOf(freshOnHead(on(w, "2027-02-12"), head))).toEqual([]);
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
    // a real change still re-dates it: 8 more lessons of c29 push q1 past 12 Mar
    const more = on(withCount(w, "c29", 8), "2027-02-12");
    const moved = freshOnHead(more, head);
    expect(
      draftsOf(moved)
        .filter((d) => d.reportKey === report4Of(w))
        .map((d) => d.groupId),
    ).toEqual(["13 1", "13 3", "13 5"]);
    expect(
      isUpToDate({ head, fresh: moved, slots: more.slots, flexEdits: [] }),
    ).toBe(false);
    // the head carries its report match: q1 counts for Report 4 for 13 1 and
    // 13 3, for Report 3 for 13 5 (23 Feb is its last day); the real change
    // matches it afresh, for no report
    const q1 = (s: PlanSnapshot) =>
      (s.reportMatch?.entries ?? [])
        .filter((e) => e.itemId === "q1")
        .map((e) => e.reportKey);
    const report3 = report4Of(w).replace("Report 4", "Report 3");
    expect(q1(head)).toEqual([report4Of(w), report4Of(w), report3]);
    expect(q1(moved)).toEqual([null, null, null]);
  });

  test("4.2b: a pin whose slot is behind her raises no conflict", () => {
    // the measured HL case: two pins on p3#1, one of them on 23 Nov, re-checked on 3 Dec
    const base = ibWorld();
    const w: PlanInputs = {
      ...cancel(
        {
          ...base,
          items: base.items.map((i) => ({
            ...i,
            lessons: 1,
            prerequisites: [],
            availableFrom: null,
          })),
        },
        "IB S|2026-11-25|5",
      ),
      pins: [
        {
          id: "p0",
          groupId: "IB H",
          lessonId: "p3#1",
          kind: "slot",
          slotKey: "IB H|2026-12-07|2",
        },
        {
          id: "p1",
          groupId: "IB H",
          lessonId: "p3#1",
          kind: "slot",
          slotKey: "IB H|2026-11-23|1",
        },
      ],
    };
    const head = sequence(w);
    expect(head.conflicts).toEqual([
      expect.objectContaining({ kind: "pin-slot-unavailable", pinId: "p1" }),
    ]);
    const fresh = freshOnHead(on(w, "2026-12-03"), head);
    expect(fresh.conflicts).toEqual([]);
    expect(laterDays(w).filter((d) => !upToDate(w, head, d))).toEqual([]);
  });

  test("4.2b: a kept held-back note whose assessment she deletes or unlinks goes (P7a, P7b)", () => {
    const base = spreadWorld({ a30: null });
    const w = {
      ...base,
      items: [...base.items, linkedTo(base, "aL", report4Of(base))],
    };
    const head = sequence(w);
    const names = (s: PlanSnapshot) =>
      (spreadOf(s)?.heldBack ?? []).filter((h) => h.guard.label === "aL");
    expect(names(head).map((h) => h.itemId)).toContain("c27");
    for (const items of [
      // P7a: aL deleted on 1 Dec, when c27 has started
      base.items,
      // P7b: aL unlinked
      [...base.items, unlinked(linkedTo(base, "aL", report4Of(base)))],
    ]) {
      const later = { ...on(w, "2026-12-01"), items };
      const fresh = freshOnHead(later, head);
      expect(names(fresh)).toEqual([]);
      const again = accept(fresh);
      expect(
        names(freshOnHead({ ...later, today: "2027-03-15" }, again)),
      ).toEqual([]);
    }
  });
});
