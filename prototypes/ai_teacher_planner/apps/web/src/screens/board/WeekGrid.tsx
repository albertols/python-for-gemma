import { PERIOD_TIMES, type Period } from "@planner/domain";
import { dayHeading, fullDay } from "../../lib/dates.ts";
import type { BoardWeek } from "./board-model.ts";
import { SlotCell } from "./SlotCell.tsx";

const PERIODS: Period[] = [1, 2, 3, 4, 5, 6];
const NO_SCHOOL: Record<string, string> = {
  weekend: "Weekend",
  "outside-term": "No school",
  unlabelled: "Not labelled",
  holiday: "Holiday",
};

/** The reason a day is greyed: what the calendar says, else its kind. */
const reasonOf = (day: BoardWeek["days"][number]): string | null =>
  day.dayKind === "pupil" ? null : (day.text ?? NO_SCHOOL[day.dayKind] ?? null);

/** One week as a table: periods down, days across, like her timetable. */
export function WeekGrid({
  week,
  caption,
  colours,
  wide = false,
  selected = null,
  onOpenDay,
  showPlans = false,
}: {
  week: BoardWeek;
  caption: string;
  /** One day's table: the lesson column is wide, so its text is larger (the day view). */
  wide?: boolean;
  /** Group id to colour token. */
  colours: ReadonlyMap<string, string>;
  /** The day she chose (the date lookup, a day opened): outlined and named. */
  selected?: string | null | undefined;
  /** Given, a day's heading is a button that opens that day, and so is a double-click on the day. */
  onOpenDay?: ((date: string) => void) | undefined;
  /** The Day view: each lesson shows its plan and files directly. */
  showPlans?: boolean;
}) {
  return (
    <table
      className={`w-full table-fixed border-collapse ${wide ? "text-base" : ""}`}
    >
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" className="w-14">
            <span className="sr-only">Period</span>
          </th>
          {week.days.map((day) => {
            const h = dayHeading(day.date);
            const chosen = day.date === selected;
            const words = (
              <>
                {h.weekday}
                <span className="block text-xs font-normal text-muted-foreground">
                  {h.date}
                </span>
              </>
            );
            return (
              <th
                key={day.date}
                scope="col"
                data-selected={chosen ? "" : undefined}
                className={`border border-border bg-card px-1 py-1 text-sm font-semibold ${
                  chosen
                    ? "outline outline-2 -outline-offset-2 outline-foreground"
                    : ""
                }`}
              >
                {onOpenDay ? (
                  <button
                    type="button"
                    onClick={() => onOpenDay(day.date)}
                    className="w-full rounded px-1 font-semibold underline-offset-2 hover:underline"
                  >
                    <span aria-hidden="true">{words}</span>
                    <span className="sr-only">Open {fullDay(day.date)}</span>
                  </button>
                ) : (
                  words
                )}
                {chosen ? (
                  <span className="mt-0.5 block text-xs font-semibold">
                    Selected day
                  </span>
                ) : null}
                {day.lastBeforeBreak ? (
                  <span className="mt-0.5 block rounded-full border border-border bg-muted px-1.5 text-xs font-medium">
                    Last day before the holiday
                  </span>
                ) : null}
                {day.corrected ? (
                  <span className="mt-0.5 block rounded-full border border-border bg-muted px-1.5 text-xs font-medium">
                    corrected
                  </span>
                ) : null}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {PERIODS.map((period) => (
          // A fixed height keeps every row, and so both weeks, level; a double spans two.
          <tr key={period} className="h-16">
            <th
              scope="row"
              className="border border-border bg-card px-1 text-left text-xs font-normal"
            >
              P{period}
              <span className="block text-muted-foreground">
                {PERIOD_TIMES[period].start}
              </span>
            </th>
            {week.days.map((day) => {
              const above = day.cells[period - 2];
              // The second half of a double is covered by the first cell's rowSpan.
              if (above?.joinsNext) return null;
              const cell = day.cells[period - 1];
              if (!cell) return null;
              // A day without pupils is one cell spanning P1 to P6.
              if (cell.kind === "no-school" && period > 1) return null;
              return (
                <SlotCell
                  key={day.date}
                  cell={cell}
                  colour={
                    cell.slot ? (colours.get(cell.slot.groupId) ?? null) : null
                  }
                  reason={reasonOf(day)}
                  onOpenDay={onOpenDay}
                  showPlan={showPlans}
                />
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
