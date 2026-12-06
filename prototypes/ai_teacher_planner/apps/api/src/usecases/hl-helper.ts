import {
  addDays,
  type Conflict,
  type CourseId,
  delivered,
  fortnights,
  freshOnHead,
  type GroupId,
  type HlStatus,
  hlStatus,
  type IsoDate,
  type LessonId,
  lessonsFor,
  type NotReady,
  nextFortnight,
  notReadyAt,
  parseLessonId,
  type Runway,
  runway,
  type Slot,
  type SlotKey,
  type SowItem,
  slotsBeforeAssessment,
  type Teachable,
  teachableAt,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, groupsOf, loadPlanInputs } from "./plan-inputs.ts";
import { loadPlanning } from "./planning.ts";
import { upToDateWith } from "./propose-plan.ts";

/** A topic she can choose for a slot, with the lesson a slot pin would place there. */
export type Choice<T> = T & {
  /** The item's first lesson neither delivered nor pinned to another slot; null when there is none. */
  pinLessonId: LessonId | null;
};

/** One of the HL group's lessons in the next fortnight, and what could go there instead. */
export interface FortnightLesson {
  slot: Slot;
  /** The lesson or spare lesson planned there; null when the slot holds nothing or an assessment. */
  lessonId: LessonId | null;
  /** "Paper 3 preparation 1 of 4", "Spare lesson", or the assessment's title. */
  title: string;
  /** A spare lesson (`flex:` id). */
  spare: boolean;
  /** True when this slot holds her choice: any slot pin of hers on it (the helper's `hl-slot:<slotKey>` or her move), which she can take back. */
  chosen: boolean;
  /** The ids of the slot pins on this slot, sorted: "Back to the planned topic" removes them. Empty when not chosen. */
  chosenPinIds: string[];
  /** Ready to teach there (`teachableAt`), best first. */
  alternatives: Choice<Teachable>[];
  /** Not ready yet there (`notReadyAt`), in her HL order. */
  notReady: Choice<NotReady>[];
}

/** An `hl-prerequisite` conflict on today's plan, with its slot and what could be taught there instead. */
export type HlFlag = Extract<Conflict, { kind: "hl-prerequisite" }> & {
  slotKey: SlotKey | null;
  instead: Teachable[];
};

/** What the HL helper reads for one course (spec 10.10, Task 4.6). */
export interface HlHelperView {
  revisionId: string;
  /** False when the head is not the plan a re-plan would give today: the helper reads today's plan all the same. */
  upToDate: boolean;
  coreGroupId: GroupId;
  hlGroupId: GroupId;
  /** Every item's title by id, core and HL, for the sentences. */
  titles: Record<string, string>;
  /** Each HL topic today: done, teachable, unlocks or blocked, with why. */
  statuses: HlStatus[];
  /** The HL group's next usable lesson from today and what is teachable in it; null when none is left. */
  now: { slot: Slot; teachable: Teachable[] } | null;
  /** The next fortnight's HL lessons against the lessons ready; null when no fortnight is left. */
  runway: Runway | null;
  nextFortnight: FortnightLesson[];
  /** Each HL topic, for "Finish by…": its last lesson and the deadline already set on it. */
  topics: {
    itemId: string;
    title: string;
    lastLessonId: LessonId | null;
    finishBy: IsoDate | null;
  }[];
  /** The next planned HL assessment (pre-flight finding 24), with the HL lessons before it from today. */
  paper3: {
    itemId: string;
    title: string;
    date: IsoDate | null;
    slotsBefore: number | null;
  } | null;
  conflicts: HlFlag[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || cmp(a.id, b.id);
const usable = (s: Slot) => s.status === "open" || s.status === "cover";

/** The slot pin the helper makes for a slot: choosing again replaces it (and any other slot pin there, `decisionsFor`). */
export const hlSlotPinId = (slotKey: SlotKey) => `hl-slot:${slotKey}`;

/**
 * The HL helper for a course (spec 10.10), read from the plan sequenced from
 * today's inputs on top of the head (pre-flight finding 27), as parity is.
 * Stores nothing. 404 for an unknown course or one without exactly one core
 * and one HL group; 409 without a plan.
 */
export function hlHelperFor(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): HlHelperView {
  courseOrThrow(repos, courseId);
  const groups = groupsOf(repos, courseId);
  const core = groups.filter((g) => g.track === "core");
  const hl = groups.filter((g) => g.track === "hl");
  if (hl.length === 0)
    throw new ApiError(
      404,
      "not-found",
      "This course has no HL group, so there is nothing for the HL helper to show.",
    );
  const [coreGroup] = core;
  const [hlGroup] = hl;
  if (core.length !== 1 || hl.length !== 1 || !coreGroup || !hlGroup)
    throw new ApiError(
      404,
      "not-found",
      "The HL helper needs a course with one core group and one HL group.",
    );
  const head = repos.plans.head(courseId);
  if (!head)
    throw new ApiError(409, "no-plan", "Make a plan for this course first.");

  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const fresh = freshOnHead(inputs, head.snapshot);
  const coreGroupId = coreGroup.id;
  const hlGroupId = hlGroup.id;
  const args = {
    items: inputs.items,
    snapshot: fresh,
    slots: inputs.slots,
    coreGroupId,
    hlGroupId,
    overrides: inputs.overrides,
  };
  const hlSlots = inputs.slots
    .filter((s) => s.groupId === hlGroupId && usable(s))
    .sort((a, b) => cmp(a.date, b.date) || a.period - b.period);
  const topics = inputs.items
    .filter((i) => i.track === "hl" && i.kind !== "assessment")
    .sort(byOrder);
  const itemOf = new Map(inputs.items.map((i) => [i.id, i]));
  const done = delivered(fresh, hlGroupId);
  const countOf = (item: SowItem) =>
    lessonsFor(item, inputs.overrides, hlGroupId);

  /** The lesson a slot pin of this item on this slot places: its first not delivered and not pinned elsewhere. */
  const pinLessonOf = (itemId: string, slotKey: SlotKey): LessonId | null => {
    const item = itemOf.get(itemId);
    if (!item) return null;
    const pinnedElsewhere = new Set(
      inputs.pins
        .filter(
          (p) =>
            p.kind === "slot" &&
            p.groupId === hlGroupId &&
            p.slotKey !== slotKey,
        )
        .map((p) => p.lessonId),
    );
    for (let n = 1; n <= countOf(item); n++) {
      const id = `${itemId}#${n}`;
      if (!done.has(id) && !pinnedElsewhere.has(id)) return id;
    }
    return null;
  };

  /** What the plan has on one of the HL group's slots. */
  const plannedOn = (slot: Slot) => {
    const p = fresh.placements.find(
      (x) =>
        x.groupId === hlGroupId &&
        x.slotKey === slot.key &&
        x.mergedInto === null,
    );
    if (!p) {
      const a = fresh.assessments.find(
        (x) => x.groupId === hlGroupId && x.slotKey === slot.key,
      );
      const title = a
        ? (itemOf.get(a.itemId)?.title ?? a.itemId)
        : "Nothing planned";
      return { lessonId: null, title, spare: false };
    }
    const id = parseLessonId(p.lessonId);
    const item =
      id.kind === "lesson" || id.kind === "extra"
        ? itemOf.get(id.itemId)
        : undefined;
    if (id.kind === "lesson" && item)
      return {
        lessonId: p.lessonId,
        title: `${item.title} ${id.n} of ${countOf(item)}`,
        spare: false,
      };
    if (id.kind === "extra" && item)
      return {
        lessonId: p.lessonId,
        title: `${item.title} — extra lesson ${id.n}`,
        spare: false,
      };
    return { lessonId: p.lessonId, title: "Spare lesson", spare: true };
  };

  const fortnight = nextFortnight(fortnights(loadPlanning(repos).days), today);
  const inFortnight = (d: IsoDate) =>
    fortnight !== null &&
    [fortnight.w1, fortnight.w2].some(
      (monday) => monday !== null && d >= monday && d <= addDays(monday, 6),
    );
  /** Her slot pins on one of the HL group's slots, whoever made them (one per slot from M5; older data may hold more). */
  const pinIdsOn = (slotKey: SlotKey) =>
    inputs.pins
      .filter(
        (p) =>
          p.kind === "slot" && p.groupId === hlGroupId && p.slotKey === slotKey,
      )
      .map((p) => p.id)
      .sort();
  const nextLessons: FortnightLesson[] = hlSlots
    .filter((s) => inFortnight(s.date))
    .map((slot) => ({
      slot,
      ...plannedOn(slot),
      chosen: pinIdsOn(slot.key).length > 0,
      chosenPinIds: pinIdsOn(slot.key),
      alternatives: teachableAt({ ...args, slotKey: slot.key }).map((t) => ({
        ...t,
        pinLessonId: pinLessonOf(t.itemId, slot.key),
      })),
      notReady: notReadyAt({ ...args, slotKey: slot.key }).map((t) => ({
        ...t,
        pinLessonId: pinLessonOf(t.itemId, slot.key),
      })),
    }));

  const nowSlot = hlSlots.find((s) => s.date >= today);
  const notAfter = (lessonId: LessonId | null) =>
    inputs.pins.find(
      (p) =>
        p.kind === "not-after" &&
        p.groupId === hlGroupId &&
        p.lessonId === lessonId,
    );

  const paperItem =
    inputs.items
      .filter(
        (i) =>
          i.track === "hl" &&
          i.kind === "assessment" &&
          i.assessment !== null &&
          i.assessment.status === "planned" &&
          (i.assessment.date === null || i.assessment.date >= today),
      )
      .sort((a, b) => {
        const da = a.assessment?.date ?? null;
        const db = b.assessment?.date ?? null;
        if (da !== db) {
          if (da === null) return 1;
          if (db === null) return -1;
          return cmp(da, db);
        }
        return byOrder(a, b);
      })[0] ?? null;

  return {
    revisionId: head.id,
    upToDate: upToDateWith(inputs, head.snapshot, fresh),
    coreGroupId,
    hlGroupId,
    titles: Object.fromEntries(inputs.items.map((i) => [i.id, i.title])),
    statuses: hlStatus({ ...args, on: today }),
    now: nowSlot
      ? {
          slot: nowSlot,
          teachable: teachableAt({ ...args, slotKey: nowSlot.key }),
        }
      : null,
    runway: fortnight ? runway({ ...args, fortnight }) : null,
    nextFortnight: nextLessons,
    topics: topics.map((item) => {
      const count = countOf(item);
      const lastLessonId = count > 0 ? `${item.id}#${count}` : null;
      const pin = notAfter(lastLessonId);
      return {
        itemId: item.id,
        title: item.title,
        lastLessonId,
        finishBy: pin?.kind === "not-after" ? pin.date : null,
      };
    }),
    paper3: paperItem
      ? {
          itemId: paperItem.id,
          title: paperItem.title,
          date: paperItem.assessment?.date ?? null,
          slotsBefore: slotsBeforeAssessment(
            fresh,
            inputs.slots,
            hlGroupId,
            paperItem.id,
            today,
          ),
        }
      : null,
    conflicts: fresh.conflicts.flatMap((c) => {
      if (c.kind !== "hl-prerequisite" || c.groupId !== hlGroupId) return [];
      const slotKey =
        fresh.placements.find(
          (p) =>
            p.groupId === c.groupId &&
            p.lessonId === c.lessonId &&
            p.slotKey !== null,
        )?.slotKey ?? null;
      return [
        {
          ...c,
          slotKey,
          instead: slotKey === null ? [] : teachableAt({ ...args, slotKey }),
        },
      ];
    }),
  };
}
