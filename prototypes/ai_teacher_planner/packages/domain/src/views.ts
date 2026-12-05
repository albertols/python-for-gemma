// What the board's month and unit views show (M5, Task 5.5). Both read what
// is already planned: neither plans anything.
import type { CalendarDay, DayKind, WeekLabel } from "./calendar.ts";
import { addDays, type IsoDate } from "./dates.ts";
import { isDelivered, slotDate } from "./history.ts";
import { parseLessonId } from "./lessons.ts";
import type { PlanSnapshot } from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import type { Slot } from "./slots.ts";
import type { Group, GroupId } from "./timetable.ts";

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
}

/**
 * One span for each group of the item's track, and for any other group the
 * plan teaches the item to, for every item that is not an assessment and that
 * some group has lessons of. Items in scheme order, groups in the order given.
 * An item split across a break is still one span. Spare lessons belong to no item.
 */
export function itemSpans(
  snapshot: PlanSnapshot,
  items: readonly SowItem[],
  groups: readonly Group[],
): ItemSpan[] {
  const byItem = new Map<string, Map<GroupId, ItemSpan>>();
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
    };
    groupsOf.set(p.groupId, span);
    span.lessons += 1;
    if (isDelivered(p)) span.delivered += 1;
    if (p.state === "declared") span.declared = true;
    if (p.slotKey !== null) {
      const date = slotDate(p.slotKey);
      if (span.from === null || date < span.from) span.from = date;
      if (span.to === null || date > span.to) span.to = date;
    }
  }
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
