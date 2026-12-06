import type { TodayData } from "../../api/queries.ts";
import { daysLeftInWords, fullDayWithYear } from "../../lib/dates.ts";

/** Report deadlines, parents' evenings and official exams coming up, with the days left in words. */
export function RemindersList({
  reminders,
}: {
  reminders: TodayData["reminders"];
}) {
  return (
    <>
      <h2
        id="coming-up-title"
        className={
          reminders.length === 0 ? "sr-only" : "mb-2 text-lg font-semibold"
        }
      >
        Coming up
      </h2>
      {reminders.length === 0 ? (
        <p className="text-muted-foreground">
          No report deadlines, parents' evenings or official exams in the next
          two weeks.
        </p>
      ) : (
        <ReminderItems reminders={reminders} />
      )}
    </>
  );
}

function ReminderItems({ reminders }: { reminders: TodayData["reminders"] }) {
  return (
    <ul className="space-y-2">
      {reminders.map((r) => (
        <li
          key={`${r.kind}-${r.date}-${r.label}`}
          className="rounded-lg border border-border bg-card p-3"
        >
          {r.label}{" "}
          <strong className="font-semibold">
            {daysLeftInWords(r.daysLeft)}
          </strong>
          <span className="block text-sm text-muted-foreground">
            {fullDayWithYear(r.date)}
          </span>
        </li>
      ))}
    </ul>
  );
}
