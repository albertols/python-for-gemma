import type { ReportChoice, ReportOutcome, ReportRow } from "@planner/domain";
import { type FormEvent, useId, useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.ts";
import { type RuleView, useSaveRule, useSetSkip } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import {
  CHOICES,
  deadlineText,
  groupsText,
  outcomeOnly,
  statusLine,
} from "./assessment-rule-model.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";

const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The planner could not be reached.";

/** One report: its name, deadline, the three choices and what the plan did with it. */
function ReportItem({
  row,
  outcome,
  choice,
  titles,
  draftedFor,
  onChoice,
  onDraftAgain,
  busy,
}: {
  row: ReportRow;
  outcome: ReportOutcome | undefined;
  choice: ReportChoice;
  titles: Readonly<Record<string, string>>;
  draftedFor: readonly string[];
  onChoice: (c: ReportChoice) => void;
  onDraftAgain: () => void;
  busy: boolean;
}) {
  const line = outcome ? statusLine(outcome, titles, draftedFor) : null;
  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-semibold">{row.name}</h3>
        {row.isNew ? (
          <span className="rounded-md border border-border px-1.5 text-xs font-medium">
            New
          </span>
        ) : null}
        <span className="text-muted-foreground">
          {deadlineText(row.deadline)}
        </span>
      </div>
      <fieldset className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        <legend className="sr-only">What {row.name} needs</legend>
        {CHOICES.map(({ value, label }) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="radio"
              name={`choice-${row.reportKey}`}
              checked={choice === value}
              onChange={() => onChoice(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {line ? (
        <p className="mt-2 flex flex-wrap items-center gap-3">
          <span>{line}</span>
          {outcome?.status === "skipped" ? (
            <Button type="button" disabled={busy} onClick={onDraftAgain}>
              Draft it again
              <span className="sr-only"> for {row.name}</span>
            </Button>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

/** Reports she has choices for that the calendar no longer has. "Remove" drops one from the form. */
export function GoneList({
  gone,
  onRemove,
}: {
  gone: readonly { reportKey: string; choice: ReportChoice }[];
  onRemove: (reportKey: string) => void;
}) {
  if (gone.length === 0) return null;
  return (
    <div>
      <h3 className="font-medium">No longer in the calendar</h3>
      <ul className="mt-1 space-y-1">
        {gone.map((g) => {
          const name = g.reportKey.split("/").slice(2).join("/");
          return (
            <li key={g.reportKey} className="flex items-center gap-3">
              <span>{name}</span>
              <Button type="button" onClick={() => onRemove(g.reportKey)}>
                Remove
                <span className="sr-only"> {name}</span>
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Why a save was refused: the API's sentence, and one line for each fault it lists. */
export function SaveFailure({ error }: { error: unknown }) {
  return (
    <div role="alert" className="text-danger">
      <p className="font-medium">{messageOf(error)}</p>
      {error instanceof ApiError && error.issues.length > 0 ? (
        <ul className="list-disc pl-5">
          {error.issues.map((issue, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same sentence can be listed twice
            <li key={`${n}-${issue}`}>{issue}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const asNumber = (text: string): number | null =>
  text.trim() !== "" && Number.isInteger(Number(text)) ? Number(text) : null;

/** The rule's own numbers and choices, kept here until she saves them. */
function RuleForm({
  courseId,
  view,
  titles,
  saved,
  setSaved,
}: {
  courseId: string;
  view: RuleView;
  titles: Readonly<Record<string, string>>;
  /** Kept by the card: the form starts afresh when her saved rule comes back. */
  saved: boolean;
  setSaved: (saved: boolean) => void;
}) {
  const save = useSaveRule(courseId);
  const skip = useSetSkip(courseId);
  const { rule } = view;
  // Earliest is the longer wait before the report: the first lesson in the window.
  const [earliest, setEarliest] = useState(String(rule.maxDaysBefore));
  const [latest, setLatest] = useState(String(rule.minDaysBefore));
  const [marks, setMarks] = useState(String(rule.usualMarks));
  const [examPractice, setExamPractice] = useState(rule.examPractice);
  const [picked, setPicked] = useState<Record<string, ReportChoice>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const hint = useId();

  const outcomes = new Map((view.outcomes ?? []).map((o) => [o.reportKey, o]));
  const draftedFor = (key: string) =>
    view.drafts.filter((d) => d.reportKey === key).map((d) => d.groupId);
  const gone = view.gone.filter((g) => !removed.includes(g.reportKey));
  const marksNumber = asNumber(marks);
  const choiceOf = (row: ReportRow) => picked[row.reportKey] ?? row.choice;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const min = asNumber(latest);
    const max = asNumber(earliest);
    if (min === null || max === null || marksNumber === null) return;
    setSaved(false);
    save.mutate(
      {
        enabled: rule.enabled,
        minDaysBefore: min,
        maxDaysBefore: max,
        usualMarks: marksNumber,
        examPractice,
        choices: {
          ...Object.fromEntries(gone.map((g) => [g.reportKey, g.choice])),
          ...Object.fromEntries(
            view.reports.map((r) => [r.reportKey, choiceOf(r)]),
          ),
        },
      },
      { onSuccess: () => setSaved(true) },
    );
  };

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-4">
      {view.missingPositions.length > 0 ? (
        <p className="rounded-md border border-border p-3">
          No plan can be made yet, so nothing is drafted. Say where{" "}
          {groupsText(view.missingPositions)}{" "}
          {view.missingPositions.length === 1 ? "is" : "are"} in the scheme (see{" "}
          <Link to="/setup/groups" className="text-link underline">
            Setup: Groups and courses
          </Link>
          ).
        </p>
      ) : null}
      <ul aria-label="Reports" className="space-y-2">
        {view.reports.map((row) => (
          <ReportItem
            key={row.reportKey}
            row={row}
            outcome={outcomes.get(row.reportKey)}
            choice={choiceOf(row)}
            titles={titles}
            draftedFor={draftedFor(row.reportKey)}
            busy={skip.isPending}
            onChoice={(c) => {
              setSaved(false);
              setPicked({ ...picked, [row.reportKey]: c });
            }}
            onDraftAgain={() =>
              skip.mutate({ reportKey: row.reportKey, skipped: false })
            }
          />
        ))}
      </ul>
      {skip.error ? (
        <p role="alert" className="text-danger">
          {messageOf(skip.error)}
        </p>
      ) : null}

      <fieldset className="space-y-3">
        <legend className="font-medium">Which lessons</legend>
        <p className="flex flex-wrap items-end gap-2">
          <span>In lessons</span>
          <label className="flex flex-col text-sm">
            Earliest, days before
            <input
              type="number"
              min={0}
              step={1}
              value={earliest}
              className={`${FIELD} w-24`}
              onChange={(e) => setEarliest(e.target.value)}
            />
          </label>
          <span>to</span>
          <label className="flex flex-col text-sm">
            Latest, days before
            <input
              type="number"
              min={0}
              step={1}
              value={latest}
              className={`${FIELD} w-24`}
              onChange={(e) => setLatest(e.target.value)}
            />
          </label>
          <span>days before the teacher data deadline</span>
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-sm">
            Usual marks
            <input
              type="number"
              min={1}
              step={1}
              value={marks}
              aria-describedby={hint}
              className={`${FIELD} w-24`}
              onChange={(e) => setMarks(e.target.value)}
            />
          </label>
          <p id={hint} className="pb-1 text-muted-foreground">
            {marksNumber !== null && marksNumber >= 1
              ? outcomeOnly(marksNumber, view.board)
              : "Enter a whole number of marks."}
          </p>
        </div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={examPractice}
            onChange={(e) => setExamPractice(e.target.checked)}
          />
          Label spare lessons as Exam practice
        </label>
      </fieldset>

      <GoneList gone={gone} onRemove={(key) => setRemoved([...removed, key])} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={save.isPending}>
          Save the rule
        </Button>
        <p role="status">{saved && !save.error ? "The rule is saved." : ""}</p>
      </div>
      {save.error ? <SaveFailure error={save.error} /> : null}
    </form>
  );
}

/** The "Assessment rule" card: one row for each report of the course, and the numbers the drafts follow. */
export function AssessmentRuleCard({
  courseId,
  view,
  titles,
}: {
  courseId: string;
  view: RuleView;
  titles: Readonly<Record<string, string>>;
}) {
  const id = useId();
  const [saved, setSaved] = useState(false);
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 id={id} className="text-lg font-semibold">
        Assessment rule
      </h2>
      {!view.switchable ? (
        <p className="mt-1 text-muted-foreground">
          Assessments are drafted from a rule for IAL and IB courses in this
          version.
        </p>
      ) : view.reports.length === 0 ? (
        <p className="mt-1 text-muted-foreground">
          The calendar has no report deadlines for this course's groups.
        </p>
      ) : (
        <RuleForm
          // her saved numbers replace what she typed once the save has come back
          key={JSON.stringify([view.rule, view.gone])}
          courseId={courseId}
          view={view}
          titles={titles}
          saved={saved}
          setSaved={setSaved}
        />
      )}
    </section>
  );
}
