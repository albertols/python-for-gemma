import { useId } from "react";
import {
  type HomeworkData,
  useCheckHomework,
  useHomework,
  useRemoveHomework,
} from "../../api/queries.ts";
import {
  CHECKED_LABEL,
  dueWords,
  homeworkOfCard,
  NOT_CHECKED_LABEL,
} from "../../components/homework-model.ts";
import { Button } from "../../components/ui/button.tsx";

function Item({ h, removable }: { h: HomeworkData; removable: boolean }) {
  const check = useCheckHomework();
  const remove = useRemoveHomework();
  const checked = h.status === "checked";
  const failed = check.error ?? remove.error;
  return (
    <li className="rounded-md border border-border p-2">
      <p className="break-words">{h.text}</p>
      <p className="text-muted-foreground">{dueWords(h)}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={check.isPending}
          aria-label={`${checked ? NOT_CHECKED_LABEL : CHECKED_LABEL}, homework: ${h.text}`}
          onClick={() => check.mutate({ id: h.id, checked: !checked })}
        >
          {checked ? NOT_CHECKED_LABEL : CHECKED_LABEL}
        </Button>
        {removable ? (
          <Button
            type="button"
            disabled={remove.isPending}
            aria-label={`Remove homework: ${h.text}`}
            onClick={() => remove.mutate(h.id)}
          >
            Remove
          </Button>
        ) : null}
      </div>
      {failed ? (
        <p role="alert" className="mt-1 text-danger">
          {failed.message}
        </p>
      ) : null}
    </li>
  );
}

/**
 * The lesson drawer's homework (B.4): what was set in this lesson, and what
 * she checks in it, each with "Checked" or "Not checked yet" (the undo of
 * Checked). Homework set here can be removed. Adding is the drawer's action
 * "Add homework for after this lesson".
 */
export function DrawerHomework({
  groupId,
  lessonIds,
  slotKey,
}: {
  groupId: string;
  lessonIds: readonly string[];
  slotKey: string;
}) {
  const ids = useId();
  const homework = useHomework();
  const { setHere, checkHere } = homeworkOfCard(homework.data?.items ?? [], {
    groupId,
    lessonIds,
    slotKey,
  });
  return (
    <section aria-labelledby={`${ids}-title`}>
      <h3 id={`${ids}-title`} className="font-semibold">
        Homework
      </h3>
      {homework.isError ? (
        <p role="alert" className="mt-1 text-danger">
          {homework.error.message}
        </p>
      ) : homework.isPending ? (
        <p className="mt-1 text-muted-foreground">Loading homework...</p>
      ) : setHere.length === 0 && checkHere.length === 0 ? (
        <p className="mt-1 text-muted-foreground">
          No homework set in this lesson or to check in it.
        </p>
      ) : (
        <>
          {checkHere.length > 0 ? (
            <div className="mt-1">
              <h4 id={`${ids}-check`}>To check in this lesson</h4>
              <ul aria-labelledby={`${ids}-check`} className="mt-1 space-y-2">
                {checkHere.map((h) => (
                  <Item key={h.id} h={h} removable={false} />
                ))}
              </ul>
            </div>
          ) : null}
          {setHere.length > 0 ? (
            <div className="mt-2">
              <h4 id={`${ids}-set`}>Set in this lesson</h4>
              <ul aria-labelledby={`${ids}-set`} className="mt-1 space-y-2">
                {setHere.map((h) => (
                  <Item key={h.id} h={h} removable />
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
