import {
  canMove,
  type GroupId,
  type IsoDate,
  type LessonId,
  type MoveTarget,
  moveTargets,
  parseLessonId,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, groupsOf, loadPlanInputs } from "./plan-inputs.ts";
import { headsToPlan, lessonTitle } from "./preview-change.ts";

/** A target as the board's "Move to…" dialog lists it: the slot, what is there now, and whether the lesson can go. */
export interface MoveTargetView extends MoveTarget {
  /** What is there now in words: a lesson's title, "Spare lesson", or the assessment's title; null for a free slot. */
  holdsTitle: string | null;
}

export interface MoveTargetsView {
  lessonId: LessonId;
  /** The lesson's own title: "Markets 2 of 4". */
  title: string;
  movable: boolean;
  /** Why the lesson cannot move at all; null when it can. */
  reason: string | null;
  targets: MoveTargetView[];
}

/**
 * Where one lesson of a group can go (spec 10.8): the head she sees, the
 * course's slots from today, and her pins read as they are stored. Reads only.
 * 404 when the course has no plan or the group is not in the course.
 */
export function moveTargetsFor(
  repos: Repos,
  packs: PackStore,
  courseId: string,
  groupId: GroupId,
  lessonId: LessonId,
  today: IsoDate,
): MoveTargetsView {
  courseOrThrow(repos, courseId);
  if (!groupsOf(repos, courseId).some((g) => g.id === groupId))
    throw new ApiError(404, "not-found", "That group is not in this course.");
  const head = headsToPlan(repos, packs).find((h) => h.planId === courseId);
  if (!head)
    throw new ApiError(404, "not-found", "This course has no accepted plan.");
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const name = lessonTitle(inputs, groupId);
  const itemTitle = new Map(inputs.items.map((i) => [i.id, i.title]));
  const titleOf = (id: LessonId) =>
    parseLessonId(id).kind === "spare" ? "Spare lesson" : name(id);
  const holdsTitle = (holds: LessonId | null) => {
    if (holds === null) return null;
    if (holds.startsWith("draft:")) return "Assessment";
    return itemTitle.get(holds) ?? titleOf(holds);
  };
  const args = {
    head: head.snapshot,
    slots: inputs.slots,
    today,
    groupId,
    lessonId,
    exams: inputs.exams,
    titleOf,
  };
  const can = canMove(args);
  return {
    lessonId,
    title: titleOf(lessonId),
    movable: can.ok,
    reason: can.ok ? null : can.reason,
    targets: moveTargets(args).map((t) => ({
      ...t,
      holdsTitle: holdsTitle(t.holds),
    })),
  };
}
