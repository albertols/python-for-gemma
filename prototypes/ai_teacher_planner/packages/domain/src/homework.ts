import type { IsoDate } from "./dates.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import type { Placement } from "./plan.ts";
import type { Slot, SlotKey } from "./slots.ts";
import type { CourseId, GroupId } from "./timetable.ts";

/**
 * Homework reminders (M5b, Task B.4). Homework she sets after a lesson, to
 * check at the start of a later one. It is a note she saves, not a plan
 * change: it never moves a lesson, and it is separate from "Replace this
 * lesson with homework" (`HomeworkMode`), which takes a lesson out of class.
 */

/** Her homework text: at most this many characters. */
export const HOMEWORK_TEXT_LIMIT = 200;

/** When it is due: the group's next lesson after the one it was set in (the default), or a date. */
export type HomeworkDue =
  | { kind: "next-lesson" }
  | { kind: "date"; date: IsoDate };

/**
 * One homework she set. It belongs to the lesson (group + lesson id), so it
 * follows the lesson when the plan moves it; `setInSlotKey` says which of the
 * lesson's placements she set it on (a lesson half done, or not finished and
 * taught again, has two). A spare lesson's id changes when the plan is made
 * again, so homework on a spare lesson is kept by that slot alone.
 */
export interface Homework {
  id: string;
  courseId: CourseId;
  groupId: GroupId;
  /** The lesson's id when she set it; for a spare lesson, only a note of it. */
  lessonId: LessonId;
  /** The slot of the card she set it on. */
  setInSlotKey: SlotKey;
  text: string;
  due: HomeworkDue;
  /** When she marked it "Checked" (the API's clock, ISO); null until then. */
  checkedAt: string | null;
  /** When the API stored it. */
  createdAt: string;
}

/** Why this text cannot be homework; null when it can. */
export function homeworkTextIssue(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return "Write what the homework is.";
  if ([...trimmed].length > HOMEWORK_TEXT_LIMIT)
    return `Homework can be at most ${HOMEWORK_TEXT_LIMIT} characters.`;
  return null;
}

/** A placement of the head plan as the due day reads it, with the state the board shows (her logged outcome first). */
export type HomeworkPlacement = Pick<
  Placement,
  "groupId" | "lessonId" | "slotKey" | "state" | "viaCover"
>;
export type HomeworkSlot = Pick<
  Slot,
  "key" | "groupId" | "date" | "period" | "status"
>;

/**
 * - `upcoming`: the day to check it has not come.
 * - `due`: today is the day.
 * - `overdue`: the day has passed and she has not checked it.
 * - `no-lesson`: no lesson to check it in (the lesson it was set in is off the plan, or the group has no lesson after it).
 * - `checked`: she checked it.
 */
export type HomeworkStatus =
  | "upcoming"
  | "due"
  | "overdue"
  | "no-lesson"
  | "checked";

export interface HomeworkReminder {
  homework: Homework;
  /**
   * The lesson it was set in: the lesson's placement on `setInSlotKey`, else
   * (the lesson moved) its last placement; for a spare lesson, its slot. Null
   * when the plan does not place the lesson.
   */
  setIn: { slotKey: SlotKey; date: IsoDate } | null;
  /** The one lesson she checks it in. Null when there is none. */
  checkIn: { slotKey: SlotKey; date: IsoDate } | null;
  status: HomeworkStatus;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const dateOf = (key: SlotKey) => key.split("|")[1] ?? "";
const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);
const bySlotKey = (a: SlotKey, b: SlotKey) =>
  cmp(dateOf(a), dateOf(b)) || periodOf(a) - periodOf(b);

/**
 * Resolves each homework to the lesson she checks it in, from the head plan's
 * placements and the slots.
 *
 * - Due "next lesson": the group's first lesson she teaches on a later day
 *   than the lesson it was set in. A second lesson the same day (the other
 *   half of a double) is not the next lesson.
 * - Due on a date: the group's first lesson she teaches on that day, else on
 *   the next day she teaches them; never on the day it was set in or before
 *   (a date that early means the next lesson).
 * - A lesson she teaches is an open slot of the group with no lesson taught
 *   under cover on it: a cancelled slot, a cover slot, a lesson she chose or
 *   logged as taught under cover, and a holiday (no slot) are skipped.
 * - It follows the lesson it was set in: the lesson's placement on the slot
 *   she set it on (a lesson placed twice, half done or taught again, is set
 *   in the card she chose); when that slot no longer holds the lesson (she
 *   moved it), its last placement, so the next lesson moves with it. Homework
 *   on a spare lesson stays with its slot.
 *
 * Exactly one reminder per homework, in the order given; it names one lesson
 * or none (never two), so it is never shown twice.
 */
export function resolveHomework(input: {
  homework: readonly Homework[];
  placements: readonly HomeworkPlacement[];
  slots: readonly HomeworkSlot[];
  today: IsoDate;
}): HomeworkReminder[] {
  const { today } = input;
  const covered = new Set(
    input.placements
      .filter((p) => p.slotKey !== null && (p.viaCover || p.state === "cover"))
      .map((p) => p.slotKey),
  );
  const teaching = new Map<string, HomeworkSlot[]>();
  for (const s of input.slots) {
    if (s.status !== "open" || covered.has(s.key)) continue;
    const list = teaching.get(s.groupId) ?? [];
    list.push(s);
    teaching.set(s.groupId, list);
  }
  for (const list of teaching.values())
    list.sort((a, b) => cmp(a.date, b.date) || a.period - b.period);
  // each lesson's slots on the head, in slot order
  const placedAt = new Map<string, SlotKey[]>();
  for (const p of input.placements) {
    if (p.slotKey === null) continue;
    const key = `${p.groupId}\u0000${p.lessonId}`;
    const list = placedAt.get(key) ?? [];
    list.push(p.slotKey);
    placedAt.set(key, list);
  }
  for (const list of placedAt.values()) list.sort(bySlotKey);
  const setInOf = (hw: Homework): SlotKey | undefined => {
    if (parseLessonId(hw.lessonId).kind === "spare") return hw.setInSlotKey;
    const at = placedAt.get(`${hw.groupId}\u0000${hw.lessonId}`) ?? [];
    return at.includes(hw.setInSlotKey) ? hw.setInSlotKey : at.at(-1);
  };
  return input.homework.map((hw) => {
    const at = setInOf(hw);
    const setIn = at ? { slotKey: at, date: dateOf(at) } : null;
    const lessons = teaching.get(hw.groupId) ?? [];
    // never in the lesson it was set in, nor on that day: a date on or before it means the next lesson
    const after = (s: HomeworkSlot) => setIn === null || s.date > setIn.date;
    const due = hw.due;
    const found =
      due.kind === "date"
        ? lessons.find((s) => s.date >= due.date && after(s))
        : setIn
          ? lessons.find(after)
          : undefined;
    const checkIn = found ? { slotKey: found.key, date: found.date } : null;
    const status: HomeworkStatus =
      hw.checkedAt !== null
        ? "checked"
        : checkIn === null
          ? "no-lesson"
          : checkIn.date > today
            ? "upcoming"
            : checkIn.date === today
              ? "due"
              : "overdue";
    return { homework: hw, setIn, checkIn, status };
  });
}

/**
 * What Today lists under "Check homework": what is due today, what is overdue
 * and what has no lesson to check it in, each once. Oldest due day first
 * (no lesson last), then oldest set first.
 */
export function homeworkToCheck(
  reminders: readonly HomeworkReminder[],
): HomeworkReminder[] {
  return reminders
    .filter(
      (r) =>
        r.status === "due" ||
        r.status === "overdue" ||
        r.status === "no-lesson",
    )
    .sort(
      (a, b) =>
        cmp(a.checkIn?.date ?? "9999", b.checkIn?.date ?? "9999") ||
        cmp(a.homework.createdAt, b.homework.createdAt) ||
        cmp(a.homework.id, b.homework.id),
    );
}
