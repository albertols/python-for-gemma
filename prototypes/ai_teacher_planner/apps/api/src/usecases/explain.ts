import {
  type Explanation,
  explainPlacement,
  type GroupId,
  type IsoDate,
  type LessonId,
  loggedOutcomes,
  NOT_IN_THE_PLAN,
  type PlacementState,
  parseLessonId,
  type SlotKey,
  shownState,
  slotDate,
  specPointsFor,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { type LessonNoteView, readNote } from "./lesson-notes.ts";
import { courseOrThrow, groupsOf, loadPlanInputs } from "./plan-inputs.ts";
import { headsToPlan } from "./preview-change.ts";

/** What the lesson drawer shows beside the card (M5 Task 5.6). */
export interface ExplainView {
  explanation: Explanation;
  /** The state the board shows: her logged outcome, else the stored state, else assumed for a planned lesson before today. */
  state: PlacementState;
  /** The specification points the lesson's chapter covers, from the locked pack; none for a spare lesson or an assessment. */
  specPoints: { code: string; title: string }[];
  /** What she recorded for this lesson, in the order she wrote it. */
  log: {
    outcome: "taught" | "cover" | "skipped" | "half" | "homework";
    recordedOn: IsoDate;
    slotKey: SlotKey | null;
    note: string | null;
  }[];
  /** Her plan and files for the lesson; null for a spare lesson, which has none. */
  notes: LessonNoteView | null;
}

/**
 * Why the head she sees puts one lesson where it is (`explainPlacement` on
 * today's inputs), with its specification points (`specPointsFor` on the
 * locked pack), its log and her notes. Reads only. 404 for an unknown course,
 * a course with no plan, a group of another course, or a lesson the plan
 * does not place (on `slotKey`, when given).
 */
export function explainFor(
  repos: Repos,
  packs: PackStore,
  courseId: string,
  query: {
    groupId: GroupId;
    lessonId: LessonId;
    slotKey?: SlotKey | undefined;
  },
  today: IsoDate,
): ExplainView {
  const { groupId, lessonId } = query;
  courseOrThrow(repos, courseId);
  if (!groupsOf(repos, courseId).some((g) => g.id === groupId))
    throw new ApiError(404, "not-found", "That group is not in this course.");
  const head = headsToPlan(repos, packs).find((h) => h.planId === courseId);
  if (!head)
    throw new ApiError(404, "not-found", "This course has no accepted plan.");
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const snapshot = head.snapshot;
  let explanation: Explanation;
  try {
    explanation = explainPlacement({
      snapshot,
      inputs,
      groupId,
      lessonId,
      ...(query.slotKey ? { slotKey: query.slotKey } : {}),
    });
  } catch (e) {
    if (e instanceof Error && e.message === NOT_IN_THE_PLAN)
      throw new ApiError(404, "not-found", NOT_IN_THE_PLAN);
    throw e;
  }
  const log = repos.facts.log([groupId]);
  const placement =
    snapshot.placements.find(
      (p) =>
        p.groupId === groupId &&
        p.lessonId === lessonId &&
        (query.slotKey ? p.slotKey === query.slotKey : p.state === "planned"),
    ) ??
    snapshot.placements.find(
      (p) => p.groupId === groupId && p.lessonId === lessonId,
    );
  const slotKey =
    placement?.slotKey ??
    query.slotKey ??
    snapshot.assessments.find(
      (a) => a.groupId === groupId && a.itemId === lessonId,
    )?.slotKey ??
    null;
  const date = slotKey === null ? null : slotDate(slotKey);
  const state: PlacementState = placement
    ? date === null
      ? placement.state
      : shownState(
          placement,
          date,
          loggedOutcomes(log, snapshot.placements),
          today,
        )
    : date !== null && date < today
      ? "assumed"
      : "planned";
  const id = parseLessonId(lessonId);
  const content = id.kind === "lesson" || id.kind === "extra";
  const item = content
    ? inputs.items.find((i) => i.id === id.itemId)
    : undefined;
  const pack = packs.locked(courseId);
  return {
    explanation,
    state,
    specPoints:
      item && pack
        ? specPointsFor(pack, item.packRefs).map((p) => ({
            code: p.code,
            title: p.title,
          }))
        : [],
    log: log
      .filter((e) => e.groupId === groupId && e.lessonId === lessonId)
      .sort((a, b) => a.seq - b.seq)
      .map((e) => ({
        outcome: e.outcome,
        recordedOn: e.recordedOn,
        slotKey: e.slotKey,
        note: e.note,
      })),
    notes: content ? readNote(repos, groupId, lessonId) : null,
  };
}
