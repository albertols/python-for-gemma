import type { ReactNode } from "react";
import type { FortnightLessonData } from "../../api/queries.ts";
import { SPARE_EXPLANATION } from "../../lib/plan-words.ts";
import {
  choiceLabel,
  NOTHING_READY,
  nothingReady,
  slotWhen,
} from "./hl-helper-model.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";

/** The item a planned lesson belongs to ("p3#2" → "p3"); null for a spare lesson or nothing. */
const itemOf = (lessonId: string | null) =>
  lessonId === null || lessonId.startsWith("flex:")
    ? null
    : lessonId.replace(/^x:/, "").replace(/#\d+$/, "");

/** A topic chosen for a slot: the lesson a slot pin places there. */
export interface SlotChoice {
  slotKey: string;
  itemId: string;
  lessonId: string;
}

/**
 * The next fortnight's lessons for the HL group: what is planned in each,
 * and a menu of what could go there instead, "Ready to teach" first, then
 * "Not ready yet" with why. Choosing one opens the change preview of a slot
 * pin under that lesson; nothing is stored before she applies it.
 */
export function FortnightFill({
  lessons,
  hlGroupId,
  chosen,
  onChoose,
  preview,
}: {
  lessons: readonly FortnightLessonData[];
  hlGroupId: string;
  /** The choice whose preview is open. */
  chosen: SlotChoice | null;
  onChoose: (choice: SlotChoice, opener: HTMLElement) => void;
  preview: ReactNode;
}) {
  return (
    <section aria-label="Next fortnight" className="space-y-2">
      <h2 className="text-xl font-semibold">Next fortnight</h2>
      {lessons.length === 0 ? (
        <p>{`${hlGroupId} has no lesson in the next fortnight.`}</p>
      ) : (
        <ul className="space-y-2">
          {lessons.map((l) => {
            const when = slotWhen(l.slot.key);
            const planned = itemOf(l.lessonId);
            const ready = l.alternatives.filter(
              (t) => t.itemId !== planned && t.pinLessonId !== null,
            );
            const notReady = l.notReady.filter(
              (t) => t.itemId !== planned && t.pinLessonId !== null,
            );
            const here = chosen?.slotKey === l.slot.key;
            const pinOf = new Map(
              [...ready, ...notReady].map((t) => [t.itemId, t.pinLessonId]),
            );
            return (
              <li
                key={l.slot.key}
                aria-label={when}
                className="rounded-md border border-border p-3"
              >
                <p>
                  <span className="font-semibold">{when}</span>
                  {`: ${l.title}`}
                </p>
                {l.spare ? (
                  <div className="mt-1 text-sm">
                    {nothingReady(l) ? (
                      <p className="font-medium">{NOTHING_READY}.</p>
                    ) : null}
                    <p className="text-muted-foreground">{SPARE_EXPLANATION}</p>
                  </div>
                ) : null}
                {ready.length + notReady.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No other HL topic can go here.
                  </p>
                ) : (
                  <label className="mt-2 flex flex-col text-sm">
                    <span>
                      Teach instead
                      <span className="sr-only">{` on ${when}`}</span>
                    </span>
                    <select
                      className={`${FIELD} max-w-full`}
                      value={here ? (chosen?.itemId ?? "") : ""}
                      onChange={(e) => {
                        const itemId = e.target.value;
                        const lessonId = pinOf.get(itemId);
                        if (itemId && lessonId)
                          onChoose(
                            { slotKey: l.slot.key, itemId, lessonId },
                            e.currentTarget,
                          );
                      }}
                    >
                      <option value="">Choose a topic…</option>
                      {ready.length > 0 ? (
                        <optgroup label="Ready to teach">
                          {ready.map((t) => (
                            <option key={t.itemId} value={t.itemId}>
                              {choiceLabel({ ...t, ready: true })}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {notReady.length > 0 ? (
                        <optgroup label="Not ready yet">
                          {notReady.map((t) => (
                            <option key={t.itemId} value={t.itemId}>
                              {choiceLabel({ ...t, ready: false })}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </label>
                )}
                {here ? (
                  <div className="mt-3 border-t border-border pt-3">
                    {preview}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
