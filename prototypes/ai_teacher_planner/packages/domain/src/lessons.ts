import {
  type GroupOverride,
  type ItemKind,
  lessonsFor,
  type SowItem,
} from "./scheme.ts";
import type { GroupId } from "./timetable.ts";

export type LessonId = string;

export interface Lesson {
  id: LessonId;
  itemId: string;
  /** From 1. Extra lessons carry on after the item's own lessons. */
  index: number;
  /** How many lessons the item has for this group, its extra lessons included. */
  of: number;
  kind: Exclude<ItemKind, "assessment"> | "flex";
  /** Set on an extra lesson only (M2c): its number among the item's extras, from 1. */
  extra?: { n: number; of: number };
}

/** An extra lesson of an item (M2c): `x:${itemId}#${n}`, n from 1 within the item. */
export function extraLessonId(itemId: string, n: number): LessonId {
  return `x:${itemId}#${n}`;
}

export type ParsedLessonId =
  | { kind: "spare" }
  | { kind: "lesson" | "extra"; itemId: string; n: number }
  | { kind: "other" };

/** `item#n` with n a whole number from 1; null for anything else. */
function itemAndNumber(id: string): { itemId: string; n: number } | null {
  const at = id.lastIndexOf("#");
  if (at <= 0) return null;
  const digits = id.slice(at + 1);
  if (!/^[1-9][0-9]*$/.test(digits)) return null;
  return { itemId: id.slice(0, at), n: Number(digits) };
}

/**
 * What a lesson id is: a spare lesson (`flex:…`, numbered by window or keyed
 * by her edited slot), an extra lesson (`x:${itemId}#${n}`), one of the item's
 * own lessons (`${itemId}#${n}`), or something else (a draft, an exam code).
 */
export function parseLessonId(id: LessonId): ParsedLessonId {
  if (id.startsWith("flex:")) return { kind: "spare" };
  if (id.startsWith("draft:")) return { kind: "other" };
  if (id.startsWith("x:")) {
    const parts = itemAndNumber(id.slice(2));
    return parts ? { kind: "extra", ...parts } : { kind: "other" };
  }
  const parts = itemAndNumber(id);
  return parts ? { kind: "lesson", ...parts } : { kind: "other" };
}

/**
 * The checkpoint of one of the group's window spares, `flex:${groupId}:${checkpointId}#${n}`
 * (n a whole number from 1). Null for anything else, a spare she edited included:
 * that one is `flex:${slotKey}`, and a slot key starts `${groupId}|`, never `${groupId}:`.
 */
export function windowSpareCheckpoint(
  id: LessonId,
  groupId: GroupId,
): string | null {
  const prefix = `flex:${groupId}:`;
  if (!id.startsWith(prefix)) return null;
  const parts = itemAndNumber(id.slice(prefix.length));
  return parts ? parts.itemId : null;
}

/**
 * The lessons a group teaches, in scheme order: each item of the group's track
 * becomes `${itemId}#1` to `#n`. Assessments are not lessons. A group's override
 * replaces the count, and 0 removes the item for that group. An item's extra
 * lessons (`extras`, M2c) follow its own lessons and count in its total; a group
 * whose count for the item is 0 has none. With no `extras`, nothing changes.
 */
export function expandLessons(
  items: readonly SowItem[],
  overrides: readonly GroupOverride[],
  groupId: GroupId,
  track: "core" | "hl",
  extras?: ReadonlyMap<string, number>,
): Lesson[] {
  const ordered = items
    .filter((i) => i.kind !== "assessment" && i.track === track)
    .sort(
      (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const lessons: Lesson[] = [];
  for (const item of ordered) {
    if (item.kind === "assessment") continue;
    const own = lessonsFor(item, overrides, groupId);
    const wanted = extras?.get(item.id) ?? 0;
    const more = own > 0 && Number.isInteger(wanted) && wanted > 0 ? wanted : 0;
    const of = own + more;
    for (let index = 1; index <= own; index++)
      lessons.push({
        id: `${item.id}#${index}`,
        itemId: item.id,
        index,
        of,
        kind: item.kind,
      });
    for (let n = 1; n <= more; n++)
      lessons.push({
        id: extraLessonId(item.id, n),
        itemId: item.id,
        index: own + n,
        of,
        kind: item.kind,
        extra: { n, of: more },
      });
  }
  return lessons;
}
