import type { Fortnight } from "./calendar.ts";
import { addDays, type IsoDate, mondayOf } from "./dates.ts";
import { isDelivered } from "./history.ts";
import {
  type CoreFinish,
  coreFinish,
  dayMonth,
  eligibleAt,
  finishedBefore,
  itemIdOfLesson,
  itemInProgress,
} from "./hl.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import type { Placement, PlanSnapshot } from "./plan.ts";
import { type GroupOverride, lessonsFor, type SowItem } from "./scheme.ts";
import { bySlotOrder, type Slot, type SlotKey } from "./slots.ts";
import type { GroupId } from "./timetable.ts";

/** An HL topic that can be taught in a slot (M4, spec 10.10): `rank` 1 is the best; `why` has one sentence per fact. */
export interface Teachable {
  itemId: string;
  title: string;
  lessonsLeft: number;
  rank: number;
  why: string[];
}

/** The HL group's usable slots in a fortnight against the HL lessons ready at its first slot. */
export interface Runway {
  fortnight: Fortnight;
  hlSlots: number;
  eligibleLessons: number;
  enough: boolean;
}

interface HelperArgs {
  items: readonly SowItem[];
  snapshot: PlanSnapshot;
  slots: readonly Slot[];
  coreGroupId: GroupId;
  hlGroupId: GroupId;
  /** Her lesson counts for one group (`lessonsFor`); none by default. */
  overrides?: readonly GroupOverride[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || cmp(a.id, b.id);
const isHlTopic = (i: SowItem) => i.track === "hl" && i.kind !== "assessment";
const isExtra = (id: LessonId) => parseLessonId(id).kind === "extra";
const usable = (s: Slot) => s.status === "open" || s.status === "cover";

/** Date and period inside a slot key (`group|date|period`). Group ids never contain a bar. */
function keyParts(key: SlotKey): { date: IsoDate; period: number } {
  const [, date = "", period = "0"] = key.split("|");
  return { date, period: Number(period) };
}

/** Whether the slot of `key` comes before `slot`: an earlier date, or the same date and an earlier period. */
const isBefore = (key: SlotKey, slot: { date: IsoDate; period: number }) => {
  const at = keyParts(key);
  return (
    at.date < slot.date || (at.date === slot.date && at.period < slot.period)
  );
};

/** "taught this week", "taught last week" or "taught two weeks ago", by Monday-to-Sunday weeks. */
function taughtWhen(finished: IsoDate, on: IsoDate): string {
  const weeks =
    (mondayOf(on) > mondayOf(finished) ? 1 : 0) +
    (addDays(mondayOf(on), -7) > mondayOf(finished) ? 1 : 0);
  return ["taught this week", "taught last week", "taught two weeks ago"][
    weeks
  ] as string;
}

/**
 * What the helper reads from one snapshot for the HL group: each HL topic's
 * lessons left at a slot, the date each core item finished, and the item in
 * progress.
 */
function reader(args: HelperArgs) {
  const { items, snapshot, slots, coreGroupId, hlGroupId } = args;
  const overrides = args.overrides ?? [];
  const finish = coreFinish(snapshot, slots, coreGroupId, items, overrides);
  const titleOf = new Map(items.map((i) => [i.id, i.title]));
  const name = (id: string) => titleOf.get(id) || id;
  const topics = items.filter(isHlTopic).sort(byOrder);
  const mine = (groupId: GroupId) => (p: Placement) =>
    p.groupId === groupId && itemIdOfLesson(p.lessonId) !== null;
  const hl = snapshot.placements.filter(mine(hlGroupId));
  const core = snapshot.placements.filter(mine(coreGroupId));

  /** An item's own lessons for the HL group, and every extra the HL group's placements hold. */
  const lessonIdsOf = (item: SowItem): Set<LessonId> => {
    const ids = new Set<LessonId>();
    const count = lessonsFor(item, overrides, hlGroupId);
    if (count <= 0) return ids;
    for (let n = 1; n <= count; n++) ids.add(`${item.id}#${n}`);
    for (const p of hl)
      if (itemIdOfLesson(p.lessonId) === item.id && isExtra(p.lessonId))
        ids.add(p.lessonId);
    return ids;
  };

  /** Lessons neither delivered nor placed (planned) on a slot before `slot` (pre-flight finding 5). */
  const lessonsLeft = (item: SowItem, slot: Slot) => {
    const ids = lessonIdsOf(item);
    let left = 0;
    for (const id of ids) {
      const own = hl.filter((p) => p.lessonId === id);
      const gone = own.some(
        (p) =>
          isDelivered(p) ||
          (p.state === "planned" &&
            p.slotKey !== null &&
            isBefore(p.slotKey, slot)),
      );
      if (!gone) left++;
    }
    return { left, of: ids.size };
  };

  /**
   * The date a core item finished: its last planned lesson's date, or, when
   * all its lessons are behind the core group, the latest dated one of them.
   * Null when it has no finish or only declared lessons.
   */
  const finishedOn = (id: string): IsoDate | null => {
    const f: CoreFinish | undefined = finish[id];
    if (!f) return null;
    if (!f.done) return f.date;
    let latest: IsoDate | null = null;
    for (const p of core)
      if (
        itemIdOfLesson(p.lessonId) === id &&
        isDelivered(p) &&
        p.slotKey !== null
      ) {
        const d = keyParts(p.slotKey).date;
        if (latest === null || d > latest) latest = d;
      }
    return latest;
  };

  /**
   * The item in progress at a slot (`itemInProgress`, as the HL fill decides
   * it): of the latest lesson before the slot among her history and the
   * planned rows, pins never counting, or else of her mid-item position (an
   * item with a declared lesson and lessons left).
   */
  const inProgressAt = (slot: Slot): string | null => {
    const byId = new Map(topics.map((i) => [i.id, i]));
    const hasLeft = (id: string) => {
      const item = byId.get(id);
      return item !== undefined && lessonsLeft(item, slot).left > 0;
    };
    const declared = new Set(
      hl
        .filter((p) => p.state === "declared" && p.slotKey === null)
        .map((p) => itemIdOfLesson(p.lessonId)),
    );
    return itemInProgress({
      behind: hl.filter((p) => isDelivered(p) || p.state === "planned"),
      slot,
      midItem:
        topics.find((i) => declared.has(i.id) && hasLeft(i.id))?.id ?? null,
      hasLeft,
    });
  };

  return { finish, name, topics, lessonsLeft, finishedOn, inProgressAt };
}

/** The HL topics eligible at a slot with lessons left, best first, with their reasons. */
function teachableOn(slot: Slot, args: HelperArgs): Teachable[] {
  const r = reader(args);
  const inProgress = r.inProgressAt(slot);
  const recent = addDays(slot.date, -14);
  const listed = r.topics.flatMap((item) => {
    if (!eligibleAt(item, slot, r.finish)) return [];
    const { left, of } = r.lessonsLeft(item, slot);
    if (left <= 0) return [];
    const followsOn = item.prerequisites.flatMap((id) => {
      const on = r.finishedOn(id);
      return on !== null && on >= recent
        ? [`Follows on from ${r.name(id)}, ${taughtWhen(on, slot.date)}`]
        : [];
    });
    const needs = item.prerequisites.map((id) => {
      const on = r.finishedOn(id);
      return on === null
        ? `Needs ${r.name(id)}, which ${args.coreGroupId} has taught`
        : `Needs ${r.name(id)}, which ${args.coreGroupId} finished on ${dayMonth(on)}`;
    });
    const current = item.id === inProgress;
    return [
      {
        tier: current ? 0 : followsOn.length > 0 ? 1 : 2,
        itemId: item.id,
        title: item.title,
        lessonsLeft: left,
        why: [
          ...(current ? [`In progress: ${of - left} of ${of} taught`] : []),
          ...followsOn,
          ...(needs.length > 0 ? needs : ["No prerequisites"]),
        ],
      },
    ];
  });
  // a stable sort keeps her HL order within each tier
  return listed
    .sort((a, b) => a.tier - b.tier)
    .map(({ tier: _, ...t }, n) => ({ ...t, rank: n + 1 }));
}

/**
 * What can be taught in one of the HL group's slots (M4, spec 10.10): the HL
 * topics eligible there (`eligibleAt`, from the core group's plan in the
 * snapshot) with lessons left, a lesson being left when it is neither
 * delivered nor placed on a slot before this one. Ranked best first: the item
 * in progress (as the HL fill decides it); then topics with a prerequisite
 * the core group finished within the 14 days before the slot; then her HL
 * order. `why`: "In progress: 1 of 2 taught", "Follows on from <title>,
 * taught last week" (this week, two weeks ago), "Needs <title>, which IB S
 * finished on 9 December", or "No prerequisites". Topics are named by title.
 * Empty for a slot not in `slots` or not the HL group's.
 */
export function teachableAt(
  args: HelperArgs & { slotKey: SlotKey },
): Teachable[] {
  const slot = args.slots.find((s) => s.key === args.slotKey);
  if (!slot || slot.groupId !== args.hlGroupId) return [];
  return teachableOn(slot, args);
}

/** An HL topic that cannot be taught yet in a slot, with why: one sentence per fact. */
export interface NotReady {
  itemId: string;
  title: string;
  lessonsLeft: number;
  why: string[];
}

/**
 * The HL topics with lessons left at one of the HL group's slots that are
 * not eligible there (the helper's "Not ready yet", pre-flight finding 6), in
 * her HL order. `why`: for each prerequisite not finished before the slot,
 * "Needs <title>, which IB S finishes on 9 December" (or "which is not in the
 * plan"), then "Available from 7 December" when the slot is before that date.
 * Empty for a slot not in `slots` or not the HL group's.
 */
export function notReadyAt(
  args: HelperArgs & { slotKey: SlotKey },
): NotReady[] {
  const slot = args.slots.find((s) => s.key === args.slotKey);
  if (!slot || slot.groupId !== args.hlGroupId) return [];
  const r = reader(args);
  return r.topics.flatMap((item) => {
    if (eligibleAt(item, slot, r.finish)) return [];
    const { left } = r.lessonsLeft(item, slot);
    if (left <= 0) return [];
    const needs = item.prerequisites
      .filter((id) => !finishedBefore(id, slot, r.finish))
      .map((id) => {
        const on = r.finish[id]?.date ?? null;
        return on === null
          ? `Needs ${r.name(id)}, which is not in the plan`
          : `Needs ${r.name(id)}, which ${args.coreGroupId} finishes on ${dayMonth(on)}`;
      });
    const later =
      item.availableFrom !== null && slot.date < item.availableFrom
        ? [`Available from ${dayMonth(item.availableFrom)}`]
        : [];
    return [
      {
        itemId: item.id,
        title: item.title,
        lessonsLeft: left,
        why: [...needs, ...later],
      },
    ];
  });
}

/**
 * The runway for a fortnight (spec 10.10): the HL group's usable (open or
 * cover) slots in its two Monday-to-Sunday weeks, against the lessons left
 * at its first such slot over the topics eligible there (`teachableAt`).
 * `enough` when the lessons cover the slots.
 */
export function runway(args: HelperArgs & { fortnight: Fortnight }): Runway {
  const { fortnight } = args;
  const weeks = [fortnight.w1, fortnight.w2].filter(
    (d): d is IsoDate => d !== null,
  );
  const inside = (d: IsoDate) =>
    weeks.some((monday) => d >= monday && d <= addDays(monday, 6));
  const hlSlots = args.slots
    .filter((s) => s.groupId === args.hlGroupId && usable(s) && inside(s.date))
    .sort(bySlotOrder);
  const first = hlSlots[0];
  const eligibleLessons = first
    ? teachableOn(first, args).reduce((sum, t) => sum + t.lessonsLeft, 0)
    : 0;
  return {
    fortnight,
    hlSlots: hlSlots.length,
    eligibleLessons,
    enough: eligibleLessons >= hlSlots.length,
  };
}

/** The helper's next fortnight (pre-flight finding 17): the first whose first Monday is after `today`. */
export function nextFortnight(
  all: readonly Fortnight[],
  today: IsoDate,
): Fortnight | null {
  return (
    all.find((f) => {
      const monday = f.w1 ?? f.w2;
      return monday !== null && monday > today;
    }) ?? null
  );
}

/**
 * How many of the HL group's usable (open or cover) slots from `from` come
 * before a dated assessment (the Paper 3 mock, spec 10.10): before the slot
 * the snapshot places it on for that group, or before its date when it is
 * not placed there. The date is its checkpoint's, so null when the item is
 * not a planned assessment dated from the plan's day on (an undated one
 * included, wherever the plan puts it).
 */
export function slotsBeforeAssessment(
  snapshot: PlanSnapshot,
  slots: readonly Slot[],
  hlGroupId: GroupId,
  itemId: string,
  from: IsoDate,
): number | null {
  const checkpoint = snapshot.checkpoints.find(
    (c) => c.kind === "assessment" && c.itemId === itemId,
  );
  if (!checkpoint) return null;
  const placed = snapshot.assessments.find(
    (a) => a.groupId === hlGroupId && a.itemId === itemId,
  );
  const ahead = (s: Slot) =>
    placed
      ? isBefore(s.key, keyParts(placed.slotKey))
      : s.date < checkpoint.date;
  return slots.filter(
    (s) => s.groupId === hlGroupId && usable(s) && s.date >= from && ahead(s),
  ).length;
}
