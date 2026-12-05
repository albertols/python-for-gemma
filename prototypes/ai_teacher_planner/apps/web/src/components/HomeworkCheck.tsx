import { createContext } from "react";
import { type HomeworkData, useCheckHomework } from "../api/queries.ts";
import { CHECKED_LABEL } from "./homework-model.ts";
import { Button } from "./ui/button.tsx";

/**
 * The board's homework to check, by the slot of the one lesson she checks it
 * in (`homeworkByCheckSlot`). The board provides it; without it (Today, a
 * picture, a test) a card shows none.
 */
export const HomeworkAtSlot = createContext<ReadonlyMap<
  string,
  readonly HomeworkData[]
> | null>(null);

/**
 * "Check homework: 13 1, Read pages 40 to 42" and a "Checked" button. The
 * same words on Today and at the top of the lesson she checks it in. Her text
 * is only ever a text node. "Checked" is a note she saves, not a plan change:
 * no preview, and "Not checked yet" in the lesson's drawer undoes it.
 */
export function HomeworkCheck({
  item,
  compact = false,
  onChecked,
}: {
  item: HomeworkData;
  /** On a board card: the card's small type and its own colours. */
  compact?: boolean;
  /** Once it is stored; `from` is the "Checked" button, which is about to go, so the focus can move on. */
  onChecked?: (item: HomeworkData, from: HTMLElement) => void;
}) {
  const check = useCheckHomework();
  return (
    <div
      data-homework-reminder
      className={
        compact
          ? // below the card's floated menu button, so nothing overlaps it
            "clear-right mb-1 rounded-sm border border-current p-1 text-[11px] leading-tight"
          : "flex flex-wrap items-start gap-2 rounded-lg border border-border bg-card p-3"
      }
    >
      <p className={compact ? "break-words" : "min-w-0 flex-1 break-words"}>
        <strong className="font-semibold">Check homework:</strong>{" "}
        {item.groupId}, {item.text}
      </p>
      <Button
        type="button"
        className={compact ? "mt-1 !px-1.5 !py-0.5 !text-[11px]" : "shrink-0"}
        disabled={check.isPending}
        aria-label={`${CHECKED_LABEL}, homework: ${item.groupId}, ${item.text}`}
        onClick={(e) => {
          const from = e.currentTarget;
          check.mutate(
            { id: item.id, checked: true },
            { onSuccess: () => onChecked?.(item, from) },
          );
        }}
      >
        {CHECKED_LABEL}
      </Button>
      {check.isError ? (
        <p role="alert" className="text-danger">
          {check.error.message}
        </p>
      ) : null}
    </div>
  );
}
