// What the board's month and unit views show (M5, Task 5.5). Both read what
// is already planned: neither plans anything.
import type { CalendarDay, DayKind, WeekLabel } from "./calendar.ts";
import { addDays, type IsoDate } from "./dates.ts";
import { DELIVERED, slotDate } from "./history.ts";
import { parseLessonId } from "./lessons.ts";
import type {
  LessonLogEntry,
  Placement,
  PlacementState,
  PlanSnapshot,
} from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import type { Slot } from "./slots.ts";
import type { Group, GroupId } from "./timetable.ts";

/**
 * The latest log entry that points at each past placement, keyed by group,
 * lesson and slot. An entry with a slot points at that slot; one without points
 * at the lesson's latest placement dated on or before the day she recorded it.
 */
export function loggedOutcomes(
  log: readonly LessonLogEntry[],
  placements: readonly Placement[],
): Map<string, LessonLogEntry["outcome"]> {
  const key = (groupId: string, lessonId: string, slotKey: string) =>
    `${groupId}\u0000${lessonId}\u0000${slotKey}`;
  const out = new Map<string, LessonLogEntry["outcome"]>();
  // in the order written, whatever order `log` arrives in: for one placement
  // the highest `seq` wins, whatever day it says it was recorded on
  for (const e of [...log].sort((a, b) => a.seq - b.seq)) {
    let slotKey = e.slotKey;
    if (slotKey === null)
      slotKey =
        placements
          .filter(
            (p) =>
              p.groupId === e.groupId &&
              p.lessonId === e.lessonId &&
              p.slotKey !== null &&
              slotDate(p.slotKey) <= e.recordedOn,
          )
          .map((p) => p.slotKey as string)
          .sort((a, b) =>
            slotDate(a) < slotDate(b) ? -1 : slotDate(a) > slotDate(b) ? 1 : 0,
          )
          .at(-1) ?? null;
    if (slotKey !== null)
      out.set(key(e.groupId, e.lessonId, slotKey), e.outcome);
  }
  return out;
}

/** What the board shows for a placement: her logged outcome, else the stored state, else `assumed` for a lesson still planned on a day before today. */
export function shownState(
  p: Placement,
  date: IsoDate,
  logged: ReadonlyMap<string, LessonLogEntry["outcome"]>,
  today: IsoDate,
): PlacementState {
  const outcome = logged.get(
    `${p.groupId}\u0000${p.lessonId}\u0000${p.slotKey}`,
  );
  if (outcome) return outcome;
  if (p.state === "planned" && date < today) return "assumed";
  return p.state;
}

/** How a delivered lesson was delivered, as coverage shows it (M6). */
export type TaughtBasis =
  | "declared"
  | "assumed"
  | "logged"
  | "cover"
  | "homework";

/**
 * The basis of a lesson delivered in `state` (as `shownState` gives it):
 * logged when her log says taught, cover when it was taught as cover work
 * (logged as cover, or on a slot the plan kept or swapped under cover).
 */
function basisOf(p: Placement, state: PlacementState): TaughtBasis {
  if (state === "homework") return "homework";
  if (state === "cover" || p.viaCover) return "cover";
  if (state === "taught") return "logged";
  return state === "declared" ? "declared" : "assumed";
}

/** When one group covers one item of the scheme. */
export interface ItemSpan {
  itemId: string;
  groupId: GroupId;
  /** The date of the item's first and last lesson for the group; null when none has a date (declared before she started). */
  from: IsoDate | null;
  to: IsoDate | null;
  /** The item's lessons in the plan for the group: its own and its extras, merged ones included. */
  lessons: number;
  /** How many of them are done: declared, assumed, taught, cover or homework. */
  delivered: number;
  /** Some lesson of the item was declared as taught before she began. */
  declared: boolean;
  /** How its delivered lessons were delivered, sorted, each once; empty when none is (M6). */
  basis: TaughtBasis[];
}

/**
 * One span for each group of the item's track, and for any other group the
 * plan teaches the item to, for every item that is not an assessment and that
 * some group has lessons of. Items in scheme order, groups in the order given.
 * An item split across a break is still one span. Spare lessons belong to no item.
 * A lesson counts as delivered as the board shows it (`shownState`): her log
 * first, so a lesson she logged as skipped is not taught, and a lesson still
 * planned before `today` counts as assumed.
 */
export function itemSpans(
  snapshot: PlanSnapshot,
  items: readonly SowItem[],
  groups: readonly Group[],
  today: IsoDate,
  log: readonly LessonLogEntry[] = [],
): ItemSpan[] {
  const logged = loggedOutcomes(log, snapshot.placements);
  const byItem = new Map<string, Map<GroupId, ItemSpan>>();
  // a lesson she logged as skipped or half done has a second placement where it
  // is taught again: it is one lesson, and done when any of its placements is
  const counted = new Set<string>();
  const countedDone = new Set<string>();
  for (const p of snapshot.placements) {
    const id = parseLessonId(p.lessonId);
    if (id.kind !== "lesson" && id.kind !== "extra") continue;
    const groupsOf = byItem.get(id.itemId) ?? new Map<GroupId, ItemSpan>();
    byItem.set(id.itemId, groupsOf);
    const span = groupsOf.get(p.groupId) ?? {
      itemId: id.itemId,
      groupId: p.groupId,
      from: null,
      to: null,
      lessons: 0,
      delivered: 0,
      declared: false,
      basis: [],
    };
    groupsOf.set(p.groupId, span);
    const once = `${p.groupId}\u0000${p.lessonId}`;
    if (!counted.has(once)) {
      counted.add(once);
      span.lessons += 1;
    }
    if (p.state === "declared") span.declared = true;
    const date = p.slotKey === null ? null : slotDate(p.slotKey);
    const state = date === null ? p.state : shownState(p, date, logged, today);
    if (DELIVERED.has(state)) {
      if (!countedDone.has(once)) {
        countedDone.add(once);
        span.delivered += 1;
      }
      const basis = basisOf(p, state);
      if (!span.basis.includes(basis)) span.basis.push(basis);
    }
    if (date !== null) {
      if (span.from === null || date < span.from) span.from = date;
      if (span.to === null || date > span.to) span.to = date;
    }
  }
  for (const groupsOf of byItem.values())
    for (const span of groupsOf.values()) span.basis.sort();
  const rows: ItemSpan[] = [];
  for (const item of [...items].sort((a, b) => a.order - b.order)) {
    if (item.kind === "assessment") continue;
    const here = byItem.get(item.id);
    if (!here) continue;
    for (const g of groups)
      if (here.has(g.id) || g.track === item.track)
        rows.push(
          here.get(g.id) ?? {
            itemId: item.id,
            groupId: g.id,
            from: null,
            to: null,
            lessons: 0,
            delivered: 0,
            declared: false,
            basis: [],
          },
        );
  }
  return rows;
}

/** One day of a calendar month. */
export interface MonthCell {
  date: IsoDate;
  dayKind: DayKind;
  /** The calendar's label of a pupil day; null for any other day. */
  weekLabel: WeekLabel | null;
  /** What the calendar says about a day that is not a pupil day; null for a pupil day or a day with no text. */
  reason: string | null;
  /** The group's open and cover slots that day, by group id. Cancelled slots are not counted. */
  lessons: { groupId: GroupId; count: number }[];
}

/** Every day of the month "YYYY-MM", in date order, with its label, its lesson counts and why it is off. */
export function monthCells(
  month: string,
  days: readonly CalendarDay[],
  slots: readonly Slot[],
): MonthCell[] {
  const first: IsoDate = `${month}-01`;
  const cells: MonthCell[] = [];
  for (let date = first; date.startsWith(month); date = addDays(date, 1)) {
    const day = days.find((d) => d.date === date);
    const pupil = day?.pupilDay === true;
    const counts = new Map<GroupId, number>();
    for (const s of slots)
      if (s.date === date && (s.status === "open" || s.status === "cover"))
        counts.set(s.groupId, (counts.get(s.groupId) ?? 0) + 1);
    cells.push({
      date,
      dayKind: day?.kind ?? "outside-term",
      weekLabel: pupil ? (day?.weekLabel ?? null) : null,
      reason: pupil ? null : (day?.text ?? null),
      lessons: [...counts]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([groupId, count]) => ({ groupId, count })),
    });
  }
  return cells;
}
