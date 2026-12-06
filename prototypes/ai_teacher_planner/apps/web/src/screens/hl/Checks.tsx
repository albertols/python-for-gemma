import type { HlStatus } from "@planner/domain";
import type { HlHelperData } from "../../api/queries.ts";
import { FinishBy, type FinishByProps } from "./FinishBy.tsx";
import {
  checksQuiet,
  flagSentence,
  insteadSentence,
  NOTHING_TO_CHECK,
  paper3Sentence,
} from "./hl-helper-model.ts";
import { WarnIcon } from "./icons.tsx";

const blockedOf = (data: HlHelperData): HlStatus[] =>
  data.statuses.filter((s: HlStatus) => s.status === "blocked");

/** True when blocked topics, the Paper 3 mock and the flags are all empty. */
export const isQuiet = (data: HlHelperData) =>
  checksQuiet({
    blocked: blockedOf(data).length,
    paper3: data.paper3,
    flags: data.conflicts.length,
  });

/** The one quiet line for when nothing needs her attention. */
export function QuietChecks() {
  return <p className="text-muted-foreground">{NOTHING_TO_CHECK}</p>;
}

/**
 * Blocked topics, the Paper 3 mock and the flags: each one only when it has
 * something to say, under one heading, above the fortnight.
 */
export function Checks({
  data,
  finish,
}: {
  data: HlHelperData;
  finish: FinishByProps;
}) {
  const blocked = blockedOf(data);
  if (isQuiet(data)) return null;
  const title = (id: string) => data.titles[id] ?? id;
  return (
    <section aria-label="Needs your attention" className="space-y-4">
      <h2 className="text-xl font-semibold">Needs your attention</h2>
      {data.conflicts.length > 0 ? (
        <section aria-label="Flags" className="space-y-2">
          <h3 className="text-lg font-semibold">Flags</h3>
          <ul className="space-y-2">
            {data.conflicts.map((f) => (
              <li
                key={`${f.lessonId}|${f.prerequisiteItemId}`}
                className="rounded-md border-l-4 border-danger bg-muted p-3"
              >
                <p className="flex items-start gap-2 font-medium">
                  <WarnIcon />
                  <span>
                    {flagSentence(
                      f,
                      data.topics,
                      data.titles,
                      data.coreGroupId,
                    )}
                  </span>
                </p>
                <p className="mt-1">{insteadSentence(f.instead)}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {blocked.length > 0 ? (
        <section aria-label="Blocked" className="space-y-2">
          <h3 className="text-lg font-semibold">Blocked</h3>
          <ul className="space-y-2">
            {blocked.map((s) => (
              <li
                key={s.itemId}
                className="rounded-md border border-border p-3"
              >
                <p className="font-semibold">{title(s.itemId)}</p>
                {s.why.length > 0 ? (
                  <ul className="mt-1 list-disc pl-5 text-sm">
                    {s.why.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                ) : null}
                <FinishBy
                  topic={data.topics.find((t) => t.itemId === s.itemId)}
                  finish={finish}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data.paper3 !== null ? (
        <section aria-label="Paper 3 mock" className="space-y-1">
          <h3 className="text-lg font-semibold">Paper 3 mock</h3>
          <p>{paper3Sentence(data.paper3, data.hlGroupId)}</p>
        </section>
      ) : null}
    </section>
  );
}
