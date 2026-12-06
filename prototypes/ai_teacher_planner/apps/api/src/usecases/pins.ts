import {
  type Conflict,
  type FlexEdit,
  freshOnHead,
  type GroupId,
  type IsoDate,
  type LessonId,
  type Pin,
  type SlotKey,
  unreservedEdits,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";
import { headsToPlan, lessonTitle } from "./preview-change.ts";

/** One of her pins as the pins panel lists it. */
export interface PinRow {
  id: string;
  kind: Pin["kind"];
  groupId: GroupId;
  lessonId: LessonId;
  /** "Prices 1 of 2". */
  title: string;
  /** The slot a slot pin holds the lesson to; null for a not-after pin. */
  slotKey: SlotKey | null;
  /** The slot's date, or the not-after pin's "finish by" date. */
  date: IsoDate;
  period: number | null;
  /** Made by the HL helper's "Teach instead" (`hl-slot:…`): the panel labels it. */
  fromHelper: boolean;
  /** Why the plan cannot honour it now (a pin conflict or `not-after-missed`); null when it does. */
  conflict: Conflict | null;
}

/** Her edit of a spare lesson that reserves nothing: "Not in the plan any more". */
export interface EditRow extends FlexEdit {
  groupId: GroupId;
  date: IsoDate;
  period: number;
}

export interface PinsView {
  /** Pins the plan cannot honour, each with "Remove this pin": pin conflicts first, then `not-after-missed`. */
  problems: PinRow[];
  /** Her edits of spare lessons that reserve nothing, after the problems, each with Remove. */
  edits: EditRow[];
  /** The pins the plan honours, by date, each with "Unpin". */
  pins: PinRow[];
  /** The lessons she set as homework, each with "Teach it in class". */
  homework: { groupId: GroupId; lessonId: LessonId; title: string }[];
}

/** A pin conflict first (the engine could not use the pin), then a missed "finish by". */
const PROBLEM_ORDER: Partial<Record<Conflict["kind"], number>> = {
  "pin-slot-unavailable": 0,
  "pin-frozen": 0,
  "pin-lesson-unknown": 0,
  "not-after-missed": 1,
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const parts = (slotKey: SlotKey) => {
  const [groupId = "", date = "", period = "0"] = slotKey.split("|");
  return { groupId, date, period: Number(period) };
};

/**
 * The pins panel (pre-flight finding 22): every slot and not-after pin of the
 * course with its lesson and slot, the HL helper's labelled; first, those the
 * plan cannot honour, read on `freshOnHead` as parity reads it (a pin
 * conflict, then a missed "finish by"), then her spare-lesson edits that
 * reserve nothing; and the lessons she set as homework. Reads only. 404 when
 * the course has no plan.
 */
export function pinsFor(
  repos: Repos,
  packs: PackStore,
  courseId: string,
  today: IsoDate,
): PinsView {
  courseOrThrow(repos, courseId);
  const head = headsToPlan(repos, packs).find((h) => h.planId === courseId);
  if (!head)
    throw new ApiError(404, "not-found", "This course has no accepted plan.");
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const fresh = freshOnHead(inputs, head.snapshot);
  const conflictOf = new Map<string, Conflict>();
  for (const c of fresh.conflicts)
    if (
      PROBLEM_ORDER[c.kind] !== undefined &&
      "pinId" in c &&
      !conflictOf.has(c.pinId)
    )
      conflictOf.set(c.pinId, c);
  const rows: PinRow[] = inputs.pins.map((p) => {
    const at = p.kind === "slot" ? parts(p.slotKey) : null;
    return {
      id: p.id,
      kind: p.kind,
      groupId: p.groupId,
      lessonId: p.lessonId,
      title: lessonTitle(inputs, p.groupId)(p.lessonId),
      slotKey: p.kind === "slot" ? p.slotKey : null,
      date: at ? at.date : p.kind === "not-after" ? p.date : "",
      period: at ? at.period : null,
      fromHelper: p.id.startsWith("hl-slot:"),
      conflict: conflictOf.get(p.id) ?? null,
    };
  });
  const byWhen = (a: PinRow, b: PinRow) =>
    cmp(a.date, b.date) ||
    (a.period ?? 0) - (b.period ?? 0) ||
    cmp(a.groupId, b.groupId) ||
    cmp(a.id, b.id);
  const rank = (r: PinRow) =>
    r.conflict ? (PROBLEM_ORDER[r.conflict.kind] ?? 0) : 0;
  return {
    problems: rows
      .filter((r) => r.conflict !== null)
      .sort((a, b) => rank(a) - rank(b) || byWhen(a, b)),
    edits: unreservedEdits(inputs.flexEdits, fresh)
      .map((e) => {
        const at = parts(e.slotKey);
        return { ...e, groupId: at.groupId, date: at.date, period: at.period };
      })
      .sort(
        (a, b) =>
          cmp(a.date, b.date) ||
          a.period - b.period ||
          cmp(a.groupId, b.groupId),
      ),
    pins: rows.filter((r) => r.conflict === null).sort(byWhen),
    homework: inputs.homework
      .map((h) => ({
        groupId: h.groupId,
        lessonId: h.lessonId,
        title: lessonTitle(inputs, h.groupId)(h.lessonId),
      }))
      .sort((a, b) => cmp(a.groupId, b.groupId) || cmp(a.title, b.title)),
  };
}
