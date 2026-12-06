import { useEffect, useRef, useState } from "react";
import {
  type HomeworkData,
  useCheckHomework,
  useHomework,
} from "../../api/queries.ts";
import { HomeworkCheck } from "../../components/HomeworkCheck.tsx";
import {
  dueWords,
  NOT_CHECKED_LABEL,
  toCheckToday,
} from "../../components/homework-model.ts";
import { Button } from "../../components/ui/button.tsx";

/**
 * Today's "Check homework" (B.4): homework due today, homework still to check
 * from an earlier day, and homework with no lesson to check it in, each once.
 * "Checked" takes it away; the line it leaves offers "Not checked yet" at
 * once (the lesson's drawer has it too).
 */
export function CheckHomework() {
  const homework = useHomework();
  const undo = useCheckHomework();
  const [checked, setChecked] = useState<HomeworkData | null>(null);
  const items = toCheckToday(homework.data?.items ?? []);
  // the "Checked" button goes with its reminder: the focus goes to the undo
  const undoButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (checked) undoButton.current?.focus();
  }, [checked]);
  return (
    <section aria-labelledby="check-homework-title">
      <h2
        id="check-homework-title"
        className={
          items.length === 0 && !checked
            ? "sr-only"
            : "mb-2 text-lg font-semibold"
        }
      >
        Check homework
      </h2>
      {homework.isError ? (
        <p role="alert" className="text-danger">
          {homework.error.message}
        </p>
      ) : homework.isPending ? (
        <p className="text-muted-foreground">Loading homework...</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">No homework to check today.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((h) => (
            <li key={h.id}>
              <HomeworkCheck item={h} onChecked={setChecked} />
              {h.status === "due" ? null : (
                <p className="mt-1 text-sm text-muted-foreground">
                  {dueWords(h)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* only while there is something to say: Today has other status lines, and the focus moves to the undo */}
      {checked ? (
        <p role="status" className="mt-2 flex flex-wrap items-center gap-2">
          <span className="break-words">
            Checked: {checked.groupId}, {checked.text}.
          </span>
          <Button
            ref={undoButton}
            type="button"
            aria-label={`${NOT_CHECKED_LABEL}, homework: ${checked.text}`}
            disabled={undo.isPending}
            onClick={() =>
              undo.mutate(
                { id: checked.id, checked: false },
                { onSuccess: () => setChecked(null) },
              )
            }
          >
            {NOT_CHECKED_LABEL}
          </Button>
        </p>
      ) : null}
      {undo.isError ? (
        <p role="alert" className="text-danger">
          {undo.error.message}
        </p>
      ) : null}
    </section>
  );
}
