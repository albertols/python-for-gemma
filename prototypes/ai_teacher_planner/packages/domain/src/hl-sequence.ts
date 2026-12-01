import { isDelivered } from "./history.ts";
import { coreFinishOf, eligibleAt } from "./hl.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import { finalContentIndex } from "./pace.ts";
import type { Checkpoint, Conflict, PlanInputs } from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import type { Entry, GroupPlan, Prepared } from "./sequence.ts";
import type { Slot, SlotKey } from "./slots.ts";
import type { Group } from "./timetable.ts";

/**
 * What the HL fill decided for one HL group (M4, spec 10.10). The sequencer
 * places it: an entry on its slot, a spare lesson under the window's
 * checkpoint, the never-placed lessons as overflow at the final content
 * checkpoint.
 */
export interface HlFill {
  /**
   * Every slot of the group's windows, in slot order: the entry the fill put
   * there, or null for a spare lesson, under the checkpoint whose window holds
   * the slot (null when the plan has no checkpoints: then no spare lesson).
   */
  slots: { slot: Slot; checkpointId: string | null; entry: Entry | null }[];
  /** Lesson entries never placed, in her HL order. */
  unplaced: Entry[];
  /**
   * The group's entries in the order the fill took them (an in-lesson
   * assessment once every HL entry before it in her order is placed), then
   * the rest in her order: what `attachInLessonMarkers` reads.
   */
  order: Entry[];
  /** `hl-prerequisite` for her slot pins and frozen lessons not eligible on their slot. */
  conflicts: Conflict[];
}

/** One topic of her HL order (its lesson entries), or one undated whole-slot assessment. */
interface Unit {
  itemId: string;
  marker: boolean;
  queue: Entry[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || cmp(a.id, b.id);

/** Date and period inside a slot key (`group|date|period`); a past slot may not be in the usable slots. */
function keyParts(key: SlotKey): { date: string; period: number } {
  const [, date = "", period = "0"] = key.split("|");
  return { date, period: Number(period) };
}

/**
 * The HL fill (M4 pre-flight finding 4), for a course with exactly one core
 * group and one HL group. The core group is planned first; its placements
 * give each core item's finish (`coreFinishOf`). Then the HL group's slots,
 * from `windows` (each checkpoint's free slots: reserved slots and the
 * revision block are not in them), are taken in slot order up to the final
 * content checkpoint. At each slot:
 * - the item in progress continues if it has lessons left and is still
 *   eligible. At the first slot the item in progress is the item of the
 *   latest HL lesson before it among her history (delivered or assumed) and
 *   frozen rows, or else of her mid-item position, when that item has lessons
 *   left; after that, the item of the last lesson the fill placed. Pins never
 *   count;
 * - otherwise the first entry of her HL order that is eligible and has
 *   lessons left: a topic whose next lesson is eligible (a merged pair is one
 *   entry and one slot, eligible when both lessons' items are), or an undated
 *   whole-slot assessment once every HL entry before it is placed;
 * - otherwise the slot is a spare lesson.
 * Windows after the final content checkpoint are spare lessons only. Buffer
 * lessons are ordinary entries and her pace holds do not apply: there is no
 * other HL group to keep pace with.
 *
 * Her slot pins and frozen lessons stay where they are; one whose item is not
 * eligible on its slot is an `hl-prerequisite` conflict naming its first
 * prerequisite (in her core order) not finished before the slot. A pin that
 * only breaks `availableFrom` is not flagged: the conflict names a prerequisite.
 */
export function planHlSet(
  p: Prepared,
  core: { group: Group; out: GroupPlan },
  inputs: PlanInputs,
  checkpoints: readonly Checkpoint[],
  windows: ReadonlyMap<string, SlotKey[]>,
): HlFill {
  const g = p.group.id;
  const finish = coreFinishOf(
    core.out.placements,
    inputs.slots,
    core.group.id,
    inputs.items,
    inputs.overrides,
  );
  const itemOf = new Map(inputs.items.map((i) => [i.id, i]));
  const slotOf = new Map(p.usable.map((s) => [s.key, s]));
  const itemOfLesson = new Map(p.lessons.map((l) => [l.id, l.itemId]));
  const eligible = (itemId: string | undefined, slot: Slot) => {
    const item = itemId === undefined ? undefined : itemOf.get(itemId);
    return item !== undefined && eligibleAt(item, slot, finish);
  };

  // Her HL order: one unit per topic or whole-slot assessment. An in-lesson
  // assessment waits until every unit before it is placed.
  const units: Unit[] = [];
  const inLesson: { entry: Entry; after: number }[] = [];
  for (const e of p.entries) {
    if (e.kind === "marker") {
      if (e.use === "whole")
        units.push({ itemId: e.item.id, marker: true, queue: [e] });
      else inLesson.push({ entry: e, after: units.length });
      continue;
    }
    const last = units.at(-1);
    if (last && !last.marker && last.itemId === e.lesson.itemId)
      last.queue.push(e);
    else units.push({ itemId: e.lesson.itemId, marker: false, queue: [e] });
  }
  const placedBefore = (k: number) =>
    units.slice(0, k).every((u) => u.queue.length === 0);
  const ready = (u: Unit, k: number, slot: Slot): boolean => {
    const head = u.queue[0];
    if (!head) return false;
    if (head.kind === "marker")
      return placedBefore(k) && eligible(head.item.id, slot);
    const second = p.secondOf.get(head.lesson.id);
    return (
      eligible(head.lesson.itemId, slot) &&
      (second === undefined || eligible(itemOfLesson.get(second), slot))
    );
  };

  const order: Entry[] = [];
  const emitted = new Set<Entry>();
  const emitReady = () => {
    for (const m of inLesson)
      if (!emitted.has(m.entry) && placedBefore(m.after)) {
        emitted.add(m.entry);
        order.push(m.entry);
      }
  };

  const final = finalContentIndex(checkpoints);
  const fillSlots: {
    slot: Slot;
    checkpointId: string | null;
    fill: boolean;
  }[] =
    checkpoints.length === 0
      ? p.usable
          .filter((s) => !p.reserved.has(s.key))
          .map((slot) => ({ slot, checkpointId: null, fill: true }))
      : checkpoints.flatMap((cp, k) =>
          (windows.get(cp.id) ?? []).flatMap((key) => {
            const slot = slotOf.get(key);
            return slot
              ? [{ slot, checkpointId: cp.id, fill: k <= final }]
              : [];
          }),
        );

  // The item in progress at the fill's first slot: the item of the latest HL
  // lesson before it among her history (delivered or assumed) and frozen rows,
  // pins never counting, or else of her mid-item position, when that item
  // still has lessons left. So a topic under way when she replans is finished first.
  const first = fillSlots.find((f) => f.fill)?.slot;
  const hasLeft = (itemId: string | null) =>
    itemId !== null &&
    units.some((u) => !u.marker && u.itemId === itemId && u.queue.length > 0);
  const itemIdOf = (lessonId: LessonId) => {
    const x = parseLessonId(lessonId);
    return x.kind === "lesson" || x.kind === "extra" ? x.itemId : null;
  };
  const behind = first
    ? p.out.placements
        .flatMap((x) => {
          if (x.slotKey === null || x.pinned || itemIdOf(x.lessonId) === null)
            return [];
          if (!isDelivered(x) && p.frozenAt.get(x.lessonId) !== x.slotKey)
            return [];
          const at = keyParts(x.slotKey);
          const before =
            at.date < first.date ||
            (at.date === first.date && at.period < first.period);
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
    : [];
  const latest = behind.at(-1)?.x;
  const position = inputs.positions.find((x) => x.groupId === g);
  const at = p.lessons.find((l) => l.id === position?.nextLessonId);
  let inProgress: string | null =
    [
      latest ? itemIdOf(latest.lessonId) : null,
      at && at.index > 1 ? at.itemId : null,
    ].find(hasLeft) ?? null;

  const slots: HlFill["slots"] = [];
  emitReady();
  for (const { slot, checkpointId, fill } of fillSlots) {
    const current = units.findIndex(
      (u) => !u.marker && u.itemId === inProgress,
    );
    const currentUnit = units[current];
    const k = !fill
      ? -1
      : currentUnit && ready(currentUnit, current, slot)
        ? current
        : units.findIndex((u, n) => ready(u, n, slot));
    const unit = units[k];
    const entry = unit?.queue.shift();
    if (!unit || !entry) {
      slots.push({ slot, checkpointId, entry: null });
      continue;
    }
    slots.push({ slot, checkpointId, entry });
    emitted.add(entry);
    order.push(entry);
    if (!unit.marker) inProgress = unit.itemId;
    emitReady();
  }

  for (const e of p.entries) if (!emitted.has(e)) order.push(e);
  const unplaced = units.flatMap((u) =>
    u.queue.filter((e) => e.kind === "lesson"),
  );

  // Her pins and frozen lessons are kept; one not eligible on its slot is flagged.
  const coreRank = new Map(
    inputs.items
      .filter((i) => i.track === "core")
      .sort(byOrder)
      .map((i, n) => [i.id, n]),
  );
  const rank = (id: string) => coreRank.get(id) ?? coreRank.size;
  const conflicts: Conflict[] = [];
  const flagged = new Set<LessonId>();
  const check = (lessonId: LessonId, slotKey: SlotKey) => {
    const parsed = parseLessonId(lessonId);
    if (parsed.kind !== "lesson" && parsed.kind !== "extra") return;
    const item = itemOf.get(parsed.itemId);
    const slot = slotOf.get(slotKey);
    if (!item || !slot || flagged.has(lessonId)) return;
    if (eligibleAt(item, slot, finish)) return;
    // the first prerequisite, in her core order, not finished before the slot
    const waiting = [...item.prerequisites]
      .sort((a, b) => rank(a) - rank(b) || cmp(a, b))
      .find(
        (id) =>
          !eligibleAt(
            { ...item, availableFrom: null, prerequisites: [id] },
            slot,
            finish,
          ),
      );
    if (waiting === undefined) return;
    flagged.add(lessonId);
    conflicts.push({
      kind: "hl-prerequisite",
      groupId: g,
      lessonId,
      prerequisiteItemId: waiting,
      finishesOn: finish[waiting]?.date ?? null,
    });
  };
  for (const x of p.out.placements)
    if (x.pinned && x.slotKey !== null && x.state === "planned")
      check(x.lessonId, x.slotKey);
  for (const [lessonId, slotKey] of [...p.frozenAt].sort(([a], [b]) =>
    cmp(a, b),
  ))
    check(lessonId, slotKey);

  return { slots, unplaced, order, conflicts };
}
