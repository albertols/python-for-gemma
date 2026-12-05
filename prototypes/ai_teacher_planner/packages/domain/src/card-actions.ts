// The lesson card's other actions (M5, Task 5.4): merging a lesson with the
// next one, splitting a merged pair, setting a lesson as homework and taking
// it back, unpinning, and her edit of a spare lesson. Each is a `decisions`
// change she previews before it is stored (spec 10.8). These functions read
// the head she sees and never re-plan it.
import type { IsoDate } from "./dates.ts";
import { expandLessons, type LessonId, parseLessonId } from "./lessons.ts";
import { canMove, REVISION_BLOCK } from "./moves.ts";
import {
  type FlexEdit,
  type Merge,
  type Pin,
  type Placement,
  type PlanSnapshot,
  SPARE_TITLE_LIMIT,
  type SparePurpose,
} from "./plan.ts";
import type { PlanChange } from "./reflow.ts";
import type { GroupOverride, SowItem } from "./scheme.ts";
import type { Slot, SlotKey } from "./slots.ts";
import type { CourseId, GroupId } from "./timetable.ts";

/** The id of her merge of a lesson with the next one: one per first lesson. */
export const mergeId = (groupId: GroupId, first: LessonId) =>
  `merge:${groupId}:${first}`;

export const NO_NEXT_LESSON =
  "This is the last lesson of the scheme, so there is no next lesson to merge it with.";
export const SPARE_CANNOT_MERGE =
  "A spare lesson is not in the scheme, so it has no next lesson.";
export const EXTRA_CANNOT_MERGE =
  "An extra lesson goes where the plan has room, so it cannot be merged.";
export const BUFFER_CANNOT_MERGE =
  "A buffer lesson can be dropped to make room, so it cannot be merged.";
export const PINNED_FIRST = "You pinned this lesson. Unpin it first.";
export const MERGED_ALREADY = "It is merged with another lesson already.";
export const SPLIT_FIRST = "Split the merged lessons first.";
export const EXTRA_CANNOT_BE_HOMEWORK =
  "An extra lesson goes where the plan has room; set one of the chapter's own lessons as homework instead.";
export const SPARE_CANNOT_BE_HOMEWORK =
  "A spare lesson is not in the scheme, so it cannot be set as homework.";
/** 422 `not-a-spare`: her edit names a slot with no spare lesson on it in the plan. */
export const NOT_A_SPARE = "There is no spare lesson in this slot any more.";
/** The pins panel's words for an edit that reserves nothing. */
export const NOT_IN_PLAN_ANY_MORE = "Not in the plan any more";
/** The reason the next lesson cannot join this one. */
export const nextCannotMerge = (title: string, reason: string) =>
  `The next lesson, ${title}, cannot be merged with it. ${reason}`;

/** The group's placements of a lesson; none for a lesson the head does not place. */
function placementsOf(
  head: PlanSnapshot,
  groupId: GroupId,
  lessonId: LessonId,
): Placement[] {
  return head.placements.filter(
    (p) => p.groupId === groupId && p.lessonId === lessonId,
  );
}

/** Whether the lesson is part of a merged pair in the head: merged into another, or another merged into it. */
function merged(
  head: PlanSnapshot,
  groupId: GroupId,
  lessonId: LessonId,
): boolean {
  return head.placements.some(
    (p) =>
      p.groupId === groupId &&
      p.slotKey !== null &&
      ((p.lessonId === lessonId && p.mergedInto !== null) ||
        p.mergedInto === lessonId),
  );
}

/**
 * Why one lesson of a merge cannot be merged; null when it can. It must be
 * movable (`canMove`: planned, after the freeze horizon, not an assessment or
 * a draft), one of her own lessons (not a spare or an extra), not a buffer
 * lesson, not pinned and not merged already.
 */
function mergeRefusal(
  args: {
    head: PlanSnapshot;
    slots: readonly Slot[];
    today: IsoDate;
    groupId: GroupId;
  },
  lessonId: LessonId,
  kind: string | undefined,
): string | null {
  const id = parseLessonId(lessonId);
  if (id.kind === "spare") return SPARE_CANNOT_MERGE;
  if (id.kind === "extra") return EXTRA_CANNOT_MERGE;
  const can = canMove({ ...args, lessonId });
  if (!can.ok) return can.reason;
  if (kind === "buffer") return BUFFER_CANNOT_MERGE;
  const here = placementsOf(args.head, args.groupId, lessonId);
  if (here.some((p) => p.pinned)) return PINNED_FIRST;
  if (merged(args.head, args.groupId, lessonId)) return MERGED_ALREADY;
  return null;
}

/**
 * "Merge with the next lesson" (pre-flight finding 7): the lesson that comes
 * after `lessonId` in the group's scheme order (its own lessons, extras left
 * out), when both can be merged (`mergeRefusal`). The refusal names the next
 * lesson when it is the one that cannot (`titleOf` gives its name).
 */
export function mergeNext(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  items: readonly SowItem[];
  overrides: readonly GroupOverride[];
  groupId: GroupId;
  lessonId: LessonId;
  titleOf?: ((lessonId: LessonId) => string) | undefined;
}): { ok: true; second: LessonId } | { ok: false; reason: string } {
  const id = parseLessonId(args.lessonId);
  if (id.kind === "spare") return { ok: false, reason: SPARE_CANNOT_MERGE };
  if (id.kind === "extra") return { ok: false, reason: EXTRA_CANNOT_MERGE };
  if (id.kind !== "lesson") {
    const can = canMove(args);
    return { ok: false, reason: can.ok ? NO_NEXT_LESSON : can.reason };
  }
  const track =
    args.items.find((i) => i.id === id.itemId)?.track ?? ("core" as const);
  const lessons = expandLessons(
    args.items,
    args.overrides,
    args.groupId,
    track,
  );
  const at = lessons.findIndex((l) => l.id === args.lessonId);
  const own = mergeRefusal(args, args.lessonId, lessons[at]?.kind);
  if (own !== null) return { ok: false, reason: own };
  const next = at >= 0 ? lessons[at + 1] : undefined;
  if (!next) return { ok: false, reason: NO_NEXT_LESSON };
  const theirs = mergeRefusal(args, next.id, next.kind);
  if (theirs !== null)
    return {
      ok: false,
      reason: nextCannotMerge((args.titleOf ?? ((x) => x))(next.id), theirs),
    };
  return { ok: true, second: next.id };
}

/**
 * Why a lesson cannot be set as homework; null when it can. It must be
 * movable (`canMove`), one of her own lessons, not pinned, and not one of a
 * merged pair (she splits it first).
 */
export function homeworkRefusal(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  groupId: GroupId;
  lessonId: LessonId;
}): string | null {
  const id = parseLessonId(args.lessonId);
  if (id.kind === "spare") return SPARE_CANNOT_BE_HOMEWORK;
  if (id.kind === "extra") return EXTRA_CANNOT_BE_HOMEWORK;
  const can = canMove(args);
  if (!can.ok) return can.reason;
  if (
    placementsOf(args.head, args.groupId, args.lessonId).some((p) => p.pinned)
  )
    return PINNED_FIRST;
  if (merged(args.head, args.groupId, args.lessonId)) return SPLIT_FIRST;
  return null;
}

/**
 * Why her edit of the spare lesson on `slotKey` (a rename or a purpose)
 * cannot be stored: the head has no spare lesson there (422 `not-a-spare`),
 * or it is one of the revision block, where an edit reserves nothing. Null
 * when it can.
 */
export function spareEditRefusal(
  head: PlanSnapshot | null,
  slotKey: SlotKey,
): string | null {
  const spare = head?.placements.find(
    (p) => p.slotKey === slotKey && parseLessonId(p.lessonId).kind === "spare",
  );
  if (!spare) return NOT_A_SPARE;
  if (spare.purpose === "revision") return REVISION_BLOCK;
  return null;
}

/**
 * Her edits of spare lessons that reserve nothing (pre-flight finding 22):
 * the plan `fresh` has no spare lesson on the edit's slot (the slot is gone,
 * cancelled, inside the freeze horizon or the revision block, or the lesson
 * she named was moved there by the engine). Listed as "Not in the plan any
 * more", with Remove. In the order given.
 */
export function unreservedEdits(
  edits: readonly FlexEdit[],
  fresh: PlanSnapshot,
): FlexEdit[] {
  const spareSlots = new Set(
    fresh.placements
      .filter(
        (p) =>
          p.slotKey !== null &&
          parseLessonId(p.lessonId).kind === "spare" &&
          p.purpose !== "revision",
      )
      .map((p) => p.slotKey),
  );
  return edits.filter((e) => !spareSlots.has(e.slotKey));
}

/** "Merge with the next lesson" as a change: one merge, `merge:${groupId}:${first}`. */
export function mergeChange(args: {
  courseId: CourseId;
  groupId: GroupId;
  first: LessonId;
  second: LessonId;
}): PlanChange {
  const { courseId, groupId, first, second } = args;
  return {
    kind: "decisions",
    courseId,
    merges: [{ id: mergeId(groupId, first), groupId, first, second }],
  };
}

/** "Split merged lessons": every stored merge of the group that holds one of the card's lessons is removed, whoever made it. */
export function splitChange(args: {
  courseId: CourseId;
  groupId: GroupId;
  lessonIds: readonly LessonId[];
  merges: readonly Merge[];
}): PlanChange {
  const ids = new Set(args.lessonIds);
  return {
    kind: "decisions",
    courseId: args.courseId,
    removeMergeIds: args.merges
      .filter(
        (m) =>
          m.groupId === args.groupId && (ids.has(m.first) || ids.has(m.second)),
      )
      .map((m) => m.id)
      .sort(),
  };
}

/** "Set as homework": the lesson takes no slot and counts as delivered. */
export function homeworkChange(args: {
  courseId: CourseId;
  groupId: GroupId;
  lessonId: LessonId;
}): PlanChange {
  return {
    kind: "decisions",
    courseId: args.courseId,
    homework: [{ groupId: args.groupId, lessonId: args.lessonId }],
  };
}

/** "Teach it in class": her homework decision for the lesson is taken back. */
export function inClassChange(args: {
  courseId: CourseId;
  groupId: GroupId;
  lessonId: LessonId;
}): PlanChange {
  return {
    kind: "decisions",
    courseId: args.courseId,
    removeHomework: [{ groupId: args.groupId, lessonId: args.lessonId }],
  };
}

/** "Unpin" on a card: the group's slot pins of the card's lessons are removed, whoever made them. Not-after pins stay. */
export function unpinChange(args: {
  courseId: CourseId;
  groupId: GroupId;
  lessonIds: readonly LessonId[];
  pins: readonly Pin[];
}): PlanChange {
  const ids = new Set(args.lessonIds);
  return {
    kind: "decisions",
    courseId: args.courseId,
    removePinIds: args.pins
      .filter(
        (p) =>
          p.kind === "slot" &&
          p.groupId === args.groupId &&
          ids.has(p.lessonId),
      )
      .map((p) => p.id)
      .sort(),
  };
}

/**
 * Her rename or purpose for the spare lesson on a slot, as a change she
 * previews: the edit reserves the slot (ADR-018), so it is never a direct
 * save. A blank title is none; a title is cut to `SPARE_TITLE_LIMIT` characters.
 */
export function spareEditChange(args: {
  courseId: CourseId;
  slotKey: SlotKey;
  title: string | null;
  purpose: SparePurpose | null;
}): PlanChange {
  const title = (args.title ?? "").trim().slice(0, SPARE_TITLE_LIMIT);
  return {
    kind: "decisions",
    courseId: args.courseId,
    flexEdits: [
      {
        slotKey: args.slotKey,
        title: title === "" ? null : title,
        purpose: args.purpose,
      },
    ],
  };
}
