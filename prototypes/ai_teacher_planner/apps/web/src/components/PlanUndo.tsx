import { type Ref, useEffect, useId, useRef, useState } from "react";
import {
  type CourseRow,
  type PlanStatusData,
  useRedoPlan,
  useUndoPlan,
} from "../api/queries.ts";
import { Button } from "./ui/button.tsx";

/** "Undo last change to IAL Business Unit 4": the course is on the button, so two courses never show two identical buttons. */
export const undoButtonText = (courseTitle: string) =>
  `Undo last change to ${courseTitle}`;
/** The dialog's question: what undo takes back, and for which course. */
export const undoQuestion = (label: string, courseTitle: string) =>
  `Undo "${label}" for ${courseTitle}?`;
/** What the plan goes back to (the head's parent). */
export const goesBackTo = (parentLabel: string | null) =>
  parentLabel === null
    ? "The plan goes back to the one before it."
    : `The plan goes back to "${parentLabel}".`;
/** "Redo "Plan decisions" for IAL Business Unit 4": what redo puts back, and for which course. */
export const redoButtonText = (label: string, courseTitle: string) =>
  `Redo "${label}" for ${courseTitle}`;

/** What an undo did: the choices it put back are named only when there were some (a re-plan stores none). */
export const undone = (label: string, restored: number) =>
  restored === 0
    ? `Undid: ${label}. It stays in the plan's history; cancelled lessons and what you logged are kept.`
    : `Undid: ${label}. It stays in the plan's history; ${restored === 1 ? "the choice it stored is" : `the ${restored} choices it stored are`} taken back, and cancelled lessons and what you logged are kept.`;
/** What a redo did, in one sentence. */
export const redone = (label: string, restored: number) =>
  restored === 0
    ? `Redid: ${label}, so the plan is back as it was before you undid it.`
    : `Redid: ${label}, so the plan and ${restored === 1 ? "the choice it stored" : `the ${restored} choices it stored`} are back as they were before you undid it.`;

/** The inside of the undo dialog: the question, what the plan goes back to, Undo and Keep it. */
export function UndoQuestion({
  titleId,
  label,
  courseTitle,
  parentLabel,
  onUndo,
  onKeep,
  keepRef,
}: {
  titleId: string;
  label: string;
  courseTitle: string;
  parentLabel: string | null;
  onUndo: () => void;
  onKeep: () => void;
  /** "Keep it" takes the focus when the dialog opens, so a second accidental Enter keeps the plan. */
  keepRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <>
      <h2 id={titleId} className="text-lg font-semibold">
        {undoQuestion(label, courseTitle)}
      </h2>
      <p className="mt-2">{goesBackTo(parentLabel)}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="button" variant="primary" onClick={onUndo}>
          Undo
        </Button>
        <Button ref={keepRef} type="button" onClick={onKeep}>
          Keep it
        </Button>
      </div>
    </>
  );
}

/**
 * One course's undo and redo (M6b, Task R.1). "Undo last change to {course}"
 * asks first, in the browser's own <dialog> (Tab stays inside, Escape keeps
 * the plan): what it takes back, for which course, and what the plan goes back
 * to. After an undo, "Redo …" for the same course puts the change back, until
 * a newer plan is accepted (the plan status's `redo`). `onSay` gets what an
 * undo or a redo did, for the screen's status line.
 */
export function PlanUndo({
  course,
  status,
  onSay,
}: {
  course: CourseRow;
  status: PlanStatusData;
  onSay: (text: string) => void;
}) {
  const undo = useUndoPlan(course.id);
  const redo = useRedoPlan(course.id);
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (asking && !d.open) {
      d.showModal();
      keep.current?.focus();
    }
    if (!asking && d.open) d.close();
  }, [asking]);
  const head = status.head;
  const undoable = status.canUndo && head !== null;
  const closed = () => {
    setAsking(false);
    button.current?.focus();
  };
  const error = undo.error ?? redo.error;
  const busy = undo.isPending || redo.isPending;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {undoable ? (
        <>
          <Button
            ref={button}
            type="button"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => {
              undo.reset();
              redo.reset();
              setAsking(true);
            }}
          >
            {undoButtonText(course.title)}
          </Button>
          <dialog
            ref={dialog}
            aria-labelledby={titleId}
            onClose={closed}
            className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
          >
            <UndoQuestion
              titleId={titleId}
              label={head.label}
              courseTitle={course.title}
              parentLabel={status.parent?.label ?? null}
              keepRef={keep}
              onKeep={closed}
              onUndo={() => {
                setAsking(false);
                const label = head.label;
                undo.mutate(head.id, {
                  onSuccess: (data) => onSay(undone(label, data.restored)),
                });
              }}
            />
          </dialog>
        </>
      ) : null}
      {status.redo ? (
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            const target = status.redo;
            if (!target) return;
            undo.reset();
            redo.mutate(target.id, {
              onSuccess: (data) => onSay(redone(target.label, data.restored)),
            });
          }}
        >
          {redoButtonText(status.redo.label, course.title)}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-danger">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
