import type { HlHelperData } from "../../api/queries.ts";
import { FinishBy, type FinishByProps } from "./FinishBy.tsx";
import { comingUp } from "./hl-helper-model.ts";

/**
 * What unlocks later, as a vertical timeline by month: a date pill, then each
 * topic that unlocks that day and what it waits for. "Set a finish date" sits
 * on each row.
 */
export function ComingUp({
  data,
  finish,
}: {
  data: HlHelperData;
  finish: FinishByProps;
}) {
  const months = comingUp(data.statuses, data.titles, data.coreGroupId);
  const topicOf = (id: string) => data.topics.find((t) => t.itemId === id);
  return (
    <section aria-label="Coming up" className="space-y-3">
      <h2 className="text-xl font-semibold">Coming up</h2>
      {months.length === 0 ? (
        <p>Nothing is waiting to unlock.</p>
      ) : (
        <div className="space-y-4">
          {months.map((m) => (
            <div key={m.month}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {m.month}
              </h3>
              <ul className="mt-2 space-y-3 border-l-2 border-border pl-4">
                {m.dates.map((d) => (
                  <li key={d.pill} className="flex flex-wrap gap-x-3 gap-y-1">
                    <span className="h-fit shrink-0 rounded-full border border-border bg-muted px-3 py-1 text-sm font-semibold">
                      {d.pill}
                    </span>
                    <ul className="min-w-0 flex-1 space-y-2">
                      {d.rows.map((r) => (
                        <li key={r.itemId}>
                          <p>
                            <span className="font-semibold">{r.title}</span>
                            {r.after ? (
                              <span className="text-muted-foreground">{` — ${r.after}`}</span>
                            ) : null}
                          </p>
                          <FinishBy topic={topicOf(r.itemId)} finish={finish} />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
