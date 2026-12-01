import type { IsoDate } from "./dates.ts";
import { isDelivered } from "./history.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import type { Placement, PlanSnapshot } from "./plan.ts";
import { type GroupOverride, lessonsFor, type SowItem } from "./scheme.ts";
import { bySlotOrder, type Slot, type SlotKey } from "./slots.ts";
import type { GroupId } from "./timetable.ts";

/**
 * When an item is finished in one group's plan (M4, spec 10.10). `done`: every
 * lesson is behind the group. Otherwise `slotKey` is the slot of its last
 * planned lesson, and null when a lesson is not in the plan.
 */
export interface CoreFinish {
  done: boolean;
  slotKey: SlotKey | null;
  date: IsoDate | null;
}

/** Where an HL topic stands on a date, and why: one sentence per fact. */
export interface HlStatus {
  itemId: string;
  status: "done" | "teachable" | "unlocks" | "blocked";
  unlocksOn: IsoDate | null;
  waitingFor: { itemId: string; finishesOn: IsoDate | null }[];
  why: string[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || cmp(a.id, b.id);
const isCoreTopic = (i: SowItem) =>
  i.track === "core" && i.kind !== "assessment";
const isHlTopic = (i: SowItem) => i.track === "hl" && i.kind !== "assessment";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "9 December". */
export function dayMonth(d: IsoDate): string {
  const [, m = "1", day = "1"] = d.split("-");
  return `${Number(day)} ${MONTHS[Number(m) - 1] ?? m}`;
}

/** Date and period inside a slot key (`group|date|period`). Group ids never contain a bar. */
function keyParts(key: SlotKey): { date: IsoDate; period: number } {
  const [, date = "", period = "0"] = key.split("|");
  return { date, period: Number(period) };
}

/** The item a lesson or an extra lesson belongs to; null for a spare lesson or any other id. */
export function itemIdOfLesson(lessonId: LessonId): string | null {
  const x = parseLessonId(lessonId);
  return x.kind === "lesson" || x.kind === "extra" ? x.itemId : null;
}

/**
 * The HL item in progress at a slot (M4 pre-flight finding 4), shared by the
 * HL fill and the helper: the item of the latest lesson or extra placed
 * before the slot among `behind` (a pinned placement never counts; of a
 * merged pair on one slot, the first lesson is the later), or else
 * `midItem`, the item of her mid-item position; the first of the two that
 * still has lessons left. Null when neither has.
 */
export function itemInProgress(args: {
  behind: readonly Placement[];
  slot: { date: IsoDate; period: number };
  midItem: string | null;
  hasLeft: (itemId: string) => boolean;
}): string | null {
  const { slot } = args;
  const latest = args.behind
    .flatMap((x) => {
      if (x.slotKey === null || x.pinned || itemIdOfLesson(x.lessonId) === null)
        return [];
      const at = keyParts(x.slotKey);
      const before =
        at.date < slot.date ||
        (at.date === slot.date && at.period < slot.period);
      return before ? [{ x, ...at }] : [];
    })
    .sort(
      (a, b) =>
        cmp(a.date, b.date) ||
        a.period - b.period ||
        // a merged pair's second lesson before its first
        Number(a.x.mergedInto === null) - Number(b.x.mergedInto === null) ||
        cmp(a.x.lessonId, b.x.lessonId),
    )
    .at(-1)?.x;
  return (
    [latest ? itemIdOfLesson(latest.lessonId) : null, args.midItem].find(
      (id): id is string => id !== null && args.hasLeft(id),
    ) ?? null
  );
}

/**
 * One item's finish in one group's placements. Its lessons are its own
 * `${id}#1` to `#lessons` and every extra `x:${id}#n` the placements hold: an
 * extra is part of teaching the item. A lesson is behind the group when any of
 * its placements is delivered; otherwise it is at its latest planned slot, a
 * merged second lesson at its first lesson's slot. A lesson at no slot, or an
 * item with no lessons, is not in the plan.
 */
function finishOfItem(
  placements: readonly Placement[],
  slotOf: ReadonlyMap<SlotKey, Slot>,
  groupId: GroupId,
  item: SowItem,
  overrides: readonly GroupOverride[],
): CoreFinish {
  const notInPlan: CoreFinish = { done: false, slotKey: null, date: null };
  const count = lessonsFor(item, overrides, groupId);
  if (count <= 0) return notInPlan;
  const mine = placements.filter((p) => {
    if (p.groupId !== groupId) return false;
    const parsed = parseLessonId(p.lessonId);
    return (
      (parsed.kind === "lesson" || parsed.kind === "extra") &&
      parsed.itemId === item.id
    );
  });
  const lessonIds = new Set<LessonId>();
  for (let n = 1; n <= count; n++) lessonIds.add(`${item.id}#${n}`);
  for (const p of mine)
    if (parseLessonId(p.lessonId).kind === "extra") lessonIds.add(p.lessonId);

  // slot order (bySlotOrder) for a key in `slots`, the key's own date and period otherwise
  const order = (a: SlotKey, b: SlotKey) => {
    const x = slotOf.get(a);
    const y = slotOf.get(b);
    if (x && y) return bySlotOrder(x, y);
    const pa = keyParts(a);
    const pb = keyParts(b);
    return cmp(pa.date, pb.date) || pa.period - pb.period || cmp(a, b);
  };
  const firstSlot = (lessonId: LessonId) =>
    mine.find(
      (p) =>
        p.lessonId === lessonId &&
        p.state === "planned" &&
        p.mergedInto === null &&
        p.slotKey !== null,
    )?.slotKey ?? null;

  let last: SlotKey | null = null;
  for (const lessonId of lessonIds) {
    const own = mine.filter((p) => p.lessonId === lessonId);
    if (own.some(isDelivered)) continue;
    let at: SlotKey | null = null;
    for (const p of own) {
      if (p.state !== "planned") continue;
      const key =
        p.mergedInto === null
          ? p.slotKey
          : (firstSlot(p.mergedInto) ?? p.slotKey);
      if (key !== null && (at === null || order(key, at) > 0)) at = key;
    }
    if (at === null) return notInPlan;
    if (last === null || order(at, last) > 0) last = at;
  }
  if (last === null) return { done: true, slotKey: null, date: null };
  return {
    done: false,
    slotKey: last,
    date: slotOf.get(last)?.date ?? keyParts(last).date,
  };
}

/**
 * When each core teaching item finishes in the core group's placements: `done`
 * when all its lessons are delivered; otherwise the slot of its latest planned
 * lesson or extra in slot order, null when any lesson is unplaced (it
 * overflowed) or the item has no lessons. An item's lessons are the core
 * group's count (`lessonsFor`, with its `overrides`). The sequencer calls this
 * with the core group's placements; `coreFinish` reads a snapshot. By item id.
 */
export function coreFinishOf(
  placements: readonly Placement[],
  slots: readonly Slot[],
  coreGroupId: GroupId,
  items: readonly SowItem[],
  overrides: readonly GroupOverride[] = [],
): Record<string, CoreFinish> {
  const slotOf = new Map(slots.map((s) => [s.key, s]));
  const out: Record<string, CoreFinish> = {};
  for (const item of items.filter(isCoreTopic).sort(byOrder))
    out[item.id] = finishOfItem(
      placements,
      slotOf,
      coreGroupId,
      item,
      overrides,
    );
  return out;
}

/** `coreFinishOf` on a plan snapshot's placements. */
export function coreFinish(
  snapshot: PlanSnapshot,
  slots: readonly Slot[],
  coreGroupId: GroupId,
  items: readonly SowItem[],
  overrides: readonly GroupOverride[] = [],
): Record<string, CoreFinish> {
  return coreFinishOf(
    snapshot.placements,
    slots,
    coreGroupId,
    items,
    overrides,
  );
}

/** Whether the prerequisite is done, or finishes before the slot: an earlier date, or the same date and an earlier period. */
export function finishedBefore(
  id: string,
  slot: Slot,
  finish: Readonly<Record<string, CoreFinish>>,
): boolean {
  const f = finish[id];
  if (!f) return false;
  if (f.done) return true;
  if (f.slotKey === null) return false;
  const at = keyParts(f.slotKey);
  return (
    at.date < slot.date || (at.date === slot.date && at.period < slot.period)
  );
}

/** No finishing slot: not a core item, overflowed, or no lessons. */
const notInPlan = (f: CoreFinish | undefined) =>
  !f || (!f.done && f.slotKey === null);

/**
 * Whether an HL item may be taught in this slot: every prerequisite is done or
 * finishes in a slot before it, and the slot's date is on or after
 * `availableFrom`.
 */
export function eligibleAt(
  item: SowItem,
  slot: Slot,
  finish: ReturnType<typeof coreFinish>,
): boolean {
  if (item.availableFrom !== null && slot.date < item.availableFrom)
    return false;
  return item.prerequisites.every((id) => finishedBefore(id, slot, finish));
}

/**
 * Each HL topic on a date, in her HL order (assessments left out):
 * - `done` when the HL group has delivered all its lessons;
 * - `blocked` when a prerequisite has no finishing slot in the plan;
 * - `teachable` when it is eligible at the HL group's first usable (open or
 *   cover) slot on or after `on`;
 * - `unlocks` when it becomes eligible at a later HL slot, with that slot's date;
 * - otherwise `blocked`: no HL lesson is left once it could be taught.
 * `waitingFor` lists the prerequisites not finished before that first slot.
 * Lesson counts are each group's own (`lessonsFor`, with `overrides`).
 */
export function hlStatus(args: {
  on: IsoDate;
  items: readonly SowItem[];
  snapshot: PlanSnapshot;
  slots: readonly Slot[];
  coreGroupId: GroupId;
  hlGroupId: GroupId;
  overrides?: readonly GroupOverride[];
}): HlStatus[] {
  const { on, items, snapshot, slots, coreGroupId, hlGroupId } = args;
  const overrides = args.overrides ?? [];
  const finish = coreFinish(snapshot, slots, coreGroupId, items, overrides);
  const slotOf = new Map(slots.map((s) => [s.key, s]));
  const titleOf = new Map(items.map((i) => [i.id, i.title]));
  const name = (id: string) => titleOf.get(id) || id;
  const hlSlots = slots
    .filter(
      (s) =>
        s.groupId === hlGroupId &&
        (s.status === "open" || s.status === "cover") &&
        s.date >= on,
    )
    .sort(bySlotOrder);
  const first = hlSlots[0];

  const needs = (id: string): string => {
    const f = finish[id];
    if (!f || notInPlan(f))
      return `Needs ${name(id)}, which is not in the plan`;
    if (f.done || f.date === null)
      return `Needs ${name(id)}, which ${coreGroupId} has taught`;
    const verb = f.date < on ? "finished" : "finishes";
    return `Needs ${name(id)}, which ${coreGroupId} ${verb} on ${dayMonth(f.date)}`;
  };

  const statusOf = (item: SowItem): HlStatus => {
    const base = { itemId: item.id, unlocksOn: null, waitingFor: [] };
    if (
      finishOfItem(snapshot.placements, slotOf, hlGroupId, item, overrides).done
    ) {
      const count = lessonsFor(item, overrides, hlGroupId);
      return {
        ...base,
        status: "done",
        why: [
          count === 1 ? "Its lesson is taught" : `All ${count} lessons taught`,
        ],
      };
    }
    const waitingFor = item.prerequisites
      .filter((id) => !first || !finishedBefore(id, first, finish))
      .map((id) => ({ itemId: id, finishesOn: finish[id]?.date ?? null }));
    const missing = item.prerequisites.filter((id) => notInPlan(finish[id]));
    if (missing.length > 0)
      return {
        ...base,
        status: "blocked",
        waitingFor,
        why: missing.map(needs),
      };

    const facts = item.prerequisites.map(needs);
    // the facts about what is still to come: a prerequisite finishing from `on`, a later availableFrom
    const ahead = new Set(
      item.prerequisites
        .filter((id) => {
          const date = finish[id]?.date ?? null;
          return date !== null && date >= on;
        })
        .map(needs),
    );
    if (item.availableFrom !== null && item.availableFrom > on) {
      const fact = `Available from ${dayMonth(item.availableFrom)}`;
      facts.push(fact);
      ahead.add(fact);
    }
    if (first && eligibleAt(item, first, finish))
      return {
        ...base,
        status: "teachable",
        why: facts.length > 0 ? facts : ["No prerequisites"],
      };
    const opens = hlSlots.find((s) => eligibleAt(item, s, finish));
    if (opens)
      return {
        ...base,
        status: "unlocks",
        unlocksOn: opens.date,
        waitingFor,
        why: facts,
      };
    return {
      ...base,
      status: "blocked",
      waitingFor,
      why:
        ahead.size > 0
          ? facts.map((f) =>
              ahead.has(f) ? `${f}, after the last ${hlGroupId} lesson` : f,
            )
          : [...facts, `No ${hlGroupId} lesson is left`],
    };
  };

  return items.filter(isHlTopic).sort(byOrder).map(statusOf);
}
