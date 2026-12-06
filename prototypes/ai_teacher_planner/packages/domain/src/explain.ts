// "Why is this here?" (M5, Task 5.6): one traceable reason for every placement
// of a plan, read from the plan itself. Nothing here plans: it never calls
// `sequence` or `planWindows`, so the reason cannot drift from the engine by
// re-running it (M5 pre-flight, finding 9).
import { type IsoDate, weekdayOf } from "./dates.ts";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import { dayMonth } from "./hl.ts";
import {
  type LessonId,
  parseLessonId,
  windowSpareCheckpoint,
} from "./lessons.ts";
import type {
  AssessmentPlacement,
  Checkpoint,
  Placement,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import { lessonsFor, type SowItem } from "./scheme.ts";
import type { Slot, SlotKey } from "./slots.ts";
import { extraNote, extraTotals } from "./spread.ts";
import type { Group, GroupId } from "./timetable.ts";

/** The index's explanation of a spare lesson, word for word. */
export const SPARE_EXPLANATION =
  "A lesson this group has before the next checkpoint that the other groups do not. Use it for exam practice, support activities or independent study.";

/** What a lesson of the revision block is for (plan Task 2.3; spec, the revision block). */
export const REVISION_EXPLANATION =
  "One of this group's last lessons before the exam, kept for revision and exam practice. New content is planned to finish before them.";

/** What "Why is this here?" says on an extra lesson, and what a reader hears after its name. */
export const extraWhy = (reason: string): string => `Extra lesson: ${reason}`;

/** "Nothing is ready" for an HL group's spare lesson. */
export const HL_SPARE_NOTE = "Nothing is ready to teach in this lesson yet.";

/** Every reason a placement can have, in the order the plan text lists them (the route schema uses it). */
export const PLACEMENT_RULES = [
  "pinned",
  "frozen",
  "scheme-order",
  "brought-forward",
  "spare",
  "assessment-anchor",
  "merged",
  "cover",
  "swapped-in",
  "hl-eligible",
  "history",
  "extra",
  "revision",
  "edited-spare",
  "hl-spare",
  "hl-in-progress",
  "homework",
  "declared",
  "half-done",
  /** No rule fits: a kind of placement this file does not know. Tests assert it never appears. */
  "unknown",
] as const;
export type PlacementRule = (typeof PLACEMENT_RULES)[number];

export interface Explanation {
  rule: PlacementRule;
  sentence: string;
  /** What the reason rests on: always the date (with the calendar's week label), the timetable cell and the lesson's place in the scheme. */
  inputs: { label: string; value: string }[];
}

/** The sentence of each rule that needs nothing filled in. */
export const RULE_SENTENCE = {
  pinned: "You put this lesson here.",
  frozen:
    "This is today or the next teaching day, so it does not move when other things change.",
  "scheme-order":
    "This is the next lesson in your scheme of work, in this group's next free lesson.",
  "brought-forward":
    "Everything due before the next assessment fits for every group, so the next lesson was brought forward.",
  merged: "You merged this lesson with the one before it.",
  cover: "You were absent. The class did this lesson as cover work.",
  "cover-ahead":
    "You will be absent. The class will do this lesson as cover work.",
  "swapped-in": "You chose this lesson for the cover slot.",
  history: "This is in the past.",
  "edited-spare": "You named this spare lesson, so it keeps this slot.",
  homework: "You set this as homework, so it takes no lesson.",
  declared: "You said this was taught before you started using the planner.",
  "half-done": "You marked this lesson half done, so it carries on here.",
  "spare-scheme-done":
    "Everything in the scheme of work is already planned, so this is a spare lesson.",
  unknown: "The planner cannot say why this lesson is here.",
} as const;

/** A spare lesson with more of the scheme after it, where the group has no more lessons than the tightest group before its checkpoint. */
export const spareBeforeSentence = (checkpoint: string): string =>
  `This is a spare lesson: everything the scheme needs before ${checkpoint} is already planned.`;

/** The sentence of an assessment on its date. */
export const anchorSentence = (date: IsoDate): string =>
  `The assessment is dated ${dayMonth(date)}. This is this group's first lesson on or after that date.`;

/** The sentence of an HL topic that can start now. */
export const hlEligibleSentence = (coreGroupId: GroupId): string =>
  `This is the first HL topic in your order whose prerequisites ${coreGroupId} has finished, or that needs none first.`;

/** The sentence of an HL topic the group has started. */
export const hlInProgressSentence = (title: string, groupId: GroupId): string =>
  `This carries on ${title}, which ${groupId} is part-way through.`;

/** A placement the plan does not have. */
export const NOT_IN_THE_PLAN = "This lesson is not in the plan.";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);
/** Slot order within one group: date, then period. */
const bySlot = (a: SlotKey, b: SlotKey) =>
  cmp(slotDate(a), slotDate(b)) || periodOf(a) - periodOf(b);
const lessons = (n: number) => (n === 1 ? "1 lesson" : `${n} lessons`);

/** "Wednesday 11 November 2026". */
function dayInWords(date: IsoDate): string {
  return `${WEEKDAYS[weekdayOf(date) - 1]} ${dayMonth(date)} ${date.slice(0, 4)}`;
}

const isUsable = (s: Slot) => s.status === "open" || s.status === "cover";

/** The plan's checkpoints for one track: an assessment of the other track is not one of its (as `sequence` plans them). */
function trackCheckpoints(
  checkpoints: readonly Checkpoint[],
  track: Group["track"],
  items: readonly SowItem[],
): Checkpoint[] {
  const trackOf = new Map(items.map((i) => [i.id, i.track]));
  return checkpoints.filter(
    (c) =>
      c.kind !== "assessment" ||
      c.itemId === null ||
      (trackOf.get(c.itemId) ?? track) === track,
  );
}

/** "the assessment on 27 November", "the holiday on 22 December". */
function checkpointWords(cp: Checkpoint, groupId: GroupId): string {
  switch (cp.kind) {
    case "assessment":
      return `the assessment on ${dayMonth(cp.date)}`;
    case "block-end":
      return `the holiday on ${dayMonth(cp.date)}`;
    case "revision":
      return `the revision block on ${dayMonth(cp.perGroupDate?.[groupId] ?? cp.date)}`;
    case "exam":
      return `the official exam on ${dayMonth(cp.date)}`;
  }
}

/**
 * How many lessons each group of the pace set has in a checkpoint's window,
 * from the plan's own day: its usable slots after the previous checkpoint and
 * before this one (an assessment's own lesson for the group ends its window),
 * leaving out the revision block and the lessons a whole-slot assessment
 * fills. Read from the slots and the snapshot only.
 */
function windowCounts(
  snapshot: PlanSnapshot,
  inputs: PlanInputs,
  groups: readonly Group[],
  checkpoints: readonly Checkpoint[],
  checkpointId: string,
): Map<GroupId, number> | null {
  const at = checkpoints.findIndex((c) => c.id === checkpointId);
  if (at < 0) return null;
  const out = new Map<GroupId, number>();
  for (const g of groups) {
    const usable = inputs.slots
      .filter(
        (s) => s.groupId === g.id && isUsable(s) && s.date >= snapshot.today,
      )
      .sort((a, b) => bySlot(a.key, b.key));
    // not lessons of the window: the revision block, and a lesson an assessment fills
    const block = new Set([
      ...snapshot.placements
        .filter((p) => p.groupId === g.id && p.purpose === "revision")
        .flatMap((p) => (p.slotKey ? [p.slotKey] : [])),
      ...snapshot.assessments
        .filter((a) => a.groupId === g.id && a.slotUse === "whole")
        .map((a) => a.slotKey),
    ]);
    const firstFrom = (test: (s: Slot) => boolean) => {
      const i = usable.findIndex(test);
      return i < 0 ? usable.length : i;
    };
    const boundary = (cp: Checkpoint): number => {
      switch (cp.kind) {
        case "assessment": {
          const anchor = snapshot.assessments.find(
            (a) => a.groupId === g.id && a.itemId === cp.itemId,
          );
          const i = anchor
            ? usable.findIndex((s) => s.key === anchor.slotKey)
            : -1;
          return i >= 0 ? i : firstFrom((s) => s.date >= cp.date);
        }
        case "block-end":
          return firstFrom((s) => s.date > cp.date);
        case "revision": {
          const from = cp.perGroupDate?.[g.id] ?? cp.date;
          return firstFrom((s) => s.date >= from);
        }
        case "exam":
          return firstFrom((s) => s.date >= cp.date);
      }
    };
    let start = 0;
    let count = 0;
    for (const [k, cp] of checkpoints.entries()) {
      const end = Math.max(start, boundary(cp));
      if (k === at)
        count = usable
          .slice(start, end)
          .filter((s) => !block.has(s.key)).length;
      start = end;
    }
    out.set(g.id, count);
  }
  return out;
}

/** The placement asked for: the one on `slotKey` when given, else the planned one, else the latest. */
function placementOf(
  snapshot: PlanSnapshot,
  groupId: GroupId,
  lessonId: LessonId,
  slotKey: SlotKey | undefined,
): Placement | null {
  const mine = snapshot.placements.filter(
    (p) => p.groupId === groupId && p.lessonId === lessonId,
  );
  if (slotKey !== undefined)
    return mine.find((p) => p.slotKey === slotKey) ?? null;
  return (
    mine.find((p) => p.state === "planned" && p.slotKey !== null) ??
    [...mine]
      .filter((p) => p.slotKey !== null)
      .sort((a, b) => bySlot(a.slotKey ?? "", b.slotKey ?? ""))
      .at(-1) ??
    mine[0] ??
    null
  );
}

/**
 * Why the plan put a lesson (or an assessment) where it is, in one sentence,
 * with the facts it rests on. `inputs` are today's (her decisions, the slots,
 * today); the snapshot is the plan she sees. `slotKey` picks one placement when
 * the lesson has more than one (a skipped lesson planned again). Throws
 * NOT_IN_THE_PLAN for a lesson the snapshot does not place.
 */
export function explainPlacement(args: {
  snapshot: PlanSnapshot;
  inputs: PlanInputs;
  groupId: GroupId;
  lessonId: LessonId;
  slotKey?: SlotKey;
}): Explanation {
  const { snapshot, inputs, groupId, lessonId } = args;
  const placement = placementOf(snapshot, groupId, lessonId, args.slotKey);
  const assessment =
    placement === null
      ? (snapshot.assessments.find(
          (a) =>
            a.groupId === groupId &&
            a.itemId === lessonId &&
            (args.slotKey === undefined || a.slotKey === args.slotKey),
        ) ?? null)
      : null;
  if (placement === null && assessment === null)
    throw new Error(NOT_IN_THE_PLAN);
  const slotKey = placement?.slotKey ?? assessment?.slotKey ?? null;
  const facts = inputsOf(snapshot, inputs, groupId, lessonId, slotKey);
  const why = (rule: PlacementRule, sentence: string): Explanation => ({
    rule,
    sentence,
    inputs: facts,
  });
  const fixed = (rule: PlacementRule & keyof typeof RULE_SENTENCE) =>
    why(rule, RULE_SENTENCE[rule]);
  const date = slotKey === null ? null : slotDate(slotKey);
  const items = new Map(inputs.items.map((i) => [i.id, i]));

  if (assessment !== null) {
    if (date !== null && date < inputs.today) return fixed("history");
    const item = items.get(assessment.itemId);
    if (!item) return fixed("unknown");
    const dated = item.assessment?.date ?? null;
    return dated === null
      ? fixed("scheme-order")
      : why("assessment-anchor", anchorSentence(dated));
  }
  const p = placement as Placement;
  if (p.mergedInto !== null) return fixed("merged");
  if (p.state === "declared") return fixed("declared");
  if (p.state === "homework") return fixed("homework");
  if (p.state === "cover" || p.viaCover) {
    const swapped = inputs.coverChoices.some(
      (c) =>
        c.slotKey === p.slotKey &&
        c.choice === "swap" &&
        c.swapLessonId === lessonId,
    );
    if (swapped) return fixed("swapped-in");
    // the tense follows the day: still to come, or behind her
    return date !== null && date >= inputs.today
      ? why("cover", RULE_SENTENCE["cover-ahead"])
      : fixed("cover");
  }
  if (p.state !== "planned" || (date !== null && date < inputs.today))
    return fixed("history");
  // the lesson was logged half done earlier: this is where it carries on
  if (
    slotKey !== null &&
    snapshot.placements.some(
      (q) =>
        q.groupId === groupId &&
        q.lessonId === lessonId &&
        q.state === "half" &&
        q.slotKey !== null &&
        bySlot(q.slotKey, slotKey) < 0,
    )
  )
    return fixed("half-done");
  if (p.pinned) return fixed("pinned");
  const courseGroups = inputs.groups.filter(
    (g) => g.courseId === inputs.courseId,
  );
  const ours = new Set(courseGroups.map((g) => g.id));
  const horizon = freezeHorizonEnd(
    inputs.today,
    inputs.slots.filter((s) => ours.has(s.groupId)),
  );
  if (date !== null && horizon !== null && date <= horizon)
    return fixed("frozen");

  const group = courseGroups.find((g) => g.id === groupId);
  const track = group?.track ?? "core";
  const cores = courseGroups.filter((g) => g.track === "core");
  const hlFill =
    track === "hl" &&
    cores.length === 1 &&
    courseGroups.filter((g) => g.track === "hl").length === 1;
  const id = parseLessonId(lessonId);

  if (id.kind === "spare") {
    const checkpointId = windowSpareCheckpoint(lessonId, groupId);
    if (checkpointId === null) return fixed("edited-spare");
    if (p.purpose === "revision") return why("revision", REVISION_EXPLANATION);
    if (hlFill) return why("hl-spare", `${SPARE_EXPLANATION} ${HL_SPARE_NOTE}`);
    const checkpoints = trackCheckpoints(
      snapshot.checkpoints,
      track,
      inputs.items,
    );
    const set = courseGroups.filter((g) => g.track === track);
    const counts = windowCounts(
      snapshot,
      inputs,
      set,
      checkpoints,
      checkpointId,
    );
    // nothing of the group's scheme after this lesson: the scheme has run out, not the pace line
    const more =
      snapshot.overflow.some(
        (o) => o.groupId === groupId && o.lessonIds.length > 0,
      ) ||
      snapshot.placements.some((q) => {
        const kind = parseLessonId(q.lessonId).kind;
        return (
          q.groupId === groupId &&
          q.state === "planned" &&
          q.slotKey !== null &&
          slotKey !== null &&
          (kind === "lesson" || kind === "extra") &&
          bySlot(q.slotKey, slotKey) > 0
        );
      });
    if (!more) return why("spare", RULE_SENTENCE["spare-scheme-done"]);
    const cp = checkpoints.find((c) => c.id === checkpointId);
    const mine = counts?.get(groupId);
    if (!counts || !cp || mine === undefined)
      return why("spare", SPARE_EXPLANATION);
    const fewest = Math.min(...counts.values());
    const before = checkpointWords(cp, groupId);
    // the count is the reason only when this group has more lessons than the tightest one
    if (mine <= fewest) return why("spare", spareBeforeSentence(before));
    return why(
      "spare",
      `${SPARE_EXPLANATION} ${groupId} has ${lessons(mine)} before ${before}; the group with the fewest has ${fewest}.`,
    );
  }

  if (id.kind === "extra")
    return why(
      "extra",
      extraWhy(extraNote(extraTotals(snapshot), id.itemId, id.n).reason),
    );

  if (id.kind === "lesson" && hlFill) {
    const title = items.get(id.itemId)?.title ?? id.itemId;
    return id.n > 1
      ? why("hl-in-progress", hlInProgressSentence(title, groupId))
      : why("hl-eligible", hlEligibleSentence(cores[0]?.id ?? ""));
  }

  if (id.kind === "lesson" && slotKey !== null) {
    // brought forward: after, in scheme order, the item of the first assessment still ahead of this lesson for the group
    const order = items.get(id.itemId)?.order;
    const ahead = trackCheckpoints(snapshot.checkpoints, track, inputs.items)
      .filter((c) => c.kind === "assessment" && c.itemId !== null)
      .flatMap((c) => {
        const anchor = anchorOf(snapshot.assessments, groupId, c);
        return anchor !== null && bySlot(anchor, slotKey) > 0
          ? [{ c, anchor }]
          : [];
      })
      .sort((a, b) => bySlot(a.anchor, b.anchor))[0];
    const due = ahead ? items.get(ahead.c.itemId ?? "")?.order : undefined;
    if (order !== undefined && due !== undefined && order > due)
      return fixed("brought-forward");
  }
  return id.kind === "lesson" ? fixed("scheme-order") : fixed("unknown");
}

/** Where a dated assessment is for the group: its lesson in the plan, else the first period of its date. */
function anchorOf(
  assessments: readonly AssessmentPlacement[],
  groupId: GroupId,
  cp: Checkpoint,
): SlotKey | null {
  const placed = assessments.find(
    (a) => a.groupId === groupId && a.itemId === cp.itemId,
  );
  return placed?.slotKey ?? `${groupId}|${cp.date}|0`;
}

/** The facts an explanation rests on: the date and the calendar's week label, the timetable cell, the lesson's place in the scheme. */
function inputsOf(
  snapshot: PlanSnapshot,
  inputs: PlanInputs,
  groupId: GroupId,
  lessonId: LessonId,
  slotKey: SlotKey | null,
): Explanation["inputs"] {
  const slot =
    slotKey === null ? undefined : inputs.slots.find((s) => s.key === slotKey);
  const date =
    slotKey === null
      ? "No date: it has no lesson in the plan"
      : slot
        ? `${dayInWords(slot.date)}, Week ${slot.weekLabel.slice(1)} (from the school calendar)`
        : `${dayInWords(slotDate(slotKey))} (no longer in the timetable)`;
  const cell =
    slotKey === null
      ? "No lesson in the timetable"
      : [
          `${groupId}, period ${periodOf(slotKey)}`,
          slot?.room ? `room ${slot.room}` : null,
          slot?.doubleWith
            ? `double with period ${periodOf(slot.doubleWith)}`
            : null,
          slot && slot.status !== "open" ? slot.status : null,
        ]
          .filter(Boolean)
          .join(", ");
  return [
    { label: "Date", value: date },
    { label: "Timetable", value: cell },
    {
      label: "Scheme of work",
      value: schemePlace(snapshot, inputs, groupId, lessonId),
    },
  ];
}

/** "c1, lesson 2 of 3: topic 1 of 4 in your scheme of work". */
function schemePlace(
  snapshot: PlanSnapshot,
  inputs: PlanInputs,
  groupId: GroupId,
  lessonId: LessonId,
): string {
  const id = parseLessonId(lessonId);
  if (id.kind === "spare")
    return "A spare lesson: not one of the lessons in your scheme of work";
  const itemId = id.kind === "other" ? lessonId : id.itemId;
  const item = inputs.items.find((i) => i.id === itemId);
  if (!item) return `${lessonId}: not in your scheme of work any more`;
  if (item.kind === "assessment")
    return `${item.title}: an assessment in your scheme of work`;
  const topics = inputs.items
    .filter((i) => i.kind !== "assessment" && i.track === item.track)
    .sort((a, b) => a.order - b.order || cmp(a.id, b.id));
  const rank = topics.findIndex((i) => i.id === item.id) + 1;
  const own = lessonsFor(item, inputs.overrides, groupId);
  const totals = extraTotals(snapshot);
  const of = own + (own > 0 ? (totals.get(item.id)?.count ?? 0) : 0);
  const which =
    id.kind === "extra"
      ? `extra lesson ${id.n} of ${extraNote(totals, item.id, id.n).of}`
      : id.kind === "lesson"
        ? `lesson ${id.n} of ${of}`
        : lessonId;
  return `${item.title}, ${which}: topic ${rank} of ${topics.length} in your scheme of work`;
}
