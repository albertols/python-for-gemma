import type { CalendarChange, CalendarRow } from "@planner/domain";
import { fullDayWithYear, longDate } from "./dates.ts";

type Labelled = Pick<CalendarRow, "weekLabel"> | null;
/** A `CalendarChange` as the engine makes it or as the API sends it. */
type Change = Pick<CalendarChange, "date" | "kind"> & {
  before: Labelled;
  after: Labelled;
};

const weekOf = (r: Labelled) =>
  r?.weekLabel === "W1" ? "Week 1" : r?.weekLabel === "W2" ? "Week 2" : null;

/** One day a re-import changes: "Thursday 10 December 2026: was Week 2, now has no week label". */
export function changeSentence(c: Change): string {
  const day = fullDayWithYear(c.date);
  switch (c.kind) {
    case "added":
      return `${day}: new in the calendar`;
    case "removed":
      return `${day}: no longer in the calendar`;
    case "text-changed":
      return `${day}: its notes or events changed`;
    case "label-changed": {
      const was = weekOf(c.before);
      const now = weekOf(c.after);
      return `${day}: ${was ? `was ${was}` : "had no week label"}, ${now ? `now ${now}` : "now has no week label"}`;
    }
  }
}

const FIELD_WORDS = {
  dataDeadline: "data deadline",
  hodReview: "HoD review",
  sentHome: "sent home",
  date: null,
} as const;

/**
 * A date she fixed by hand whose text the school has since changed: what she
 * had, and what the file says now. The file's date is the one kept.
 */
export function schoolChangedSentence(d: {
  kind?: "report-window" | "parents-evening";
  label: string;
  field: keyof typeof FIELD_WORDS;
  yours: string;
  raw: string | null;
  date: string | null;
}): string {
  const field = FIELD_WORDS[d.field];
  const what = field ? `${d.label}, ${field}` : d.label;
  const now =
    d.raw === null
      ? "the file now leaves it empty"
      : `the file now says "${d.raw}"`;
  const read =
    d.date === null
      ? d.raw === null
        ? ""
        : ", which cannot be read as a date"
      : ` (${longDate(d.date)})`;
  return `${what}: you had ${longDate(d.yours)}; ${now}${read}.`;
}

/** Where a calendar event's sort came from, when no AI suggestion is shown. */
export function eventSourceSentence(rule: string | null): string {
  return rule === null
    ? "No rule matched this wording."
    : `Sorted by the rule for "${rule}".`;
}
