import type { Lesson, LessonId } from "./lessons.ts";
import type { Checkpoint } from "./plan.ts";
import type { SlotKey } from "./slots.ts";
import type { Group, GroupId } from "./timetable.ts";

/**
 * An undated assessment that takes a whole slot. It sits in a group's stream
 * where the scheme puts it and uses a slot like a lesson. Its id is the item id.
 */
export interface StreamAssessment {
  kind: "assessment";
  id: string;
  itemId: string;
}

/**
 * One slot's worth of a group's stream, in scheme order: a lesson (a merged pair
 * travels as its first lesson, with `second` naming the lesson merged into it)
 * or an undated whole-slot assessment.
 */
export type StreamEntry = (Lesson & { second?: LessonId }) | StreamAssessment;

/** Every lesson a stream entry carries: its own id, and a merged pair's second lesson. */
const carries = (e: StreamEntry): LessonId[] =>
  e.kind !== "assessment" && e.second !== undefined ? [e.id, e.second] : [e.id];

/**
 * What one window, the slots before one checkpoint, holds for each group. Ids
 * are lesson ids, or the item id of an undated whole-slot assessment.
 * `required` and `broughtForward` fill the window's earliest slots, in that
 * order; the last `spare` slots are spare lessons. `broughtForward` is the
 * common run every open group can fit, or more for a group that needs more:
 * held to the run, its later windows up to the final content checkpoint could
 * not take what it has left. `short` is what was due and
 * did not fit: it is overflow at this checkpoint and first in line in the next
 * window. `absorbed` holds the buffer lessons dropped to make room.
 */
export interface WindowPlan {
  checkpoint: Checkpoint;
  perGroup: Record<
    GroupId,
    {
      slots: SlotKey[];
      required: LessonId[];
      broughtForward: LessonId[];
      spare: number;
      short: LessonId[];
      absorbed: LessonId[];
    }
  >;
}

/**
 * The checkpoint by which all content must be taught: the revision block when
 * there is one, else the first official exam, else the last checkpoint. After
 * it, windows hold spare lessons only. -1 when there are no checkpoints.
 */
export function finalContentIndex(checkpoints: readonly Checkpoint[]): number {
  const revision = checkpoints.findIndex((c) => c.kind === "revision");
  if (revision >= 0) return revision;
  const exam = checkpoints.findIndex((c) => c.kind === "exam");
  if (exam >= 0) return exam;
  return checkpoints.length - 1;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** On one date: an assessment, then a block end, then revision, then the exam. */
const KIND_ORDER: Record<Checkpoint["kind"], number> = {
  assessment: 0,
  "block-end": 1,
  revision: 2,
  exam: 3,
};
/** Checkpoint order: date, then kind (as above), then id. `sequence` and `planWindows` both use it. */
export const byCheckpointOrder = (a: Checkpoint, b: Checkpoint): number =>
  cmp(a.date, b.date) ||
  KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
  cmp(a.id, b.id);
const isBuffer = (e: StreamEntry) => e.kind === "buffer";

/**
 * How many of `rest` (a group's stream after what is due) belong to the run that
 * ends at `canonical[j]`: the longest prefix whose last lesson comes no later in
 * the course's own order. A run that ends an item takes every lesson the group
 * has of it (an override may lengthen it), and the run to the end of the course
 * takes everything left. An item ranks by its place in the scheme, so the lessons
 * of an item the course list has none of (an override gives a group some) are in
 * every run that passes that place, for every group alike. Undated assessments
 * are not lessons: they travel with the lesson after them.
 */
function shareOf(
  rest: readonly StreamEntry[],
  canonical: readonly Lesson[],
  rank: ReadonlyMap<string, number>,
  j: number,
): number {
  if (j >= canonical.length - 1) return rest.length;
  const end = canonical[j];
  if (!end) return 0;
  const endRank = rank.get(end.itemId) ?? -1;
  const endsItem = end.index === end.of;
  let share = 0;
  for (let i = 0; i < rest.length; i++) {
    const e = rest[i];
    if (!e || e.kind === "assessment") continue;
    const r = rank.get(e.itemId);
    if (r === undefined) continue;
    const inRun =
      r < endRank || (r === endRank && (endsItem || e.index <= end.index));
    if (!inRun) break;
    share = i + 1;
  }
  return share;
}

/**
 * The pace line (spec section 10.6). Groups of one track are planned together,
 * checkpoint by checkpoint, in checkpoint order (`byCheckpointOrder`, whatever
 * the order given). In each window a group places what is due, then the longest
 * run of the next lessons in the course's own order that every group that is not
 * short can fit, and its free slots are spare lessons. A group is never slowed
 * by the others: before the final content checkpoint, an open group brings
 * forward at least its need, the number of its remaining entries (after what
 * is due here) that its slots in all later windows up to and including the
 * final content checkpoint cannot take. It brings forward `max(run, need)`,
 * the next entries in its own stream order, at most its free slots here
 * (`slots - due`). Groups with no need keep the common run, so groups stay
 * level whenever that costs nobody content. A group that cannot fit
 * what is due drops buffer lessons, then is short alone: it brings nothing
 * forward and does not slow the others. At the final content checkpoint
 * (`finalContentIndex`) everything left is due, and what does not fit is final:
 * later windows are all spare.
 */
export function planWindows(args: {
  groups: readonly Group[];
  checkpoints: readonly Checkpoint[];
  streams: Record<GroupId, readonly StreamEntry[]>;
  windowSlots: (groupId: GroupId, checkpoint: Checkpoint) => SlotKey[];
  /**
   * What is due before the checkpoint: a stream entry is due when its item is
   * in `items` and no lesson it carries is in `deferred` (her pace hold, M3; a
   * merged pair is deferred when either of its lessons is). No group
   * brings forward anything from its first deferred entry on into this window:
   * the hold beats the "never slowed" need. Entries short at an earlier
   * checkpoint stay first in line and due. Not asked for the final content
   * checkpoint, where everything is due.
   */
  requiredBefore: (checkpoint: Checkpoint) => {
    items: Set<string>;
    deferred: Set<LessonId>;
  };
  /** The track's lessons with no overrides: "the next lesson" means the same for every group. */
  canonical: Lesson[];
  /**
   * The track's item ids in scheme order, including items the course list has no
   * lessons of: items are ranked by their place in the scheme. Required, because
   * ranking from `canonical` alone misplaces an item that only an override gives lessons.
   */
  itemOrder: readonly string[];
}): WindowPlan[] {
  const ids = args.groups.map((g) => g.id).sort(cmp);
  const rank = new Map<string, number>();
  for (const id of args.itemOrder) if (!rank.has(id)) rank.set(id, rank.size);
  const remaining = new Map<GroupId, StreamEntry[]>(
    ids.map((g) => [g, [...(args.streams[g] ?? [])]]),
  );
  /** Entries at the head of a stream that were short at an earlier checkpoint. */
  const carried = new Map<GroupId, number>(ids.map((g) => [g, 0]));
  const checkpoints = [...args.checkpoints].sort(byCheckpointOrder);
  const final = finalContentIndex(checkpoints);

  return checkpoints.map((checkpoint, k): WindowPlan => {
    const perGroup: WindowPlan["perGroup"] = {};
    if (k > final) {
      for (const g of ids) {
        const slots = args.windowSlots(g, checkpoint);
        perGroup[g] = {
          slots,
          required: [],
          broughtForward: [],
          spare: slots.length,
          short: [],
          absorbed: [],
        };
      }
      return { checkpoint, perGroup };
    }
    const due = k === final ? null : args.requiredBefore(checkpoint);
    const state = ids.map((g) => {
      const slots = args.windowSlots(g, checkpoint);
      const rest = remaining.get(g) ?? [];
      let dueLength = carried.get(g) ?? 0;
      // Her hold: nothing from the first deferred entry on (after what is carried) is placed here.
      let held = rest.length;
      if (due !== null)
        for (let i = dueLength; i < rest.length; i++) {
          const e = rest[i];
          if (e && carries(e).some((id) => due.deferred.has(id))) {
            held = i;
            break;
          }
        }
      if (due === null) dueLength = rest.length;
      else
        for (let i = held - 1; i >= dueLength; i--)
          if (due.items.has(rest[i]?.itemId ?? "")) {
            dueLength = i + 1;
            break;
          }
      // Buffer lessons are counted last: dropped, last first, only to make room.
      const absorbed: LessonId[] = [];
      for (let i = dueLength - 1; i >= 0 && dueLength > slots.length; i--) {
        const e = rest[i];
        if (!e || !isBuffer(e)) continue;
        absorbed.unshift(e.id);
        rest.splice(i, 1);
        dueLength--;
        held--;
      }
      return { g, slots, rest, dueLength, held, absorbed };
    });

    // Bring forward the longest run that every group with slack can fit. Spec
    // 10.6: a group that is short is short alone, and the others keep their plan
    // (they are not slowed down unless she picks that catch-up option), so the
    // run is computed from the groups that are not short.
    const shares = new Map<GroupId, number>(ids.map((g) => [g, 0]));
    const open = state.filter((s) => s.dueLength <= s.slots.length);
    const cuts = Math.max(args.canonical.length, 1);
    for (let j = 0; j < cuts && open.length > 0; j++) {
      const at = open.map((s) =>
        shareOf(s.rest.slice(s.dueLength, s.held), args.canonical, rank, j),
      );
      if (
        at.some(
          (n, i) =>
            n > (open[i]?.slots.length ?? 0) - (open[i]?.dueLength ?? 0),
        )
      )
        break;
      for (const [i, s] of open.entries()) shares.set(s.g, at[i] ?? 0);
    }

    // Spec 10.6: a group is never slowed by the others. Held level, a group
    // could be left with more than its later windows (up to the final content
    // checkpoint) can take; its bring-forward is at least that need, the next
    // entries in its own order, as far as its free slots here allow.
    const laterWindows = checkpoints.slice(k + 1, final + 1);
    for (const s of open) {
      const later = laterWindows.reduce(
        (n, c) => n + args.windowSlots(s.g, c).length,
        0,
      );
      const need = s.rest.length - s.dueLength - later;
      const free = s.slots.length - s.dueLength;
      const share = shares.get(s.g) ?? 0;
      shares.set(
        s.g,
        Math.min(Math.max(share, need), free, s.held - s.dueLength),
      );
    }

    for (const s of state) {
      const fits = Math.min(s.dueLength, s.slots.length);
      const share = shares.get(s.g) ?? 0;
      const required = s.rest.slice(0, fits);
      const short = s.rest.slice(fits, s.dueLength);
      const broughtForward = s.rest.slice(s.dueLength, s.dueLength + share);
      perGroup[s.g] = {
        slots: s.slots,
        required: required.map((e) => e.id),
        broughtForward: broughtForward.map((e) => e.id),
        spare: s.slots.length - required.length - broughtForward.length,
        short: short.map((e) => e.id),
        absorbed: s.absorbed,
      };
      remaining.set(s.g, s.rest.slice(fits + broughtForward.length));
      carried.set(s.g, short.length);
    }
    return { checkpoint, perGroup };
  });
}
