import type { HomeworkData } from "../api/queries.ts";
import { fullDay } from "../lib/dates.ts";

/** The lesson's menu and drawer: homework to check after this lesson (B.4), not a plan change. */
export const ADD_HOMEWORK_LABEL = "Add homework for after this lesson";
export const CHECKED_LABEL = "Checked";
export const NOT_CHECKED_LABEL = "Not checked yet";

/** "Check homework: 13 1, Read pages 40 to 42": the same words on Today and on the lesson's card. */
export const checkWords = (h: Pick<HomeworkData, "groupId" | "text">) =>
  `Check homework: ${h.groupId}, ${h.text}`;

/** When she checks it, in words. */
export function dueWords(h: HomeworkData): string {
  switch (h.status) {
    case "checked":
      return "Checked";
    case "due":
      return "Due today";
    case "no-lesson":
      return `No lesson with ${h.groupId} to check it in`;
    case "overdue":
      return `Was due ${fullDay(h.checkIn?.date ?? "")}`;
    default:
      return `Check it on ${fullDay(h.checkIn?.date ?? "")}`;
  }
}

/** The board: homework not yet checked, at the one lesson she checks it in (so it is never shown twice). */
export function homeworkByCheckSlot(
  items: readonly HomeworkData[],
): Map<string, HomeworkData[]> {
  const map = new Map<string, HomeworkData[]>();
  for (const h of items) {
    if (h.status === "checked" || !h.checkIn) continue;
    const list = map.get(h.checkIn.slotKey) ?? [];
    list.push(h);
    map.set(h.checkIn.slotKey, list);
  }
  return map;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Today's "Check homework": due, overdue and with no lesson to check it in; oldest due day first, no lesson last. */
export function toCheckToday(items: readonly HomeworkData[]): HomeworkData[] {
  return items
    .filter(
      (h) =>
        h.status === "due" ||
        h.status === "overdue" ||
        h.status === "no-lesson",
    )
    .sort(
      (a, b) =>
        cmp(a.checkIn?.date ?? "9999", b.checkIn?.date ?? "9999") ||
        cmp(a.createdAt, b.createdAt) ||
        cmp(a.id, b.id),
    );
}

/**
 * A card's homework, for the lesson drawer: what was set on it (the lesson's
 * placement the planner resolved it to, so a lesson placed twice lists it on
 * one card only, and a spare lesson's by its slot), and what she checks in it
 * (checked ones too, so "Not checked yet" is there).
 */
export function homeworkOfCard(
  items: readonly HomeworkData[],
  card: { groupId: string; lessonIds: readonly string[]; slotKey: string },
): { setHere: HomeworkData[]; checkHere: HomeworkData[] } {
  const setHere = items.filter(
    (h) => h.groupId === card.groupId && h.setIn?.slotKey === card.slotKey,
  );
  const checkHere = items.filter(
    (h) => h.checkIn?.slotKey === card.slotKey && !setHere.includes(h),
  );
  return { setHere, checkHere };
}
