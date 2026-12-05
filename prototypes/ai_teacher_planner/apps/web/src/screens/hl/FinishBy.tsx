import type { ReactNode } from "react";
import type { HlTopicData } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { fullDay } from "../../lib/dates.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";

/** "Set a finish date" on one HL topic: what the screen needs to open it and show its preview. */
export interface FinishByProps {
  /** The topic whose date is open, and the date typed so far. */
  open: { itemId: string; date: string } | null;
  onOpen: (topic: HlTopicData, opener: HTMLElement) => void;
  onDate: (date: string) => void;
  /** The change preview, shown under the open topic. */
  preview: ReactNode;
}

/**
 * A date for a topic's last lesson (a not-after pin), previewed before
 * anything is stored. Shows the deadline already set.
 */
export function FinishBy({
  topic,
  finish,
}: {
  topic: HlTopicData | undefined;
  finish: FinishByProps;
}) {
  if (!topic || topic.lastLessonId === null) return null;
  const here = finish.open?.itemId === topic.itemId;
  return (
    <div className="mt-2 space-y-2">
      {topic.finishBy ? (
        <p className="text-sm">{`To finish by ${fullDay(topic.finishBy)}.`}</p>
      ) : null}
      {here ? (
        <>
          <label className="flex flex-col text-sm">
            {`Finish ${topic.title} by`}
            <input
              type="date"
              className={`${FIELD} w-fit`}
              value={finish.open?.date ?? ""}
              onChange={(e) => finish.onDate(e.target.value)}
            />
          </label>
          {finish.preview}
        </>
      ) : (
        <Button
          type="button"
          className="px-2 py-1"
          disabled={finish.open !== null}
          onClick={(e) => finish.onOpen(topic, e.currentTarget)}
        >
          Set a finish date
          <span className="sr-only">{` for ${topic.title}`}</span>
        </Button>
      )}
    </div>
  );
}
