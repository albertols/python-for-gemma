// M2c: the spare lessons a plan has for extra time, which items have started,
// the budget and the priority order. Counts, filters and sorts only; the walk
// that spends the budget is in sequence.ts (Task 2c.3).
import type { IsoDate } from "./dates.ts";
import type { ExtraTimeRow } from "./extra-time.ts";
import { isHistory, slotDate } from "./history.ts";
import {
  expandLessons,
  type LessonId,
  parseLessonId,
  windowSpareCheckpoint,
} from "./lessons.ts";
import { finalContentIndex } from "./pace.ts";
import type { Placement, PlanInputs, PlanSnapshot } from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import type { GroupId } from "./timetable.ts";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** A null horizon freezes everything from today on, as `carryHistory` reads it. */
const horizonOf = (horizonEnd: IsoDate | null): IsoDate =>
  horizonEnd ?? "9999-12-31";

/** The scheme item of one of its own lessons or of an extra; null for a spare, a draft or an exam id. */
function itemOf(id: LessonId): string | null {
  const p = parseLessonId(id);
  return p.kind === "lesson" || p.kind === "extra" ? p.itemId : null;
}

/**
 * The spare lessons each group of the plan has for extra time: its window
 * spares (`flex:${g}:${cp}#n`, never one she edited) in a window at or before
 * the final content checkpoint, still planned, dated after the freeze horizon,
 * and not in the revision block. Every group with a placement has an entry. A
 * null horizon (no usable slot after today) leaves none.
 */
export function spareCounts(
  s: PlanSnapshot,
  horizonEnd: IsoDate | null,
): Record<GroupId, number> {
  const final = finalContentIndex(s.checkpoints);
  const windows = new Set(s.checkpoints.slice(0, final + 1).map((c) => c.id));
  const out: Record<GroupId, number> = {};
  for (const g of [...new Set(s.placements.map((p) => p.groupId))].sort(cmp))
    out[g] = 0;
  if (horizonEnd === null) return out;
  for (const p of s.placements) {
    if (p.state !== "planned" || p.slotKey === null) continue;
    if (p.purpose === "revision" || slotDate(p.slotKey) <= horizonEnd) continue;
    const cp = windowSpareCheckpoint(p.lessonId, p.groupId);
    if (cp === null || !windows.has(cp)) continue;
    out[p.groupId] = (out[p.groupId] ?? 0) + 1;
  }
  return out;
}

const placementKey = (p: Placement) =>
  `${p.groupId}\u0000${p.slotKey ?? ""}\u0000${p.lessonId}`;

/**
 * The scheme items that have started, for any group: an item with a lesson (her
 * own or an extra) that is declared or history in `s`, or that `s` holds frozen
 * from `previous` (the head): the same lesson on the same slot, dated from
 * `s.today` to `horizonEnd`. A lesson only planned inside the horizon, with no
 * head behind it, has not started (pre-flight finding 1). Spares, drafts and
 * exam ids start nothing. The set may hold items of any kind; callers look up
 * the listed ones.
 */
export function startedItems(
  s: PlanSnapshot,
  previous: PlanSnapshot | null,
  horizonEnd: IsoDate | null,
): Set<string> {
  const out = new Set<string>();
  const add = (id: LessonId) => {
    const item = itemOf(id);
    if (item !== null) out.add(item);
  };
  for (const p of s.placements) if (isHistory(p)) add(p.lessonId);
  if (previous === null) return out;
  const end = horizonOf(horizonEnd);
  const inHorizon = (p: Placement) =>
    p.slotKey !== null &&
    slotDate(p.slotKey) >= s.today &&
    slotDate(p.slotKey) <= end;
  const frozen = new Set(
    s.placements.filter((p) => !isHistory(p) && inHorizon(p)).map(placementKey),
  );
  for (const p of previous.placements)
    if (inHorizon(p) && frozen.has(placementKey(p))) add(p.lessonId);
  return out;
}

/**
 * The extras each started item keeps: its distinct `x:${item}#n` ids in the
 * head, whichever groups hold them. Items with none are left out (never 0),
 * sorted by item id.
 */
export function keptExtras(
  previous: PlanSnapshot | null,
  started: ReadonlySet<string>,
): Map<string, number> {
  const numbers = new Map<string, Set<number>>();
  for (const p of previous?.placements ?? []) {
    const parsed = parseLessonId(p.lessonId);
    if (parsed.kind !== "extra" || !started.has(parsed.itemId)) continue;
    const set = numbers.get(parsed.itemId) ?? new Set<number>();
    set.add(parsed.n);
    numbers.set(parsed.itemId, set);
  }
  return new Map(
    [...numbers.keys()]
      .sort(cmp)
      .map((item) => [item, numbers.get(item)?.size ?? 0]),
  );
}

/**
 * How many new extra lessons the spread may give. For each of the course's groups:
 * - it teaches an item when it has at least one lesson of it, overrides applied;
 * - `left` is, over the kept items it teaches, the kept count less its extras of
 *   the item in `base` that are declared, history or frozen (never below 0);
 * - `perGroup` is its spare lessons in `base` (`spareCounts`), less her buffer,
 *   less `left`.
 *
 * The budget is the smallest `perGroup` over the groups that teach a listed
 * item, and never below 0. It is 0 when no group does, or with no list.
 */
export function spreadBudget(args: {
  base: PlanSnapshot;
  inputs: PlanInputs;
  horizonEnd: IsoDate | null;
  kept: ReadonlyMap<string, number>;
}): { perGroup: Record<GroupId, number>; budget: number } {
  const { base, inputs, kept } = args;
  const listed = new Set((inputs.spread?.rows ?? []).map((r) => r.itemId));
  const buffer = inputs.spread?.buffer ?? 0;
  const spares = spareCounts(base, args.horizonEnd);
  const end = horizonOf(args.horizonEnd);
  const done = (p: Placement) =>
    isHistory(p) ||
    (p.slotKey !== null &&
      slotDate(p.slotKey) >= base.today &&
      slotDate(p.slotKey) <= end);
  const groups = inputs.groups
    .filter((g) => g.courseId === inputs.courseId)
    .sort((a, b) => cmp(a.id, b.id));
  const perGroup: Record<GroupId, number> = {};
  const counted: number[] = [];
  for (const g of groups) {
    const teaches = new Set(
      expandLessons(inputs.items, inputs.overrides, g.id, g.track).map(
        (l) => l.itemId,
      ),
    );
    let left = 0;
    for (const [itemId, count] of kept) {
      if (!teaches.has(itemId)) continue;
      const behind = new Set(
        base.placements
          .filter((p) => p.groupId === g.id && done(p))
          .map((p) => parseLessonId(p.lessonId))
          .flatMap((x) =>
            x.kind === "extra" && x.itemId === itemId ? [x.n] : [],
          ),
      );
      left += Math.max(0, count - behind.size);
    }
    const room = (spares[g.id] ?? 0) - buffer - left;
    perGroup[g.id] = room;
    if ([...listed].some((i) => teaches.has(i))) counted.push(room);
  }
  const budget = counted.length === 0 ? 0 : Math.max(0, Math.min(...counted));
  return { perGroup, budget };
}

/**
 * The order extra lessons are tried in, one item id per extra lesson: priority 1
 * items to their caps first, in scheme order (order, then id), then priority 2,
 * then 3. Started items (`skip`) are left out, and so is any row that is not a
 * teaching item of the core track of `items`, or whose priority or cap is out of
 * range. When an item is listed twice, its first row in this order counts. The
 * result does not depend on the order of `rows` or `items`.
 */
export function fillOrder(
  rows: readonly ExtraTimeRow[],
  items: readonly SowItem[],
  skip: ReadonlySet<string>,
): string[] {
  const byId = new Map<string, SowItem>();
  for (const i of [...items].sort((a, b) => cmp(a.id, b.id)))
    if (!byId.has(i.id)) byId.set(i.id, i);
  const eligible = rows.flatMap((row) => {
    const item = byId.get(row.itemId);
    if (item === undefined || item.kind !== "teaching" || item.track !== "core")
      return [];
    if (skip.has(row.itemId)) return [];
    if (![1, 2, 3].includes(row.priority) || ![1, 2].includes(row.cap))
      return [];
    return [{ row, item }];
  });
  eligible.sort(
    (a, b) =>
      a.row.priority - b.row.priority ||
      a.item.order - b.item.order ||
      cmp(a.item.id, b.item.id) ||
      b.row.cap - a.row.cap,
  );
  const seen = new Set<string>();
  const out: string[] = [];
  for (const { row } of eligible) {
    if (seen.has(row.itemId)) continue;
    seen.add(row.itemId);
    for (let n = 0; n < row.cap; n++) out.push(row.itemId);
  }
  return out;
}
