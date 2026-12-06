import { type ReactNode, useId, useState } from "react";
import type { AssessmentsData } from "../../api/queries.ts";
import { GroupBadge } from "../../components/GroupBadge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { dayMonth, longDate } from "../../lib/dates.ts";
import {
  type AssessmentEntryData,
  dateWords,
  type ExamEventData,
  emptyWords,
  entriesIn,
  eventsIn,
  kindWords,
  lengthWords,
  type SittingBox,
  sittingBox,
  stateWords,
  undatedFor,
  weekRows,
  weeksOf,
} from "./assessments-model.ts";

export interface TableGroup {
  id: string;
  colour: string | undefined;
  courseTitle: string;
  hasPlan: boolean;
}

/** Asks for one answer; the screen stores it and says so. */
export type Answer = (
  e: AssessmentEntryData,
  box: SittingBox,
  sat: boolean,
) => void;

const EVENT_WORDS: Record<ExamEventData["category"], string> = {
  "mock-exams": "Mock exams",
  "external-exam": "Official exam",
};

/** The "Sat" box of one assessment, shared with the board's lesson drawer. */
export function SatBox({
  entry,
  today,
  busy,
  onAnswer,
}: {
  entry: AssessmentEntryData;
  today: string;
  busy: boolean;
  onAnswer: Answer;
}) {
  const id = useId();
  const box = sittingBox(entry, today);
  if (box === null) return null;
  const what = `${entry.groupId}, ${entry.title}`;
  return (
    <div className="mt-1">
      <label htmlFor={id} className="inline-flex items-center gap-2">
        <input
          id={id}
          type="checkbox"
          checked={box.checked}
          disabled={busy || box.kind === "locked"}
          onChange={(e) => onAnswer(entry, box, e.target.checked)}
        />
        Sat<span className="sr-only">: {what}</span>
      </label>
      {box.kind === "check-in" ? (
        <span className="block text-muted-foreground">
          Ticking it answers it in the check-in.
        </span>
      ) : box.kind === "locked" ? (
        <span className="block text-muted-foreground">
          Answered in the check-in on Today.
        </span>
      ) : null}
    </div>
  );
}

function EntryCard({
  entry,
  today,
  busy,
  onAnswer,
}: {
  entry: AssessmentEntryData;
  today: string;
  busy: boolean;
  onAnswer: Answer;
}) {
  return (
    <li
      data-entry={entry.itemId}
      data-state={entry.state}
      className="rounded-md border border-border bg-background p-2"
    >
      <p className="font-medium">
        {entry.title}
        {entry.origin === "rule" ? (
          <span className="ml-1 font-normal text-muted-foreground">
            (from your rule)
          </span>
        ) : null}
      </p>
      <p>{kindWords(entry)}</p>
      <p>{dateWords(entry)}</p>
      <p className="text-muted-foreground">{lengthWords(entry)}</p>
      {entry.extraTimeWarning === null ? null : (
        <p className="font-medium">{entry.extraTimeWarning}</p>
      )}
      <p>
        {stateWords(entry)}
        {entry.noSlot &&
        (entry.state === "assumed" || entry.state === "planned")
          ? ", with no lesson in the plan"
          : ""}
      </p>
      <SatBox entry={entry} today={today} busy={busy} onAnswer={onAnswer} />
    </li>
  );
}

/** One week: its date, "This week", and each group's assessments and exam days. */
function WeekRowView({
  monday,
  thisWeek,
  data,
  groups,
  today,
  busy,
  onAnswer,
}: {
  monday: string;
  thisWeek: boolean;
  data: AssessmentsData;
  groups: readonly TableGroup[];
  today: string;
  busy: boolean;
  onAnswer: Answer;
}) {
  return (
    <tr data-week={monday}>
      <th
        scope="row"
        className="whitespace-nowrap border-t border-border px-2 py-2 align-top text-sm font-medium"
      >
        {dayMonth(monday)}
        {thisWeek ? (
          <span className="block font-normal text-muted-foreground">
            This week
          </span>
        ) : null}
      </th>
      {groups.map((g) => (
        <Cell key={g.id}>
          {eventsIn(data.examEvents, g.id, monday).map((x) => (
            <p
              key={`${x.from}-${x.text}`}
              data-exam-week
              className="mb-1 rounded-md border-l-4 border-border bg-muted p-2 font-medium"
            >
              {EVENT_WORDS[x.category]}: {x.text}
              <span className="block font-normal text-muted-foreground">
                {x.from === x.to
                  ? longDate(x.from)
                  : `${longDate(x.from)} to ${longDate(x.to)}`}
              </span>
            </p>
          ))}
          <ul className="space-y-2">
            {entriesIn(data.entries, g.id, monday).map((e) => (
              <EntryCard
                key={`${e.itemId}-${e.slotKey ?? ""}`}
                entry={e}
                today={today}
                busy={busy}
                onAnswer={onAnswer}
              />
            ))}
          </ul>
        </Cell>
      ))}
    </tr>
  );
}

function Cell({ children }: { children: ReactNode }) {
  return (
    <td className="min-w-48 border-t border-border px-2 py-2 align-top text-sm">
      {children}
    </td>
  );
}

/**
 * One row for each week and one column for each group. By default the weeks
 * run from the current term (and any earlier week that still waits for her
 * answer), with each run of empty weeks said in one line; "Show the whole
 * year" lists every week. A cell
 * lists that group's assessments in that week at the day it sits them; a
 * week with a mock or an official exam for the group says so.
 */
export function AssessmentTable({
  data,
  groups,
  terms,
  today,
  busy,
  onAnswer,
}: {
  data: AssessmentsData;
  groups: readonly TableGroup[];
  terms: readonly { firstPupilDay: string; lastPupilDay: string }[];
  today: string;
  busy: boolean;
  onAnswer: Answer;
}) {
  const [wholeYear, setWholeYear] = useState(false);
  const rows = weekRows({
    weeks: weeksOf(terms, data.entries, data.examEvents),
    terms,
    entries: data.entries,
    events: data.examEvents,
    groupIds: groups.map((g) => g.id),
    today,
    wholeYear,
  });
  const noDate = groups.some((g) => undatedFor(data.entries, g.id).length > 0);
  return (
    <div className="space-y-2">
      <Button
        type="button"
        aria-pressed={wholeYear}
        onClick={() => setWholeYear((v) => !v)}
      >
        {wholeYear ? "Show from this term" : "Show the whole year"}
      </Button>
      <section
        aria-label="Assessments by week, scrollable"
        // a table wider than the screen scrolls; the keyboard must be able to scroll it
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region has to take focus (axe: scrollable-region-focusable)
        tabIndex={0}
        className="overflow-x-auto rounded-lg border border-border"
      >
        <table className="w-full border-collapse text-left">
          <caption className="p-3 text-left text-lg font-semibold">
            Assessments by week
          </caption>
          <thead>
            <tr>
              <th scope="col" className="px-2 py-2">
                Week
              </th>
              {groups.map((g) => (
                <th key={g.id} scope="col" className="px-2 py-2">
                  <GroupBadge id={g.id} colour={g.colour} />
                  <span className="block text-sm font-normal text-muted-foreground">
                    {g.courseTitle}
                  </span>
                  {g.hasPlan ? null : (
                    <span className="block text-sm font-normal text-muted-foreground">
                      No plan yet
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              r.kind === "empty" ? (
                <tr key={r.from} data-week-gap={`${r.from}/${r.to}`}>
                  <th
                    scope="row"
                    className="whitespace-nowrap border-t border-border px-2 py-2 align-top text-sm font-normal text-muted-foreground"
                  >
                    {emptyWords(r).replace(": no assessments", "")}
                  </th>
                  <td
                    colSpan={groups.length}
                    className="border-t border-border px-2 py-2 text-sm text-muted-foreground"
                  >
                    No assessments
                  </td>
                </tr>
              ) : (
                <WeekRowView
                  key={r.monday}
                  monday={r.monday}
                  thisWeek={r.thisWeek}
                  data={data}
                  groups={groups}
                  today={today}
                  busy={busy}
                  onAnswer={onAnswer}
                />
              ),
            )}

            {noDate ? (
              <tr data-week="none">
                <th
                  scope="row"
                  className="whitespace-nowrap border-t border-border px-2 py-2 align-top text-sm font-medium"
                >
                  No date yet
                </th>
                {groups.map((g) => (
                  <Cell key={g.id}>
                    <ul className="space-y-2">
                      {undatedFor(data.entries, g.id).map((e) => (
                        <EntryCard
                          key={e.itemId}
                          entry={e}
                          today={today}
                          busy={busy}
                          onAnswer={onAnswer}
                        />
                      ))}
                    </ul>
                  </Cell>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
