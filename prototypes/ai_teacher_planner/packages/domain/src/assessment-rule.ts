import type { IsoDate } from "./dates.ts";
import type { PlanSnapshot } from "./plan.ts";
import type { ReportWindow } from "./reminders.ts";
import type { Course, SowItem } from "./scheme.ts";
import type { CourseId, Group, GroupId } from "./timetable.ts";

/**
 * Her assessment rule, and which of her own assessments count for each report.
 * Filters and sorts only: the planning itself is in the sequencer and in `drafts.ts`.
 * This module must not import `sequence.ts`.
 */

/** `${yearGroup}/${programme ?? "-"}/${name}`: how choices and skips name a report, never by its window id. */
export type ReportKey = string;
export type ReportChoice = "class" | "mocks" | "nothing";

export interface AssessmentRule {
  courseId: CourseId;
  enabled: boolean;
  minDaysBefore: number;
  maxDaysBefore: number;
  usualMarks: number;
  examPractice: boolean;
  choices: Record<ReportKey, ReportChoice>;
}

export const RULE_DEFAULTS: Pick<
  AssessmentRule,
  "minDaysBefore" | "maxDaysBefore" | "usualMarks" | "examPractice"
> = {
  minDaysBefore: 7,
  maxDaysBefore: 14,
  usualMarks: 20,
  examPractice: true,
};

/**
 * The boards the rule can be switched on for: IAL, IB (its own defaults) and,
 * from M6, IGCSE (the IAL defaults). A course with no stored rule has it off.
 */
export function ruleSwitchable(board: Course["board"]): boolean {
  return board === "IAL" || board === "IB" || board === "IGCSE";
}

/** The numbers a course starts with: IB has no external exam this year, so no exam practice. IAL and IGCSE sit official exams. */
export function ruleDefaultsFor(board: Course["board"]): typeof RULE_DEFAULTS {
  return board === "IB"
    ? { ...RULE_DEFAULTS, examPractice: false }
    : RULE_DEFAULTS;
}

/** What a plan run needs to draft: the rule, the course's board, the calendar's reports and the drafts she skipped. */
export interface DraftingInputs {
  rule: AssessmentRule;
  board: Course["board"];
  reports: ReportWindow[];
  skips: ReportKey[];
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The name with its ends trimmed and runs of spaces collapsed. */
function tidy(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function reportKey(
  w: Pick<ReportWindow, "yearGroup" | "programme" | "name">,
): ReportKey {
  return `${w.yearGroup}/${w.programme ?? "-"}/${tidy(w.name)}`;
}

export function draftId(courseId: CourseId, key: ReportKey): string {
  return `draft:${courseId}:${key}`;
}

/** "Assessment for " and the report's name up to its first colon. */
export function draftTitle(reportName: string): string {
  const name = tidy(reportName);
  const colon = name.indexOf(":");
  return `Assessment for ${colon < 0 ? name : name.slice(0, colon).trim()}`;
}

function byDeadline(a: ReportWindow, b: ReportWindow): number {
  if (a.dataDeadline !== b.dataDeadline) {
    if (a.dataDeadline === null) return 1;
    if (b.dataDeadline === null) return -1;
    return compare(a.dataDeadline, b.dataDeadline);
  }
  return compare(reportKey(a), reportKey(b));
}

/** The reports of the groups' year whose programme is theirs or none, by deadline (unknown last), then key. */
export function reportsFor(
  reports: readonly ReportWindow[],
  groups: readonly Group[],
): ReportWindow[] {
  return reports
    .filter((w) =>
      groups.some(
        (g) =>
          g.yearGroup === w.yearGroup &&
          (w.programme === null || w.programme === g.programme),
      ),
    )
    .sort(byDeadline);
}

/** A class assessment before the first official exam, nothing on or after it. No exam, or no deadline: class. */
export function defaultChoice(
  w: ReportWindow,
  firstExam: IsoDate | null,
): ReportChoice {
  if (firstExam === null || w.dataDeadline === null) return "class";
  return w.dataDeadline < firstExam ? "class" : "nothing";
}

/** The days that belong to a report: after < date <= to. */
export interface ReportPeriod {
  reportKey: ReportKey;
  after: IsoDate | null;
  to: IsoDate;
}

/**
 * From the latest earlier deadline (null for the first) to each report's own.
 * A report with no readable deadline has no period and does not move the next one's start.
 * Two reports due on one day: the first by key takes the period, and the second starts at that
 * deadline, so its period is empty and one assessment of hers counts for only one of them.
 */
export function reportPeriods(
  reports: readonly ReportWindow[],
): ReportPeriod[] {
  const dated = [...reports]
    .filter((w) => w.dataDeadline !== null)
    .sort(byDeadline);
  const out: ReportPeriod[] = [];
  let after: IsoDate | null = null;
  let lastDeadline: IsoDate | null = null;
  for (const w of dated) {
    const to = w.dataDeadline as IsoDate;
    if (lastDeadline !== null) after = lastDeadline;
    lastDeadline = to;
    out.push({ reportKey: reportKey(w), after, to });
  }
  return out;
}

export interface ReportRow {
  reportKey: ReportKey;
  name: string;
  deadline: IsoDate | null;
  choice: ReportChoice;
  /** Never seen in her stored choices. */
  isNew: boolean;
  period: ReportPeriod | null;
}

/** One row per report of the course, in deadline order: her stored choice, else the default. */
export function reportRows(
  drafting: DraftingInputs,
  groups: readonly Group[],
  firstExam: IsoDate | null,
): ReportRow[] {
  const reports = reportsFor(drafting.reports, groups);
  const periods = new Map(reportPeriods(reports).map((p) => [p.reportKey, p]));
  return reports.map((w) => {
    const key = reportKey(w);
    const stored = Object.hasOwn(drafting.rule.choices, key)
      ? drafting.rule.choices[key]
      : undefined;
    return {
      reportKey: key,
      name: tidy(w.name),
      deadline: w.dataDeadline,
      choice: stored ?? defaultChoice(w, firstExam),
      isNew: stored === undefined,
      period: periods.get(key) ?? null,
    };
  });
}

function dateOfSlotKey(slotKey: string): IsoDate | null {
  return slotKey.split("|")[1] ?? null;
}

/**
 * The ids of her assessments that count for each report (only reports with one appear), in scheme order.
 * - `sat`: by its date; with no date, for nothing.
 * - Undated with `forReport`: for that report, by the link alone.
 * - `planned`: by each group's date in the first pass (one behind her keeps
 *   its past slot there as history, and still counts for the report whose
 *   period it fell in), else by its own date. With `matched` (the plan's
 *   report match, by `${groupId}\u0000${itemId}`, Task 4.2b), by that match.
 * An item counts for a report when any of those dates falls in its period.
 */
export function countsFor(args: {
  items: readonly SowItem[];
  firstPass: PlanSnapshot;
  groupIds: readonly GroupId[];
  periods: readonly ReportPeriod[];
  matched?: ReadonlyMap<string, ReportKey | null>;
}): Map<ReportKey, string[]> {
  const { items, firstPass, groupIds, periods, matched } = args;
  const out = new Map<ReportKey, string[]>();
  const add = (key: ReportKey, id: string) => {
    const ids = out.get(key) ?? [];
    if (!ids.includes(id)) ids.push(id);
    out.set(key, ids);
  };
  for (const item of items) {
    const spec = item.assessment;
    if (item.kind !== "assessment" || spec === null) continue;
    let dates: IsoDate[];
    if (spec.status === "sat") {
      dates = spec.date === null ? [] : [spec.date];
    } else if (spec.date === null && spec.forReport !== undefined) {
      add(spec.forReport, item.id);
      continue;
    } else if (matched) {
      for (const g of groupIds) {
        const key = matched.get(`${g}\u0000${item.id}`);
        if (key) add(key, item.id);
      }
      continue;
    } else {
      dates = firstPass.assessments
        .filter((p) => p.itemId === item.id && groupIds.includes(p.groupId))
        .map((p) => dateOfSlotKey(p.slotKey))
        .filter((d): d is IsoDate => d !== null);
      if (dates.length === 0 && spec.date !== null) dates = [spec.date];
    }
    for (const p of periods)
      if (dates.some((d) => (p.after === null || d > p.after) && d <= p.to))
        add(p.reportKey, item.id);
  }
  return out;
}
