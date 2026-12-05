import { paceWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  BUFFER_CANNOT_MERGE,
  EXTRA_CANNOT_MERGE,
  homeworkChange,
  homeworkRefusal,
  inClassChange,
  MERGED_ALREADY,
  mergeChange,
  mergeNext,
  NO_NEXT_LESSON,
  NOT_A_SPARE,
  nextCannotMerge,
  PINNED_FIRST,
  SPARE_CANNOT_MERGE,
  SPLIT_FIRST,
  spareEditChange,
  spareEditRefusal,
  splitChange,
  unpinChange,
  unreservedEdits,
} from "./card-actions.ts";
import {
  FROZEN_CANNOT_MOVE,
  HORIZON_TARGET,
  REVISION_BLOCK,
  spareTargetRefusal,
} from "./moves.ts";
import type { PlanInputs } from "./plan.ts";
import { freshOnHead } from "./revisions.ts";
import { sequence } from "./sequence.ts";

// paceWorld, today Monday 9 November 2026 (the freeze horizon runs to Tuesday
// 10 November): c1 (3), c2 (3), a1 (27 Nov, whole lesson), c3 (4), c4 (2).
// 13 3 has a spare lesson, flex:13 3:cp:a1#1, on Thursday 26 November, period 4.
const IAL = "ial-business-u4";
const TODAY = "2026-11-09";
const SPARE_SLOT = "13 3|2026-11-26|4";

function planned(change: (w: PlanInputs) => PlanInputs = (w) => w) {
  const world = change(paceWorld());
  return { world, head: sequence(world) };
}

const next = (
  lessonId: string,
  w = planned(),
  groupId = "13 3",
): ReturnType<typeof mergeNext> =>
  mergeNext({
    head: w.head,
    slots: w.world.slots,
    today: TODAY,
    items: w.world.items,
    overrides: w.world.overrides,
    groupId,
    lessonId,
  });

describe("mergeNext", () => {
  test("the next lesson is the group's next in scheme order, across chapters too", () => {
    expect(next("c2#2")).toEqual({ ok: true, second: "c2#3" });
    expect(next("c1#3")).toEqual({ ok: true, second: "c2#1" });
  });

  test("a lesson in today or the next teaching day, a spare and an extra cannot be merged", () => {
    expect(next("c1#1", planned(), "13 1")).toEqual({
      ok: false,
      reason: FROZEN_CANNOT_MOVE,
    });
    expect(next("flex:13 3:cp:a1#1")).toEqual({
      ok: false,
      reason: SPARE_CANNOT_MERGE,
    });
    expect(next("x:c2#1")).toEqual({ ok: false, reason: EXTRA_CANNOT_MERGE });
  });

  test("the last lesson of the scheme has no next lesson", () => {
    const w = planned((x) => ({
      ...x,
      items: x.items.filter((i) => i.id !== "c3" && i.id !== "c4"),
    }));
    expect(next("c2#3", w)).toEqual({ ok: false, reason: NO_NEXT_LESSON });
  });

  test("a pinned or already merged lesson cannot be merged, and the refusal names the next lesson when it is that one", () => {
    const pinned = planned((w) => ({
      ...w,
      pins: [
        {
          id: "move:13 3:c2#3",
          groupId: "13 3",
          lessonId: "c2#3",
          kind: "slot",
          slotKey: SPARE_SLOT,
        },
      ],
    }));
    expect(next("c2#3", pinned)).toEqual({ ok: false, reason: PINNED_FIRST });
    expect(next("c2#2", pinned)).toEqual({
      ok: false,
      reason: nextCannotMerge("c2#3", PINNED_FIRST),
    });
    const merged = planned((w) => ({
      ...w,
      merges: [{ id: "m", groupId: "13 3", first: "c2#2", second: "c2#3" }],
    }));
    expect(next("c2#2", merged)).toEqual({ ok: false, reason: MERGED_ALREADY });
    expect(
      mergeNext({
        head: merged.head,
        slots: merged.world.slots,
        today: TODAY,
        items: merged.world.items,
        overrides: [],
        groupId: "13 3",
        lessonId: "c2#1",
        titleOf: (id) => `Lesson ${id}`,
      }),
    ).toEqual({
      ok: false,
      reason: nextCannotMerge("Lesson c2#2", MERGED_ALREADY),
    });
  });

  test("a buffer lesson is never merged, as the scheme of work refuses it", () => {
    const w = planned((x) => ({
      ...x,
      items: x.items.map((i) =>
        i.id === "c2" ? { ...i, kind: "buffer" as const } : i,
      ),
    }));
    expect(next("c2#2", w)).toEqual({ ok: false, reason: BUFFER_CANNOT_MERGE });
    expect(next("c1#3", w)).toEqual({
      ok: false,
      reason: nextCannotMerge("c2#1", BUFFER_CANNOT_MERGE),
    });
  });
});

describe("homeworkRefusal", () => {
  const refusal = (lessonId: string, w = planned(), groupId = "13 3") =>
    homeworkRefusal({
      head: w.head,
      slots: w.world.slots,
      today: TODAY,
      groupId,
      lessonId,
    });
  test("a movable lesson of hers can be set as homework; a frozen, pinned or merged one cannot", () => {
    expect(refusal("c2#2")).toBeNull();
    expect(refusal("c1#1", planned(), "13 1")).toBe(FROZEN_CANNOT_MOVE);
    const merged = planned((w) => ({
      ...w,
      merges: [{ id: "m", groupId: "13 3", first: "c2#2", second: "c2#3" }],
    }));
    expect(refusal("c2#2", merged)).toBe(SPLIT_FIRST);
    const pinned = planned((w) => ({
      ...w,
      pins: [
        {
          id: "p",
          groupId: "13 3",
          lessonId: "c2#2",
          kind: "slot",
          slotKey: SPARE_SLOT,
        },
      ],
    }));
    expect(refusal("c2#2", pinned)).toBe(PINNED_FIRST);
  });
});

describe("spare lessons", () => {
  test("her edit names a slot holding a spare lesson outside the revision block", () => {
    const { head } = planned();
    expect(spareEditRefusal(head, SPARE_SLOT)).toBeNull();
    expect(spareEditRefusal(head, "13 3|2026-11-17|5")).toBe(NOT_A_SPARE);
    expect(spareEditRefusal(null, SPARE_SLOT)).toBe(NOT_A_SPARE);
    const block = head.placements.find((p) => p.purpose === "revision");
    expect(block?.slotKey).toBeTruthy();
    expect(spareEditRefusal(head, block?.slotKey ?? "")).toBe(REVISION_BLOCK);
  });

  test("a flex edit keeps every lesson on its slot, and the spare on that slot shows her title and purpose", () => {
    const w = planned();
    const edited = freshOnHead(
      {
        ...w.world,
        flexEdits: [
          { slotKey: SPARE_SLOT, title: "Mock feedback", purpose: "support" },
        ],
      },
      w.head,
    );
    const lessons = (s: typeof edited) =>
      s.placements
        .filter((p) => !p.lessonId.startsWith("flex:"))
        .map((p) => `${p.groupId}|${p.lessonId}|${p.slotKey}`)
        .sort();
    expect(lessons(edited)).toEqual(lessons(w.head));
    expect(edited.placements).toContainEqual(
      expect.objectContaining({
        groupId: "13 3",
        lessonId: `flex:${SPARE_SLOT}`,
        slotKey: SPARE_SLOT,
      }),
    );
    expect(
      unreservedEdits(
        [{ slotKey: SPARE_SLOT, title: null, purpose: null }],
        edited,
      ),
    ).toEqual([]);
  });

  test("a flex edit on a slot with no spare any more reserves nothing and is listed as not in the plan", () => {
    const w = planned();
    // her edit names a slot of a lesson she then cancelled, and one in the revision block
    const block = w.head.placements.find(
      (p) => p.groupId === "13 3" && p.purpose === "revision",
    );
    const gone = { slotKey: SPARE_SLOT, title: "Mock feedback", purpose: null };
    const inBlock = {
      slotKey: block?.slotKey ?? "",
      title: null,
      purpose: "exam-practice" as const,
    };
    const fresh = freshOnHead(
      {
        ...w.world,
        slots: w.world.slots.map((s) =>
          s.key === SPARE_SLOT ? { ...s, status: "cancelled" as const } : s,
        ),
        flexEdits: [gone, inBlock],
      },
      w.head,
    );
    expect(fresh.placements.filter((p) => p.slotKey === SPARE_SLOT)).toEqual(
      [],
    );
    expect(unreservedEdits([gone, inBlock], fresh)).toEqual([gone, inBlock]);
  });

  test("a spare lesson's move target is checked like any move: no cancelled slot, no slot in the horizon", () => {
    const w = planned();
    const at = (slotKey: string, slots = w.world.slots) =>
      spareTargetRefusal({ head: w.head, slots, today: TODAY, slotKey });
    expect(at("13 3|2026-11-17|5")).toBeNull();
    expect(at("13 3|2026-11-10|5")).toBe(HORIZON_TARGET);
    const cancelled = w.world.slots.map((s) =>
      s.key === "13 3|2026-11-17|5"
        ? {
            ...s,
            status: "cancelled" as const,
            reasons: [
              { disruptionId: "d1", text: "Trip", source: "teacher" as const },
            ],
          }
        : s,
    );
    expect(at("13 3|2026-11-17|5", cancelled)).toBe("Trip");
    expect(at("13 3|2026-11-01|5")).toBe("There is no lesson of 13 3 then.");
  });
});

describe("the changes", () => {
  test("each card action is a decisions change of the course", () => {
    expect(
      mergeChange({
        courseId: IAL,
        groupId: "13 3",
        first: "c2#2",
        second: "c2#3",
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      merges: [
        {
          id: "merge:13 3:c2#2",
          groupId: "13 3",
          first: "c2#2",
          second: "c2#3",
        },
      ],
    });
    expect(
      splitChange({
        courseId: IAL,
        groupId: "13 3",
        lessonIds: ["c2#2", "c2#3"],
        merges: [
          {
            id: "catch-up:13 3:c2#2",
            groupId: "13 3",
            first: "c2#2",
            second: "c2#3",
          },
          {
            id: "merge:13 1:c2#2",
            groupId: "13 1",
            first: "c2#2",
            second: "c2#3",
          },
        ],
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      removeMergeIds: ["catch-up:13 3:c2#2"],
    });
    expect(
      homeworkChange({ courseId: IAL, groupId: "13 3", lessonId: "c2#2" }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      homework: [{ groupId: "13 3", lessonId: "c2#2" }],
    });
    expect(
      inClassChange({ courseId: IAL, groupId: "13 3", lessonId: "c2#2" }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      removeHomework: [{ groupId: "13 3", lessonId: "c2#2" }],
    });
    expect(
      unpinChange({
        courseId: IAL,
        groupId: "13 3",
        lessonIds: ["c2#2"],
        pins: [
          {
            id: "move:13 3:c2#2",
            groupId: "13 3",
            lessonId: "c2#2",
            kind: "slot",
            slotKey: SPARE_SLOT,
          },
          {
            id: "na",
            groupId: "13 3",
            lessonId: "c2#2",
            kind: "not-after",
            date: "2026-12-01",
          },
          {
            id: "move:13 1:c2#2",
            groupId: "13 1",
            lessonId: "c2#2",
            kind: "slot",
            slotKey: "13 1|2026-11-25|2",
          },
        ],
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      removePinIds: ["move:13 3:c2#2"],
    });
  });

  test("her spare-lesson edit is a change, with a blank title as none and at most 60 characters", () => {
    expect(
      spareEditChange({
        courseId: IAL,
        slotKey: SPARE_SLOT,
        title: "  ",
        purpose: "support",
      }),
    ).toEqual({
      kind: "decisions",
      courseId: IAL,
      flexEdits: [{ slotKey: SPARE_SLOT, title: null, purpose: "support" }],
    });
    const long = spareEditChange({
      courseId: IAL,
      slotKey: SPARE_SLOT,
      title: "x".repeat(80),
      purpose: null,
    });
    expect(long.kind === "decisions" && long.flexEdits?.[0]?.title).toBe(
      "x".repeat(60),
    );
  });
});
