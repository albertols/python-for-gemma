import {
  type AssessmentEntry,
  type AssessmentWarning,
  assessmentEntries,
  assessmentWarnings,
  type CourseId,
  type ExamEvent,
  examEventsOf,
  freshOnHead,
  type Group,
  type GroupId,
  type GroupOverride,
  type IsoDate,
  type LessonLogEntry,
  type ParentsEvening,
  type PlanSnapshot,
  type Position,
  type ReportWindow,
  type SowItem,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos, StoredSitting } from "../repos/ports.ts";
import {
  courseOrThrow,
  groupsOf,
  loadPlanInputs,
  reportWindows,
} from "./plan-inputs.ts";
import { loadPlanning, type Planning } from "./planning.ts";
import { headsToPlan } from "./preview-change.ts";
import { upToDateWith } from "./propose-plan.ts";

/** Said for a course with no accepted plan: its groups get no warnings. */
export const NO_PLAN_YET = "No plan yet";

/** One course on the calendar: whether its entries come from a plan. */
export interface CalendarCourse {
  courseId: CourseId;
  title: string;
  board: "IAL" | "IB" | "IGCSE";
  /** Its groups, by id. */
  groupIds: GroupId[];
  /** True when the course has an accepted plan (and a locked pack). */
  hasPlan: boolean;
  /** The head the entries were planned on top of; null with no plan. */
  revisionId: string | null;
  /**
   * False when the head is not the plan a re-plan would give today (or there
   * is no plan): the entries are where a re-plan would put them, and the
   * screen says this counts what she has not re-planned yet.
   */
  upToDate: boolean;
  /** "No plan yet" for a course with no plan; else null. */
  note: string | null;
}

/** What the Assessments screen reads (Task 6.4; the screen is Task 6.6). */
export interface AssessmentCalendarView {
  courses: CalendarCourse[];
  entries: AssessmentEntry[];
  warnings: AssessmentWarning[];
  /** The mock weeks and official exams the warnings were checked against. */
  examEvents: ExamEvent[];
  reportWindows: ReportWindow[];
  parentsEvenings: ParentsEvening[];
}

interface CoursePlan {
  courseId: CourseId;
  revisionId: string | null;
  upToDate: boolean;
  snapshot: PlanSnapshot | null;
  items: SowItem[];
  groups: Group[];
  log: LessonLogEntry[];
  positions: Position[];
  overrides: GroupOverride[];
}

/**
 * Each course's plan as the calendar reads it (pre-flight finding 13): the
 * plan made today on top of the head (`freshOnHead`), so a disruption she has
 * recorded but not re-planned already shows where the assessment would move.
 * A course with no plan (or no locked pack) has its scheme items only.
 */
function coursePlans(repos: Repos, packs: PackStore, today: IsoDate) {
  const heads = headsToPlan(repos, packs);
  return repos.courses.list().map((course): CoursePlan => {
    const head = heads.find((h) => h.planId === course.id);
    if (!head)
      return {
        courseId: course.id,
        revisionId: null,
        upToDate: false,
        snapshot: null,
        items: repos.scheme.items(course.id),
        groups: groupsOf(repos, course.id),
        log: [],
        positions: [],
        overrides: [],
      };
    const inputs = loadPlanInputs(repos, packs, course.id, today);
    const fresh = freshOnHead(inputs, head.snapshot);
    return {
      courseId: course.id,
      revisionId: head.id,
      upToDate: upToDateWith(inputs, head.snapshot, fresh),
      snapshot: fresh,
      items: inputs.items,
      groups: inputs.groups,
      log: inputs.log,
      positions: inputs.positions,
      overrides: inputs.overrides,
    };
  });
}

/** The entries of every course, read with her sittings. */
function entriesOf(
  repos: Repos,
  plans: readonly CoursePlan[],
  planning: Pick<Planning, "slots" | "terms">,
  today: IsoDate,
): AssessmentEntry[] {
  return assessmentEntries({
    plans: plans.map((p) => ({
      snapshot: p.snapshot,
      items: p.items,
      groups: p.groups,
      log: p.log,
      positions: p.positions,
      overrides: p.overrides,
    })),
    slots: planning.slots,
    terms: planning.terms,
    sittings: repos.sittings.list(),
    today,
  });
}

/**
 * The assessment calendar (spec scenario 11, Task 6.4): every assessment of
 * every group, hers and the drafts from her rule, with whether each was sat,
 * and the warnings for the groups whose course has a plan. Exam events come
 * from what cancels her lessons (mock exams, external exams) and from the
 * official exams. Stores nothing.
 */
export function assessmentCalendar(
  repos: Repos,
  packs: PackStore,
  today: IsoDate,
): AssessmentCalendarView {
  const planning = loadPlanning(repos);
  const plans = coursePlans(repos, packs, today);
  const entries = entriesOf(repos, plans, planning, today);
  const examEvents = examEventsOf({
    disruptions: planning.disruptions,
    groups: planning.groups,
    exams: repos.exams.list(),
  });
  const warnings = assessmentWarnings({
    entries,
    groups: plans.flatMap((p) => (p.snapshot === null ? [] : p.groups)),
    terms: planning.terms,
    examEvents,
    today,
  });
  const titles = new Map(repos.courses.list().map((c) => [c.id, c] as const));
  return {
    courses: plans.map((p) => {
      const course = titles.get(p.courseId);
      return {
        courseId: p.courseId,
        title: course?.title ?? p.courseId,
        board: course?.board ?? "IAL",
        groupIds: groupsOf(repos, p.courseId).map((g) => g.id),
        hasPlan: p.snapshot !== null,
        revisionId: p.revisionId,
        upToDate: p.upToDate,
        note: p.snapshot === null ? NO_PLAN_YET : null,
      };
    }),
    entries,
    warnings,
    examEvents,
    reportWindows: reportWindows(repos),
    parentsEvenings: repos.calendar
      .evenings()
      .map(({ id, yearGroup, label, date }) => ({
        id,
        yearGroup,
        label,
        date,
      })),
  };
}

/**
 * Stores whether a group sat one of her assessments (pre-flight finding 1): a
 * fact, never a plan change, so nothing is previewed and no plan moves. 404
 * for an unknown course, a group that is not the course's, or an item that is
 * not one of her assessments for that group; 409 `not-sat-yet` when the
 * group's slot for it (else her date) is today or later, or it has neither.
 */
export function recordSitting(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  itemId: string,
  groupId: GroupId,
  sat: boolean,
  today: IsoDate,
): StoredSitting {
  courseOrThrow(repos, courseId);
  if (!groupsOf(repos, courseId).some((g) => g.id === groupId))
    throw new ApiError(
      404,
      "not-found",
      `There is no group ${groupId} in this course.`,
    );
  const plans = coursePlans(repos, packs, today).filter(
    (p) => p.courseId === courseId,
  );
  const entry = entriesOf(repos, plans, loadPlanning(repos), today).find(
    (e) =>
      e.origin === "scheme" && e.itemId === itemId && e.groupId === groupId,
  );
  if (!entry)
    throw new ApiError(
      404,
      "not-found",
      `There is no assessment ${itemId} for ${groupId} in this course.`,
    );
  // one behind her position has no date but is assumed sat: she may answer
  // it, and change her answer later (only one still to come is "planned")
  if (entry.date === null ? entry.state === "planned" : entry.date >= today)
    throw new ApiError(
      409,
      "not-sat-yet",
      entry.date === null
        ? `${groupId} has no date for ${entry.title} yet, so it cannot have been sat.`
        : `${groupId} sits ${entry.title} on ${entry.date}: you can say whether it was sat once that day has passed.`,
    );
  repos.sittings.set(courseId, itemId, groupId, sat, today);
  const stored = repos.sittings
    .list(courseId)
    .find((s) => s.itemId === itemId && s.groupId === groupId);
  if (!stored) throw new Error("the sitting was not stored");
  return stored;
}

/** Her sittings for one course, as the domain reads them. */
export function sittingsOf(repos: Repos, courseId: CourseId) {
  return repos.sittings
    .list(courseId)
    .map(({ itemId, groupId, sat }) => ({ itemId, groupId, sat }));
}
