import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import type { NewRow } from "./scheme-model.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";

type Kind = NewRow["kind"];
const KINDS: [Kind, string][] = [
  ["revision", "Revision"],
  ["project", "Project"],
  ["assessment", "Assessment"],
];

const NEEDS_LESSONS = "A revision or project row needs at least 1 lesson.";
const NEEDS_TITLE = "Give the new row a title.";

const wholeNumber = (text: string): number | null => {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * A row she adds after another: its kind, title and lessons (or, for an assessment, its
 * date, marks and minutes; it takes a whole lesson). Nothing is saved here: the row joins
 * her unsaved scheme, and she saves the scheme as for any edit.
 */
export function AddRowDialog({
  after,
  onAdd,
  onClose,
}: {
  /** The title of the row the new one goes after. */
  after: string;
  onAdd: (row: NewRow) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [kind, setKind] = useState<Kind>("revision");
  const [title, setTitle] = useState("");
  const [lessons, setLessons] = useState("1");
  const [date, setDate] = useState("");
  const [marks, setMarks] = useState("");
  const [minutes, setMinutes] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const lessonCount = wholeNumber(lessons);
  const needsLessons = kind !== "assessment" && (lessonCount ?? 0) < 1;
  const reason =
    title.trim() === "" ? NEEDS_TITLE : needsLessons ? NEEDS_LESSONS : null;
  const ready = reason === null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-lg rounded-lg border border-border bg-card p-4 text-card-foreground backdrop:bg-black/60"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        Add a row after {after}
      </h2>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          onAdd(
            kind === "assessment"
              ? {
                  kind,
                  title,
                  date: date || null,
                  marks: wholeNumber(marks),
                  durationMinutes: wholeNumber(minutes) || null,
                }
              : { kind, title, lessons: lessonCount ?? 0 },
          );
          dialog.current?.close();
        }}
      >
        <label className="flex flex-col text-sm">
          Kind of row
          <select
            value={kind}
            className={FIELD}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm">
          Title of the new row
          <input
            type="text"
            value={title}
            className={FIELD}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {kind === "assessment" ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-sm">
              Date of the new row
              <input
                type="date"
                value={date}
                className={FIELD}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label className="flex flex-col text-sm">
              Marks of the new row
              <input
                type="number"
                min={0}
                value={marks}
                className={`${FIELD} w-24`}
                onChange={(e) => setMarks(e.target.value)}
              />
            </label>
            <label className="flex flex-col text-sm">
              Minutes of the new row
              <input
                type="number"
                min={1}
                value={minutes}
                className={`${FIELD} w-24`}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
            <p className="text-sm text-muted-foreground">
              It takes a whole lesson.
            </p>
          </div>
        ) : (
          <label className="flex flex-col text-sm">
            Lessons for the new row
            <input
              type="number"
              min={1}
              step={1}
              value={lessons}
              className={`${FIELD} w-24`}
              onChange={(e) => setLessons(e.target.value)}
            />
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={!ready}>
            Add the row
          </Button>
          {reason ? <p className="self-center text-sm">{reason}</p> : null}
          <Button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
        </div>
      </form>
    </dialog>
  );
}
