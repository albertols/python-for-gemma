import {
  type CatchUpOption,
  type CourseId,
  type CurriculumPack,
  catchUpOptions,
  delivered,
  expandLessons,
  freshOnHead,
  type IsoDate,
  type LessonId,
  lessonsFor,
  type ParityReport,
  type PlanInputs,
  type PlanSnapshot,
  parity,
  parseLessonId,
  type SlotKey,
  type SowItem,
  slotDate,
  type TimetableVersion,
  versionOn,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";
import {
  candidateKey,
  type PlanProposal,
  upToDateWith,
} from "./propose-plan.ts";

/** What the parity screen reads for one course. */
export interface ParityView {
  /**
   * What the course's groups are measured against: each other, or, for the
   * IGCSE course (11D alone), the department's assessment dates (spec 10.6).
   * Read from the course's board, never its id; said even with no plan.
   */
  against: ParityReport["against"];
  /** The head revision the plan was sequenced on; null when there is no plan. */
  revisionId: string | null;
  /**
   * False when the head is not the plan a re-plan would give today (or there
   * is no plan): the reports then count lessons she has not yet re-planned,
   * and the screen says "This counts the lessons you have not yet re-planned".
   */
  upToDate: boolean;
  /** One per pace set of two or more groups; against the department, one for the group alone. */
  reports: ParityReport[];
  /** Where each group of those reports is today, on the same plan, in group order. */
  positions: GroupPosition[];
}

/** Where a group is today on the plan parity counts on (made today on top of the head). */
export interface GroupPosition {
  groupId: string;
  /** Its next lesson from today on (a lesson or an extra, never a spare lesson); null when none is left. */
  nextLessonId: LessonId | null;
  /** That lesson's item, as her scheme names it. */
  itemTitle: string | null;
  /** "Markets 3 of 4", or "Markets — extra lesson 1". */
  lessonName: string | null;
  slotKey: SlotKey | null;
  /** The course's lessons it has delivered (taught, assumed, cover, homework, declared), as the gap counts them. */
  delivered: number;
}

const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);

/**
 * Each group's next lesson and delivered count on `fresh`, the plan made
 * today: a lesson cancelled and not yet re-planned is never named, because
 * the fresh plan has already moved it.
 */
export function positionsOn(
  fresh: PlanSnapshot,
  inputs: PlanInputs,
  groupIds: readonly string[],
  today: IsoDate,
): GroupPosition[] {
  const items = new Map(inputs.items.map((i) => [i.id, i]));
  // the course's lessons for a group's track, counted as `parity`'s gap counts them
  const courseOf = (groupId: string) =>
    new Set(
      expandLessons(
        inputs.items,
        [],
        "",
        inputs.groups.find((g) => g.id === groupId)?.track ?? "core",
      ).map((l) => l.id),
    );
  const ahead = fresh.placements
    .filter(
      (p): p is typeof p & { slotKey: SlotKey } =>
        p.slotKey !== null &&
        p.state === "planned" &&
        p.mergedInto === null &&
        slotDate(p.slotKey) >= today &&
        ["lesson", "extra"].includes(parseLessonId(p.lessonId).kind),
    )
    .sort(
      (a, b) =>
        slotDate(a.slotKey).localeCompare(slotDate(b.slotKey)) ||
        periodOf(a.slotKey) - periodOf(b.slotKey),
    );
  return [...groupIds].sort().map((groupId) => {
    const course = courseOf(groupId);
    const done = [...delivered(fresh, groupId)].filter((id) =>
      course.has(id),
    ).length;
    const next = ahead.find((p) => p.groupId === groupId);
    if (!next)
      return {
        groupId,
        nextLessonId: null,
        itemTitle: null,
        lessonName: null,
        slotKey: null,
        delivered: done,
      };
    const id = parseLessonId(next.lessonId);
    const item =
      id.kind === "lesson" || id.kind === "extra"
        ? items.get(id.itemId)
        : undefined;
    const lessonName =
      item === undefined || (id.kind !== "lesson" && id.kind !== "extra")
        ? null
        : id.kind === "extra"
          ? `${item.title} — extra lesson ${id.n}`
          : `${item.title} ${id.n} of ${lessonsFor(item, inputs.overrides, groupId)}`;
    return {
      groupId,
      nextLessonId: next.lessonId,
      itemTitle: item?.title ?? null,
      lessonName,
      slotKey: next.slotKey,
      delivered: done,
    };
  });
}

/** Said for a scheme item that links no chapter of the locked pack. */
export const NO_UNIT = "Not in a unit";

/** The unit code of the first pack chapter an item links to, else `NO_UNIT`. */
function unitsOf(
  pack: CurriculumPack,
  items: readonly SowItem[],
): (itemId: string) => string {
  const unitOfChapter = new Map(pack.chapters.map((c) => [c.id, c.unitId]));
  const codeOf = new Map(pack.units.map((u) => [u.id, u.code]));
  const refs = new Map(items.map((i) => [i.id, i.packRefs]));
  return (itemId) => {
    for (const ref of refs.get(itemId) ?? []) {
      const unitId = unitOfChapter.get(ref);
      const code = unitId === undefined ? undefined : codeOf.get(unitId);
      if (code !== undefined) return code;
    }
    return NO_UNIT;
  };
}

/** An empty timetable, for a data folder with no version at all: jitter 0. */
const NO_TIMETABLE = (today: IsoDate): TimetableVersion => ({
  id: "none",
  validFrom: today,
  entries: [],
  duties: [],
});

/** The timetable version in force today; an empty one when there is none. */
function timetableOn(repos: Repos, today: IsoDate): TimetableVersion {
  const versions = repos.timetable.versions();
  return versionOn(versions, today) ?? versions[0] ?? NO_TIMETABLE(today);
}

/**
 * Parity for a course's plan (spec 10.7, Task 3.4), computed on the plan
 * sequenced from today's inputs on top of the head (pre-flight finding 13),
 * with the timetable version in force today. An IGCSE course is measured
 * against the department's assessment dates (M6 Task 6.2, pre-flight
 * finding 3): `parity` with `againstDepartment`. Stores nothing.
 */
export function parityFor(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): ParityView {
  const course = courseOrThrow(repos, courseId);
  const againstDepartment = course.board === "IGCSE";
  const against = againstDepartment ? "department" : "groups";
  const head = repos.plans.head(courseId);
  const pack = packs.locked(courseId);
  if (!head || pack === null)
    return {
      against,
      revisionId: head?.id ?? null,
      upToDate: false,
      reports: [],
      positions: [],
    };
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const fresh = freshOnHead(inputs, head.snapshot);
  const timetable = timetableOn(repos, today);
  const reports = parity({
    snapshot: fresh,
    inputs,
    timetable,
    unitOf: unitsOf(pack, inputs.items),
    againstDepartment,
  });
  return {
    against,
    revisionId: head.id,
    upToDate: upToDateWith(inputs, head.snapshot, fresh),
    reports,
    positions: positionsOn(
      fresh,
      inputs,
      reports.flatMap((r) => r.groupIds),
      today,
    ),
  };
}

/** A catch-up option, its proposal (when it has one) with the key the apply sends back. */
export type CatchUpOptionView = Omit<CatchUpOption, "proposal"> & {
  proposal: PlanProposal | null;
};

/** What the parity screen reads for one group's catch-up options. */
export interface CatchUpView {
  /** The head revision the options were made on; null when there is no plan. */
  revisionId: string | null;
  options: CatchUpOptionView[];
}

/**
 * The catch-up options for one group at one checkpoint of a course's plan
 * (spec 10.7, Task 3.5), made on the plan sequenced from today's inputs on
 * top of the head, each proposal on the stored head. Choosing one is
 * `POST /api/changes/apply` with its change and candidate key. Stores nothing.
 * No plan: no options. A group or checkpoint the plan does not have is 404.
 */
export function catchUpFor(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  groupId: string,
  checkpointId: string,
  today: IsoDate,
): CatchUpView {
  courseOrThrow(repos, courseId);
  const head = repos.plans.head(courseId);
  if (!head || packs.locked(courseId) === null)
    return { revisionId: head?.id ?? null, options: [] };
  const options = catchUpOptions({
    planId: courseId,
    baseRevisionId: head.id,
    head: head.snapshot,
    inputs: loadPlanInputs(repos, packs, courseId, today),
    timetable: timetableOn(repos, today),
    groupId,
    checkpointId,
  });
  // "wait" is always offered: none means the plan has no such group or checkpoint
  if (options.length === 0)
    throw new ApiError(
      404,
      "not-found",
      "This plan has no such group or checkpoint.",
    );
  return {
    revisionId: head.id,
    options: options.map((o) => ({
      ...o,
      proposal:
        o.proposal === null
          ? null
          : { ...o.proposal, candidateKey: candidateKey(o.proposal.candidate) },
    })),
  };
}
