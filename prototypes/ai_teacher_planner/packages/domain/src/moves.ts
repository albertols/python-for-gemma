// Moving a lesson (M5, Task 5.1): a move is her slot pin, so a later reflow
// keeps the lesson where she put it (spec 10.8, scenario 9). These functions
// say which lessons can move, where to, what the change is, and which lessons
// end up out of order. They read the head she sees, never re-plan it.
import type { IsoDate } from "./dates.ts";
import type { ExternalExam } from "./exams.ts";
import { freezeHorizonEnd, isHistory, slotDate } from "./history.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import {
  type Conflict,
  draftsOf,
  editedSpareId,
  type Pin,
  type Placement,
  type PlanSnapshot,
} from "./plan.ts";
import type { PlanChange } from "./reflow.ts";
import type { SowItem } from "./scheme.ts";
import { bySlotOrder, type Slot, type SlotKey } from "./slots.ts";
import type { CourseId, GroupId, Period } from "./timetable.ts";

/** A lesson already behind her: the check-in corrects it, a move never does. */
export const HISTORY_CANNOT_MOVE =
  "This lesson is in the past. Use the check-in to correct what happened.";
/** A lesson in the freeze horizon: the `pin-frozen` sentence of the shared contract. */
export const FROZEN_CANNOT_MOVE =
  "This lesson is in the next two teaching days, so it stays where it is.";
/** A target in the freeze horizon (today and the next teaching day). */
export const HORIZON_TARGET =
  'This is today or the next teaching day, so it stays as planned. Use "A lesson was lost" if it cannot happen.';
export const EXTRA_CANNOT_MOVE =
  "An extra lesson goes where the plan has room; move one of the chapter's own lessons instead.";
export const ASSESSMENT_CANNOT_MOVE = "Change its date in the scheme of work.";
export const DRAFT_CANNOT_MOVE = "Make it mine first.";
export const NOT_IN_PLAN = "This lesson is not in the plan.";
export const HOMEWORK_CANNOT_MOVE =
  "You set this as homework, so it takes no lesson.";
export const DECLARED_CANNOT_MOVE =
  "You said this was taught before you started using the planner.";
export const REVISION_BLOCK =
  "The revision block is all spare lessons already.";
export const HERE_ALREADY = "This lesson is here already.";
export const COVER_TARGET = "You are away for this lesson.";
export const AFTER_EXAM_TARGET = "After the official exam";
export const ASSESSMENT_TARGET = "An assessment is in this lesson";
export const EDITED_SPARE_TARGET =
  "You named this spare lesson, so it keeps this slot.";
const CANCELLED_TARGET = "This lesson is cancelled.";
/** A slot holding another lesson she pinned. */
export const pinnedTarget = (title: string) =>
  `You put ${title} here. Unpin it first.`;
/** A pin onto a slot the group does not have (or one already behind her). */
export const noSlotTarget = (groupId: GroupId) =>
  `There is no lesson of ${groupId} then.`;

/** One of the group's slots from today, and whether the lesson can go there. */
export interface MoveTarget {
  slotKey: SlotKey;
  date: IsoDate;
  period: Period;
  /** What the head has there: a lesson (the first of a merged pair), else an assessment's item id or a draft id; null for nothing. */
  holds: LessonId | null;
  allowed: boolean;
  /** Why it is not allowed; null when it is. */
  reason: string | null;
}

/** The pin id of her move of a lesson: one per lesson, so moving it again replaces it. */
export const movePinId = (groupId: GroupId, lessonId: LessonId) =>
  `move:${groupId}:${lessonId}`;

/** What the move rules read from the head, worked out once. */
interface Context {
  head: PlanSnapshot;
  today: IsoDate;
  groupId: GroupId;
  /** The last frozen day; null when no teaching day is left (everything from today is frozen). */
  horizonEnd: IsoDate | null;
  /** The group's last official exam: from that day on it has no lessons. */
  cutoff: IsoDate | null;
  /** The group's head placement on each slot (the first of a merged pair). */
  holder: Map<SlotKey, Placement>;
  /** The group's slots holding a whole-slot assessment or draft, with its id. */
  whole: Map<SlotKey, string>;
  /** Any assessment or draft on the slot, with its id. */
  assessmentOn: Map<SlotKey, string>;
  titleOf: (lessonId: LessonId) => string;
}

function contextOf(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  groupId: GroupId;
  exams?: readonly ExternalExam[] | undefined;
  titleOf?: ((lessonId: LessonId) => string) | undefined;
}): Context {
  const { head, today, groupId } = args;
  // the horizon as the sequencer works it out: from the slots of the plan's own groups
  const ours = new Set(
    [...head.placements, ...head.assessments].map((p) => p.groupId),
  );
  const horizonEnd = freezeHorizonEnd(
    today,
    args.slots.filter((s) => ours.has(s.groupId)),
  );
  let cutoff: IsoDate | null = null;
  for (const e of args.exams ?? [])
    if (e.groupIds.includes(groupId) && (cutoff === null || e.date > cutoff))
      cutoff = e.date;
  const holder = new Map<SlotKey, Placement>();
  for (const p of head.placements)
    if (p.groupId === groupId && p.slotKey !== null && p.mergedInto === null)
      holder.set(p.slotKey, p);
  const whole = new Map<SlotKey, string>();
  const assessmentOn = new Map<SlotKey, string>();
  for (const a of head.assessments)
    if (a.groupId === groupId) {
      assessmentOn.set(a.slotKey, a.itemId);
      if (a.slotUse === "whole") whole.set(a.slotKey, a.itemId);
    }
  for (const d of draftsOf(head))
    if (d.groupId === groupId) {
      assessmentOn.set(d.slotKey, d.draftId);
      if (d.slotUse === "whole") whole.set(d.slotKey, d.draftId);
    }
  return {
    head,
    today,
    groupId,
    horizonEnd,
    cutoff,
    holder,
    whole,
    assessmentOn,
    titleOf: args.titleOf ?? ((id) => id),
  };
}

/** The group's placement of a lesson, the planned one first; a merged second answers for its first. */
function placementOf(
  head: PlanSnapshot,
  groupId: GroupId,
  lessonId: LessonId,
): Placement | undefined {
  const own = head.placements.filter(
    (p) => p.groupId === groupId && p.lessonId === lessonId,
  );
  const p = own.find((x) => x.state === "planned") ?? own[0];
  if (p?.mergedInto != null) {
    const first = placementOf(head, groupId, p.mergedInto);
    if (first) return first;
  }
  return p;
}

/** Why a lesson that is not a placement of hers cannot move: an extra, an assessment or a draft; null otherwise. */
function kindRefusal(ctx: Context, lessonId: LessonId): string | null {
  if (lessonId.startsWith("draft:")) return DRAFT_CANNOT_MOVE;
  if (parseLessonId(lessonId).kind === "extra") return EXTRA_CANNOT_MOVE;
  if (
    ctx.head.assessments.some(
      (a) => a.groupId === ctx.groupId && a.itemId === lessonId,
    )
  )
    return ASSESSMENT_CANNOT_MOVE;
  return null;
}

/** Why the lesson on this placement cannot move; null when it can. */
function placementRefusal(ctx: Context, p: Placement): string | null {
  if (p.state === "homework") return HOMEWORK_CANNOT_MOVE;
  if (p.state === "declared") return DECLARED_CANNOT_MOVE;
  if (isHistory(p)) return HISTORY_CANNOT_MOVE;
  if (p.slotKey === null) return NOT_IN_PLAN;
  const date = slotDate(p.slotKey);
  if (date < ctx.today) return HISTORY_CANNOT_MOVE;
  if (ctx.horizonEnd === null || date <= ctx.horizonEnd)
    return FROZEN_CANNOT_MOVE;
  if (p.purpose === "revision") return REVISION_BLOCK;
  return null;
}

/**
 * Whether she can move a lesson of the head (spec 10.8): it is planned, on a
 * slot after the freeze horizon, and not an extra, an assessment or a draft.
 * A spare lesson can move (by moving her edit), except one of the revision
 * block. The second lesson of a merged pair answers for its first. `slots`
 * are the plan's slots, as in `PlanInputs`.
 */
export function canMove(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  groupId: GroupId;
  lessonId: LessonId;
}): { ok: true } | { ok: false; reason: string } {
  const ctx = contextOf(args);
  const reason = lessonRefusal(ctx, args.lessonId, true);
  return reason === null ? { ok: true } : { ok: false, reason };
}

/**
 * Why a lesson the head places cannot take a new decision of hers (a merge
 * or homework, M5 Task 5.4 fix round): it is behind her or inside the freeze
 * horizon. The placement part of `canMove` only: any kind of lesson passes
 * (a catch-up may condense two extras), and a lesson the head does not place,
 * or places on no slot, is the engine's to judge. Null when it may.
 */
export function placementRefusalFor(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  groupId: GroupId;
  lessonId: LessonId;
}): string | null {
  const p = placementOf(args.head, args.groupId, args.lessonId);
  if (!p || (p.slotKey === null && p.state === "planned")) return null;
  return placementRefusal(contextOf(args), p);
}

/** `canMove`'s reason. With `strict` false a lesson the head does not place is not refused: the engine judges it. */
function lessonRefusal(
  ctx: Context,
  lessonId: LessonId,
  strict: boolean,
): string | null {
  const byKind = kindRefusal(ctx, lessonId);
  if (byKind !== null) return byKind;
  const p = placementOf(ctx.head, ctx.groupId, lessonId);
  if (!p) return strict ? NOT_IN_PLAN : null;
  return placementRefusal(ctx, p);
}

/**
 * Why a slot cannot take the lesson; null when it can. `ownSlot` is where the
 * lesson is now (`here` is said there); `replacing` are the pins the change
 * itself replaces or removes, so a slot they hold is free.
 */
function targetRefusal(
  ctx: Context,
  slot: Slot,
  lesson: {
    lessonId: LessonId;
    ownSlot: SlotKey | null;
    here: string | null;
    replacing: readonly Pin[];
  },
): string | null {
  if (slot.key === lesson.ownSlot) return lesson.here;
  if (ctx.horizonEnd === null || slot.date <= ctx.horizonEnd)
    return HORIZON_TARGET;
  if (slot.status === "cancelled")
    return slot.reasons.length > 0
      ? slot.reasons.map((r) => r.text).join("; ")
      : CANCELLED_TARGET;
  if (slot.status === "cover") return COVER_TARGET;
  if (ctx.cutoff !== null && slot.date >= ctx.cutoff) return AFTER_EXAM_TARGET;
  if (ctx.whole.has(slot.key)) return ASSESSMENT_TARGET;
  const holder = ctx.holder.get(slot.key);
  if (!holder) return null;
  const spare = parseLessonId(lesson.lessonId).kind === "spare";
  if (spare && holder.purpose === "revision") return REVISION_BLOCK;
  if (holder.lessonId === editedSpareId(slot.key)) return EDITED_SPARE_TARGET;
  const replaced = lesson.replacing.some(
    (r) =>
      r.kind === "slot" &&
      r.groupId === holder.groupId &&
      r.slotKey === slot.key &&
      r.lessonId === holder.lessonId,
  );
  if (holder.pinned && holder.lessonId !== lesson.lessonId && !replaced)
    return pinnedTarget(ctx.titleOf(holder.lessonId));
  return null;
}

/**
 * Where she can move a lesson to: the group's slots from today, in slot
 * order, each period of a double on its own. A slot is not allowed, with the
 * reason, when it is in the freeze horizon, cancelled, a cover slot, on or
 * after the group's official exam (`exams`, the plan's), holds a whole-slot
 * assessment, her edited spare lesson, or another lesson she pinned
 * (`titleOf` names it), or is in the revision block and the lesson is a spare
 * one. A slot holding a lesson that is not pinned is allowed: that lesson
 * flows on. When the lesson cannot move at all, every target gives its reason.
 */
export function moveTargets(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  groupId: GroupId;
  lessonId: LessonId;
  exams?: readonly ExternalExam[] | undefined;
  titleOf?: ((lessonId: LessonId) => string) | undefined;
}): MoveTarget[] {
  const ctx = contextOf(args);
  const cannot = lessonRefusal(ctx, args.lessonId, true);
  const own = placementOf(args.head, args.groupId, args.lessonId);
  const lesson = {
    lessonId: own?.lessonId ?? args.lessonId,
    ownSlot: own?.slotKey ?? null,
    here: HERE_ALREADY,
    replacing: [],
  };
  return args.slots
    .filter((s) => s.groupId === args.groupId && s.date >= args.today)
    .sort(bySlotOrder)
    .map((slot) => {
      const reason = cannot ?? targetRefusal(ctx, slot, lesson);
      return {
        slotKey: slot.key,
        date: slot.date,
        period: slot.period,
        holds:
          ctx.holder.get(slot.key)?.lessonId ??
          ctx.assessmentOn.get(slot.key) ??
          null,
        allowed: reason === null,
        reason,
      };
    });
}

/**
 * Why the server refuses a new slot pin before it is previewed (pre-flight
 * finding 3): the engine would honour it and move something it never moves on
 * its own (an assessment, her edited spare, a frozen lesson), or could not
 * honour it at all. Checked: the lesson as `canMove` checks it, when the head
 * places it (a lesson the head does not place is the engine's to judge), and
 * the slot as `moveTargets` checks it, except that a slot holding a lesson
 * pinned by one of `replacing` (the pins the same change replaces or removes)
 * is free. A pin on the lesson's own slot is not refused. A not-after pin
 * never is. Null when the pin may be previewed.
 */
export function pinRefusal(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  pin: Pin;
  replacing: readonly Pin[];
  exams?: readonly ExternalExam[] | undefined;
  titleOf?: ((lessonId: LessonId) => string) | undefined;
}): string | null {
  const { pin } = args;
  if (pin.kind !== "slot") return null;
  const ctx = contextOf({ ...args, groupId: pin.groupId });
  const cannot = lessonRefusal(ctx, pin.lessonId, false);
  if (cannot !== null) return cannot;
  const slot = args.slots.find(
    (s) => s.key === pin.slotKey && s.groupId === pin.groupId,
  );
  if (!slot || slot.date < args.today) return noSlotTarget(pin.groupId);
  const own = placementOf(args.head, pin.groupId, pin.lessonId);
  return targetRefusal(ctx, slot, {
    lessonId: own?.lessonId ?? pin.lessonId,
    ownSlot: own?.slotKey ?? null,
    here: null,
    replacing: args.replacing,
  });
}

/**
 * Why a spare lesson's move cannot go to `slotKey` (Task 5.1 review, carried
 * to 5.4): the target of her edit is checked as `moveTargets` checks a spare
 * lesson's targets, so a slot that became cancelled, frozen or a cover slot
 * after the board was drawn stores no edit that reserves nothing. A slot the
 * group does not have, or one behind her, is refused too. Null when it may go there.
 */
export function spareTargetRefusal(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  slotKey: SlotKey;
  exams?: readonly ExternalExam[] | undefined;
  titleOf?: ((lessonId: LessonId) => string) | undefined;
}): string | null {
  const groupId = args.slotKey.split("|")[0] ?? "";
  const ctx = contextOf({ ...args, groupId });
  const slot = args.slots.find(
    (s) => s.key === args.slotKey && s.groupId === groupId,
  );
  if (!slot || slot.date < args.today) return noSlotTarget(groupId);
  return targetRefusal(ctx, slot, {
    // any spare: the rules for a spare lesson's targets (no revision-block slot)
    lessonId: "flex:",
    ownSlot: null,
    here: null,
    replacing: [],
  });
}

/**
 * Why a spare lesson's move (`moveSpare`) is refused before it is previewed:
 * the spare is behind her or frozen (`placementRefusalFor`), the target is its
 * own slot, or the target cannot take a spare lesson (`spareTargetRefusal`).
 * A spare the head does not place is refused earlier (422 `not-a-spare`).
 */
export function spareMoveRefusal(args: {
  head: PlanSnapshot;
  slots: readonly Slot[];
  today: IsoDate;
  lessonId: LessonId;
  to: SlotKey;
  exams?: readonly ExternalExam[] | undefined;
  titleOf?: ((lessonId: LessonId) => string) | undefined;
}): string | null {
  const groupId = args.to.split("|")[0] ?? "";
  const own = placementOf(args.head, groupId, args.lessonId);
  const lesson = placementRefusalFor({ ...args, groupId });
  if (lesson !== null) return lesson;
  if (own?.slotKey === args.to) return HERE_ALREADY;
  return spareTargetRefusal({ ...args, slotKey: args.to });
}

/**
 * Her move as a plan change. A lesson gets one slot pin, `move:${groupId}:${lessonId}`
 * (moving it again replaces it), and the lesson's other slot pins are removed
 * (an HL helper choice, say); not-after pins stay. A spare lesson's move is
 * `moveSpare`: the planner moves her edit (her title and purpose go to the
 * target, the old slot loses its edit).
 */
export function moveChange(args: {
  courseId: CourseId;
  groupId: GroupId;
  lessonId: LessonId;
  toSlotKey: SlotKey;
  pins: readonly Pin[];
}): PlanChange {
  const { courseId, groupId, lessonId, toSlotKey } = args;
  if (parseLessonId(lessonId).kind === "spare")
    return {
      kind: "decisions",
      courseId,
      moveSpare: { lessonId, to: toSlotKey },
    };
  const id = movePinId(groupId, lessonId);
  return {
    kind: "decisions",
    courseId,
    pins: [{ id, groupId, lessonId, kind: "slot", slotKey: toSlotKey }],
    removePinIds: args.pins
      .filter(
        (p) =>
          p.kind === "slot" &&
          p.groupId === groupId &&
          p.lessonId === lessonId &&
          p.id !== id,
      )
      .map((p) => p.id)
      .sort(),
  };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The lessons that come before `lessonId` in scheme order but are taught
 * after it in `candidate` (the plan with her move), in scheme order: what the
 * preview says is now out of order. Her choice, so it is allowed; it is only
 * said. Spare lessons have no place in the scheme and are never listed.
 */
export function outOfOrder(
  candidate: PlanSnapshot,
  slots: readonly Slot[],
  items: readonly SowItem[],
  groupId: GroupId,
  lessonId: LessonId,
): LessonId[] {
  return orderClashes(candidate, slots, items, groupId, lessonId, "behind");
}

/**
 * The other way round: the lessons that come after `lessonId` in scheme order
 * but are taught before it in `candidate`, in scheme order. Moving a lesson
 * later does this (the lessons behind it fill its old slot), and the preview
 * says so as well. Her choice; it is only said.
 */
export function outOfOrderAhead(
  candidate: PlanSnapshot,
  slots: readonly Slot[],
  items: readonly SowItem[],
  groupId: GroupId,
  lessonId: LessonId,
): LessonId[] {
  return orderClashes(candidate, slots, items, groupId, lessonId, "ahead");
}

function orderClashes(
  candidate: PlanSnapshot,
  slots: readonly Slot[],
  items: readonly SowItem[],
  groupId: GroupId,
  lessonId: LessonId,
  which: "behind" | "ahead",
): LessonId[] {
  const orderOf = new Map(items.map((i) => [i.id, i.order]));
  /** Scheme order: the item's order, its own lessons, then its extras. */
  const rank = (id: LessonId): [number, string, number, number] | null => {
    const p = parseLessonId(id);
    if (p.kind !== "lesson" && p.kind !== "extra") return null;
    const order = orderOf.get(p.itemId);
    if (order === undefined) return null;
    return [order, p.itemId, p.kind === "extra" ? 1 : 0, p.n];
  };
  const before = (
    a: [number, string, number, number],
    b: [number, string, number, number],
  ) => a[0] - b[0] || cmp(a[1], b[1]) || a[2] - b[2] || a[3] - b[3];
  const slotOf = new Map(slots.map((s) => [s.key, s]));
  /** Slot order; a key missing from `slots` is ordered by its date and period. */
  const later = (a: SlotKey, b: SlotKey) => {
    const x = slotOf.get(a);
    const y = slotOf.get(b);
    if (x && y) return bySlotOrder(x, y) > 0;
    const period = (k: SlotKey) => Number(k.split("|")[2] ?? 0);
    return (
      cmp(slotDate(a), slotDate(b)) > 0 ||
      (slotDate(a) === slotDate(b) && period(a) > period(b))
    );
  };
  const mine = candidate.placements.filter(
    (p): p is Placement & { slotKey: SlotKey } =>
      p.groupId === groupId && p.slotKey !== null,
  );
  const moved = mine.find((p) => p.lessonId === lessonId);
  const movedRank = rank(lessonId);
  if (!moved || !movedRank) return [];
  const out = new Map<LessonId, [number, string, number, number]>();
  for (const p of mine) {
    const r = rank(p.lessonId);
    if (!r) continue;
    const clash =
      which === "behind"
        ? before(r, movedRank) < 0 && later(p.slotKey, moved.slotKey)
        : before(r, movedRank) > 0 && later(moved.slotKey, p.slotKey);
    if (clash) out.set(p.lessonId, r);
  }
  return [...out].sort(([, a], [, b]) => before(a, b)).map(([id]) => id);
}

/** The conflicts that mean the engine could not honour a pin. */
const PIN_CONFLICTS: ReadonlySet<Conflict["kind"]> = new Set([
  "pin-slot-unavailable",
  "pin-frozen",
  "pin-lesson-unknown",
]);

/**
 * The conflicts of a candidate that name one of `pinIds` (the pins a change
 * adds) as not honoured: such a change cannot be applied (409 `pin-unavailable`),
 * and the preview's "Record and apply" is off.
 */
export function changePinConflicts(
  pinIds: readonly string[],
  conflicts: readonly Conflict[],
): Conflict[] {
  const ids = new Set(pinIds);
  return conflicts.filter(
    (c) => PIN_CONFLICTS.has(c.kind) && "pinId" in c && ids.has(c.pinId),
  );
}

/** One sentence for a pin conflict of the change, as the apply's 409 says it. */
export function pinConflictReason(c: Conflict): string {
  switch (c.kind) {
    case "pin-frozen":
      return FROZEN_CANNOT_MOVE;
    case "pin-lesson-unknown":
      return "This lesson is not in the scheme, so it cannot be pinned.";
    default:
      return "The lesson you chose cannot take it now. Choose another.";
  }
}
