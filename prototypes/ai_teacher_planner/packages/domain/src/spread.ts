// M2c: the spare lessons a plan has for extra time, which items have started,
// the budget, the priority order, the lateness check and the sentences. Counts,
// filters, compares and sorts only; the walk that spends the budget is in
// sequence.ts, which calls `newlyLate` and `spreadSummary`.
import { type IsoDate, weekdayOf } from "./dates.ts";
import { draftingOn, isLinked, linkedItemIds } from "./drafts.ts";
import {
  type ExtraGiven,
  type ExtraHeldBack,
  type ExtraTimeRow,
  extraReason,
  type LateGuard,
  type SpreadSummary,
} from "./extra-time.ts";
import { isHistory, slotDate } from "./history.ts";
import {
  expandLessons,
  type LessonId,
  parseLessonId,
  windowSpareCheckpoint,
} from "./lessons.ts";
import { byCheckpointOrder, finalContentIndex } from "./pace.ts";
import {
  type Placement,
  type PlanInputs,
  type PlanSnapshot,
  spreadOf,
} from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import type { SlotKey } from "./slots.ts";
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

const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || cmp(a.id, b.id);
/** Slot order inside one group: date, then period. */
const slotBefore = (a: SlotKey, b: SlotKey) =>
  cmp(slotDate(a), slotDate(b)) < 0 ||
  (slotDate(a) === slotDate(b) &&
    Number(a.split("|")[2] ?? 0) < Number(b.split("|")[2] ?? 0));
const titleOf = (i: SowItem | undefined, id: string) =>
  i === undefined || i.title === "" ? id : i.title;

/**
 * Whether the item a held-back entry names is still there: an `assessment`
 * guard needs the assessment of her scheme with its item id, a `report` guard
 * needs that one still linked to a report. The id decides, never the title: a
 * renamed assessment still stands (Task 4.2b). Other guards (block ends, the
 * revision block, an exam, her buffer lesson) always stand. An assessment or
 * report guard stored before the id was kept names no item, so it goes.
 */
export function guardStands(
  guard: LateGuard,
  items: readonly SowItem[],
): boolean {
  if (guard.kind !== "assessment" && guard.kind !== "report") return true;
  if (guard.itemId == null) return false;
  return items.some(
    (i) =>
      i.id === guard.itemId &&
      i.kind === "assessment" &&
      i.assessment !== null &&
      (guard.kind === "assessment" || isLinked(i)),
  );
}

/** The guard as the plan shows it now: named by its item's current title, while that item is hers. */
function namedNow(
  guard: LateGuard,
  items: ReadonlyMap<string, SowItem>,
): LateGuard {
  const item = guard.itemId == null ? undefined : items.get(guard.itemId);
  return item === undefined
    ? { ...guard }
    : { ...guard, label: titleOf(item, item.id) };
}

interface Broken {
  /** The checkpoint index it belongs to, then the rule (checkpoint, buffer, report), then scheme order. */
  at: number;
  rule: number;
  order: number;
  guard: LateGuard;
  groupIds: Set<GroupId>;
}

/**
 * Whether `trial` (the plan with one more extra lesson) makes a group of the
 * course newly late compared with `ref` (the plan with only the kept extras),
 * Contract correction 3. Checkpoints are taken in order up to the final content
 * one; at each, for each group:
 * - a lesson (an extra or hers) short at the checkpoint in `trial` that `ref`
 *   does not list there is late there (the checkpoint's own kind, label and date);
 * - one of her buffer lessons newly dropped (`absorbed`) gives `buffer`,
 *   labelled with the item's title;
 * - for her report-linked items in `trial.assessments` (drafting on): a lesson
 *   of an earlier item that `ref` placed before the item's slot, and `trial`
 *   does not, or a lesson or extra of an earlier item that `trial` places after
 *   the slot and `ref` did not already have after it (or unplaced), gives
 *   `report`, labelled with the item's title. The item's slot is fixed by the
 *   passes without extras, so a new extra could otherwise pass it unnoticed.
 *
 * Lateness that `ref` already has never counts (pre-flight finding 11). It
 * returns the first broken guard, with every group broken there, else null.
 */
export function newlyLate(args: {
  trial: PlanSnapshot;
  ref: PlanSnapshot;
  inputs: PlanInputs;
}): (LateGuard & { groupIds: GroupId[] }) | null {
  const { trial, ref, inputs } = args;
  const checkpoints = [...trial.checkpoints].sort(byCheckpointOrder);
  const final = finalContentIndex(checkpoints);
  if (final < 0) return null;
  const indexOf = new Map(checkpoints.map((c, i) => [c.id, i]));
  const ours = new Set(
    inputs.groups
      .filter((g) => g.courseId === inputs.courseId)
      .map((g) => g.id),
  );
  const items = new Map(inputs.items.map((i) => [i.id, i]));
  const found = new Map<string, Broken>();
  const add = (key: string, b: Omit<Broken, "groupIds">, g: GroupId) => {
    const was = found.get(key);
    if (was === undefined) {
      found.set(key, { ...b, groupIds: new Set([g]) });
      return;
    }
    was.groupIds.add(g);
    if (b.at < was.at) {
      was.at = b.at;
      was.guard = b.guard;
    }
  };
  const cpAt = (k: number) => checkpoints[Math.min(k, final)];

  // 1. Newly short at a checkpoint.
  const short = new Set(
    ref.overflow.flatMap((o) =>
      o.lessonIds.map((id) => `${o.groupId}\u0000${o.checkpointId}\u0000${id}`),
    ),
  );
  for (const o of trial.overflow) {
    if (!ours.has(o.groupId) || o.checkpointId === null) continue;
    const k = indexOf.get(o.checkpointId);
    const cp = k === undefined ? undefined : checkpoints[k];
    if (k === undefined || k > final || cp === undefined) continue;
    const isNew = o.lessonIds.some(
      (id) => !short.has(`${o.groupId}\u0000${o.checkpointId}\u0000${id}`),
    );
    if (isNew)
      add(
        `cp\u0000${cp.id}`,
        {
          at: k,
          rule: 0,
          order: 0,
          guard: {
            kind: cp.kind,
            label: cp.label,
            date: cp.date,
            itemId: cp.itemId,
          },
        },
        o.groupId,
      );
  }

  // 2. Her buffer lesson newly dropped.
  const absorbed = new Set(
    ref.absorbed.map((a) => `${a.groupId}\u0000${a.lessonId}`),
  );
  for (const a of trial.absorbed) {
    if (!ours.has(a.groupId) || absorbed.has(`${a.groupId}\u0000${a.lessonId}`))
      continue;
    const parsed = parseLessonId(a.lessonId);
    const itemId = parsed.kind === "lesson" ? parsed.itemId : a.lessonId;
    const item = items.get(itemId);
    const k = Math.min(indexOf.get(a.checkpointId) ?? final, final);
    const cp = cpAt(k);
    if (cp === undefined) continue;
    add(
      `buffer\u0000${itemId}`,
      {
        at: k,
        rule: 1,
        order: item?.order ?? Number.POSITIVE_INFINITY,
        guard: {
          kind: "buffer",
          label: titleOf(item, itemId),
          date: cp.date,
          itemId,
        },
      },
      a.groupId,
    );
  }

  // 3. A lesson no longer before her report-linked item.
  const linked = draftingOn(inputs) ? linkedItemIds(inputs) : new Set<string>();
  if (linked.size > 0) {
    const placed = (s: PlanSnapshot) => {
      const out = new Map<string, SlotKey>();
      for (const p of s.placements)
        if (p.slotKey !== null)
          out.set(`${p.groupId}\u0000${p.lessonId}`, p.slotKey);
      return out;
    };
    const inTrial = placed(trial);
    const inRef = placed(ref);
    const unplacedInRef = new Set(
      ref.overflow.flatMap((o) =>
        o.lessonIds.map((id) => `${o.groupId}\u0000${id}`),
      ),
    );
    for (const a of [...trial.assessments].sort(
      (x, y) => cmp(x.groupId, y.groupId) || cmp(x.itemId, y.itemId),
    )) {
      if (!linked.has(a.itemId) || !ours.has(a.groupId)) continue;
      const item = items.get(a.itemId);
      if (item === undefined) continue;
      const earlier = new Set(
        inputs.items
          .filter((i) => i.track === item.track && byOrder(i, item) < 0)
          .map((i) => i.id),
      );
      const ofEarlier = (lessonId: LessonId) => {
        const x = parseLessonId(lessonId);
        return (
          (x.kind === "lesson" || x.kind === "extra") && earlier.has(x.itemId)
        );
      };
      // a lesson `ref` had before the item that `trial` places after it, or not at all
      const lost = ref.placements.some((p) => {
        if (p.groupId !== a.groupId || p.slotKey === null) return false;
        if (!ofEarlier(p.lessonId) || !slotBefore(p.slotKey, a.slotKey))
          return false;
        const now = inTrial.get(`${p.groupId}\u0000${p.lessonId}`);
        return now === undefined || !slotBefore(now, a.slotKey);
      });
      // a lesson or extra `trial` places after the item that `ref` did not already have after it
      const passed = trial.placements.some((p) => {
        if (p.groupId !== a.groupId || p.slotKey === null) return false;
        if (!ofEarlier(p.lessonId) || slotBefore(p.slotKey, a.slotKey))
          return false;
        const was = inRef.get(`${p.groupId}\u0000${p.lessonId}`);
        // one `ref` could not place at all was already late
        if (was === undefined)
          return !unplacedInRef.has(`${p.groupId}\u0000${p.lessonId}`);
        return slotBefore(was, a.slotKey);
      });
      if (!lost && !passed) continue;
      const date = slotDate(a.slotKey);
      let k = checkpoints.findIndex(
        (c) => (c.perGroupDate?.[a.groupId] ?? c.date) >= date,
      );
      if (k < 0 || k > final) k = final;
      add(
        `report\u0000${a.itemId}`,
        {
          at: k,
          rule: 2,
          order: item.order,
          guard: {
            kind: "report",
            label: titleOf(item, a.itemId),
            date,
            itemId: a.itemId,
          },
        },
        a.groupId,
      );
    }
  }

  const first = [...found.entries()].sort(
    ([ka, a], [kb, b]) =>
      a.at - b.at || a.rule - b.rule || a.order - b.order || cmp(ka, kb),
  )[0];
  if (first === undefined) return null;
  const [, b] = first;
  return { ...b.guard, groupIds: [...b.groupIds].sort(cmp) };
}

/** What the walk found for one candidate extra lesson that it held back. */
export interface HeldTry {
  itemId: string;
  guard: LateGuard & { groupIds: GroupId[] };
}

/**
 * The spread's summary for the snapshot. `given`: each item of `extras` with
 * at least one, in scheme order, `kept` when it is in `kept`, with its row's
 * reason, else the head's reason, else "extra time". `heldBack`: the walk's held
 * tries grouped by item and guard (the guard's item id, else its label), and
 * `keptHeld` (the head's held-back entries the plan keeps, each named by its
 * guard item's current title), in scheme order (then the order found), with
 * the union of the groups. `belowBuffer`: the groups with fewer spare lessons than her
 * buffer in `last` that would meet it without their extras in `pushing`
 * (default `kept`; Task 4.2b: every extra kept from the head) still to teach,
 * so only groups those extras pushed below it (Contract correction 4); empty
 * when nothing is kept, since then the buffer holds by the budget.
 */
export function spreadSummary(args: {
  inputs: PlanInputs;
  last: PlanSnapshot;
  horizonEnd: IsoDate | null;
  budget: number;
  extras: ReadonlyMap<string, number>;
  kept: ReadonlyMap<string, number>;
  held: readonly HeldTry[];
  keptHeld?: readonly ExtraHeldBack[];
  /** The kept extras that can push a group below her buffer (default `kept`). */
  pushing?: ReadonlyMap<string, number>;
}): SpreadSummary {
  const { inputs, last, kept } = args;
  const pushing = args.pushing ?? kept;
  const buffer = inputs.spread?.buffer ?? 0;
  const items = new Map(inputs.items.map((i) => [i.id, i]));
  const rank = (id: string) => items.get(id);
  const schemeOrder = (a: string, b: string) => {
    const x = rank(a);
    const y = rank(b);
    if (x && y) return byOrder(x, y);
    return x ? -1 : y ? 1 : cmp(a, b);
  };
  const rowOf = new Map<string, ExtraTimeRow>();
  for (const r of inputs.spread?.rows ?? [])
    if (!rowOf.has(r.itemId)) rowOf.set(r.itemId, r);
  const headReason = new Map(
    (inputs.previous ? (spreadOf(inputs.previous)?.given ?? []) : []).map(
      (g) => [g.itemId, g.reason],
    ),
  );
  const reasonOf = (itemId: string) => {
    const row = rowOf.get(itemId);
    return row ? extraReason(row) : (headReason.get(itemId) ?? "extra time");
  };
  const given: ExtraGiven[] = [...args.extras.entries()]
    .filter(([, n]) => n > 0)
    .map(([itemId]) => itemId)
    .sort(schemeOrder)
    .map((itemId) => ({
      itemId,
      extras: args.extras.get(itemId) ?? 0,
      kept: kept.has(itemId),
      reason: reasonOf(itemId),
    }));

  const groups = new Map<string, ExtraHeldBack>();
  const keyOf = (h: HeldTry) =>
    [
      h.itemId,
      h.guard.kind,
      h.guard.itemId == null
        ? `label:${h.guard.label}`
        : `id:${h.guard.itemId}`,
      h.guard.date,
    ].join("\u0000");
  for (const h of args.held) {
    const k = keyOf(h);
    const was = groups.get(k);
    const { groupIds, ...guard } = h.guard;
    if (was === undefined)
      groups.set(k, {
        itemId: h.itemId,
        count: 1,
        guard,
        groupIds: [...groupIds],
      });
    else {
      was.count += 1;
      was.groupIds = [...new Set([...was.groupIds, ...groupIds])].sort(cmp);
    }
  }
  const found = [
    ...(args.keptHeld ?? []).map((h) => ({
      ...h,
      guard: namedNow(h.guard, items),
      groupIds: [...h.groupIds],
    })),
    ...groups.values(),
  ];
  const heldBack = found
    .map((h, i) => ({ h, i }))
    .sort((a, b) => schemeOrder(a.h.itemId, b.h.itemId) || a.i - b.i)
    .map(({ h }) => ({ ...h, groupIds: [...h.groupIds].sort(cmp) }));

  // Contract correction 4: only a group the kept extras push below the buffer
  // is named, one with fewer spares than the buffer that would meet it
  // without its kept extras still to teach (planned after the horizon).
  const belowBuffer: SpreadSummary["belowBuffer"] = [];
  if (pushing.size > 0) {
    const spares = spareCounts(last, args.horizonEnd);
    const end = horizonOf(args.horizonEnd);
    const keptAhead = new Map<GroupId, number>();
    for (const p of last.placements) {
      const x = parseLessonId(p.lessonId);
      if (x.kind !== "extra" || !pushing.has(x.itemId)) continue;
      if (p.state !== "planned" || p.slotKey === null) continue;
      if (slotDate(p.slotKey) <= end) continue;
      keptAhead.set(p.groupId, (keptAhead.get(p.groupId) ?? 0) + 1);
    }
    for (const g of inputs.groups
      .filter((x) => x.courseId === inputs.courseId)
      .sort((a, b) => cmp(a.id, b.id))) {
      const n = spares[g.id] ?? 0;
      const pushed = keptAhead.get(g.id) ?? 0;
      if (n < buffer && n + pushed >= buffer)
        belowBuffer.push({ groupId: g.id, spares: n });
    }
  }
  return { buffer, budget: args.budget, given, heldBack, belowBuffer };
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** "Fri 12 Feb". */
function dayAndDate(d: IsoDate): string {
  const [, m = "1", day = "1"] = d.split("-");
  return `${DAYS[weekdayOf(d) - 1]} ${Number(day)} ${MONTHS[Number(m) - 1]}`;
}
/** "13 1", "13 1 and 13 3", "13 1, 13 3 and 13 5". */
function andList(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Why extra lessons of an item were held back, for the proposal:
 * '2 extra lessons held back for Topic 29: they would make the assessment
 * "Assessment 30" late for 13 1, 13 3 and 13 5.' One lesson reads "1 extra
 * lesson … it would". A block end is "the end of the block on Fri 12 Feb";
 * revision and the exam are "the end of content before revision"; her buffer
 * lesson is 'they would use your buffer lesson "Buffer" for 13 3.'
 */
export function heldBackSentence(h: ExtraHeldBack, itemTitle: string): string {
  const one = h.count === 1;
  const lessons = one ? "1 extra lesson" : `${h.count} extra lessons`;
  const they = one ? "it" : "they";
  const groups = andList(h.groupIds);
  const start = `${lessons} held back for ${itemTitle}: ${they} would`;
  switch (h.guard.kind) {
    case "buffer":
      return `${start} use your buffer lesson "${h.guard.label}" for ${groups}.`;
    case "block-end":
      return `${start} make the end of the block on ${dayAndDate(h.guard.date)} late for ${groups}.`;
    case "revision":
    case "exam":
      return `${start} make the end of content before revision late for ${groups}.`;
    case "assessment":
    case "report":
      return `${start} make the assessment "${h.guard.label}" late for ${groups}.`;
  }
}

/** "13 3 has 1 spare lesson left, below your buffer of 2: extra lessons already started are kept." */
export function belowBufferSentence(
  b: SpreadSummary["belowBuffer"][number],
  buffer: number,
): string {
  const lessons = b.spares === 1 ? "lesson" : "lessons";
  return `${b.groupId} has ${b.spares} spare ${lessons} left, below your buffer of ${buffer}: extra lessons already started are kept.`;
}

/** How many extra lessons an item has in a plan, and why: what every surface names an extra from. */
export interface ExtraTotal {
  count: number;
  reason: string;
}

/**
 * The extra lessons of each item in a plan, by item id. The summary has them
 * (also for a plan with the spread off, which keeps taught and frozen extras);
 * a plan with extras and no summary gets the highest number placed and the
 * reason "extra time". Extras are recognised by `parseLessonId` only: an
 * official exam's id starts with "x:" too.
 */
export function extraTotals(
  plan: Pick<PlanSnapshot, "placements" | "spread">,
): Map<string, ExtraTotal> {
  const out = new Map<string, ExtraTotal>();
  for (const g of plan.spread?.given ?? [])
    if (g.extras > 0) out.set(g.itemId, { count: g.extras, reason: g.reason });
  const placed = new Map<string, number>();
  for (const p of plan.placements) {
    const x = parseLessonId(p.lessonId);
    if (x.kind === "extra")
      placed.set(x.itemId, Math.max(placed.get(x.itemId) ?? 0, x.n));
  }
  for (const [itemId, count] of placed)
    if (!out.has(itemId)) out.set(itemId, { count, reason: "extra time" });
  return out;
}

/** What one extra lesson says about itself: its number, how many its item has, and why. */
export interface ExtraNote {
  n: number;
  of: number;
  reason: string;
}

/** The extra lesson `n` of `itemId`, as `extraTotals` has the item (a plan that does not name it: "extra time"). */
export function extraNote(
  totals: ReadonlyMap<string, ExtraTotal>,
  itemId: string,
  n: number,
): ExtraNote {
  const t = totals.get(itemId);
  return {
    n,
    of: Math.max(t?.count ?? n, n),
    reason: t?.reason ?? "extra time",
  };
}
