import type { LessonLogEntry } from "@planner/domain";
import { fullDay } from "../../lib/dates.ts";
import {
  extraSub,
  NOT_SAT,
  SAT_AS_PLANNED,
  STATE_LABEL,
} from "../../lib/plan-words.ts";

/** One lesson waiting for her answer (a row of GET /api/checkin). */
export interface WaitingLesson {
  /**
   * A drafted assessment is answered "sat as planned" or "not sat" only; one
   * of her own assessments (M6: `lessonId` is its item id) "sat" or "not sat".
   */
  kind: "lesson" | "draft" | "assessment";
  courseId: string;
  groupId: string;
  lessonId: string;
  slotKey: string;
  date: string;
  title: string;
  /** The lesson's number and the item's count for this group; null for a spare lesson. */
  index: number | null;
  of: number | null;
  /** Set on an extra lesson (M2c): "Prices 3 of 3 · extra". */
  extra?: { n: number; of: number; reason: string } | undefined;
  /** One of her assessments whose lesson did not go as planned (cancelled since, skipped or not finished): never confirmed with its week. */
  missed?: true | undefined;
}
export interface WaitingWeek {
  /** The Monday. */
  weekOf: string;
  lessons: WaitingLesson[];
}

/** More weeks than this are not all shown at once: she works through the oldest. */
export const MAX_WEEKS = 4;

export const NOTHING_TO_CONFIRM =
  "Nothing to confirm: every past lesson has an answer.";

/** What she can say instead of "as planned". */
export const OTHER_OUTCOMES: readonly {
  value: Exclude<LessonLogEntry["outcome"], "taught">;
  label: string;
}[] = [
  { value: "cover", label: STATE_LABEL.cover },
  { value: "skipped", label: STATE_LABEL.skipped },
  { value: "half", label: STATE_LABEL.half },
  { value: "homework", label: STATE_LABEL.homework },
];

/** Her answer that one of her own assessments was sat (M6): stored as a sitting. */
export const SAT = "Sat";

/**
 * The answers an assessment takes: it was sat, or it was not. The planner
 * refuses any other ("An assessment is sat or not sat."). A draft says "Sat as
 * planned", one of her own assessments "Sat". A lesson has none of these as a
 * row of its own: it is confirmed with its week or answered "Not as planned".
 */
export function answersFor(
  l: WaitingLesson,
): { value: "taught" | "skipped"; label: string }[] | null {
  if (l.kind === "lesson") return null;
  return [
    { value: "taught", label: l.kind === "draft" ? SAT_AS_PLANNED : SAT },
    { value: "skipped", label: NOT_SAT },
  ];
}

/** "Assessment for Report 4: sat as planned?", or for one of hers "Unit test: did this assessment happen?" */
export const draftQuestion = (l: WaitingLesson): string =>
  l.kind === "assessment"
    ? `${l.title}: did this assessment happen?`
    : `${l.title}: ${SAT_AS_PLANNED.toLowerCase()}?`;

/** The oldest weeks, and how many are left out (the weeks arrive oldest first). */
export function weeksToShow(weeks: readonly WaitingWeek[]): {
  shown: WaitingWeek[];
  hidden: number;
} {
  return {
    shown: weeks.slice(0, MAX_WEEKS),
    hidden: Math.max(0, weeks.length - MAX_WEEKS),
  };
}

export const moreWeeksSentence = (n: number): string =>
  n === 1 ? "and 1 more week" : `and ${n} more weeks`;

/** The one button that holds the weeks after the oldest. */
export const otherWeeksButton = (n: number, open: boolean): string =>
  `${n === 1 ? "1 more week waits" : `${n} more weeks wait`} for an answer — ${open ? "Hide" : "Show"}`;

export const weekHeading = (monday: string): string =>
  `Week of ${fullDay(monday)}`;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One row per group, in group order, its lessons by date. */
export function groupsOf(
  lessons: readonly WaitingLesson[],
): { groupId: string; lessons: WaitingLesson[] }[] {
  const ids = [...new Set(lessons.map((l) => l.groupId))].sort(cmp);
  return ids.map((groupId) => ({
    groupId,
    lessons: lessons
      .filter((l) => l.groupId === groupId)
      .sort((a, b) => cmp(a.slotKey, b.slotKey) || cmp(a.lessonId, b.lessonId)),
  }));
}

export const confirmSentence = (groupId: string, monday: string): string =>
  `Confirmed ${groupId} for the week of ${fullDay(monday)}.`;

/** "Demand 2 of 3, Thursday 12 November, period 4": the wording of the proposal, so a double's halves differ. */
export function lessonLabel(l: WaitingLesson): string {
  const period = l.slotKey.split("|")[2] ?? "";
  const name =
    l.index === null
      ? l.title
      : `${l.title} ${extraSub(l.index, l.of, l.extra !== undefined)}`;
  // one of her assessments behind her position has no slot: no period (M6)
  return period === ""
    ? `${name}, ${fullDay(l.date)}`
    : `${name}, ${fullDay(l.date)}, period ${period}`;
}

/** What was saved for one lesson, and a pointer to the notice when the plan is now out of date. */
export function answerSentence(
  lesson: WaitingLesson,
  outcome: LessonLogEntry["outcome"],
  outOfDate: boolean,
): string {
  const words =
    lesson.kind === "lesson"
      ? STATE_LABEL[outcome].toLowerCase()
      : outcome !== "taught"
        ? NOT_SAT.toLowerCase()
        : lesson.kind === "draft"
          ? SAT_AS_PLANNED.toLowerCase()
          : SAT.toLowerCase();
  const said = `${lesson.groupId}, ${lessonLabel(lesson)}: saved as ${words}.`;
  return outOfDate
    ? `${said} The plan is now out of date: the notice above offers See what changes.`
    : said;
}

/** What a group's one-click "Confirm" sends: every row but an assessment the planner does not assume was sat (M6). */
export function confirmable(
  lessons: readonly WaitingLesson[],
): WaitingLesson[] {
  return lessons.filter((l) => l.missed !== true);
}

/** Said under a missed assessment: why the week's confirm leaves it out. */
export function missedNote(l: WaitingLesson): string | null {
  return l.missed === true
    ? "Its lesson did not go as planned, so answer this one yourself."
    : null;
}
