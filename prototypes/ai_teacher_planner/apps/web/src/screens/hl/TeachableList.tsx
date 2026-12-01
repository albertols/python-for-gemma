import type { HlStatus, Teachable } from "@planner/domain";
import type { ReactNode } from "react";
import type { HlHelperData, HlTopicData } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { fullDay } from "../../lib/dates.ts";
import { lessonsWord } from "../parity/ParityTable.tsx";
import { slotWhen, unlockSentence } from "./hl-helper-model.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";

/** "Finish by…" on one HL topic: what the screen needs to open it and show its preview. */
export interface FinishByProps {
  /** The topic whose "Finish by…" is open, and the date typed so far. */
  open: { itemId: string; date: string } | null;
  onOpen: (topic: HlTopicData, opener: HTMLElement) => void;
  onDate: (date: string) => void;
  /** The change preview, shown under the open topic. */
  preview: ReactNode;
}

/**
 * "Finish by…" on one HL topic: a date for its last lesson (a not-after pin),
 * previewed before anything is stored. Shows the deadline already set.
 */
function FinishBy({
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
          disabled={finish.open !== null}
          onClick={(e) => finish.onOpen(topic, e.currentTarget)}
        >
          {`Finish ${topic.title} by…`}
        </Button>
      )}
    </div>
  );
}

function Reasons({ why }: { why: readonly string[] }) {
  return why.length === 0 ? null : (
    <ul className="mt-1 list-disc pl-5 text-sm">
      {why.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );
}

const ROW = "rounded-md border border-border p-3";

/**
 * What she can teach now, what unlocks later and when, and what is blocked,
 * each HL topic with its reasons and "Finish by…".
 */
export function TeachableList({
  data,
  finish,
}: {
  data: HlHelperData;
  finish: FinishByProps;
}) {
  const topicOf = (id: string) => data.topics.find((t) => t.itemId === id);
  const title = (id: string) => data.titles[id] ?? id;
  const unlocks = data.statuses.filter((s: HlStatus) => s.status === "unlocks");
  const blocked = data.statuses.filter((s: HlStatus) => s.status === "blocked");
  return (
    <>
      <section aria-label="Teachable now" className="space-y-2">
        <h2 className="text-xl font-semibold">Teachable now</h2>
        {data.now === null ? (
          <p>{`No ${data.hlGroupId} lesson is left in the plan.`}</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              {`In ${data.hlGroupId}'s next lesson, ${slotWhen(data.now.slot.key)}, best first.`}
            </p>
            {data.now.teachable.length === 0 ? (
              <p>Nothing is ready to teach in that lesson yet.</p>
            ) : (
              <ol className="space-y-2">
                {data.now.teachable.map((t: Teachable) => (
                  <li key={t.itemId} className={ROW}>
                    <p>
                      <span className="font-semibold">{t.title}</span>
                      {` · ${lessonsWord(t.lessonsLeft)} left`}
                    </p>
                    <Reasons why={t.why} />
                    <FinishBy topic={topicOf(t.itemId)} finish={finish} />
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>

      <section aria-label="Unlocks later" className="space-y-2">
        <h2 className="text-xl font-semibold">Unlocks later</h2>
        {unlocks.length === 0 ? (
          <p>Nothing is waiting to unlock.</p>
        ) : (
          <ul className="space-y-2">
            {unlocks.map((s) => (
              <li key={s.itemId} className={ROW}>
                <p>
                  <span className="font-semibold">{title(s.itemId)}</span>
                  {`: ${unlockSentence(s, data.titles, data.coreGroupId)}`}
                </p>
                <Reasons why={s.why.filter((w) => !w.startsWith("Needs "))} />
                <FinishBy topic={topicOf(s.itemId)} finish={finish} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Blocked" className="space-y-2">
        <h2 className="text-xl font-semibold">Blocked</h2>
        {blocked.length === 0 ? (
          <p>Nothing is blocked.</p>
        ) : (
          <ul className="space-y-2">
            {blocked.map((s) => (
              <li key={s.itemId} className={ROW}>
                <p className="font-semibold">{title(s.itemId)}</p>
                <Reasons why={s.why} />
                <FinishBy topic={topicOf(s.itemId)} finish={finish} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
