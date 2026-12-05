import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../api/client.ts";
import {
  type ApplyChangeResult,
  type ReimportPreviewData,
  useApplyReimport,
  useReimportPreview,
} from "../../api/queries.ts";
import {
  ChangeFlowView,
  changeFlowOf,
  outcomeSentence,
} from "../../components/ChangePreviewPanel.tsx";
import { usePlans } from "../../components/PlanNotices.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  changeSentence,
  schoolChangedSentence,
} from "../../lib/calendar-words.ts";
import { longDate, shortDate } from "../../lib/dates.ts";

export const NOTHING_CHANGED =
  "Nothing changed: this is the same file as your last import.";
export const SCHOOL_CHANGED_DATE = "The school changed this date — check it";

/** What the new file changes, before the plans: the days, the new wordings, her rewritten dates and the import report. */
export function ReimportSummary({ data }: { data: ReimportPreviewData }) {
  if (data.unchanged)
    return (
      <p role="status" className="font-medium">
        {NOTHING_CHANGED}
      </p>
    );
  if (!data.ok)
    return (
      <div role="alert" className="space-y-2">
        <p className="font-medium text-danger">
          This calendar file has errors, so nothing can be saved. The calendar
          you had is still in use.
        </p>
        <ul className="list-disc pl-5">
          {data.findings.map((f) => (
            <li key={`${f.kind}-${f.sheetRow}-${f.date}-${f.message}`}>
              {f.message}
            </li>
          ))}
        </ul>
      </div>
    );
  const findings = data.findings;
  return (
    <div className="space-y-4">
      <section aria-label="Days that changed">
        <h4 className="font-semibold">Days that changed</h4>
        {data.changes.length === 0 ? (
          <p>No day reads differently.</p>
        ) : (
          <ul className="list-disc pl-5">
            {data.changes.map((c) => (
              <li key={c.date}>{changeSentence(c)}</li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="New event wordings">
        <h4 className="font-semibold">New event wordings</h4>
        {data.newEvents.length === 0 ? (
          <p>No new wording.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Each one is a possible disruption until you confirm it under
              Calendar events.
            </p>
            <ul className="list-disc pl-5">
              {data.newEvents.map((e) => (
                <li key={`${e.yearGroup ?? "school"}|${e.wordingKey}`}>
                  {`"${e.text}", ${e.yearGroup === null ? "whole school" : `Year ${e.yearGroup}`}, ${e.dates.map(shortDate).join(", ")}`}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {data.schoolChangedDates.length > 0 ? (
        <section aria-label={SCHOOL_CHANGED_DATE}>
          <h4 className="font-semibold">{SCHOOL_CHANGED_DATE}</h4>
          <ul className="list-disc pl-5">
            {data.schoolChangedDates.map((d) => (
              <li key={`${d.kind}-${d.label}-${d.field}`}>
                {schoolChangedSentence(d)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label="Import report">
        <h4 className="font-semibold">Import report</h4>
        {findings.length === 0 ? (
          <p>Nothing to report.</p>
        ) : (
          <ul className="list-disc pl-5">
            {findings.map((f) => (
              <li key={`${f.kind}-${f.sheetRow}-${f.date}-${f.message}`}>
                {f.date ? `${longDate(f.date)}: ` : ""}
                {f.message}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The planner could not be reached.";

/**
 * Importing the calendar when one is already stored: what the file changes,
 * and the change preview with its three ways out. The same file again is
 * "Nothing changed", in one line. Nothing is stored until she chooses.
 */
export function ReimportPanel({
  onClose,
  onDone,
}: {
  onClose: () => void;
  /** Said once the re-import is stored. */
  onDone: (text: string) => void;
}) {
  const ids = useId();
  // a fresh look at the file each time the panel opens
  const [opened] = useState(() => Date.now());
  const preview = useReimportPreview(opened);
  const apply = useApplyReimport();
  const { plans } = usePlans();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const data = preview.data;
  const storable = data?.ok === true && !data.unchanged;
  const flow = changeFlowOf(
    storable,
    {
      data: data?.preview,
      isPlaceholderData: false,
      isFetching: preview.isFetching,
      error: preview.error,
      refetch: () => preview.refetch(),
    },
    {
      isPending: apply.isPending,
      error: apply.error,
      reset: () => apply.reset(),
      store: (mode, accept) => {
        if (!data) return;
        apply.mutate(
          { fileHash: data.fileHash, mode, accept },
          {
            onSuccess: (result: ApplyChangeResult) =>
              onDone(`Calendar imported. ${outcomeSentence(mode, result)}`),
          },
        );
      },
    },
  );

  return (
    <section
      aria-labelledby={`${ids}-title`}
      className="mt-4 space-y-4 rounded-md border border-border p-3"
    >
      <h3
        id={`${ids}-title`}
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        Importing the calendar again
      </h3>
      {preview.isPending ? (
        <p role="status" className="text-muted-foreground">
          Reading the calendar file...
        </p>
      ) : null}
      {preview.isError ? (
        <p role="alert" className="text-danger">
          {messageOf(preview.error)}
        </p>
      ) : null}
      {data ? <ReimportSummary data={data} /> : null}
      {storable ? (
        <ChangeFlowView
          flow={flow}
          idle=""
          titleOf={(planId) =>
            plans.find((p) => p.course.id === planId)?.course.title ?? planId
          }
          onCancel={onClose}
        />
      ) : preview.isPending ? (
        <Button type="button" onClick={onClose}>
          Cancel
        </Button>
      ) : (
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      )}
    </section>
  );
}
