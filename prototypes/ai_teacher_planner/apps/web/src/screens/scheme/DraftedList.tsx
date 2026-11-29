import { type DraftPlacement, draftTitle } from "@planner/domain";
import { useId } from "react";
import { ApiError } from "../../api/client.ts";
import { type RuleView, useMakeItMine, useSetSkip } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { deadlineText, draftLine } from "./assessment-rule-model.ts";

const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The planner could not be reached.";

/** The drafts a plan made today would hold, one group of lines for each report. */
export function DraftedList({
  courseId,
  view,
  titles,
  locked,
}: {
  courseId: string;
  view: RuleView;
  titles: Readonly<Record<string, string>>;
  /** Her unsaved scheme edits would be mixed up with the item that "Make it mine" saves. */
  locked: boolean;
}) {
  const id = useId();
  const mine = useMakeItMine(courseId);
  const skip = useSetSkip(courseId);
  const busy = mine.isPending || skip.isPending;
  const byReport = new Map<string, DraftPlacement[]>();
  for (const d of view.drafts)
    byReport.set(d.reportKey, [...(byReport.get(d.reportKey) ?? []), d]);

  let body: React.ReactNode;
  if (!view.switchable || view.reports.length === 0) return null;
  if (view.outcomes === null)
    body = (
      <p className="mt-1 text-muted-foreground">
        Lock the pack and say where each group is to see the drafts.
      </p>
    );
  else if (byReport.size === 0)
    body = (
      <p className="mt-1 text-muted-foreground">
        Nothing drafted: your own assessments cover every report that needs one.
      </p>
    );
  else
    body = (
      <div className="mt-3 space-y-3">
        {locked ? (
          <p className="text-muted-foreground">
            Save or discard your changes to the scheme before you make a draft
            yours.
          </p>
        ) : null}
        {[...byReport.entries()].map(([key, drafts]) => {
          const first = drafts[0] as DraftPlacement;
          return (
            <div key={key} className="rounded-md border border-border p-3">
              <h3 className="font-semibold">{draftTitle(first.reportName)}</h3>
              <p className="text-muted-foreground">
                For {first.reportName}, teacher data due{" "}
                {deadlineText(first.deadline)}
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {drafts.map((d) => (
                  <li key={d.groupId}>{draftLine(d, titles)}</li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy || locked}
                  onClick={() => mine.mutate(key)}
                >
                  Make it mine
                  <span className="sr-only"> for {first.reportName}</span>
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => skip.mutate({ reportKey: key, skipped: true })}
                >
                  Not this time
                  <span className="sr-only"> for {first.reportName}</span>
                </Button>
              </div>
            </div>
          );
        })}
        {mine.error || skip.error ? (
          <p role="alert" className="text-danger">
            {messageOf(mine.error ?? skip.error)}
          </p>
        ) : null}
      </div>
    );

  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 id={id} className="text-lg font-semibold">
        Drafted from your rule
      </h2>
      {body}
    </section>
  );
}
