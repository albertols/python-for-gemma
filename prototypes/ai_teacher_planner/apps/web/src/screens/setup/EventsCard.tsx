import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/client.ts";
import { useAiRuns, useJob } from "../../api/jobs.ts";
import {
  type EventItem,
  useAllSlots,
  useConfig,
  useEvents,
  useRemoveClassification,
  useStaleEvents,
  useSuggestEvents,
  useTimetable,
} from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { shortDate } from "../../lib/dates.ts";
import { EventRow } from "./EventRow.tsx";

const LISTS = [
  { id: "cancels", title: "Suggested: cancels lessons" },
  { id: "unsure", title: "Not sure" },
  { id: "no-effect", title: "Suggested: no effect" },
] as const;

/** The list an event sits in: Claude's suggestion when there is one she has not rejected, else the rules'. */
export const listOf = (e: Pick<EventItem, "presort" | "suggestion">) =>
  e.suggestion?.suggestion ?? e.presort.suggestion;

/** Still to ask Claude about: marked not sure by the rules, and not confirmed by her. */
export const askable = (e: Pick<EventItem, "presort" | "classifications">) =>
  e.presort.suggestion === "unsure" && e.classifications.length === 0;

const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The planner could not be reached.";

/** "Ask Claude about the ones marked not sure", and what came of it. */
function AskClaude({ events }: { events: EventItem[] }) {
  const qc = useQueryClient();
  const suggest = useSuggestEvents();
  const [runId, setRunId] = useState<string | null>(null);
  const job = useJob(runId);
  const asking = suggest.isPending || (runId !== null && !job.ended);
  // the suggestions arrive on the events list
  useEffect(() => {
    if (job.ended) void qc.invalidateQueries({ queryKey: ["events"] });
  }, [job.ended, qc]);
  const run = job.run;
  const outcome =
    run === null
      ? null
      : run.failure
        ? { text: run.failure, problem: true }
        : {
            text: [
              run.itemIds.length === 0
                ? "Claude had no suggestion."
                : "Claude's suggestions are on the events below, marked with the AI badge. You still confirm each event yourself.",
              run.note ?? "",
            ]
              .filter((t) => t !== "")
              .join(" "),
            problem: false,
          };
  const open = events.filter(askable).length;
  return (
    <div className="mt-3 space-y-2">
      <Button
        type="button"
        disabled={asking || open === 0}
        onClick={() =>
          suggest.mutate(undefined, { onSuccess: (r) => setRunId(r.id) })
        }
      >
        Ask Claude about the ones marked not sure
      </Button>
      {open === 0 ? (
        <p className="text-sm text-muted-foreground">
          No event marked not sure is left to ask about.
        </p>
      ) : null}
      {suggest.error ? (
        <p role="alert" className="font-medium text-danger">
          {messageOf(suggest.error)}
        </p>
      ) : null}
      <div role="status">
        {asking ? (
          <p>Asking Claude{job.note ? `: ${job.note}` : "..."}</p>
        ) : outcome ? (
          <p className={outcome.problem ? "text-danger" : undefined}>
            {outcome.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Calendar events cancel lessons only once she confirms them here. The sort is a suggestion, nothing more. */
export function EventsCard() {
  const events = useEvents();
  const stale = useStaleEvents();
  const timetable = useTimetable();
  const slots = useAllSlots();
  const undo = useRemoveClassification();
  const runs = useAiRuns();
  const config = useConfig();
  const timeZone = config.data?.timeZone ?? "UTC";
  const groups = timetable.data?.groups ?? [];

  return (
    <section
      aria-labelledby="events-title"
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 id="events-title" className="text-xl font-semibold">
        Calendar events that may affect your lessons
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Nothing here cancels a lesson until you confirm it. The lists are only
        suggestions.
      </p>
      {events.data && events.data.length > 0 ? (
        <AskClaude events={events.data} />
      ) : null}
      {events.isPending || !slots.data ? <Loading what="the events" /> : null}
      {events.isError ? <ErrorState message={events.error.message} /> : null}
      {events.data && events.data.length === 0 ? (
        <div className="mt-3">
          <EmptyState title="No events">
            No event in the calendar falls on a day you teach.
          </EmptyState>
        </div>
      ) : null}
      {events.data && slots.data
        ? LISTS.map((list) => {
            const rows = events.data.filter((e) => listOf(e) === list.id);
            if (rows.length === 0) return null;
            return (
              <section
                key={list.id}
                aria-labelledby={`events-${list.id}`}
                className="mt-4"
              >
                <h3 id={`events-${list.id}`} className="font-semibold">
                  {list.title}
                </h3>
                <ul className="mt-2 space-y-2">
                  {rows.map((e) => (
                    <EventRow
                      key={`${e.yearGroup}|${e.wordingKey}`}
                      event={e}
                      groups={groups}
                      allSlots={slots.data}
                      run={runs.data?.find((r) => r.id === e.suggestion?.runId)}
                      timeZone={timeZone}
                    />
                  ))}
                </ul>
              </section>
            );
          })
        : null}
      {stale.data && stale.data.length > 0 ? (
        <section aria-labelledby="events-stale" className="mt-4">
          <h3 id="events-stale" className="font-semibold text-danger">
            Your confirmations that no longer match the calendar
          </h3>
          <ul className="mt-2 space-y-2">
            {stale.data.map((s) => (
              <li key={s.classification.id}>
                <strong>{s.classification.wordingKey}</strong>
                {s.candidateGone
                  ? ": the calendar no longer has this wording."
                  : `: the calendar no longer has ${s.missingDates.map(shortDate).join(", ")}.`}{" "}
                <Button
                  type="button"
                  aria-label={`Remove your confirmation of ${s.classification.wordingKey}`}
                  disabled={undo.isPending}
                  onClick={() => undo.mutate(s.classification.id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
