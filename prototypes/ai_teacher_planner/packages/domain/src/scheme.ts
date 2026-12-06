import type { ReportKey } from "./assessment-rule.ts";
import type { IsoDate } from "./dates.ts";
import type { Provenance } from "./provenance.ts";
import type { CourseId, GroupId } from "./timetable.ts";

export type ItemKind =
  | "teaching"
  | "project"
  | "revision"
  | "buffer"
  | "assessment";

export interface AssessmentSpec {
  date: IsoDate | null;
  type: string;
  marks: number | null;
  durationMinutes: number | null;
  slotUse: "whole" | "in-lesson";
  status: "planned" | "sat";
  /** Teaching item ids. */
  covers: string[];
  /** Links an undated assessment to a report: it counts for that report. At most one assessment per report. */
  forReport?: ReportKey;
}

export interface SowItem {
  id: string;
  courseId: CourseId;
  order: number;
  kind: ItemKind;
  title: string;
  lessons: number;
  track: "core" | "hl";
  packRefs: string[];
  prerequisites: string[];
  /** Who set `prerequisites` (M4): a reviewed AI map suggestion, or her own edit. Absent: set by her or by an import. */
  prerequisitesProvenance?: Provenance;
  /** Set only on a row she created with "Add a row" (M6b). A re-import keeps such a row; a sheet row she merely edited has no mark. */
  addedByHer?: true;
  /** Used from M4. */
  availableFrom: IsoDate | null;
  note: string | null;
  assessment: AssessmentSpec | null;
  provenance: Provenance;
}

/**
 * A course she teaches: its exam board and how many revision weeks its plan keeps
 * before the official exam (0 turns the revision block off). Groups name it with
 * `Group.courseId`; `board` is the exam board, `Group.programme` stays as it is.
 */
export interface Course {
  id: CourseId;
  title: string;
  board: "IAL" | "IB" | "IGCSE";
  revisionWeeks: number;
  /**
   * The day the course ends, when it runs past this school year (IB: May of the
   * second year); null or absent when it ends with this year. Never read from a
   * clock: the API compares it with the calendar's last day.
   */
  endsOn?: IsoDate | null;
}

/** One group teaches an item for a different number of lessons. 0 removes it for that group. */
export interface GroupOverride {
  groupId: GroupId;
  itemId: string;
  lessons: number;
}

const DEFAULT_PERIOD_MINUTES = 55;
/** Half of a 55-minute lesson: an assessment that needs more than this (with extra time) takes the whole lesson. */
const IN_LESSON_LIMIT = 27;

/**
 * IAL papers allow 1.5 minutes a mark. The other boards have no such rule, so the teacher sets the length.
 * Lengths are whole minutes: an odd number of marks gives half a minute, which is rounded up
 * (15 marks: 22.5, so 23), so the default never takes time away from her students.
 */
export function defaultDuration(
  board: "IAL" | "IB" | "IGCSE",
  marks: number | null,
): number | null {
  if (board !== "IAL" || marks === null) return null;
  return Math.ceil(marks * 1.5);
}

/** The length with 25% extra time, rounded down as she counts it. */
export function withExtraTime(durationMinutes: number): number {
  return Math.floor(durationMinutes * 1.25);
}

/** Whole lesson unless the assessment, with extra time, fits in half of one. An unknown length takes a whole lesson. */
export function defaultSlotUse(
  durationMinutes: number | null,
): "whole" | "in-lesson" {
  if (durationMinutes === null) return "whole";
  return withExtraTime(durationMinutes) > IN_LESSON_LIMIT
    ? "whole"
    : "in-lesson";
}

/** Said when the length with extra time is more than the lesson. */
export function extraTimeWarning(
  durationMinutes: number | null,
  periodMinutes: number = DEFAULT_PERIOD_MINUTES,
): string | null {
  if (durationMinutes === null) return null;
  const needed = withExtraTime(durationMinutes);
  if (needed <= periodMinutes) return null;
  return `With 25% extra time this takes ${needed} minutes, ${needed - periodMinutes} more than the lesson`;
}

export interface SchemeTotals {
  teaching: number;
  project: number;
  revision: number;
  buffer: number;
  /** Assessments that take a whole lesson slot. */
  assessmentSlots: number;
  /** Assessments done inside a lesson, which take no slot of their own. */
  assessmentsInLesson: number;
}

/**
 * What a group's scheme adds up to, with that group's overrides applied. Assessments are
 * counted, never added to lessons. Given the group's track, only that track's items count,
 * as the engine plans them (a core group teaches the core items, an HL group the HL ones);
 * with no track, every item counts.
 */
export function schemeTotals(
  items: readonly SowItem[],
  overrides: readonly GroupOverride[],
  groupId: GroupId,
  track?: "core" | "hl",
): SchemeTotals {
  const totals: SchemeTotals = {
    teaching: 0,
    project: 0,
    revision: 0,
    buffer: 0,
    assessmentSlots: 0,
    assessmentsInLesson: 0,
  };
  for (const item of items) {
    if (track !== undefined && item.track !== track) continue;
    if (item.kind === "assessment") {
      if (item.assessment?.slotUse === "in-lesson")
        totals.assessmentsInLesson++;
      else totals.assessmentSlots++;
      continue;
    }
    totals[item.kind] += lessonsFor(item, overrides, groupId);
  }
  return totals;
}

/**
 * The item's lesson count for one group: its override if it has one. Given the group's
 * track, an item of the other track has none: the group does not teach it.
 */
export function lessonsFor(
  item: SowItem,
  overrides: readonly GroupOverride[],
  groupId: GroupId,
  track?: "core" | "hl",
): number {
  if (track !== undefined && item.track !== track) return 0;
  const o = overrides.find(
    (x) => x.groupId === groupId && x.itemId === item.id,
  );
  return o ? o.lessons : item.lessons;
}

/** Weeks a group needs for some lessons: two weeks per fortnight's worth, to one decimal place. */
export function weeksFor(lessons: number, lessonsPerFortnight: number): number {
  if (lessonsPerFortnight <= 0) return 0;
  return Math.round((lessons / lessonsPerFortnight) * 2 * 10) / 10;
}

/** Why a scheme cannot be trusted; empty when it can. Reported, never repaired. */
export function validateScheme(items: readonly SowItem[]): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  const reported = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id) && !reported.has(item.id)) {
      issues.push(`The id "${item.id}" is used twice.`);
      reported.add(item.id);
    }
    seen.add(item.id);
  }
  const linked = new Map<string, string>();
  for (const item of items) {
    const key = item.assessment?.forReport;
    if (key === undefined) continue;
    const first = linked.get(key);
    if (first === undefined) linked.set(key, item.id);
    else
      issues.push(
        `Two assessments are linked to "${key}": "${first}" and "${item.id}".`,
      );
  }
  // what a prerequisite may name (M4): a core topic, never an HL topic or an assessment
  const coreTopics = new Set(
    items
      .filter((i) => i.track === "core" && i.kind !== "assessment")
      .map((i) => i.id),
  );
  for (const item of items) {
    if (item.lessons < 0)
      issues.push(
        `"${item.id}" has a negative number of lessons (${item.lessons}).`,
      );
    if (item.kind === "assessment" && item.assessment === null)
      issues.push(`"${item.id}" is an assessment with no assessment details.`);
    for (const p of item.prerequisites)
      if (!seen.has(p))
        issues.push(
          `"${item.id}" needs "${p}" first, and there is no such item.`,
        );
      else if (!coreTopics.has(p))
        issues.push(
          `"${item.id}" needs "${p}" first, and only core topics can be needed first.`,
        );
  }
  issues.push(...prerequisiteLoops(items, coreTopics));
  return issues;
}

/**
 * The loops among prerequisites that name core topics, one sentence each, in
 * her order: a topic that needs itself, or topics that need each other
 * (Tarjan's strongly connected components over the items in scheme order).
 */
function prerequisiteLoops(
  items: readonly SowItem[],
  coreTopics: ReadonlySet<string>,
): string[] {
  const ordered = [...items].sort(
    (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const rank = new Map<string, number>();
  for (const [i, item] of ordered.entries())
    if (!rank.has(item.id)) rank.set(item.id, i);
  const needs = new Map<string, string[]>();
  for (const item of ordered)
    if (!needs.has(item.id))
      needs.set(
        item.id,
        item.prerequisites.filter((p) => coreTopics.has(p)),
      );

  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const loops: string[][] = [];
  const visit = (id: string) => {
    index.set(id, index.size);
    low.set(id, index.get(id) ?? 0);
    stack.push(id);
    onStack.add(id);
    for (const next of needs.get(id) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(id, Math.min(low.get(id) ?? 0, low.get(next) ?? 0));
      } else if (onStack.has(next))
        low.set(id, Math.min(low.get(id) ?? 0, index.get(next) ?? 0));
    }
    if (low.get(id) !== index.get(id)) return;
    const members: string[] = [];
    let top: string | undefined;
    do {
      top = stack.pop();
      if (top === undefined) break;
      onStack.delete(top);
      members.push(top);
    } while (top !== id);
    if (members.length > 1 || (needs.get(id) ?? []).includes(id))
      loops.push(members);
  };
  for (const id of needs.keys()) if (!index.has(id)) visit(id);

  const inOrder = (ids: string[]) =>
    [...ids].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  return loops
    .map(inOrder)
    .sort((a, b) => (rank.get(a[0] ?? "") ?? 0) - (rank.get(b[0] ?? "") ?? 0))
    .map((ids) =>
      ids.length === 1
        ? `"${ids[0]}" needs itself first.`
        : `These topics need each other in a loop: ${ids.join(", ")}.`,
    );
}

/** What stops an item being deleted: the decisions and facts that name its lessons (`${id}#n`). */
export interface DeleteContext {
  pins: readonly { lessonId: string }[];
  merges: readonly { first: string; second: string }[];
  positions: readonly { nextLessonId: string | null; doneItemIds: string[] }[];
}

/**
 * Why `removed` cannot be taken out of the scheme, one clause each; empty when it can.
 * `remaining` is the scheme without it. Items that need it or cover it, a pin or a merge
 * on one of its lessons, and a group standing at it or past it all stop the delete.
 */
export function deleteBlockers(
  remaining: readonly SowItem[],
  removed: SowItem,
  ctx: DeleteContext,
): string[] {
  const mine = (lessonId: string | null) =>
    lessonId?.startsWith(`${removed.id}#`) === true;
  const reasons: string[] = [];
  for (const i of remaining)
    if (i.prerequisites.includes(removed.id))
      reasons.push(`"${i.title}" needs it first`);
  for (const i of remaining)
    if ((i.assessment?.covers ?? []).includes(removed.id))
      reasons.push(`the assessment "${i.title}" covers it`);
  if (ctx.pins.some((p) => mine(p.lessonId)))
    reasons.push("a pin holds one of its lessons");
  if (ctx.merges.some((m) => mine(m.first) || mine(m.second)))
    reasons.push("a merge names one of its lessons");
  if (
    ctx.positions.some(
      (p) => mine(p.nextLessonId) || p.doneItemIds.includes(removed.id),
    )
  )
    reasons.push("a group is at one of its lessons or has finished it");
  return reasons;
}
