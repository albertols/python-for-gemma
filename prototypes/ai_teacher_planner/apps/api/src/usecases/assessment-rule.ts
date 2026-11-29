import {
  type AssessmentRule,
  type CourseId,
  type DraftingInputs,
  type DraftPlacement,
  explainDrafts,
  type IsoDate,
  type ReportChoice,
  type ReportKey,
  type ReportOutcome,
  type ReportRow,
  RULE_DEFAULTS,
  reportKey,
  reportRows,
  reportsFor,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import {
  courseOrThrow,
  groupsOf,
  loadPlanInputs,
  reportWindows,
} from "./plan-inputs.ts";

/** What her Assessments screen shows for a course. */
export interface AssessmentRuleView {
  rule: AssessmentRule;
  /** Whether the rule can be switched on: for IAL courses only in this version. */
  switchable: boolean;
  reports: ReportRow[];
  /** What the plan did with each report; null until the course can be planned (no locked pack). */
  outcomes: ReportOutcome[] | null;
  /** Choices she stored for reports the calendar no longer has. */
  gone: { reportKey: ReportKey; choice: ReportChoice }[];
  /** The drafts a plan made today on the head would hold. */
  drafts: DraftPlacement[];
  skips: ReportKey[];
}

/** A course with no stored rule gets the defaults, switched off, with no choices. */
function ruleOf(repos: Repos, courseId: CourseId): AssessmentRule {
  return (
    repos.rules.get(courseId) ?? {
      courseId,
      enabled: false,
      ...RULE_DEFAULTS,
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
  if (packs.locked(courseId) !== null) {
    const run = explainDrafts(loadPlanInputs(repos, packs, courseId, today));
    outcomes = run.reports;
    drafts = (run.snapshot.drafts ?? []).filter((d) => d.state === "planned");
  }
  return {
    rule,
    switchable: course.board === "IAL",
    reports,
    outcomes,
    gone,
    drafts,
    skips,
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
    issues.push("The earliest day before a report cannot be below 0.");
  if (input.maxDaysBefore < input.minDaysBefore)
    issues.push(
      "The latest day before a report cannot be earlier than the earliest.",
    );
  if (input.maxDaysBefore > 60)
    issues.push("The latest day before a report cannot be over 60.");
  if (input.usualMarks < 1 || input.usualMarks > 200)
    issues.push("The usual marks must be from 1 to 200.");
  if (input.enabled && course.board !== "IAL")
    issues.push(
      "In this version the rule is switched on for IAL courses only.",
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
