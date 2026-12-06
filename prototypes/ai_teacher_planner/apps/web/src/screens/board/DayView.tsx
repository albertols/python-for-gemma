import { fullDayWithYear } from "../../lib/dates.ts";
import type { BoardWeek } from "./board-model.ts";
import { WeekGrid } from "./WeekGrid.tsx";

const chip =
  "rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium";

/**
 * One day's lessons in period order, with the time, room, title and state of
 * each: the week's grid cut down to its one day, so a card here is the card of
 * the week view with its menu, its drag and its keys. The week it comes from
 * is given whole.
 */
export function DayPanel({
  week,
  date,
  colours,
}: {
  week: BoardWeek;
  date: string;
  colours: ReadonlyMap<string, string>;
}) {
  const day = week.days.find((d) => d.date === date);
  const heading = fullDayWithYear(date);
  const label = week.labels.length === 1 ? week.labels[0] : null;
  return (
    <section aria-labelledby="board-day" className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id="board-day" className="text-lg font-semibold">
          {heading}
        </h2>
        {label ? (
          <span className={chip}>{label === "W1" ? "Week 1" : "Week 2"}</span>
        ) : null}
        {day?.lastBeforeBreak ? (
          <span className={chip}>Last day before the holiday</span>
        ) : null}
        {day?.corrected ? <span className={chip}>corrected</span> : null}
      </div>
      {day ? (
        <WeekGrid
          week={{ ...week, days: [day] }}
          caption={heading}
          colours={colours}
          wide
          showPlans
        />
      ) : null}
    </section>
  );
}
