import {
  addDays,
  type GroupId,
  HOMEWORK_TEXT_LIMIT,
  type IsoDate,
  isIsoDate,
  type LessonId,
} from "@planner/domain";
import {
  createContext,
  type FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { type HomeworkData, useAddHomework } from "../../api/queries.ts";
import {
  ADD_HOMEWORK_LABEL,
  dueWords,
} from "../../components/homework-model.ts";
import { Button } from "../../components/ui/button.tsx";
import { fullDayWithYear } from "../../lib/dates.ts";

/** The lesson she adds homework after. */
export interface AddHomeworkRequest {
  groupId: GroupId;
  /** A merged pair's first lesson. */
  lessonId: LessonId;
  /** The card's slot: which placement of a lesson placed twice, and a spare lesson's anchor. */
  slotKey: string;
  /** The card's words, "Prices · 1 of 2". */
  title: string;
  /** The lesson's day. */
  date: IsoDate;
}

/**
 * How a lesson on the board opens "Add homework for after this lesson". The
 * board provides it; without it (Today, a picture, a test) a card lists none.
 */
export const OpenAddHomework = createContext<{
  open: (request: AddHomeworkRequest, returnTo: HTMLElement | null) => void;
} | null>(null);

/** What the board says once it is saved. */
export const savedWords = (h: HomeworkData): string =>
  `Homework saved for ${h.groupId}. ${dueWords(h)}.`;

function Form({
  request,
  onCancel,
  onSaved,
}: {
  request: AddHomeworkRequest;
  onCancel: () => void;
  onSaved: (h: HomeworkData) => void;
}) {
  const ids = useId();
  const add = useAddHomework();
  const [text, setText] = useState("");
  const [due, setDue] = useState<"next-lesson" | "date">("next-lesson");
  const [date, setDate] = useState("");
  const blank = text.trim() === "";
  const noDate = due === "date" && !isIsoDate(date);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (blank || noDate) return;
    add.mutate(
      {
        groupId: request.groupId,
        lessonId: request.lessonId,
        slotKey: request.slotKey,
        text,
        due: due === "date" ? { kind: "date", date } : { kind: "next-lesson" },
      },
      { onSuccess: onSaved },
    );
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p>
        {request.groupId}: {request.title}, {fullDayWithYear(request.date)}
      </p>
      <div>
        <label htmlFor={`${ids}-text`} className="font-semibold">
          What is the homework?
        </label>
        <textarea
          id={`${ids}-text`}
          rows={3}
          // biome-ignore lint/a11y/noAutofocus: the dialog opens for this one field
          autoFocus
          className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-1"
          maxLength={HOMEWORK_TEXT_LIMIT}
          aria-describedby={`${ids}-hint`}
          value={text}
          onChange={(e) => {
            add.reset();
            setText(e.target.value);
          }}
        />
        <p id={`${ids}-hint`} className="mt-1 text-sm text-muted-foreground">
          No student names. At most {HOMEWORK_TEXT_LIMIT} characters (
          {[...text].length} so far).
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className="font-semibold">Due</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name={`${ids}-due`}
            checked={due === "next-lesson"}
            onChange={() => setDue("next-lesson")}
          />
          Next lesson with {request.groupId}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name={`${ids}-due`}
            checked={due === "date"}
            onChange={() => setDue("date")}
          />
          On a date
        </label>
        {due === "date" ? (
          <div className="ml-6">
            <label htmlFor={`${ids}-date`} className="block">
              Due date
            </label>
            <input
              id={`${ids}-date`}
              type="date"
              className="mt-1 rounded-md border border-border bg-card px-2 py-1"
              min={addDays(request.date, 1)}
              aria-describedby={`${ids}-date-hint`}
              value={date}
              onChange={(e) => {
                add.reset();
                setDate(e.target.value);
              }}
            />
            <p
              id={`${ids}-date-hint`}
              className="mt-1 text-sm text-muted-foreground"
            >
              If you do not teach {request.groupId} that day, the reminder shows
              on the next day you do.
            </p>
          </div>
        ) : null}
      </fieldset>
      {add.isError ? (
        <p role="alert" className="text-danger">
          {add.error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={blank || noDate || add.isPending}
        >
          Save homework
        </Button>
        <Button type="button" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * "Add homework for after this lesson" (M5b, Task B.4): what the homework is
 * and when it is due, by default the group's next lesson. It is a note she
 * saves, not a plan change, so there is no preview. Not "Replace this lesson
 * with homework", which takes the lesson out of class.
 */
export function AddHomeworkDialog({
  request,
  onClose,
  onSaved,
}: {
  request: AddHomeworkRequest | null;
  onClose: () => void;
  onSaved: (h: HomeworkData) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = request !== null;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[90vh] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
    >
      <h2 id={titleId} className="mb-4 text-xl font-semibold">
        {ADD_HOMEWORK_LABEL}
      </h2>
      {request ? (
        <Form
          key={request.slotKey}
          request={request}
          onCancel={() => ref.current?.close()}
          onSaved={onSaved}
        />
      ) : null}
    </dialog>
  );
}
