import { addDays, type IsoDate, mondayOf, weekdayOf } from "@planner/domain";
import { shortDate } from "../../lib/dates.ts";

/** The board's views, in the order the switch lists them. The fortnight is the default and has no `view` in the address. */
export type BoardView = "fortnight" | "day" | "week" | "month" | "unit";
export const VIEWS: readonly { id: BoardView; label: string }[] = [
  { id: "fortnight", label: "Fortnight" },
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "unit", label: "Unit" },
];

/** The view named in the address; anything else (or nothing) is the fortnight. */
export function parseView(raw: string | null): BoardView {
  return VIEWS.find((v) => v.id === raw)?.id ?? "fortnight";
}

/** The first date of the week of `date` (or of a later week) that has pupil days, from the Mondays that do; null when none follows. */
function inKnownWeek(mondays: readonly IsoDate[], date: IsoDate) {
  const monday = mondayOf(date);
  if (mondays.includes(monday)) return date;
  const next = mondays.find((m) => m > date);
  return next ?? null;
}

/**
 * The date the day view shows for a date: itself on a weekday of a week that
 * has pupil days, the Monday after on a weekend, the first day of the next
 * week with pupil days when its own has none, and null when none follows.
 */
export function dayToShow(
  mondays: readonly IsoDate[],
  date: IsoDate,
): IsoDate | null {
  const day = weekdayOf(date);
  return inKnownWeek(mondays, day >= 6 ? addDays(date, 8 - day) : date);
}

/** The next weekday of a week that has pupil days, or null at the end of the calendar. */
export function nextWeekday(
  mondays: readonly IsoDate[],
  date: IsoDate,
): IsoDate | null {
  return dayToShow(mondays, addDays(date, 1));
}

/** The weekday before, skipping weekends and weeks with no pupil days; null at the start of the calendar. */
export function previousWeekday(
  mondays: readonly IsoDate[],
  date: IsoDate,
): IsoDate | null {
  let day = addDays(date, -1);
  const weekday = weekdayOf(day);
  if (weekday >= 6) day = addDays(day, 5 - weekday);
  if (mondays.includes(mondayOf(day))) return day;
  const before = [...mondays].reverse().find((m) => m < day);
  return before ? addDays(before, 4) : null;
}

/** "2026-12" from any date in that month. */
export const monthOf = (date: IsoDate): string => date.slice(0, 7);

/** The first and last day of a month "YYYY-MM". */
export function monthBounds(month: string): { from: IsoDate; to: IsoDate } {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, "0")}`,
  };
}

/** The month a whole number of months before or after. */
export function shiftMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The month as rows of Monday to Sunday; days outside the month are null. */
export function monthRows(month: string): (IsoDate | null)[][] {
  const { from, to } = monthBounds(month);
  const rows: (IsoDate | null)[][] = [];
  for (let monday = mondayOf(from); monday <= to; monday = addDays(monday, 7))
    rows.push(
      Array.from({ length: 7 }, (_, i) => {
        const d = addDays(monday, i);
        return d >= from && d <= to ? d : null;
      }),
    );
  return rows;
}

/** What a unit table's cell says: when the group covers the item, and how much of it is taught. */
export function spanWords(span: {
  from: IsoDate | null;
  to: IsoDate | null;
  lessons: number;
  delivered: number;
  declared: boolean;
}): { dates: string; taught: string } {
  const taught =
    span.lessons > 0 ? `${span.delivered} of ${span.lessons} taught` : "";
  if (span.from === null || span.to === null)
    return {
      dates: span.declared
        ? "Declared"
        : span.lessons > 0
          ? "No date yet"
          : "Not taught",
      taught,
    };
  const dates =
    span.from === span.to
      ? shortDate(span.from)
      : `${shortDate(span.from)} to ${shortDate(span.to)}`;
  return { dates: span.declared ? `${dates}, part declared` : dates, taught };
}

/** The first pupil day of the calendar's first week and the last of its last week, for "Nothing before 4 September". */
export function pupilEdges(
  firstWeek: readonly { date: IsoDate; kind: string }[] | undefined,
  lastWeek: readonly { date: IsoDate; kind: string }[] | undefined,
): { first: IsoDate | null; last: IsoDate | null } {
  const pupil = (days: typeof firstWeek) =>
    (days ?? []).filter((d) => d.kind === "pupil").map((d) => d.date);
  return {
    first: pupil(firstWeek)[0] ?? null,
    last: pupil(lastWeek).at(-1) ?? null,
  };
}
