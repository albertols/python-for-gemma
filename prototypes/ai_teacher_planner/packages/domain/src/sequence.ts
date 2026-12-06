import type { TeachingBlock } from "./calendar.ts";
import { daysBetween, type IsoDate, mondayOf } from "./dates.ts";
import {
  carryDrafts,
  draftAssessments,
  draftCovers,
  draftingOn,
  linkedItemIds,
  type ReportAnchor,
  type ReportOutcome,
  realInputsKey,
  sortDrafts,
  undatedPlacements,
} from "./drafts.ts";
import type { ExternalExam } from "./exams.ts";
import type { LateGuard } from "./extra-time.ts";
import { carryHistory, freezeHorizonEnd, slotDate } from "./history.ts";
import { planHlSet } from "./hl-sequence.ts";
import {
  expandLessons,
  type Lesson,
  type LessonId,
  parseLessonId,
  undatedBehind,
} from "./lessons.ts";
import {
  byCheckpointOrder,
  finalContentIndex,
  planWindows,
  type StreamEntry,
  type WindowPlan,
} from "./pace.ts";
import {
  type AssessmentPlacement,
  type Checkpoint,
  type Conflict,
  type CoverChoice,
  editedSpareId,
  type Merge,
  type Overflow,
  type Placement,
  type PlanInputs,
  type PlanSnapshot,
  spreadOf,
} from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import { bySlotOrder, type Slot, type SlotKey } from "./slots.ts";
import {
  fillOrder,
  guardStands,
  type HeldTry,
  keptExtras,
  newlyLate,
  spreadBudget,
  spreadSummary,
  startedItems,
} from "./spread.ts";
import type { Group, GroupId } from "./timetable.ts";

/** A dated assessment is anchored at most this many days after its date. */
const ANCHOR_WINDOW_DAYS = 7;
const REVISION_ID = "cp:revision";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a: { id: string }, b: { id: string }) => cmp(a.id, b.id);
const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || cmp(a.id, b.id);

/** What one group's planning adds to the snapshot. */
export interface GroupPlan {
  placements: Placement[];
  assessments: AssessmentPlacement[];
  overflow: Overflow[];
  absorbed: PlanSnapshot["absorbed"];
  conflicts: Conflict[];
}

const isUsable = (s: Slot, today: IsoDate) =>
  (s.status === "open" || s.status === "cover") && s.date >= today;

/**
 * Her choice for each cover slot (M3): one per slot, the first in (slot,
 * choice, swap lesson) order when she somehow has two. A choice on a slot that
 * is not a cover slot is ignored. No choice means keep.
 */
function coverChoicesOf(inputs: PlanInputs): Map<SlotKey, CoverChoice> {
  const cover = new Set(
    inputs.slots.filter((s) => s.status === "cover").map((s) => s.key),
  );
  const out = new Map<SlotKey, CoverChoice>();
  const sorted = [...inputs.coverChoices].sort(
    (a, b) =>
      cmp(a.slotKey, b.slotKey) ||
      cmp(a.choice, b.choice) ||
      cmp(a.swapLessonId ?? "", b.swapLessonId ?? ""),
  );
  for (const c of sorted)
    if (cover.has(c.slotKey) && !out.has(c.slotKey)) out.set(c.slotKey, c);
  return out;
}

/**
 * A cover slot she marked "lost" is not usable: within the sequencer it is a
 * cancelled slot, so the lesson planned there (frozen or not) moves on and the
 * freeze horizon skips it, as for any cancellation.
 */
function withLostSlots(inputs: PlanInputs): PlanInputs {
  const choices = coverChoicesOf(inputs);
  const lost = new Set(
    [...choices.values()]
      .filter((c) => c.choice === "lost")
      .map((c) => c.slotKey),
  );
  if (lost.size === 0) return inputs;
  return {
    ...inputs,
    slots: inputs.slots.map(
      (s): Slot => (lost.has(s.key) ? { ...s, status: "cancelled" } : s),
    ),
  };
}

/**
 * Lessons already behind her: everything before her position, and whole items marked done.
 * Null when her position names a lesson that is not in the scheme: we never guess where she is.
 */
function declaredLessons(
  lessons: readonly Lesson[],
  position: PlanInputs["positions"][number] | undefined,
): Set<LessonId> | null {
  const declared = new Set<LessonId>();
  if (!position) return declared;
  if (position.nextLessonId === null)
    for (const l of lessons) declared.add(l.id);
  else {
    const at = lessons.findIndex((l) => l.id === position.nextLessonId);
    if (at < 0) return null;
    for (const l of lessons.slice(0, at)) declared.add(l.id);
  }
  const done = new Set(position.doneItemIds);
  for (const l of lessons) if (done.has(l.itemId)) declared.add(l.id);
  return declared;
}

/**
 * Merges that can be honoured: both lessons are in the stream, neither is a
 * buffer lesson and neither is in another merge. A buffer lesson can be dropped
 * to make room, and a lesson merged with it would be dropped with it, so such a
 * merge is never honoured. An invalid merge moves nothing, so ignoring it is
 * safe; the API refuses such merges on save.
 */
function usableMerges(
  merges: readonly Merge[],
  inStream: ReadonlyMap<LessonId, Lesson>,
): Map<LessonId, LessonId> {
  const secondOf = new Map<LessonId, LessonId>();
  const used = new Set<LessonId>();
  const ok = (id: LessonId) => {
    const lesson = inStream.get(id);
    return lesson !== undefined && lesson.kind !== "buffer";
  };
  for (const m of [...merges].sort(byId)) {
    if (m.first === m.second) continue;
    if (!ok(m.first) || !ok(m.second)) continue;
    if (used.has(m.first) || used.has(m.second)) continue;
    used.add(m.first);
    used.add(m.second);
    secondOf.set(m.first, m.second);
  }
  return secondOf;
}

export type Entry =
  | { kind: "lesson"; lesson: Lesson }
  | { kind: "marker"; item: SowItem; use: "whole" | "in-lesson" };

/** A group made ready for the pace line: history, anchors and pins are done; the stream is what is left. */
export interface Prepared {
  group: Group;
  out: GroupPlan;
  /** Usable slots in slot order, none on or after the group's official exam. */
  usable: Slot[];
  /** Slots taken by a frozen row, a slot pin, a whole-slot anchor or her edited spare lesson. */
  reserved: Set<SlotKey>;
  anchorOf: Map<string, Slot>;
  /** Stream entries in scheme order: lessons (merged seconds travel with their first) and undated assessments. */
  entries: Entry[];
  secondOf: Map<LessonId, LessonId>;
  known: Set<LessonId>;
  /** Every lesson the group has, in scheme order (her pace holds are read against them). */
  lessons: Lesson[];
  undeclared: Set<LessonId>;
  /** Every lesson id already in the group's placements; a new spare lesson never reuses one. */
  taken: Set<LessonId>;
  /** Frozen placements, by lesson: the slot each is copied on. */
  frozenAt: Map<LessonId, SlotKey>;
  /** Usable slots in the group's revision block, in slot order; empty when it has none. */
  revision: Slot[];
}

/** The day of each group's last official exam: from that day on it has no lessons. */
function examCutoffs(exams: readonly ExternalExam[]): Map<GroupId, IsoDate> {
  const out = new Map<GroupId, IsoDate>();
  for (const e of exams)
    for (const g of e.groupIds)
      if ((out.get(g) ?? "") < e.date) out.set(g, e.date);
  return out;
}

/**
 * Steps 1 to 4 of the sequencer: declared lessons, slot pins, merges, dated
 * anchors and her edited spare lessons. The group's revision block is worked
 * out here (it was in `sequencePass` before M2c), so an edit on a block slot
 * can be told apart.
 */
function prepareGroup(
  g: Group,
  inputs: PlanInputs,
  cutoff: IsoDate | null,
  horizonEnd: IsoDate | null,
  drafting: Drafting,
  firstExam: IsoDate | null,
  extras: ReadonlyMap<string, number>,
): Prepared | GroupPlan {
  const out: GroupPlan = {
    placements: [],
    assessments: [],
    overflow: [],
    absorbed: [],
    conflicts: [],
  };
  const { today } = inputs;
  const lessons = expandLessons(
    inputs.items,
    inputs.overrides,
    g.id,
    g.track,
    extras,
  );
  const position = inputs.positions.find((p) => p.groupId === g.id);
  const declared = declaredLessons(lessons, position);
  const usable = inputs.slots
    .filter(
      (s) =>
        s.groupId === g.id &&
        isUsable(s, today) &&
        (cutoff === null || s.date < cutoff),
    )
    .sort(bySlotOrder);
  const carried = carryHistory({
    previous: inputs.previous,
    groupId: g.id,
    today,
    horizonEnd,
    declared: declared ?? new Set(),
    usable: new Set(usable.map((s) => s.key)),
    log: inputs.log,
    editedSlots: new Set(inputs.flexEdits.map((e) => e.slotKey)),
  });
  const usableByKey = new Map(usable.map((s) => [s.key, s]));
  // A frozen lesson on a slot that is now a cover slot is taught under cover.
  const underCover = (f: Placement): Placement => {
    const slot = f.slotKey === null ? undefined : usableByKey.get(f.slotKey);
    return slot ? { ...f, viaCover: slot.status === "cover" } : f;
  };
  // Her assessments behind her are history and stay in every plan, unless she
  // has since dated the item today or later (it is planned again there) or
  // taken it out of the scheme.
  const redated = new Set(
    inputs.items
      .filter(
        (i) =>
          i.assessment?.status === "planned" &&
          i.assessment.date != null &&
          i.assessment.date >= today,
      )
      .map((i) => i.id),
  );
  const inScheme = new Set(inputs.items.map((i) => i.id));
  const behind = carried.pastAssessments.filter(
    (a) => inScheme.has(a.itemId) && !redated.has(a.itemId),
  );
  out.assessments.push(...behind);
  const behindIds = new Set(behind.map((a) => a.itemId));
  if (declared === null) {
    // Nothing new is planned, but nothing is lost either: her history, the
    // declared lessons and everything frozen stay as in the previous plan
    // (a frozen lesson whose slot is now cover is taught under cover).
    out.placements.push(
      ...carried.history,
      ...carried.declaredKept,
      ...carried.frozen.map(underCover),
    );
    out.assessments.push(...carried.frozenAssessments);
    out.conflicts.push({
      kind: "position-unknown",
      groupId: g.id,
      lessonId: position?.nextLessonId ?? "",
    });
    return out;
  }
  const doneItems = new Set(position?.doneItemIds ?? []);
  const reserved = new Set<SlotKey>();
  const wholeReserved = new Set<SlotKey>();

  for (const l of lessons)
    if (declared.has(l.id))
      out.placements.push({
        groupId: g.id,
        lessonId: l.id,
        slotKey: null,
        state: "declared",
        pinned: false,
        mergedInto: null,
        viaCover: false,
      });

  out.placements.push(...carried.history);

  const known = new Set(lessons.map((l) => l.id));
  // Buffer lessons that absorbed a loss at a checkpoint now past are used up (spec 10.4).
  const consumed = carried.consumed.filter((a) => known.has(a.lessonId));
  out.absorbed.push(...consumed);
  const usedUp = new Set(consumed.map((a) => a.lessonId));
  // Lessons still to teach: not declared, not done by history, not used up.
  const undeclared = new Set(
    lessons
      .filter(
        (l) =>
          !declared.has(l.id) &&
          !carried.deliveredIds.has(l.id) &&
          !usedUp.has(l.id),
      )
      .map((l) => l.id),
  );
  const frozenLessons = new Set(carried.frozen.map((f) => f.lessonId));
  const homework = [
    ...new Set(
      inputs.homework.filter((h) => h.groupId === g.id).map((h) => h.lessonId),
    ),
  ].sort(cmp);

  // Her swaps (M3): another lesson is taught under cover in a cover slot. The
  // swap lesson must still be to teach, not set as homework and not frozen in
  // another slot, and the slot must not hold a frozen whole-slot assessment;
  // otherwise the slot falls back to keep and the swap is reported. A valid swap
  // releases the lesson frozen on its slot (spec 10.8: the lesson's own slot was
  // hit). Swaps come before homework so that a released lesson is no longer frozen.
  const choices = coverChoicesOf(inputs);
  const swaps: { slot: Slot; lessonId: LessonId }[] = [];
  const swapLessons = new Set<LessonId>();
  for (const slot of usable) {
    const c = choices.get(slot.key);
    if (c?.choice !== "swap") continue;
    const lessonId = c.swapLessonId ?? "";
    const frozenHere = carried.frozen.some(
      (f) => f.slotKey === slot.key && f.lessonId === lessonId,
    );
    if (frozenHere) continue; // it is there already: keep
    const ok =
      known.has(lessonId) &&
      undeclared.has(lessonId) &&
      !homework.includes(lessonId) &&
      !frozenLessons.has(lessonId) &&
      !swapLessons.has(lessonId) &&
      !carried.frozenAssessments.some(
        (a) => a.slotKey === slot.key && a.slotUse === "whole",
      );
    if (!ok) {
      out.conflicts.push({
        kind: "swap-unavailable",
        groupId: g.id,
        lessonId,
        slotKey: slot.key,
      });
      continue;
    }
    swaps.push({ slot, lessonId });
    swapLessons.add(lessonId);
  }
  const released = new Set(swaps.map((s) => s.slot.key));
  const stillFrozen = new Set(
    carried.frozen
      .filter((f) => f.slotKey === null || !released.has(f.slotKey))
      .map((f) => f.lessonId),
  );

  // Her homework (M3): a lesson still to teach is set as homework and takes no
  // slot. It counts as delivered. A lesson frozen in the horizon stays where it
  // is (one whose slot a swap released is not frozen any more), and one not in
  // the scheme is reported; one already behind her is moot.
  for (const lessonId of homework) {
    const reason = !known.has(lessonId)
      ? "unknown"
      : undeclared.has(lessonId) && stillFrozen.has(lessonId)
        ? "frozen"
        : null;
    if (reason !== null)
      out.conflicts.push({
        kind: "homework-unavailable",
        groupId: g.id,
        lessonId,
        reason,
      });
    if (!undeclared.has(lessonId) || stillFrozen.has(lessonId)) continue;
    undeclared.delete(lessonId);
    out.placements.push({
      groupId: g.id,
      lessonId,
      slotKey: null,
      state: "homework",
      pinned: false,
      mergedInto: null,
      viaCover: false,
    });
  }

  // Today and the next teaching day are frozen: copied as they are, their slots
  // taken. One on a slot that is now a cover slot is taught under cover.
  const frozenAt = new Map<LessonId, SlotKey>();
  for (const f of carried.frozen) {
    if (f.slotKey !== null && released.has(f.slotKey)) continue;
    out.placements.push(underCover(f));
    if (f.slotKey !== null) {
      reserved.add(f.slotKey);
      frozenAt.set(f.lessonId, f.slotKey);
    }
  }

  // Assessments: dated ones are anchored now; undated ones wait for their place in the stream.
  const assessmentItems = inputs.items
    .filter(
      (i) =>
        i.kind === "assessment" &&
        i.assessment !== null &&
        i.assessment.status === "planned" &&
        i.track === g.track &&
        !doneItems.has(i.id) &&
        // her items linked to a report are placed by the drafting step, never in the stream
        !drafting.linked.has(i.id),
    )
    .sort(byOrder);
  const markers = new Map<string, "whole" | "in-lesson">();
  const dated = assessmentItems.filter((i) => i.assessment?.date != null);
  const beforePosition = undatedBehind(
    inputs.items,
    inputs.positions,
    inputs.groups,
    inputs.overrides,
  );
  for (const i of assessmentItems)
    if (
      i.assessment &&
      i.assessment.date === null &&
      // behind her, like a lesson only planned there: it leaves the stream
      !behindIds.has(i.id) &&
      // ordered before her position: it is in the past, like the lessons there
      !beforePosition(i, g.id)
    )
      markers.set(i.id, i.assessment.slotUse);
  const anchorOf = new Map<string, Slot>();
  // Assessments in the horizon are frozen like lessons: the row is copied, and a
  // whole-slot one keeps its slot so no lesson moves into it. A dated assessment
  // keeps the anchor it already had; an undated one leaves the stream.
  const datedIds = new Set(dated.map((i) => i.id));
  for (const a of carried.frozenAssessments) {
    const slot = usableByKey.get(a.slotKey);
    if (!slot || !(markers.has(a.itemId) || datedIds.has(a.itemId))) continue;
    markers.delete(a.itemId);
    if (datedIds.has(a.itemId)) {
      anchorOf.set(a.itemId, slot);
      // Her new date points somewhere else inside the horizon: the frozen anchor stays, and we say so.
      const date = inputs.items.find((i) => i.id === a.itemId)?.assessment
        ?.date;
      if (date != null && date >= today) {
        const now = usable.find(
          (s) =>
            s.date >= date && (s.key === a.slotKey || !reserved.has(s.key)),
        );
        if (now?.key !== a.slotKey)
          out.conflicts.push({
            kind: "anchor-frozen",
            groupId: g.id,
            itemId: a.itemId,
            date,
            slotKey: a.slotKey,
          });
      }
    }
    out.assessments.push(a);
    if (a.slotUse === "whole") {
      reserved.add(a.slotKey);
      wholeReserved.add(a.slotKey);
    }
  }
  // Report anchors (drafts, and her items linked to a report). A whole-slot one
  // reserves its slot like a whole assessment; an in-lesson one reserves nothing.
  // The frozen ones (in the horizon) are taken with the other frozen rows, before pins.
  const anchors = drafting.anchors.filter((a) => a.groupId === g.id);
  const frozenAnchor = (a: ReportAnchor) =>
    horizonEnd === null || slotDate(a.slotKey) <= horizonEnd;
  const takeAnchor = (a: ReportAnchor) => {
    const slot = usableByKey.get(a.slotKey);
    if (!slot) return; // the drafting step only picks usable slots
    if (a.slotUse === "whole") {
      reserved.add(slot.key);
      wholeReserved.add(slot.key);
    }
    if (a.draft === null)
      out.assessments.push({
        groupId: g.id,
        itemId: a.itemId,
        slotKey: slot.key,
        slotUse: a.slotUse,
      });
  };
  for (const a of anchors) if (frozenAnchor(a)) takeAnchor(a);

  // A swap is placed as a slot pin would place it, but it is not a pin: it is
  // her choice for that cover slot, and the lesson planned there flows on.
  const swapped = new Set<LessonId>();
  for (const { slot, lessonId } of swaps) {
    if (reserved.has(slot.key)) {
      out.conflicts.push({
        kind: "swap-unavailable",
        groupId: g.id,
        lessonId,
        slotKey: slot.key,
      });
      continue;
    }
    reserved.add(slot.key);
    swapped.add(lessonId);
    out.placements.push(placementOn(g.id, lessonId, slot));
  }

  // Slot pins fix a lesson; one that cannot be honoured is a conflict and the lesson stays in the stream.
  const pinnedLessons = new Set<LessonId>();
  const slotPins = inputs.pins
    .filter((p) => p.groupId === g.id && p.kind === "slot")
    .sort(byId);
  for (const pin of slotPins) {
    if (pin.kind !== "slot") continue;
    // A pin whose slot is behind her is moot (Task 4.2b): no conflict, nothing placed.
    if (slotDate(pin.slotKey) < today) continue;
    if (!known.has(pin.lessonId)) {
      out.conflicts.push({
        kind: "pin-lesson-unknown",
        pinId: pin.id,
        groupId: g.id,
        lessonId: pin.lessonId,
        slotKey: pin.slotKey,
      });
      continue;
    }
    // A pin on a lesson already taught is moot.
    if (!undeclared.has(pin.lessonId)) continue;
    // A frozen lesson stays where it is; a pin that asks for another slot is reported as `pin-frozen`.
    const frozenSlot = frozenAt.get(pin.lessonId);
    if (frozenSlot !== undefined) {
      if (frozenSlot !== pin.slotKey)
        out.conflicts.push({
          kind: "pin-frozen",
          pinId: pin.id,
          groupId: g.id,
          lessonId: pin.lessonId,
          slotKey: pin.slotKey,
        });
      continue;
    }
    const slot = usableByKey.get(pin.slotKey);
    if (
      !slot ||
      reserved.has(slot.key) ||
      pinnedLessons.has(pin.lessonId) ||
      swapped.has(pin.lessonId)
    ) {
      out.conflicts.push({
        kind: "pin-slot-unavailable",
        pinId: pin.id,
        groupId: g.id,
        lessonId: pin.lessonId,
        slotKey: pin.slotKey,
      });
      continue;
    }
    reserved.add(slot.key);
    pinnedLessons.add(pin.lessonId);
    out.placements.push(
      placementOn(g.id, pin.lessonId, slot, { pinned: true }),
    );
  }

  // Released and skipped lessons go back in scheme order. Everything earlier in
  // the scheme is history, frozen or itself in the stream, so in practice they land first.
  const stream = lessons.filter(
    (l) =>
      undeclared.has(l.id) &&
      !pinnedLessons.has(l.id) &&
      !swapped.has(l.id) &&
      !frozenAt.has(l.id),
  );
  const secondOf = usableMerges(
    inputs.merges.filter((m) => m.groupId === g.id),
    new Map(stream.map((l) => [l.id, l])),
  );
  const seconds = new Set(secondOf.values());

  // Whole-slot anchors first, so an in-lesson anchor never lands on a slot a whole assessment takes.
  // Her dated ones come before the report anchors of the same use, so they land where the first pass put them.
  for (const use of ["whole", "in-lesson"] as const) {
    for (const item of dated) {
      const spec = item.assessment;
      if (!spec || spec.date === null || spec.slotUse !== use) continue;
      if (anchorOf.has(item.id)) continue;
      // behind her: carried from the previous plan as history, so it has a slot
      if (behindIds.has(item.id)) continue;
      const date = spec.date;
      const noSlot = () =>
        out.conflicts.push({
          kind: "assessment-no-slot",
          groupId: g.id,
          itemId: item.id,
          date,
        });
      if (date < today) {
        noSlot();
        continue;
      }
      const slot = usable.find(
        (s) =>
          s.date >= date &&
          (use === "in-lesson"
            ? !wholeReserved.has(s.key)
            : !reserved.has(s.key)),
      );
      if (!slot || daysBetween(date, slot.date) > ANCHOR_WINDOW_DAYS) {
        noSlot();
        continue;
      }
      anchorOf.set(item.id, slot);
      out.assessments.push({
        groupId: g.id,
        itemId: item.id,
        slotKey: slot.key,
        slotUse: use,
      });
      if (use === "whole") {
        reserved.add(slot.key);
        wholeReserved.add(slot.key);
      }
    }
    for (const a of anchors)
      if (a.slotUse === use && !frozenAnchor(a)) takeAnchor(a);
  }

  // Her edited spare lessons keep their slot (M2c). They come after every
  // anchor, so her dated assessments and the report anchors land where they
  // would without the edit, and only on a slot still free: two things never
  // share a slot. An edit inside the horizon, on a slot no longer usable, or
  // from the revision block on reserves nothing (a block lesson shows her edit by slot).
  const revision = revisionBlock(usable, inputs.revisionWeeks, firstExam);
  const blockStart = revision[0];
  const editedSlots = [...new Set(inputs.flexEdits.map((e) => e.slotKey))]
    .flatMap((k) => usableByKey.get(k) ?? [])
    .sort(bySlotOrder);
  for (const slot of editedSlots) {
    if (horizonEnd === null || slot.date <= horizonEnd) continue;
    if (blockStart && bySlotOrder(slot, blockStart) >= 0) continue;
    if (reserved.has(slot.key)) continue;
    reserved.add(slot.key);
    out.placements.push(placementOn(g.id, editedSpareId(slot.key), slot));
  }

  // The stream, in scheme order, with undated assessments where the scheme puts them.
  const entries: Entry[] = [];
  const itemsInOrder = inputs.items
    .filter((i) => i.track === g.track)
    .sort(byOrder);
  const streamIds = new Set(stream.map((l) => l.id));
  for (const item of itemsInOrder) {
    if (item.kind === "assessment") {
      const use = markers.get(item.id);
      // Planned and undated: it is ahead of her, wherever the scheme puts it.
      if (use) entries.push({ kind: "marker", item, use });
      continue;
    }
    for (const l of lessons.filter((x) => x.itemId === item.id)) {
      if (streamIds.has(l.id) && !seconds.has(l.id))
        entries.push({ kind: "lesson", lesson: l });
    }
  }
  return {
    group: g,
    out,
    usable,
    reserved,
    anchorOf,
    entries,
    secondOf,
    known,
    lessons,
    undeclared,
    taken: new Set(out.placements.map((x) => x.lessonId)),
    frozenAt,
    revision,
  };
}

function placementOn(
  groupId: GroupId,
  lessonId: LessonId,
  slot: Slot,
  extra: Partial<Placement> = {},
): Placement {
  return {
    groupId,
    lessonId,
    slotKey: slot.key,
    state: "planned",
    pinned: false,
    mergedInto: null,
    viaCover: slot.status === "cover",
    ...extra,
  };
}

/**
 * The group's revision block (spec appendix E): the last `weeks` Monday-to-Sunday
 * weeks that hold a usable slot, counted back from its last usable slot before
 * the plan's first official exam, or its last usable slot when there is none.
 */
function revisionBlock(
  usable: readonly Slot[],
  weeks: number,
  firstExam: IsoDate | null,
): Slot[] {
  if (!(weeks >= 1)) return [];
  const before = usable.filter((s) => firstExam === null || s.date < firstExam);
  const mondays = [...new Set(before.map((s) => mondayOf(s.date)))];
  const chosen = new Set(mondays.slice(-Math.floor(weeks)));
  return before.filter((s) => chosen.has(mondayOf(s.date)));
}

function checkpointsOf(
  items: readonly SowItem[],
  blocks: readonly TeachingBlock[],
  today: IsoDate,
): Checkpoint[] {
  const cps: Checkpoint[] = [];
  const seen = new Set<string>();
  for (const i of items) {
    const a = i.assessment;
    if (!a || a.date === null || a.status !== "planned" || a.date < today)
      continue;
    if (seen.has(i.id)) continue;
    seen.add(i.id);
    cps.push({
      id: `cp:${i.id}`,
      kind: "assessment",
      date: a.date,
      label: i.title === "" ? i.id : i.title,
      itemId: i.id,
    });
  }
  for (const b of blocks)
    if (b.to >= today)
      cps.push({
        id: `cp:block:${b.id}`,
        kind: "block-end",
        date: b.to,
        label: `End of block ${b.id}`,
        itemId: null,
      });
  return cps;
}

/** Each official exam, once per code (ids are random), from today. */
function examCheckpoints(
  exams: readonly ExternalExam[],
  today: IsoDate,
): Checkpoint[] {
  const seen = new Set<string>();
  const out: Checkpoint[] = [];
  for (const e of [...exams].sort(
    (a, b) => cmp(a.date, b.date) || cmp(a.code, b.code) || byId(a, b),
  )) {
    if (seen.has(e.code) || e.date < today) continue;
    seen.add(e.code);
    out.push({
      id: `cp:exam:${e.code}`,
      kind: "exam",
      date: e.date,
      label: `${e.code} ${e.title}`,
      itemId: null,
    });
  }
  return out;
}

/** The first index in `usable` that is not before the checkpoint, for this group. */
function boundaryOf(p: Prepared, cp: Checkpoint): number {
  const firstFrom = (test: (s: Slot) => boolean) => {
    const i = p.usable.findIndex(test);
    return i < 0 ? p.usable.length : i;
  };
  const byDate = () => firstFrom((s) => s.date >= cp.date);
  switch (cp.kind) {
    case "assessment": {
      const anchor = cp.itemId === null ? undefined : p.anchorOf.get(cp.itemId);
      return anchor ? p.usable.indexOf(anchor) : byDate();
    }
    case "block-end":
      return firstFrom((s) => s.date > cp.date);
    case "revision": {
      const first = p.revision[0];
      return first ? p.usable.indexOf(first) : byDate();
    }
    case "exam":
      return byDate();
  }
}

/** Each checkpoint's window for one group: its free slots after the previous boundary and before this one. */
function windowsOf(
  p: Prepared,
  checkpoints: readonly Checkpoint[],
  final: number,
): Map<string, SlotKey[]> {
  const out = new Map<string, SlotKey[]>();
  const finalCp = checkpoints[final];
  const horizon = finalCp ? boundaryOf(p, finalCp) : p.usable.length;
  const block = new Set(p.revision.map((s) => s.key));
  let start = 0;
  for (const [k, cp] of checkpoints.entries()) {
    let end = Math.max(start, boundaryOf(p, cp));
    if (k <= final) end = Math.min(end, Math.max(start, horizon));
    out.set(
      cp.id,
      p.usable
        .slice(start, end)
        .filter((s) => !p.reserved.has(s.key) && !block.has(s.key))
        .map((s) => s.key),
    );
    start = end;
  }
  return out;
}

/** Plans one pace set (the groups of one track) and writes the result into each group's plan. */
function planPaceSet(
  set: Prepared[],
  track: "core" | "hl",
  inputs: PlanInputs,
  checkpoints: readonly Checkpoint[],
  extras: ReadonlyMap<string, number>,
): void {
  const canonical = expandLessons(inputs.items, [], "", track, extras);
  const trackItems = inputs.items
    .filter((i) => i.track === track)
    .sort(byOrder);
  const final = finalContentIndex(checkpoints);
  const windows = new Map(
    set.map((p) => [p.group.id, windowsOf(p, checkpoints, final)]),
  );
  const toStream = (e: Entry): StreamEntry | null =>
    e.kind === "lesson"
      ? e.lesson
      : e.use === "whole"
        ? { kind: "assessment", id: e.item.id, itemId: e.item.id }
        : null;
  const streams: Record<GroupId, StreamEntry[]> = {};
  for (const p of set)
    streams[p.group.id] = p.entries.flatMap((e): StreamEntry[] => {
      const s = toStream(e);
      if (s === null) return [];
      if (s.kind === "assessment") return [s];
      // a merged pair names its second lesson, so her hold from it holds the pair
      const second = p.secondOf.get(s.id);
      return [second === undefined ? s : { ...s, second }];
    });

  // Her pace holds (M3): at a hold's checkpoint, every lesson from its first
  // deferred lesson on, in the course's own order (item, then lesson number),
  // is deferred for every group of the track. A hold naming a lesson no group
  // has defers nothing.
  const itemRank = new Map(trackItems.map((i, n) => [i.id, n]));
  const everyLesson = [...canonical, ...set.flatMap((p) => p.lessons)];
  const deferredAt = (cp: Checkpoint): Set<LessonId> => {
    const out = new Set<LessonId>();
    for (const h of inputs.holds) {
      if (h.checkpointId !== cp.id) continue;
      const from = everyLesson.find((l) => l.id === h.firstDeferredLessonId);
      const fromRank = from ? itemRank.get(from.itemId) : undefined;
      if (!from || fromRank === undefined) continue;
      for (const l of everyLesson) {
        const r = itemRank.get(l.itemId) ?? -1;
        if (r > fromRank || (r === fromRank && l.index >= from.index))
          out.add(l.id);
      }
    }
    return out;
  };

  const plans: WindowPlan[] =
    checkpoints.length === 0
      ? []
      : planWindows({
          groups: set.map((p) => p.group),
          checkpoints,
          streams,
          windowSlots: (g, cp) => windows.get(g)?.get(cp.id) ?? [],
          requiredBefore: (cp) => {
            const at = trackItems.findIndex((i) => i.id === cp.itemId);
            const deferred = deferredAt(cp);
            if (cp.kind !== "assessment" || at < 0)
              return { items: new Set(), deferred };
            return {
              items: new Set(trackItems.slice(0, at).map((i) => i.id)),
              deferred,
            };
          },
          canonical,
          itemOrder: trackItems.map((i) => i.id),
        });

  for (const p of set) {
    const g = p.group.id;
    const slotOf = new Map(p.usable.map((s) => [s.key, s]));
    const entryOf = new Map<string, Entry>();
    for (const e of p.entries)
      if (e.kind === "lesson") entryOf.set(e.lesson.id, e);
      else if (e.use === "whole") entryOf.set(e.item.id, e);
    const withSecond = (id: LessonId) => withSecondOf(p, id);
    const flex = spareMaker(p);
    const placeEntry = (id: string, slot: Slot) => {
      const e = entryOf.get(id);
      if (e) placeEntryOn(p, e, slot);
    };

    if (checkpoints.length === 0) {
      // No checkpoint at all: the stream fills the free slots, with no spare lessons.
      const free = p.usable.filter((s) => !p.reserved.has(s.key));
      const costly = p.entries.filter((e) => toStream(e) !== null);
      for (const [i, e] of costly.entries()) {
        const slot = free[i];
        const id = e.kind === "lesson" ? e.lesson.id : e.item.id;
        if (slot) placeEntry(id, slot);
      }
      const left = costly
        .slice(free.length)
        .flatMap((e) => (e.kind === "lesson" ? withSecond(e.lesson.id) : []));
      if (left.length > 0)
        p.out.overflow.push({
          checkpointId: null,
          groupId: g,
          lessonIds: left,
        });
    }

    for (const plan of plans) {
      const w = plan.perGroup[g];
      if (!w) continue;
      const slots = w.slots.flatMap((k) => slotOf.get(k) ?? []);
      for (const [i, id] of [...w.required, ...w.broughtForward].entries()) {
        const slot = slots[i];
        if (slot) placeEntry(id, slot);
      }
      for (const slot of slots.slice(slots.length - w.spare))
        flex(plan.checkpoint.id, slot);
      for (const id of w.absorbed)
        for (const lessonId of withSecond(id))
          p.out.absorbed.push({
            groupId: g,
            lessonId,
            checkpointId: plan.checkpoint.id,
          });
      const short = w.short.flatMap((id) =>
        entryOf.get(id)?.kind === "lesson" ? withSecond(id) : [],
      );
      if (short.length > 0)
        p.out.overflow.push({
          checkpointId: plan.checkpoint.id,
          groupId: g,
          lessonIds: short,
        });
    }
    finishGroup(p, inputs, flex);
  }
}

/** A lesson and, when it is the first of a merged pair, the lesson merged into it. */
function withSecondOf(p: Prepared, id: LessonId): LessonId[] {
  const second = p.secondOf.get(id);
  return second ? [id, second] : [id];
}

type Spare = (
  checkpointId: string,
  slot: Slot,
  extra?: Partial<Placement>,
) => void;

/** Places the group's spare lessons, `flex:${g}:${checkpointId}#n`, numbered from 1 per checkpoint, never reusing a lesson id it has. */
function spareMaker(p: Prepared): Spare {
  const g = p.group.id;
  const flexCount = new Map<string, number>();
  return (checkpointId, slot, extra = {}) => {
    let n = flexCount.get(checkpointId) ?? 0;
    let id: LessonId;
    do {
      n += 1;
      id = `flex:${g}:${checkpointId}#${n}`;
    } while (p.taken.has(id));
    flexCount.set(checkpointId, n);
    p.taken.add(id);
    p.out.placements.push(placementOn(g, id, slot, extra));
  };
}

/** Places one stream entry on a slot: a lesson (with its merged second), or an undated whole-slot assessment. */
function placeEntryOn(p: Prepared, e: Entry, slot: Slot): void {
  const g = p.group.id;
  if (e.kind === "marker") {
    p.out.assessments.push({
      groupId: g,
      itemId: e.item.id,
      slotKey: slot.key,
      slotUse: "whole",
    });
    return;
  }
  p.out.placements.push(placementOn(g, e.lesson.id, slot));
  const second = p.secondOf.get(e.lesson.id);
  if (second)
    p.out.placements.push(
      placementOn(g, second, slot, { mergedInto: e.lesson.id }),
    );
}

/** After a group's windows: its revision block, in-lesson assessments and not-after deadlines. */
function finishGroup(p: Prepared, inputs: PlanInputs, flex: Spare): void {
  // The revision block follows the spare lessons before it, under the same
  // checkpoint: the ones dated from perGroupDate on are the revision lessons,
  // and only they carry purpose `revision`.
  for (const slot of p.revision)
    if (!p.reserved.has(slot.key))
      flex(REVISION_ID, slot, { purpose: "revision" });

  attachInLessonMarkers(p, inputs.today);
  checkNotAfter(p, inputs);
}

/**
 * Plans the one HL group of a course with one core group (M4): the HL fill
 * (`planHlSet`) takes the place of the pace line and the window loop, on the
 * core group's plan. Its entries go on their slots, its empty slots are spare
 * lessons, and HL lessons it never placed are overflow at the final content
 * checkpoint (`checkpointId` null without checkpoints). In-lesson assessments
 * attach in the fill's order.
 */
function planHlGroup(
  p: Prepared,
  core: { group: Group; out: GroupPlan },
  inputs: PlanInputs,
  checkpoints: readonly Checkpoint[],
): void {
  const final = finalContentIndex(checkpoints);
  const fill = planHlSet(
    p,
    core,
    inputs,
    checkpoints,
    windowsOf(p, checkpoints, final),
  );
  const flex = spareMaker(p);
  for (const { slot, checkpointId, entry } of fill.slots)
    if (entry) placeEntryOn(p, entry, slot);
    else if (checkpointId !== null) flex(checkpointId, slot);
  const left = fill.unplaced.flatMap((e) =>
    e.kind === "lesson" ? withSecondOf(p, e.lesson.id) : [],
  );
  if (left.length > 0)
    p.out.overflow.push({
      checkpointId: checkpoints[final]?.id ?? null,
      groupId: p.group.id,
      lessonIds: left,
    });
  p.out.conflicts.push(...fill.conflicts);
  p.entries = fill.order;
  finishGroup(p, inputs, flex);
}

/**
 * The checkpoints one track plans against: the course's, without the dated
 * assessments of the other track (M4 pre-flight finding 21), so an HL mock
 * does not rename the core groups' spare lessons. The snapshot keeps them all.
 */
function trackCheckpoints(
  checkpoints: readonly Checkpoint[],
  track: "core" | "hl",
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

/**
 * Undated in-lesson assessments sit in the lesson before them, or the first
 * lesson after when nothing comes before. After content that is never placed,
 * there is no lesson before them: that is a conflict.
 */
function attachInLessonMarkers(p: Prepared, today: IsoDate): void {
  const g = p.group.id;
  const slotOfLesson = new Map<LessonId, SlotKey>();
  for (const x of p.out.placements)
    if (x.slotKey !== null && !x.pinned)
      slotOfLesson.set(x.lessonId, x.slotKey);
  const placedWhole = new Set(p.out.assessments.map((a) => a.itemId));
  const noSlotToday = (item: SowItem) =>
    p.out.conflicts.push({
      kind: "assessment-no-slot",
      groupId: g,
      itemId: item.id,
      date: today,
    });
  let lastSlot: SlotKey | null = null;
  let unplaced = false;
  const waiting: SowItem[] = [];
  for (const e of p.entries) {
    if (e.kind === "lesson") {
      const slot = slotOfLesson.get(e.lesson.id);
      if (!slot) {
        unplaced = true;
        continue;
      }
      lastSlot = slot;
      for (const item of waiting.splice(0))
        p.out.assessments.push({
          groupId: g,
          itemId: item.id,
          slotKey: slot,
          slotUse: "in-lesson",
        });
    } else if (e.use === "whole") {
      if (!placedWhole.has(e.item.id)) noSlotToday(e.item);
    } else if (unplaced) noSlotToday(e.item);
    else if (lastSlot)
      p.out.assessments.push({
        groupId: g,
        itemId: e.item.id,
        slotKey: lastSlot,
        slotUse: "in-lesson",
      });
    else waiting.push(e.item);
  }
  for (const item of waiting) noSlotToday(item);
}

/** Not-after deadlines are checked against where the lessons landed; nothing is reordered for them. */
function checkNotAfter(p: Prepared, inputs: PlanInputs): void {
  const g = p.group.id;
  const dateOf = new Map<LessonId, IsoDate>();
  const slotDate = new Map(p.usable.map((s) => [s.key, s.date]));
  for (const x of p.out.placements) {
    const date = x.slotKey ? slotDate.get(x.slotKey) : undefined;
    if (date) dateOf.set(x.lessonId, date);
  }
  const notAfter = inputs.pins
    .filter((x) => x.groupId === g && x.kind === "not-after")
    .sort(byId);
  for (const pin of notAfter) {
    if (pin.kind !== "not-after") continue;
    if (!p.known.has(pin.lessonId)) {
      p.out.conflicts.push({
        kind: "pin-lesson-unknown",
        pinId: pin.id,
        groupId: g,
        lessonId: pin.lessonId,
        slotKey: null,
      });
      continue;
    }
    // A deadline on a lesson already taught is moot.
    if (!p.undeclared.has(pin.lessonId)) continue;
    const plannedDate = dateOf.get(pin.lessonId) ?? null;
    if (plannedDate === null || plannedDate > pin.date)
      p.out.conflicts.push({
        kind: "not-after-missed",
        pinId: pin.id,
        groupId: g,
        lessonId: pin.lessonId,
        date: pin.date,
        plannedDate,
      });
  }
}

/** What a pass needs from the drafting step. */
interface Drafting {
  anchors: readonly ReportAnchor[];
  /** Her items linked to a report: never markers when drafting is on. */
  linked: ReadonlySet<string>;
}

const conflictKey = (c: Conflict): string[] => [
  "groupId" in c ? c.groupId : "",
  c.kind,
  "itemId" in c ? c.itemId : "",
  "lessonId" in c ? c.lessonId : "",
  "pinId" in c ? c.pinId : "",
  "holdId" in c ? c.holdId : "",
];
const byKeys = (a: string[], b: string[]) => {
  for (let i = 0; i < a.length; i++) {
    const d = cmp(a[i] ?? "", b[i] ?? "");
    if (d !== 0) return d;
  }
  return 0;
};

/**
 * One sequencing pass, with the report anchors the drafting step chose (none in
 * the first pass) and the extra lessons of each item (M2c; none but in the spread).
 */
function sequencePass(
  inputs: PlanInputs,
  anchors: readonly ReportAnchor[],
  extras: ReadonlyMap<string, number>,
): PlanSnapshot {
  const drafting: Drafting = {
    anchors,
    linked: draftingOn(inputs) ? linkedItemIds(inputs) : new Set(),
  };
  const groups = [...inputs.groups]
    .filter((g) => g.courseId === inputs.courseId)
    .sort(byId);
  const ours = new Set(groups.map((g) => g.id));
  const exams = inputs.exams.filter((e) => e.groupIds.some((g) => ours.has(g)));
  const cutoffs = examCutoffs(exams);
  const firstExam = exams.map((e) => e.date).sort()[0] ?? null;
  const latestExam =
    exams
      .map((e) => e.date)
      .sort()
      .at(-1) ?? null;

  const horizonEnd = freezeHorizonEnd(
    inputs.today,
    inputs.slots.filter((s) => ours.has(s.groupId)),
  );
  const results = groups.map((g) =>
    prepareGroup(
      g,
      inputs,
      cutoffs.get(g.id) ?? null,
      horizonEnd,
      drafting,
      firstExam,
      extras,
    ),
  );
  const prepared = results.filter((r): r is Prepared => "group" in r);

  const checkpoints = checkpointsOf(inputs.items, inputs.blocks, inputs.today)
    .concat(examCheckpoints(exams, inputs.today))
    .filter(
      (c) => c.kind === "exam" || latestExam === null || c.date <= latestExam,
    );
  const perGroupDate: Record<GroupId, IsoDate> = {};
  for (const p of prepared) {
    const first = p.revision[0];
    if (first) perGroupDate[p.group.id] = first.date;
  }
  const revisionDates = Object.values(perGroupDate).sort();
  if (revisionDates[0] !== undefined)
    checkpoints.push({
      id: REVISION_ID,
      kind: "revision",
      date: revisionDates[0],
      label: "Before revision",
      itemId: null,
      perGroupDate,
    });
  checkpoints.sort(byCheckpointOrder);

  // The core track first: with one core group and one HL group, the HL group
  // is filled from the core group's plan (M4); otherwise each track is a pace set.
  const coreGroups = groups.filter((g) => g.track === "core");
  const hlGroups = groups.filter((g) => g.track === "hl");
  for (const track of ["core", "hl"] as const) {
    const set = prepared.filter((p) => p.group.track === track);
    const cps = trackCheckpoints(checkpoints, track, inputs.items);
    const [coreGroup] = coreGroups;
    const [hl] = set;
    const coreResult = coreGroup ? results[groups.indexOf(coreGroup)] : null;
    if (
      track === "hl" &&
      coreGroups.length === 1 &&
      hlGroups.length === 1 &&
      hl &&
      coreGroup &&
      coreResult
    )
      planHlGroup(
        hl,
        {
          group: coreGroup,
          out: "group" in coreResult ? coreResult.out : coreResult,
        },
        inputs,
        cps,
      );
    else if (set.length > 0) planPaceSet(set, track, inputs, cps, extras);
  }

  const plans = results.map((r) => ("group" in r ? r.out : r));
  // A pace hold from a lesson no group has holds nothing back: reported once (M3).
  const anyLesson = new Set(
    [
      ...groups.flatMap((g) =>
        expandLessons(inputs.items, inputs.overrides, g.id, g.track, extras),
      ),
      ...(["core", "hl"] as const).flatMap((t) =>
        expandLessons(inputs.items, [], "", t, extras),
      ),
    ].map((l) => l.id),
  );
  const holdConflicts: Conflict[] = [...inputs.holds]
    .sort(byId)
    .filter((h) => !anyLesson.has(h.firstDeferredLessonId))
    .map((h) => ({
      kind: "hold-lesson-unknown",
      holdId: h.id,
      lessonId: h.firstDeferredLessonId,
    }));
  const cpIndex = new Map(checkpoints.map((c, i) => [c.id, i]));
  const atCheckpoint = (o: Overflow) =>
    o.checkpointId === null
      ? checkpoints.length
      : (cpIndex.get(o.checkpointId) ?? checkpoints.length);
  return {
    courseId: inputs.courseId,
    today: inputs.today,
    placements: plans
      .flatMap((p) => p.placements)
      .sort(
        (a, b) =>
          cmp(a.groupId, b.groupId) ||
          cmp(a.slotKey ?? "", b.slotKey ?? "") ||
          cmp(a.lessonId, b.lessonId),
      ),
    assessments: plans
      .flatMap((p) => p.assessments)
      .sort((a, b) => cmp(a.groupId, b.groupId) || cmp(a.itemId, b.itemId)),
    checkpoints,
    overflow: plans
      .flatMap((p) => p.overflow)
      .sort(
        (a, b) =>
          cmp(a.groupId, b.groupId) || atCheckpoint(a) - atCheckpoint(b),
      ),
    absorbed: plans
      .flatMap((p) => p.absorbed)
      .sort((a, b) => cmp(a.groupId, b.groupId) || cmp(a.lessonId, b.lessonId)),
    conflicts: [...plans.flatMap((p) => p.conflicts), ...holdConflicts].sort(
      (a, b) => byKeys(conflictKey(a), conflictKey(b)),
    ),
    // set by the spread (`spreadExtras`), after the passes
    spread: null,
  };
}

const NO_EXTRAS: ReadonlyMap<string, number> = new Map();

/**
 * The spread of extra lessons (M2c, Contract corrections 3 to 5 and 10), after
 * the M2b passes. `p0` is the plan without extras of its own: taught and frozen
 * extras are carried in it like any history. A listed item that has started for
 * any group (declared, history, or frozen from the head) keeps the head's count
 * of extras. Task 4.2b: the head's extras of the other listed items are kept
 * too (up to her row's cap, and while her buffer is the head's), unless they
 * make a group late (held back or dropped, lowest priority first). New extras
 * are then tried one at a time in `fillOrder`, after the head's occurrences,
 * each a sequencer pass, and each kept only if no group becomes newly late
 * compared with the plan with every kept extra (`ref`, the plan with only the
 * started items' extras, when nothing is carried). A held-back extra spends no
 * budget, the budget counts every kept extra, and the walk stops when it is
 * spent. The head's held-back entries stay for an item that has started, or
 * that the walk did not try, while the item that guards them is still hers.
 *
 * Off (no spread, or no locked rows): `p0` as it is, so future extras go and
 * taught and frozen ones stay; its summary names those (kept, with the count
 * the plan holds and the head's reason), or is null when there are none.
 */
function spreadExtras(
  inputs: PlanInputs,
  anchors: readonly ReportAnchor[],
  p0: PlanSnapshot,
  unchanged = false,
): PlanSnapshot {
  const ours = new Set(
    inputs.groups
      .filter((g) => g.courseId === inputs.courseId)
      .map((g) => g.id),
  );
  const horizonEnd = freezeHorizonEnd(
    inputs.today,
    inputs.slots.filter((s) => ours.has(s.groupId)),
  );
  const started = startedItems(p0, inputs.previous, horizonEnd);
  const inScheme = new Set(inputs.items.map((i) => i.id));
  // only items still in the scheme
  const kept = new Map(
    [...keptExtras(inputs.previous, started)].filter(([id]) =>
      inScheme.has(id),
    ),
  );
  const rows = inputs.spread?.rows ?? [];
  if (rows.length === 0) {
    const carried = new Map<string, Set<number>>();
    for (const p of p0.placements) {
      const x = parseLessonId(p.lessonId);
      if (x.kind !== "extra") continue;
      const set = carried.get(x.itemId) ?? new Set<number>();
      set.add(x.n);
      carried.set(x.itemId, set);
    }
    if (carried.size === 0) return { ...p0, spread: null };
    const counts = new Map(
      [...carried].map(([id, set]) => [id, set.size] as const),
    );
    return {
      ...p0,
      spread: {
        ...spreadSummary({
          inputs,
          last: p0,
          horizonEnd,
          budget: 0,
          extras: counts,
          kept: counts,
          held: [],
        }),
        // off gives no extras at all, so there is no buffer to warn about
        belowBuffer: [],
      },
    };
  }

  const ref = kept.size === 0 ? p0 : sequencePass(inputs, anchors, kept);
  const order = fillOrder(rows, inputs.items, started);
  // The head's extras of items that have not started are kept (4.2b ruling),
  // up to her row's cap: the first occurrences of each item in `order`. Not
  // after she changes her buffer: that edit re-walks them, as before.
  const headBuffer = inputs.previous
    ? spreadOf(inputs.previous)?.buffer
    : undefined;
  const carrying =
    inputs.previous !== null && headBuffer === (inputs.spread?.buffer ?? 0);
  const inHead = carrying
    ? keptExtras(inputs.previous, inScheme)
    : new Map<string, number>();
  const carried: string[] = [];
  const seen = new Map<string, number>();
  for (const itemId of order) {
    const n = seen.get(itemId) ?? 0;
    seen.set(itemId, n + 1);
    if (n < (inHead.get(itemId) ?? 0)) carried.push(itemId);
  }
  const add = (m: Map<string, number>, itemId: string, by: number) => {
    const n = (m.get(itemId) ?? 0) + by;
    if (n > 0) m.set(itemId, n);
    else m.delete(itemId);
  };
  let given = new Map(kept);
  for (const itemId of carried) add(given, itemId, 1);
  let last = ref;
  const held: HeldTry[] = [];
  // Nothing real changed since the head (`unchanged`, by `realInputsKey`):
  // the head's extras and held-back entries stand as they are.
  if (unchanged && carrying) {
    const plan = given.size === 0 ? p0 : sequencePass(inputs, anchors, given);
    const { budget } = spreadBudget({
      base: p0,
      inputs,
      horizonEnd,
      kept: given,
    });
    return {
      ...plan,
      spread: spreadSummary({
        inputs,
        last: plan,
        horizonEnd,
        budget,
        extras: given,
        kept,
        pushing: given,
        held: [],
        keptHeld: (
          spreadOf(inputs.previous as PlanSnapshot)?.heldBack ?? []
        ).filter(
          (h) => inScheme.has(h.itemId) && guardStands(h.guard, inputs.items),
        ),
      }),
    };
  }
  // Kept unless they make a group late: newly late both against the head (so
  // only a real change counts, not days passing) and against `ref` (so it is
  // the extras' doing, not the change's own). All together first; if that is
  // late, they are added back one at a time in priority order, so lateness
  // falls on the lowest priority extras that cause it: each held back with the
  // reason, or dropped when the guard is the final content checkpoint
  // (content would no longer fit before it).
  const lateBoth = (p: PlanSnapshot) =>
    inputs.previous !== null &&
    newlyLate({ trial: p, ref: inputs.previous, inputs }) !== null
      ? newlyLate({ trial: p, ref, inputs })
      : null;
  if (carried.length > 0) {
    const all = sequencePass(inputs, anchors, given);
    if (lateBoth(all) === null) last = all;
    else {
      given = new Map(kept);
      for (const itemId of carried) {
        const trial = new Map(given);
        add(trial, itemId, 1);
        const p = sequencePass(inputs, anchors, trial);
        const late = lateBoth(p);
        if (late !== null) {
          if (!isFinalContent(late, p)) held.push({ itemId, guard: late });
          continue;
        }
        given = trial;
        last = p;
      }
    }
  }
  const keptAll = new Map(given);
  // New extras are judged against the plan with every kept extra, which does
  // not change as days pass (with no head it is `ref`).
  const refKept = last;
  // New extras come only from the budget left after every kept extra.
  const { budget } = spreadBudget({
    base: p0,
    inputs,
    horizonEnd,
    kept: keptAll,
  });
  let spent = 0;
  const tried = new Map<string, number>();
  const walked = new Set<string>();
  for (const itemId of order) {
    const n = tried.get(itemId) ?? 0;
    tried.set(itemId, n + 1);
    // the head's occurrences were kept, held back or dropped above
    if (n < (inHead.get(itemId) ?? 0)) continue;
    if (spent >= budget) break;
    walked.add(itemId);
    const trial = new Map(given);
    add(trial, itemId, 1);
    const p = sequencePass(inputs, anchors, trial);
    const late = newlyLate({ trial: p, ref: refKept, inputs });
    if (late) {
      held.push({ itemId, guard: late });
      continue;
    }
    given = trial;
    spent += 1;
    last = p;
  }
  // The head's held-back entries stay, while the assessment or report item
  // that guards them is still hers: a started item's, as it keeps its count,
  // and a listed item's that this walk did not try (its budget ran out first)
  // nor held back again.
  const heldNow = new Set(held.map((h) => h.itemId));
  const listed = new Set(order);
  const keptHeld = (
    inputs.previous ? (spreadOf(inputs.previous)?.heldBack ?? []) : []
  ).filter(
    (h) =>
      inScheme.has(h.itemId) &&
      guardStands(h.guard, inputs.items) &&
      (started.has(h.itemId) ||
        (listed.has(h.itemId) &&
          !walked.has(h.itemId) &&
          !heldNow.has(h.itemId))),
  );
  return {
    ...last,
    spread: spreadSummary({
      inputs,
      last,
      horizonEnd,
      budget,
      extras: given,
      kept,
      pushing: keptAll,
      held,
      keptHeld,
    }),
  };
}

/** Whether `late` is the final content checkpoint itself (content no longer fits before it). */
function isFinalContent(late: LateGuard, p: PlanSnapshot): boolean {
  const checkpoints = [...p.checkpoints].sort(byCheckpointOrder);
  const cp = checkpoints[finalContentIndex(checkpoints)];
  return (
    cp !== undefined &&
    late.kind === cp.kind &&
    late.label === cp.label &&
    late.date === cp.date
  );
}

/**
 * Plans every group of the course. Each group's history, slot pins and dated
 * assessments are fixed first, in its own slots. Then the groups of one track
 * are planned together on the pace line (`planWindows`), checkpoint by
 * checkpoint: assessments, block ends, the revision block and the official
 * exams. Slots in a group's revision block, and in windows after the final
 * content checkpoint, are spare lessons; slots from a group's last official
 * exam on, and after the last checkpoint, hold nothing. The output does not
 * depend on the order of the input arrays.
 *
 * With her assessment rule on (M2b, ADR-017) it makes two passes. The first,
 * without drafts, decides which of her assessments count for each report
 * (`draftAssessments`). In the second, each whole-lesson draft, and each of
 * her items linked to a report, is an anchor in its group's own lesson. The
 * snapshot's `drafts` are the drafts behind her (history, never rewritten),
 * then the frozen and new ones. With the rule off, one pass as before; the
 * drafts already behind her are kept.
 *
 * Then the spread (M2c, `spreadExtras`) gives spare lessons to her locked
 * "Needs more time" list, on the passes' anchors. Drafting stays on the passes
 * without extras; only the drafts' covers are worked out on the final plan.
 *
 * Her decisions after a disruption (M3): a cover slot is used with cover
 * (`viaCover`, a frozen lesson on it too) unless she marks it lost (then it is
 * a cancelled slot) or swaps another lesson into it (placed there with cover,
 * not pinned; a swap that cannot be honoured is `swap-unavailable` and the
 * slot is kept). A lesson set as homework takes no slot and counts as
 * delivered. A pace hold defers lessons past its checkpoint (`planWindows`).
 *
 * IB (M4): with one core group and one HL group, the HL group is not on the
 * pace line. After the core track is planned, the HL fill (`planHlSet`) takes
 * its slots in order with the first topic in her HL order that is eligible on
 * that date in the core group's plan; her pins and frozen HL lessons that are
 * not eligible are `hl-prerequisite` conflicts. Each track plans against the
 * course's checkpoints without the other track's dated assessments.
 */
export function explainDrafts(given: PlanInputs): {
  snapshot: PlanSnapshot;
  reports: ReportOutcome[];
} {
  const inputs = withLostSlots(given);
  const ours = new Set(
    inputs.groups
      .filter((g) => g.courseId === inputs.courseId)
      .map((g) => g.id),
  );
  const mine = inputs.slots.filter((s) => ours.has(s.groupId));
  const carried = carryDrafts({
    previous: inputs.previous,
    today: inputs.today,
    horizonEnd: freezeHorizonEnd(inputs.today, mine),
    usable: new Set(
      mine
        .filter((s) => s.status === "open" && s.date >= inputs.today)
        .map((s) => s.key),
    ),
    log: inputs.log,
  });
  // A key of the inputs that can really change the plan (Task 4.2b): while it
  // is the head's, the head's report match and spread decisions stand.
  const inputsKey = realInputsKey(inputs);
  const unchanged = inputs.previous?.reportMatch?.inputs === inputsKey;
  if (!draftingOn(inputs)) {
    const snapshot = spreadExtras(
      inputs,
      [],
      sequencePass(inputs, [], NO_EXTRAS),
      unchanged,
    );
    // with the spread on, the plan still carries the key
    const spreadOn = (inputs.spread?.rows.length ?? 0) > 0;
    return {
      snapshot: {
        ...snapshot,
        drafts: sortDrafts(carried.history),
        ...(spreadOn
          ? {
              reportMatch: {
                extras: {},
                periods: "[]",
                inputs: inputsKey,
                entries: [],
              },
            }
          : {}),
      },
      reports: [],
    };
  }
  const firstPass = sequencePass(inputs, [], NO_EXTRAS);
  // Report matching (and which slots her assessments hold for the drafts)
  // reads a pass without drafts but with extra lessons: the matching basis
  // (Task 4.2b). The plan carries its report match and the basis it was made
  // on. While nothing real changed the head's match stands (`matchReports`).
  // After a real change, each of her assessments keeps its match unless its
  // spec changed or its lesson moved (the plan no longer places it where the
  // head did): those are matched afresh, in one more run on the head's basis.
  // With no head, or a head stored before the match was carried, the basis
  // starts empty (the first pass); when the plan's extras place her undated
  // assessments elsewhere, the run is made again on them, at most four runs.
  // The basis stored is always the one the stored match was made on.
  const inSchemeIds = new Set(inputs.items.map((i) => i.id));
  const headMatch = inputs.previous?.reportMatch;
  const run = (
    basis: ReadonlyMap<string, number>,
    afresh: ReadonlySet<string> = new Set(),
  ) => {
    const matching =
      basis.size === 0 ? firstPass : sequencePass(inputs, [], basis);
    const result = draftAssessments(inputs, firstPass, carried, matching, {
      extras: basis,
      previous: headMatch,
      inputs: inputsKey,
      afresh,
    });
    const plan = spreadExtras(
      inputs,
      result.anchors,
      sequencePass(inputs, result.anchors, NO_EXTRAS),
      unchanged,
    );
    return { matching, result, plan };
  };
  const extrasOf = (s: PlanSnapshot) =>
    new Map((spreadOf(s)?.given ?? []).map((g) => [g.itemId, g.extras]));
  const placedAt = (s: PlanSnapshot) =>
    new Map(
      s.assessments.map((a) => [`${a.groupId}\u0000${a.itemId}`, a.slotKey]),
    );
  let basis: ReadonlyMap<string, number> = new Map(
    Object.entries(headMatch?.extras ?? {}).filter(([id]) =>
      inSchemeIds.has(id),
    ),
  );
  let { matching, result, plan } = run(basis);
  if (headMatch !== undefined && !unchanged) {
    // a real change: match afresh only the assessments whose lesson moved
    const now = placedAt(plan);
    const moved = new Set(
      headMatch.entries
        .filter(
          (e) =>
            (now.get(`${e.groupId}\u0000${e.itemId}`) ?? null) !== e.slotKey,
        )
        .map((e) => `${e.groupId}\u0000${e.itemId}`),
    );
    if (moved.size > 0) ({ matching, result, plan } = run(basis, moved));
  } else if (headMatch === undefined) {
    for (let runs = 1; runs < 4; runs++) {
      const planExtras = extrasOf(plan);
      if (sameCounts(planExtras, basis)) break;
      const next =
        planExtras.size === 0
          ? firstPass
          : sequencePass(inputs, [], planExtras);
      // the plan's extras date her undated assessments as the basis did
      if (
        sameCounts(
          undatedPlacements(inputs, next),
          undatedPlacements(inputs, matching),
        )
      )
        break;
      basis = planExtras;
      ({ matching, result, plan } = run(basis));
    }
  }
  if (result.reportMatch) {
    const at = placedAt(plan);
    result.reportMatch = {
      ...result.reportMatch,
      // the basis this match was made on, and where the plan places each one
      extras: Object.fromEntries(
        [...basis].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      ),
      entries: result.reportMatch.entries.map((e) => ({
        ...e,
        slotKey: at.get(`${e.groupId}\u0000${e.itemId}`) ?? null,
      })),
    };
  }
  const drafts = draftCovers({
    inputs,
    firstPass,
    plan,
    matching,
    drafts: [
      ...carried.history,
      ...result.anchors.flatMap((a) => (a.draft ? [a.draft] : [])),
    ],
  });
  return {
    snapshot: {
      ...plan,
      conflicts: [...plan.conflicts, ...result.conflicts].sort((a, b) =>
        byKeys(conflictKey(a), conflictKey(b)),
      ),
      drafts: sortDrafts(drafts),
      ...(result.reportMatch ? { reportMatch: result.reportMatch } : {}),
    },
    reports: result.reports,
  };
}

/** Whether two maps hold the same keys with the same values. */
function sameCounts<V>(
  a: ReadonlyMap<string, V>,
  b: ReadonlyMap<string, V>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

export function sequence(inputs: PlanInputs): PlanSnapshot {
  return explainDrafts(inputs).snapshot;
}
