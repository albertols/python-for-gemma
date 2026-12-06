import type { AssessmentsData } from "../../api/queries.ts";
import { longDate } from "../../lib/dates.ts";
import {
  eveningRows,
  type ReportRow,
  reportRows,
} from "./assessments-model.ts";

const when = (d: string | null) =>
  d === null ? "date not known" : longDate(d);
const SOON = "In the next 14 days";

function who(w: { yearGroup: number; programme: string | null }) {
  return w.programme === null
    ? `Year ${w.yearGroup}`
    : `Year ${w.yearGroup} ${w.programme}`;
}

function Report({ w }: { w: ReportRow }) {
  return (
    <li className="space-y-1 border-t border-border pt-2 first:border-t-0 first:pt-0">
      <p className="font-medium">
        {who(w)}: {w.name}
        {w.soon ? (
          <span className="ml-2 rounded bg-muted px-2 py-0.5 text-sm font-normal">
            {SOON}
          </span>
        ) : null}
      </p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 text-sm">
        <dt className="text-muted-foreground">Data in by</dt>
        <dd>{when(w.dataDeadline)}</dd>
        <dt className="text-muted-foreground">Head of department review</dt>
        <dd>{when(w.hodReview)}</dd>
        <dt className="text-muted-foreground">Sent home</dt>
        <dd>{when(w.sentHome)}</dd>
      </dl>
    </li>
  );
}

/**
 * Every report window for her groups' years with all three dates, and every
 * parents' evening of those years, the ones in the next 14 days first.
 */
export function ReportsPanel({
  windows,
  evenings,
  today,
}: {
  windows: AssessmentsData["reportWindows"];
  evenings: AssessmentsData["parentsEvenings"];
  today: string;
}) {
  const reports = reportRows(windows, today);
  const meetings = eveningRows(evenings, today);
  return (
    <section
      aria-labelledby="reports-title"
      className="space-y-4 rounded-lg border border-border bg-card p-4"
    >
      <h2 id="reports-title" className="text-lg font-semibold">
        Reports and parents' evenings
      </h2>
      <div className="space-y-2">
        <h3 className="font-semibold">Reports</h3>
        {reports.length === 0 ? (
          <p>No report dates for your groups' years.</p>
        ) : (
          <ul className="space-y-2">
            {reports.map((w) => (
              <Report key={w.id} w={w} />
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Parents' evenings</h3>
        {meetings.length === 0 ? (
          <p>No parents' evenings for your groups' years.</p>
        ) : (
          <ul className="space-y-1">
            {meetings.map((e) => (
              <li key={e.id}>
                {e.yearGroup === null ? "All years" : `Year ${e.yearGroup}`}:{" "}
                {e.label}, {when(e.date)}
                {e.soon ? (
                  <span className="ml-2 rounded bg-muted px-2 py-0.5 text-sm">
                    {SOON}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
