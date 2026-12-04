import {
  type AssessmentRule,
  type Course,
  type CourseId,
  type DraftingInputs,
  type DraftPlacement,
  defaultDuration,
  defaultSlotUse,
  draftTitle,
  explainDrafts,
  type GroupId,
  type IsoDate,
  type ReportChoice,
  type ReportKey,
  type ReportOutcome,
  type ReportRow,
  reportKey,
  reportRows,
  reportsFor,
  ruleDefaultsFor,
  ruleSwitchable,
  type SowItem,
  TEACHER,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import {
  courseOrThrow,
  groupsOf,
  loadPlanInputs,
  reportWindows,
} from "./plan-inputs.ts";
import { saveScheme } from "./scheme.ts";

/** What her Assessments screen shows for a course. */
export interface AssessmentRuleView {
  rule: AssessmentRule;
  /** Whether the rule can be switched on: for IAL and IB courses in this version. */
  switchable: boolean;
  board: Course["board"];
  reports: ReportRow[];
  /** What the plan did with each report; null until the course can be planned (no locked pack, or a group with no position). */
  outcomes: ReportOutcome[] | null;
  /** Choices she stored for reports the calendar no longer has. */
  gone: { reportKey: ReportKey; choice: ReportChoice }[];
  /** The drafts a plan made today on the head would hold. */
  drafts: DraftPlacement[];
  skips: ReportKey[];
  /** Groups with no position yet: no plan can be proposed, so there are no outcomes or drafts. */
  missingPositions: GroupId[];
}

/** A course with no stored rule gets the defaults, switched off, with no choices. */
function ruleOf(repos: Repos, courseId: CourseId): AssessmentRule {
  const board = courseOrThrow(repos, courseId).board;
  return (
    repos.rules.get(courseId) ?? {
      courseId,
      enabled: false,
      ...ruleDefaultsFor(board),
      choices: {},
    }
  );
}

export function assessmentRuleView(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): AssessmentRuleView {
  const course = courseOrThrow(repos, courseId);
  const rule = ruleOf(repos, courseId);
  const skips = repos.rules.skips(courseId);
  const groups = groupsOf(repos, courseId).filter((g) => g.track === "core");
  const ids = new Set(groups.map((g) => g.id));
  const firstExam =
    repos.exams
      .list()
      .filter((e) => e.groupIds.some((g) => ids.has(g)))
      .map((e) => e.date)
      .sort()[0] ?? null;
  const drafting: DraftingInputs = {
    rule,
    board: course.board,
    reports: reportWindows(repos),
    skips,
  };
  const reports = reportRows(drafting, groups, firstExam);
  const known = new Set(
    reportsFor(drafting.reports, groups).map((w) => reportKey(w)),
  );
  const gone = Object.entries(rule.choices)
    .filter(([key]) => !known.has(key))
    .map(([key, choice]) => ({ reportKey: key, choice }))
    .sort((a, b) => (a.reportKey < b.reportKey ? -1 : 1));
  let outcomes: ReportOutcome[] | null = null;
  let drafts: DraftPlacement[] = [];
  const placed = new Set(repos.facts.positions(courseId).map((p) => p.groupId));
  const missingPositions = groupsOf(repos, courseId)
    .map((g) => g.id)
    .filter((id) => !placed.has(id));
  if (packs.locked(courseId) !== null && missingPositions.length === 0) {
    const run = explainDrafts(loadPlanInputs(repos, packs, courseId, today));
    outcomes = run.reports;
    drafts = (run.snapshot.drafts ?? []).filter((d) => d.state === "planned");
  }
  return {
    rule,
    switchable: ruleSwitchable(course.board),
    board: course.board,
    reports,
    outcomes,
    gone,
    drafts,
    skips,
    missingPositions,
  };
}

/** Stores her rule and choices, or refuses with one sentence for each fault (422). */
export function saveAssessmentRule(
  repos: Repos,
  courseId: CourseId,
  input: Omit<AssessmentRule, "courseId">,
): AssessmentRule {
  const course = courseOrThrow(repos, courseId);
  const issues: string[] = [];
  if (input.minDaysBefore < 0)
    issues.push("The latest days before a report cannot be below 0.");
  if (input.maxDaysBefore < input.minDaysBefore)
    issues.push(
      "The earliest days before a report cannot be fewer than the latest days before.",
    );
  if (input.maxDaysBefore > 60)
    issues.push("The earliest days before a report cannot be over 60.");
  if (input.usualMarks < 1 || input.usualMarks > 200)
    issues.push("The usual marks must be from 1 to 200.");
  if (input.enabled && !ruleSwitchable(course.board))
    issues.push(
      "In this version the rule is switched on for IAL and IB courses only.",
    );
  if (issues.length > 0)
    throw new ApiError(422, "invalid-rule", "The rule was not saved.", issues);
  const rule: AssessmentRule = { ...input, courseId };
  repos.rules.save(rule);
  return repos.rules.get(courseId) ?? rule;
}

/** "Not this time" and "Draft it again". Returns her skips. */
export function setDraftSkip(
  repos: Repos,
  courseId: CourseId,
  key: ReportKey,
  skipped: boolean,
  today: IsoDate,
): ReportKey[] {
  courseOrThrow(repos, courseId);
  if (skipped) {
    const known = reportsFor(
      reportWindows(repos),
      groupsOf(repos, courseId),
    ).some((w) => reportKey(w) === key);
    if (!known)
      throw new ApiError(
        422,
        "unknown-report",
        "That is not one of this course's reports.",
      );
  }
  repos.rules.setSkip(courseId, key, skipped, today);
  return repos.rules.skips(courseId);
}

const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Turns the drafted assessment for one report into her own item, saved through
 * `saveScheme` so every scheme check applies. 409 when she already has an item
 * linked to the report, or no plan made today drafts one for it.
 */
export function makeItMine(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  key: ReportKey,
  today: IsoDate,
): SowItem {
  const course = courseOrThrow(repos, courseId);
  return repos.transaction(() => {
    const items = repos.scheme.items(courseId);
    if (items.some((i) => i.assessment?.forReport === key))
      throw new ApiError(
        409,
        "already-yours",
        "You already have an assessment for this report.",
      );
    const run = explainDrafts(loadPlanInputs(repos, packs, courseId, today));
    const drafts = (run.snapshot.drafts ?? []).filter(
      (d) => d.reportKey === key && d.state === "planned",
    );
    const first = drafts[0];
    if (!first)
      throw new ApiError(
        409,
        "no-draft",
        "No assessment is drafted for this report.",
      );
    const covers = [...new Set(drafts.flatMap((d) => d.covers))];
    const byOrder = [...items].sort((a, b) => a.order - b.order);
    const coveredOrders = byOrder
      .filter((i) => covers.includes(i.id))
      .map((i) => i.order);
    const after =
      coveredOrders.length > 0
        ? Math.max(...coveredOrders)
        : Math.max(
            0,
            ...byOrder.filter((i) => i.kind === "teaching").map((i) => i.order),
          );
    const next = byOrder.find((i) => i.order > after);
    const order = next ? (after + next.order) / 2 : after + 1;
    const base = `a-${slugOf(first.reportName)}`;
    const taken = new Set(items.map((i) => i.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    const marks = ruleOf(repos, courseId).usualMarks;
    const durationMinutes = defaultDuration(course.board, marks);
    const item: SowItem = {
      id,
      courseId,
      order,
      kind: "assessment",
      title: draftTitle(first.reportName),
      lessons: 0,
      track: "core",
      packRefs: [],
      prerequisites: [],
      availableFrom: null,
      note: null,
      assessment: {
        date: null,
        type: "Assessment",
        marks,
        durationMinutes,
        slotUse: defaultSlotUse(durationMinutes),
        status: "planned",
        covers,
        forReport: key,
      },
      provenance: TEACHER,
    };
    saveScheme(
      repos,
      packs,
      courseId,
      [...items, item],
      repos.scheme.overrides(courseId),
    );
    return item;
  });
}
