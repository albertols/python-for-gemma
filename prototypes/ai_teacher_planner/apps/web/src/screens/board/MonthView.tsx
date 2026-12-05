import type { IsoDate, MonthCell } from "@planner/domain";
import { Link } from "react-router";
import { fullDay } from "../../lib/dates.ts";
import { groupColour } from "../../theme/group-colours.ts";
import { monthRows } from "./view-model.ts";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const KIND_WORDS: Record<string, string> = {
  holiday: "Holiday",
  "outside-term": "No school",
  unlabelled: "Not labelled",
};

/** "December 2026" from "2026-12". */
export const monthName = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/**
 * A calendar month: each day with its week label and how many lessons each
 * group has; a day off is greyed and says why. A day's date opens that day.
 * The seven columns keep a width that reads, so on a phone the month scrolls
 * inside its own frame (a region she can reach with the keyboard).
 */
export function MonthPanel({
  month,
  cells,
  groups,
  colours,
  today,
  dayHref,
  selected,
}: {
  month: string;
  cells: readonly MonthCell[];
  /** The groups shown; null for all of them. */
  groups: ReadonlySet<string> | null;
  colours: ReadonlyMap<string, string>;
  today: IsoDate;
  /** Where a day's date leads. */
  dayHref: (date: IsoDate) => string;
  /** The day she chose: outlined and named. */
  selected: IsoDate | null;
}) {
  const heading = monthName(month);
  const byDate = new Map(cells.map((c) => [c.date, c]));
  return (
    <section aria-labelledby="board-month" className="min-w-0">
      <h2 id="board-month" className="mb-2 text-lg font-semibold">
        {heading}
      </h2>
      <section
        aria-label={`${heading}, scrolls sideways on a narrow screen`}
        // a frame that scrolls must be reachable by keyboard
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrolling frame takes the focus so the keyboard can scroll it
        tabIndex={0}
        className="overflow-x-auto"
      >
        <table className="w-full min-w-[40rem] table-fixed border-collapse">
          <caption className="sr-only">
            {heading}: each day with its week label and the lessons of each
            group
          </caption>
          <thead>
            <tr>
              {WEEKDAYS.map((d) => (
                <th
                  key={d}
                  scope="col"
                  className="border border-border bg-card px-1 py-1 text-sm font-semibold"
                >
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {monthRows(month).map((row) => (
              <tr key={row.find((d) => d) ?? ""} className="h-24">
                {row.map((date, i) => {
                  const cell = date ? byDate.get(date) : undefined;
                  if (!date || !cell)
                    return (
                      <td
                        key={WEEKDAYS[i]}
                        className="border border-border bg-muted/40"
                      />
                    );
                  return (
                    <MonthDay
                      key={date}
                      cell={cell}
                      groups={groups}
                      colours={colours}
                      isToday={date === today}
                      isSelected={date === selected}
                      href={dayHref(date)}
                    />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </section>
  );
}

function MonthDay({
  cell,
  groups,
  colours,
  isToday,
  isSelected,
  href,
}: {
  cell: MonthCell;
  groups: ReadonlySet<string> | null;
  colours: ReadonlyMap<string, string>;
  isToday: boolean;
  isSelected: boolean;
  href: string;
}) {
  const lessons = cell.lessons.filter((l) => !groups || groups.has(l.groupId));
  const off = cell.dayKind !== "pupil";
  const weekend = cell.dayKind === "weekend";
  const reason =
    off && !weekend ? (cell.reason ?? KIND_WORDS[cell.dayKind]) : null;
  const day = Number(cell.date.slice(8));
  return (
    <td
      data-date={cell.date}
      data-kind={cell.dayKind}
      aria-current={isToday ? "date" : undefined}
      data-selected={isSelected ? "" : undefined}
      className={`border border-border p-1 align-top text-sm ${
        off ? "bg-muted text-muted-foreground" : "bg-card text-card-foreground"
      } ${isToday ? "ring-2 ring-inset ring-foreground" : ""} ${
        isSelected
          ? "outline outline-2 -outline-offset-2 outline-foreground"
          : ""
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <Link
          to={href}
          aria-label={`Open ${fullDay(cell.date)}`}
          className="rounded px-1 font-semibold underline"
        >
          {day}
        </Link>
        {cell.weekLabel ? (
          <span className="rounded-full border border-border bg-muted px-1.5 text-xs font-medium text-foreground">
            {cell.weekLabel === "W1" ? "W1" : "W2"}
          </span>
        ) : null}
      </div>
      {isSelected ? (
        <p className="mt-1 text-xs font-semibold">Selected day</p>
      ) : null}
      {reason ? <p className="mt-1 text-xs">{reason}</p> : null}
      {lessons.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {lessons.map((l) => {
            const { bg } = groupColour(colours.get(l.groupId) ?? "g1");
            return (
              <li
                key={l.groupId}
                aria-label={`${l.groupId}, ${l.count} ${l.count === 1 ? "lesson" : "lessons"}`}
                className="truncate rounded-sm border-l-8 bg-card px-1 text-xs text-card-foreground"
                style={{ borderLeftColor: bg }}
              >
                <span aria-hidden="true">
                  {l.groupId}: {l.count}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </td>
  );
}
