import { addDays, mondayOf } from "@planner/domain";
import type { AssessmentsData, Term } from "../../api/queries.ts";
import { dayMonth, fullDay } from "../../lib/dates.ts";

export type AssessmentEntryData = AssessmentsData["entries"][number];
export type AssessmentWarningData = AssessmentsData["warnings"][number];
export type ExamEventData = AssessmentsData["examEvents"][number];
export type ReportWindowData = AssessmentsData["reportWindows"][number];

/** One row for each Monday from the first term's week to the last term's, and any week an assessment or exam falls outside them. */
export function weeksOf(
  terms: readonly Pick<Term, "firstPupilDay" | "lastPupilDay">[],
  entries: readonly AssessmentEntryData[],
  events: readonly ExamEventData[] = [],
): string[] {
  const days = [
    ...terms.flatMap((t) => [t.firstPupilDay, t.lastPupilDay]),
    ...entries.flatMap((e) => (e.date === null ? [] : [e.date])),
    ...events.flatMap((e) => [e.from, e.to]),
  ].sort();
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return [];
  const out: string[] = [];
  for (let m = mondayOf(first); m <= last; m = addDays(m, 7)) out.push(m);
  return out;
}

/** A row of the table: a week, or a run of empty weeks said in one line. */
export type WeekRow =
  | { kind: "week"; monday: string; thisWeek: boolean }
  | { kind: "empty"; from: string; to: string };

/** "21 December to 3 May: no assessments". */
export const emptyWords = (r: { from: string; to: string }): string =>
  `${dayMonth(r.from)} to ${dayMonth(r.to)}: no assessments`;

/** States of a past entry that still wait for her answer. */
const WAITING = new Set<AssessmentEntryData["state"]>(["assumed", "missed"]);

/**
 * The rows the table shows (M6 gate). By default: the weeks from the start of
 * the current term (the next one between terms, the last one after them), any
 * earlier week holding an assessment of a shown group that still waits for her
 * answer, and each run of two or more empty weeks said in one line. This week
 * is always a row of its own. With `wholeYear`, every week, none collapsed.
 */
export function weekRows(args: {
  weeks: readonly string[];
  terms: readonly Pick<Term, "firstPupilDay" | "lastPupilDay">[];
  entries: readonly AssessmentEntryData[];
  events: readonly ExamEventData[];
  groupIds: readonly string[];
  today: string;
  wholeYear: boolean;
}): WeekRow[] {
  const { weeks, today, groupIds } = args;
  const thisWeek = weeks.filter((m) => m <= today).at(-1);
  const row = (monday: string): WeekRow => ({
    kind: "week",
    monday,
    thisWeek: monday === thisWeek,
  });
  if (args.wholeYear) return weeks.map(row);
  const terms = [...args.terms].sort((a, b) =>
    a.firstPupilDay.localeCompare(b.firstPupilDay),
  );
  const term =
    terms.find((t) => today <= t.lastPupilDay) ?? terms.at(-1) ?? null;
  const start = term === null ? (weeks[0] ?? "") : mondayOf(term.firstPupilDay);
  const mine = args.entries.filter((e) => groupIds.includes(e.groupId));
  const inWeek = (e: AssessmentEntryData, m: string) =>
    e.date !== null && e.date >= m && e.date <= addDays(m, 6);
  const busy = (m: string) =>
    mine.some((e) => inWeek(e, m)) ||
    groupIds.some((g) => eventsIn(args.events, g, m).length > 0);
  const kept = weeks.filter(
    (m) =>
      m >= start ||
      m === thisWeek ||
      mine.some((e) => WAITING.has(e.state) && inWeek(e, m)),
  );
  const out: WeekRow[] = [];
  let run: string[] = [];
  const flush = () => {
    const [first] = run;
    const last = run.at(-1);
    if (first !== undefined && last !== undefined)
      out.push(
        run.length >= 2 ? { kind: "empty", from: first, to: last } : row(first),
      );
    run = [];
  };
  for (const m of kept) {
    const empty = !busy(m) && m !== thisWeek;
    const prev = run.at(-1);
    if (empty && (prev === undefined || addDays(prev, 7) === m)) {
      run.push(m);
      continue;
    }
    flush();
    if (empty) run.push(m);
    else out.push(row(m));
  }
  flush();
  return out;
}

export const entriesIn = (
  entries: readonly AssessmentEntryData[],
  groupId: string,
  monday: string,
): AssessmentEntryData[] =>
  entries.filter(
    (e) =>
      e.groupId === groupId &&
      e.date !== null &&
      e.date >= monday &&
      e.date <= addDays(monday, 6),
  );

export const undatedFor = (
  entries: readonly AssessmentEntryData[],
  groupId: string,
): AssessmentEntryData[] =>
  entries.filter((e) => e.groupId === groupId && e.date === null);

/** The exam events of the group that touch the week starting on `monday`. */
export const eventsIn = (
  events: readonly ExamEventData[],
  groupId: string,
  monday: string,
): ExamEventData[] =>
  events.filter(
    (x) =>
      x.groupIds.includes(groupId) &&
      x.from <= addDays(monday, 6) &&
      x.to >= monday,
  );

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * "Test, 20 marks, a whole lesson". The marks are left out when the type
 * already says them ("20 mark"), and a type that is the title is not said
 * again: "a whole lesson".
 */
export function kindWords(e: AssessmentEntryData): string {
  const type = same(e.type, e.title) ? [] : [e.type];
  const marks =
    e.marks === null || e.type.includes(String(e.marks))
      ? []
      : [`${e.marks} marks`];
  return [
    ...type,
    ...marks,
    e.slotUse === "whole" ? "a whole lesson" : "part of a lesson",
  ].join(", ");
}

/** "30 minutes, 37 with extra time", or "Length not set". */
export function lengthWords(e: AssessmentEntryData): string {
  if (e.durationMinutes === null || e.extraTimeMinutes === null)
    return "Length not set";
  return `${e.durationMinutes} minutes, ${e.extraTimeMinutes} with extra time`;
}

/** The day the group sits it, with the department's date beside it when they differ. */
export function dateWords(e: AssessmentEntryData): string {
  // one behind her position is in the past: it needs no date (gate review)
  if (e.date === null)
    return e.state === "planned"
      ? "No date yet"
      : "No date: before your position";
  const own = fullDay(e.date);
  return e.scheduledDate !== null && e.scheduledDate !== e.date
    ? `${own} (department date: ${fullDay(e.scheduledDate)})`
    : own;
}

/** Why one of her assessments cannot be moved on the board, with where its row is; null for one drafted from her rule. */
export const UNDATED_PLACED =
  "It is placed by its order in the scheme of work; move its row there.";
export const DATED_IN_SCHEME = "Its date is set in the scheme of work.";
export function schemeNote(e: AssessmentEntryData): string | null {
  if (e.origin !== "scheme") return null;
  return e.scheduledDate === null ? UNDATED_PLACED : DATED_IN_SCHEME;
}

export function stateWords(e: AssessmentEntryData): string {
  switch (e.state) {
    case "sat":
      return "Sat";
    case "not-sat":
      return "Not sat";
    case "assumed":
      return "Assumed sat";
    case "missed":
      return "Its lesson did not happen";
    case "planned":
      return "Coming up";
  }
}

export type SittingBox =
  | { kind: "sitting"; checked: boolean }
  | { kind: "check-in"; checked: false }
  | { kind: "locked"; checked: boolean };

/**
 * The "Sat" box of a past assessment. One of hers is stored as a sitting;
 * a drafted one is answered through the lesson log, which only waits for an
 * answer while it is assumed, so it is ticked from there and otherwise only
 * shown. Null for one that is today or later, or has no date and is still
 * to come.
 */
export function sittingBox(
  e: AssessmentEntryData,
  today: string,
): SittingBox | null {
  if (!e.planned) return null;
  // one of hers behind her position has no date but is assumed sat (M6 gate fix)
  if (e.date === null ? e.state === "planned" : e.date >= today) return null;
  if (e.origin === "scheme")
    return { kind: "sitting", checked: e.state === "sat" };
  return e.state === "assumed"
    ? { kind: "check-in", checked: false }
    : { kind: "locked", checked: e.state === "sat" };
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six"];
const countWord = (n: number) => NUMBER_WORDS[n] ?? String(n);
const termNumber = (id: string) => id.slice(1);

/** What the sentences need that the warning does not carry. */
export interface WarningNames {
  /** The title of one of the group's assessments. */
  titleOf: (groupId: string, itemId: string) => string;
}

export function warningSentence(
  w: AssessmentWarningData,
  names: WarningNames,
): string {
  const title = (id: string) => `'${names.titleOf(w.groupId, id)}'`;
  switch (w.kind) {
    case "same-week":
      return `${w.groupId} has ${countWord(w.itemIds.length)} assessments in the week of ${dayMonth(w.weekOf)}`;
    case "too-few-in-term":
      return `${w.groupId} has ${
        w.count === 0
          ? "no assessments"
          : `${w.count} assessment${w.count === 1 ? "" : "s"}`
      } in term ${termNumber(w.termId)}; you need ${w.needed}`;
    case "no-date":
      return `${w.groupId}: ${title(w.itemId)} has no date yet`;
    case "in-exam-week":
      return `${w.groupId}: ${title(w.itemId)} is dated ${dayMonth(w.date)}, in an exam week (${w.eventText})`;
    case "no-slot":
      return `${w.groupId}: ${title(w.itemId)} is dated ${dayMonth(w.date)}, but the plan has no lesson for it`;
  }
}

/** The item a warning is about, for its link; null for a warning about a term, and a week names the first. */
export const warningItem = (w: AssessmentWarningData): string | null =>
  w.kind === "same-week"
    ? (w.itemIds[0] ?? null)
    : w.kind === "too-few-in-term"
      ? null
      : w.itemId;

export interface ReportRow extends ReportWindowData {
  /** One of its dates falls in the next 14 days. */
  soon: boolean;
}

const dates = (w: ReportWindowData) =>
  [w.dataDeadline, w.hodReview, w.sentHome].filter(
    (d): d is string => d !== null,
  );

/** The windows with a date in the next 14 days first, then the rest by their first date (unknown last). */
export function reportRows(
  windows: readonly ReportWindowData[],
  today: string,
): ReportRow[] {
  const end = addDays(today, 14);
  const rows = windows.map((w) => ({
    ...w,
    soon: dates(w).some((d) => d >= today && d <= end),
  }));
  const first = (w: ReportWindowData) => dates(w).sort()[0] ?? "9999";
  return rows.sort(
    (a, b) =>
      Number(b.soon) - Number(a.soon) ||
      (first(a) < first(b) ? -1 : first(a) > first(b) ? 1 : 0),
  );
}

/** The parents' evenings, the ones in the next 14 days first, then by date (unknown last). */
export function eveningRows<T extends { date: string | null }>(
  evenings: readonly T[],
  today: string,
): (T & { soon: boolean })[] {
  const end = addDays(today, 14);
  return evenings
    .map((e) => ({
      ...e,
      soon: e.date !== null && e.date >= today && e.date <= end,
    }))
    .sort(
      (a, b) =>
        Number(b.soon) - Number(a.soon) ||
        (a.date ?? "9999").localeCompare(b.date ?? "9999"),
    );
}

/** What ticking or unticking a Sat box sends: a sitting for one of hers, the lesson-log answer "taught" for a draft that waits; nothing otherwise. */
export type AnswerRequest =
  | {
      kind: "sitting";
      courseId: string;
      itemId: string;
      groupId: string;
      sat: boolean;
    }
  | {
      kind: "check-in";
      entries: {
        groupId: string;
        lessonId: string;
        outcome: "taught";
        note: null;
      }[];
    };

export function answerRequest(
  e: AssessmentEntryData,
  box: SittingBox,
  sat: boolean,
): AnswerRequest | null {
  if (box.kind === "sitting")
    return {
      kind: "sitting",
      courseId: e.courseId,
      itemId: e.itemId,
      groupId: e.groupId,
      sat,
    };
  if (box.kind === "check-in" && sat)
    return {
      kind: "check-in",
      entries: [
        {
          groupId: e.groupId,
          lessonId: e.itemId,
          outcome: "taught",
          note: null,
        },
      ],
    };
  return null;
}
