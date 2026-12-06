import { createHash } from "node:crypto";
import {
  type CourseId,
  draftsOf,
  freshOnHead,
  type IsoDate,
  isUpToDate,
  type Placement,
  type PlanInputs,
  type PlanRevision,
  type PlanSnapshot,
  type Proposal,
  propose,
  type Slot,
  snapshotKey,
  strandedPlacements,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";

/** A proposal and the key of its candidate, which the accept sends back. */
export type PlanProposal = Proposal & { candidateKey: string };

/**
 * Names one candidate plan exactly. SHA-256 of `snapshotKey`, hashed here with
 * node:crypto because it must be synchronous: the accept recomputes the plan,
 * compares keys and stores it with nothing able to run in between.
 */
export function candidateKey(snapshot: PlanSnapshot): string {
  return createHash("sha256").update(snapshotKey(snapshot)).digest("hex");
}

/** Every group of the course needs a position before a plan can be made: we never guess where she is. */
function requirePositions(inputs: PlanInputs): void {
  const have = new Set(inputs.positions.map((p) => p.groupId));
  const missing = inputs.groups
    .map((g) => g.id)
    .filter((g) => !have.has(g))
    .sort();
  if (missing.length > 0)
    throw new ApiError(
      422,
      "positions-needed",
      `Say where each group is in the scheme before planning: ${missing.join(", ")}.`,
    );
}

/**
 * Every topic needs a number of lessons before a plan can be made: a teaching item at 0
 * ("not set", as the pack build leaves it) is not planned as nothing. A group's own count
 * above 0 is a number for that group, so the item can be planned.
 */
export function requireCounts(inputs: PlanInputs): void {
  const groups = new Set(inputs.groups.map((g) => g.id));
  const notSet = inputs.items.filter(
    (i) =>
      i.kind === "teaching" &&
      i.lessons === 0 &&
      !inputs.overrides.some(
        (o) => o.itemId === i.id && o.lessons > 0 && groups.has(o.groupId),
      ),
  );
  if (notSet.length > 0)
    throw new ApiError(
      422,
      "counts-needed",
      `Give these topics a number of lessons before planning: ${notSet.map((i) => i.title).join(", ")}.`,
    );
}

/** A proposal from what is stored now, on the current head. Stores nothing. */
export function proposePlan(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): PlanProposal {
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  requirePositions(inputs);
  requireCounts(inputs);
  const head = repos.plans.head(courseId);
  const proposal = propose({
    planId: courseId,
    baseRevisionId: head?.id ?? null,
    head: head?.snapshot ?? null,
    inputs,
    label: head ? `Re-plan on ${today}` : "First plan",
  });
  return { ...proposal, candidateKey: candidateKey(proposal.candidate) };
}

/** A lesson or assessment of the head, from today on, whose slot is not in the calendar and timetable any more. */
export interface WithoutSlot {
  groupId: string;
  /** The lesson id, or the assessment's item id. */
  id: string;
  kind: "lesson" | "assessment";
  slotKey: string;
}

export interface PlanStatus {
  head: PlanRevision | null;
  canUndo: boolean;
  /** M6b: the plan undo goes back to (the head's parent), by id and label; null for a first plan or none. */
  parent: { id: string; label: string } | null;
  /** M6b: the change she undid last, which redo puts back; stored by undo (`plans.redo_id`); null until an undo, and again once a redo or a newer plan is accepted. */
  redo: { id: string; label: string } | null;
  /** False when there is no plan, or a new plan made today would differ (see `isUpToDate`). */
  upToDate: boolean;
  /**
   * The head's lessons and assessments from today on whose slot no longer
   * exists (her timetable or a week label changed), so the board has no cell
   * for them. Spare lessons are left out: losing one is not a lesson to teach.
   */
  withoutSlot: WithoutSlot[];
  /**
   * M3: the head's lessons that need a decision (`strandedPlacements`): planned
   * from today on, not spare lessons, on a slot that is now cancelled, gone,
   * or a cover slot the head does not mark as cover. Derived, never stored.
   */
  stranded: Placement[];
}

/** The head, whether undo can go back and to what, what redo would put back, and whether the head is still the plan. */
export function planStatus(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): PlanStatus {
  courseOrThrow(repos, courseId);
  const head = repos.plans.head(courseId);
  if (!head)
    return {
      head: null,
      canUndo: false,
      parent: null,
      redo: null,
      upToDate: false,
      withoutSlot: [],
      stranded: [],
    };
  const inputs =
    packs.locked(courseId) !== null
      ? loadPlanInputs(repos, packs, courseId, today)
      : null;
  const parent =
    head.parentId === null ? null : repos.plans.brief(head.parentId);
  const undone = repos.plans.redoOffer(courseId);
  return {
    head,
    canUndo: head.parentId !== null,
    parent: parent ? { id: parent.id, label: parent.label } : null,
    redo: undone ? { id: undone.id, label: undone.label } : null,
    upToDate: inputs !== null && upToDateFrom(inputs, head),
    withoutSlot: inputs ? withoutSlot(head, inputs.slots, today) : [],
    stranded: inputs
      ? strandedPlacements(head.snapshot, inputs.slots, today)
      : [],
  };
}

const dateOf = (slotKey: string) => slotKey.split("|")[1] ?? "";

function withoutSlot(
  head: PlanRevision,
  slots: readonly Slot[],
  today: IsoDate,
): WithoutSlot[] {
  const keys = new Set(slots.map((s) => s.key));
  const missing = (slotKey: string | null): slotKey is string =>
    slotKey !== null && dateOf(slotKey) >= today && !keys.has(slotKey);
  const out: WithoutSlot[] = [];
  for (const p of head.snapshot.placements)
    if (
      p.state === "planned" &&
      !p.lessonId.startsWith("flex:") &&
      missing(p.slotKey)
    )
      out.push({
        groupId: p.groupId,
        id: p.lessonId,
        kind: "lesson",
        slotKey: p.slotKey,
      });
  for (const a of head.snapshot.assessments)
    if (missing(a.slotKey))
      out.push({
        groupId: a.groupId,
        id: a.itemId,
        kind: "assessment",
        slotKey: a.slotKey,
      });
  for (const d of draftsOf(head.snapshot))
    if (d.state === "planned" && missing(d.slotKey))
      out.push({
        groupId: d.groupId,
        id: d.draftId,
        kind: "assessment",
        slotKey: d.slotKey,
      });
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return out.sort(
    (x, y) =>
      cmp(dateOf(x.slotKey), dateOf(y.slotKey)) ||
      cmp(x.slotKey, y.slotKey) ||
      cmp(x.id, y.id),
  );
}

/** Whether the head is still the plan: `isUpToDate` against `fresh`. */
export function upToDateWith(
  inputs: PlanInputs,
  head: PlanSnapshot,
  fresh: PlanSnapshot,
): boolean {
  return isUpToDate({
    head,
    fresh,
    slots: inputs.slots,
    flexEdits: inputs.flexEdits,
  });
}

function upToDateFrom(inputs: PlanInputs, head: PlanRevision): boolean {
  return upToDateWith(
    inputs,
    head.snapshot,
    freshOnHead(inputs, head.snapshot),
  );
}
