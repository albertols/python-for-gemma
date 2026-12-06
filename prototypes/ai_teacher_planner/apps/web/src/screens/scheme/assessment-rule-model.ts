import {
  type AssessmentRule,
  type DraftPlacement,
  defaultDuration,
  defaultSlotUse,
  draftReason,
  type ReportChoice,
  type ReportOutcome,
  type ReportRow,
} from "@planner/domain";
import { dayHeading, fullDay, shortDate } from "../../lib/dates.ts";

/** What GET /api/courses/{id}/assessment-rule answers (the API's AssessmentRuleView, as JSON). */
export interface RuleView {
  rule: AssessmentRule;
  switchable: boolean;
  /** The course's board: only IAL has a default length for a mark. */
  board: "IAL" | "IB" | "IGCSE";
  reports: ReportRow[];
  outcomes: ReportOutcome[] | null;
  gone: { reportKey: string; choice: ReportChoice }[];
  drafts: DraftPlacement[];
  skips: string[];
  missingPositions: string[];
}

export const CHOICES: readonly { value: ReportChoice; label: string }[] = [
  { value: "class", label: "Class assessment" },
  { value: "mocks", label: "The mocks count" },
  { value: "nothing", label: "Nothing" },
];

/** "Wed 9 Dec 2026", or "date unknown". */
export function deadlineText(iso: string | null): string {
  if (iso === null) return "date unknown";
  return `${dayHeading(iso).weekday} ${shortDate(iso)} ${iso.slice(0, 4)}`;
}

/** "13 1", "13 1 and 13 3", "13 1, 13 3 and 13 5". */
export function groupsText(groups: readonly string[]): string {
  if (groups.length <= 1) return groups.join("");
  return `${groups.slice(0, -1).join(", ")} and ${groups.at(-1)}`;
}

/** "30 minutes, whole lesson". */
export function lengthText(
  minutes: number | null,
  slotUse: "whole" | "in-lesson",
): string {
  const use = slotUse === "whole" ? "whole lesson" : "part of a lesson";
  return minutes === null ? use : `${minutes} minutes, ${use}`;
}

/** What her usual marks come to: the length and how much of a lesson it takes (IAL, 1.5 minutes a mark; other boards: a whole lesson, no minutes). */
export function outcomeOnly(
  marks: number,
  board: "IAL" | "IB" | "IGCSE",
): string {
  const minutes = defaultDuration(board, marks);
  return lengthText(minutes, defaultSlotUse(minutes));
}

/** "Covers Prices", "Covers A and B", "Covers Demand to Markets (3 topics)"; nothing when it covers nothing. */
export function coversText(titles: readonly string[]): string {
  if (titles.length === 0) return "";
  if (titles.length === 1) return `Covers ${titles[0]}`;
  if (titles.length === 2) return `Covers ${titles[0]} and ${titles[1]}`;
  return `Covers ${titles[0]} to ${titles.at(-1)} (${titles.length} topics)`;
}

const andList = (items: readonly string[]): string =>
  items.length <= 1
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * The status line of one report. `draftedFor` lists the groups that have a draft still to sit.
 * The two "not-class" choices say nothing here: the radio buttons already do.
 */
export function statusLine(
  o: ReportOutcome,
  titles: Readonly<Record<string, string>>,
  draftedFor: readonly string[],
): string | null {
  switch (o.status) {
    case "past":
      return "Past";
    case "yours":
      return `Covered by your assessment: ${andList(o.yours.map((id) => titles[id] ?? id))}`;
    case "drafted":
      return draftedFor.length > 0
        ? `Drafted for ${groupsText(draftedFor)}`
        : "Drafted, and sat in every group";
    case "skipped":
      return "Not this time";
    case "no-lesson":
      return "No lesson in its period";
    case "date-unknown":
      return "Date unknown: correct it in Setup";
    case "not-class":
      return null;
  }
}

/** "Report 2: Short · Wed 9 Dec 2026 · Covered by your assessment: 20 mark". */
export function reportLine(
  o: ReportOutcome,
  titles: Readonly<Record<string, string>>,
  draftedFor: readonly string[] = [],
): string {
  return [o.name, deadlineText(o.deadline), statusLine(o, titles, draftedFor)]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/** One draft for one group, as a line. `names` gives the title of each scheme item it covers. */
export function draftLine(
  d: DraftPlacement,
  names: Readonly<Record<string, string>>,
): string {
  const [, date = "", period = ""] = d.slotKey.split("|");
  return [
    d.groupId,
    `${fullDay(date)}, period ${period}`,
    lengthText(d.durationMinutes, d.slotUse),
    coversText(d.covers.map((id) => names[id] ?? id)),
    draftReason(d),
  ]
    .filter((part) => part !== "")
    .join(" · ");
}
