import type { YearGroup } from "./calendar.ts";
import type { IsoDate } from "./dates.ts";
import { slotDate } from "./history.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import type { Placement, PlanSnapshot } from "./plan.ts";
import {
  bySlotOrder,
  type Disruption,
  type DisruptionScope,
  disruptionHitsSlot,
  type Slot,
  type SlotKey,
} from "./slots.ts";
import type { Group, GroupId, Period } from "./timetable.ts";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);
/** Slot order read from the key: date, then period, then group. */
const byKey = (a: SlotKey, b: SlotKey) =>
  cmp(slotDate(a), slotDate(b)) ||
  periodOf(a) - periodOf(b) ||
  cmp(a.split("|")[0] ?? "", b.split("|")[0] ?? "");
const isSpare = (lessonId: LessonId) =>
  parseLessonId(lessonId).kind === "spare";

/**
 * The head's lessons that need a decision (M3): planned, dated today or later,
 * not a spare lesson, and whose slot is gone from `slots`, cancelled, or a
 * cover slot the lesson is not yet placed on with cover (`viaCover` false).
 * Derived, never stored: a plan made from today's inputs and accepted leaves
 * none. History is never stranded. In slot order.
 */
export function strandedPlacements(
  head: PlanSnapshot,
  slots: readonly Slot[],
  today: IsoDate,
): Placement[] {
  const slotOf = new Map(slots.map((s) => [s.key, s]));
  return head.placements
    .filter((p): p is Placement & { slotKey: SlotKey } => {
      if (p.state !== "planned" || p.slotKey === null) return false;
      if (slotDate(p.slotKey) < today || isSpare(p.lessonId)) return false;
      const slot = slotOf.get(p.slotKey);
      return (
        slot === undefined ||
        slot.status === "cancelled" ||
        (slot.status === "cover" && !p.viaCover)
      );
    })
    .sort(
      (a, b) =>
        byKey(a.slotKey, b.slotKey) ||
        cmp(a.groupId, b.groupId) ||
        cmp(a.lessonId, b.lessonId),
    );
}

/**
 * Each group's teacher-led lessons missed: content lessons (her own and extra
 * lessons, `parseLessonId` kind "lesson" or "extra") logged as taught by cover
 * (state `cover`), or planned or assumed on a slot with cover (`viaCover`). A
 * lesson she logged as `taught` was teacher-led, even on a cover slot, and is
 * not missed; nor is a skipped, declared or homework lesson. Spare lessons and
 * drafted assessments are not counted. Each lesson once, in slot order; groups
 * with none are left out, and groups come in id order.
 */
export function teacherLedMissed(
  snapshot: PlanSnapshot,
): Record<GroupId, LessonId[]> {
  const missed = snapshot.placements
    .filter((p) => {
      const kind = parseLessonId(p.lessonId).kind;
      return (
        (kind === "lesson" || kind === "extra") &&
        (p.state === "cover" ||
          ((p.state === "planned" || p.state === "assumed") && p.viaCover))
      );
    })
    .sort(
      (a, b) =>
        cmp(a.groupId, b.groupId) ||
        byKey(a.slotKey ?? "", b.slotKey ?? "") ||
        cmp(a.lessonId, b.lessonId),
    );
  const out: Record<GroupId, LessonId[]> = {};
  for (const p of missed) {
    const list = out[p.groupId] ?? [];
    if (!list.includes(p.lessonId)) list.push(p.lessonId);
    out[p.groupId] = list;
  }
  return out;
}

/**
 * A cancellation or an absence as she enters it (M1b, widened in M3): the
 * whole school, a year, some groups, or her own timetable ("teacher"). Effect
 * "cover" is her absence and goes only with scope "teacher"; with no effect
 * the lessons are cancelled. The API checks it; `disruptionsOf` does not.
 */
export interface DisruptionInput {
  scope: "school" | "year" | "groups" | "teacher";
  yearGroup?: YearGroup | undefined;
  groupIds?: string[] | undefined;
  from: IsoDate;
  to: IsoDate;
  periods: Period[] | null;
  effect?: "cancelled" | "cover" | undefined;
  reason: string;
}

/**
 * The rows an input stands for, as entered by her: one per chosen group (in
 * the order given, each once) for scope "groups", else one. Periods are taken
 * once each, in order. A year scope with no year gives no row. `id` names each row.
 */
export function disruptionsOf(
  input: DisruptionInput,
  id: () => string,
): Disruption[] {
  const scopes: DisruptionScope[] =
    input.scope === "school"
      ? [{ kind: "school" }]
      : input.scope === "teacher"
        ? [{ kind: "teacher" }]
        : input.scope === "year"
          ? input.yearGroup === undefined
            ? []
            : [{ kind: "year", yearGroup: input.yearGroup }]
          : [...new Set(input.groupIds ?? [])].map((groupId) => ({
              kind: "group" as const,
              groupId,
            }));
  const periods =
    input.periods === null
      ? null
      : [...new Set(input.periods)].sort((a, b) => a - b);
  return scopes.map((scope) => ({
    id: id(),
    scope,
    from: input.from,
    to: input.to,
    periods,
    effect: input.effect ?? "cancelled",
    reason: input.reason,
    source: "teacher",
  }));
}

/** What makes two disruptions the same: scope, dates, periods (in any order) and effect. */
function sameness(d: Disruption): string {
  const scope =
    d.scope.kind === "year"
      ? `year:${d.scope.yearGroup}`
      : d.scope.kind === "group"
        ? `group:${d.scope.groupId}`
        : d.scope.kind;
  const periods =
    d.periods === null ? "all" : [...new Set(d.periods)].sort().join(",");
  return [scope, d.from, d.to, periods, d.effect].join("\u0000");
}

/**
 * Drops exact duplicates: two disruptions with the same scope, dates, periods
 * and effect are one, whatever their id, reason or source. The first of each
 * in the order given is kept, in that order.
 */
export function mergeDisruptions(list: readonly Disruption[]): Disruption[] {
  const seen = new Set<string>();
  const out: Disruption[] = [];
  for (const d of list) {
    const key = sameness(d);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

/**
 * The head's lessons a disruption would hit, with their slot, in slot order:
 * every placement on a slot of `slots` that the disruption takes, whatever its
 * state (a past one is a correction to make). Spare lessons are left out, and
 * so are placements of groups other than `groups` (the plan's groups: the slots
 * may hold every group's timetable). Given several disruptions (one entry made
 * twice, or the rows of one batch), duplicates are merged first and each lesson
 * is listed once.
 */
export function affectedBy(
  head: PlanSnapshot,
  slots: readonly Slot[],
  disruption: Disruption | readonly Disruption[],
  groups: readonly Group[],
): { placement: Placement; slot: Slot }[] {
  const list = mergeDisruptions(
    Array.isArray(disruption) ? disruption : [disruption as Disruption],
  );
  const yearOf = new Map(groups.map((g) => [g.id, g.yearGroup]));
  const slotOf = new Map(slots.map((s) => [s.key, s]));
  const out: { placement: Placement; slot: Slot }[] = [];
  for (const placement of head.placements) {
    if (placement.slotKey === null || isSpare(placement.lessonId)) continue;
    if (!yearOf.has(placement.groupId)) continue;
    const slot = slotOf.get(placement.slotKey);
    if (!slot) continue;
    if (list.some((d) => disruptionHitsSlot(d, slot, yearOf)))
      out.push({ placement, slot });
  }
  return out.sort(
    (a, b) =>
      bySlotOrder(a.slot, b.slot) ||
      cmp(a.placement.lessonId, b.placement.lessonId),
  );
}
