import { belowBufferSentence, heldBackSentence } from "@planner/domain";
import {
  EXTRA_NOT_IN_TOTALS,
  type ExtraTimeView,
  spreadLine,
} from "./extra-time-model.ts";

/**
 * Under the totals: where the spare lessons went, what was held back and why, and which
 * groups are below her buffer. It says nothing for a course with no locked list, and
 * "switched off" when she has switched the spread off.
 */
export function SpreadLines({
  view,
  labels,
  titles,
}: {
  view: ExtraTimeView;
  labels: ReadonlyMap<string, string>;
  titles: Readonly<Record<string, string>>;
}) {
  const on = view.settings.enabled;
  if (!view.switchable || (on && view.locked === null)) return null;
  const spread = view.spread;
  return (
    <div className="mt-3 space-y-1">
      <p>{spreadLine(spread, labels, on)}</p>
      {on && spread
        ? spread.heldBack.map((h) => (
            <p key={`${h.itemId}-${h.guard.label}`}>
              {heldBackSentence(h, titles[h.itemId] ?? h.itemId)}
            </p>
          ))
        : null}
      {on && spread
        ? spread.belowBuffer.map((b) => (
            <p key={b.groupId}>{belowBufferSentence(b, spread.buffer)}</p>
          ))
        : null}
      {on && spread && spread.given.length > 0 ? (
        <p className="text-muted-foreground">{EXTRA_NOT_IN_TOTALS}</p>
      ) : null}
    </div>
  );
}
