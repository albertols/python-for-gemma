import type { CalendarRow } from "./calendar.ts";
import type { IsoDate } from "./dates.ts";
import type { EventCandidate } from "./events.ts";

/**
 * One day the new import reads differently from the last (spec 10.13). A
 * day only in the new rows is `added`, only in the last is `removed`. A day in
 * both whose hash differs is `label-changed` when its week label differs (a
 * closure, a relabelled day), else `text-changed` (its notes or event cells).
 */
export interface CalendarChange {
  date: IsoDate;
  kind: "added" | "removed" | "label-changed" | "text-changed";
  before: CalendarRow | null;
  after: CalendarRow | null;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The days the new rows change, by date. Rows are compared by their hash,
 * the importer's fingerprint of what the sheet says that day, so importing the
 * same file twice gives nothing. Row order does not matter.
 */
export function diffCalendar(
  last: readonly CalendarRow[],
  next: readonly CalendarRow[],
): CalendarChange[] {
  const before = new Map(last.map((r) => [r.date, r]));
  const after = new Map(next.map((r) => [r.date, r]));
  const dates = [...new Set([...before.keys(), ...after.keys()])].sort(cmp);
  const out: CalendarChange[] = [];
  for (const date of dates) {
    const b = before.get(date) ?? null;
    const a = after.get(date) ?? null;
    if (b === null && a !== null)
      out.push({ date, kind: "added", before: null, after: a });
    else if (a === null && b !== null)
      out.push({ date, kind: "removed", before: b, after: null });
    else if (a !== null && b !== null && a.hash !== b.hash)
      out.push({
        date,
        kind:
          a.rawLabel !== b.rawLabel || a.weekLabel !== b.weekLabel
            ? "label-changed"
            : "text-changed",
        before: b,
        after: a,
      });
  }
  return out;
}

const identity = (c: EventCandidate) =>
  `${c.yearGroup ?? "school"}|${c.wordingKey}`;

/**
 * The wordings of the new import that the last did not have, for the same
 * year (or the whole school), in the order `after` gives them. A wording the
 * school changed, even slightly, is new: her confirmations match by wording,
 * so it is asked again and is only a possible disruption until she confirms it.
 */
export function newCandidates(
  before: readonly EventCandidate[],
  after: readonly EventCandidate[],
): EventCandidate[] {
  const known = new Set(before.map(identity));
  return after.filter((c) => !known.has(identity(c)));
}
