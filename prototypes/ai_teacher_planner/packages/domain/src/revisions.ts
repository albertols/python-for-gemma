import { draftTitle } from "./assessment-rule.ts";
import type { IsoDate } from "./dates.ts";
import { draftReason } from "./drafts.ts";
import type { SpreadSummary } from "./extra-time.ts";
import { isHistory, isNotTaught, slotDate } from "./history.ts";
import {
  type LessonId,
  parseLessonId,
  windowSpareCheckpoint,
} from "./lessons.ts";
import {
  type Conflict,
  type CoverChoice,
  type DraftPlacement,
  draftsOf,
  type FlexEdit,
  type Placement,
  type PlacementState,
  type PlanInputs,
  type PlanSnapshot,
  spreadOf,
} from "./plan.ts";
import { sequence } from "./sequence.ts";
import type { Slot, SlotKey } from "./slots.ts";
import type { GroupId } from "./timetable.ts";

const isFlex = (lessonId: LessonId) => lessonId.startsWith("flex:");
/** An extra lesson (M2c), recognised only by `parseLessonId`: an official exam id also starts with `x:`. */
const isExtra = (lessonId: LessonId) =>
  parseLessonId(lessonId).kind === "extra";
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** The states only her answer in the lesson log can give a past lesson. */
const ANSWERS: ReadonlySet<PlacementState> = new Set([
  "taught",
  "cover",
  "skipped",
  "half",
  "homework",
]);

/** History that counts as done (history.ts `delivered`); a skipped lesson is still to teach. */
const DELIVERED_STATES: ReadonlySet<PlacementState> = new Set([
  "declared",
  "assumed",
  "taught",
  "cover",
  "homework",
]);

export interface PlanDiffEntry {
  groupId: GroupId;
  lessonId: LessonId;
  /** `cover-work` (M3): the lesson stays on its slot, which now has cover, and is taught as cover work. */
  change:
    | "moved"
    | "added"
    | "removed"
    | "state"
    | "correction"
    | "covers"
    | "cover-work";
  from: SlotKey | null;
  to: SlotKey | null;
  fromState: PlacementState | null;
  toState: PlacementState | null;
  hitByDisruption: boolean;
  /** The lesson's old slot is not in `slots` at all (the timetable or a week label changed). Implies `hitByDisruption`. */
  slotGone: boolean;
  /**
   * Set when the entry is a draft (M2b): `lessonId` is the draft id. `replacedBy` names her
   * item that took its slot. `covers` is set only when the draft stays where it is and the
   * lessons it covers change (a scheme change moves them; covers are recomputed every run).
   */
  draft?: {
    title: string;
    reason: string;
    replacedBy: string | null;
    covers?: { before: string[]; after: string[] };
  };
  /**
   * Set when `lessonId` is an extra lesson (M2c): its number among the item's
   * extras, how many the item has, and why. Read from the plan that holds it:
   * the old plan for a removed extra, the new one otherwise.
   */
  extra?: { n: number; of: number; reason: string };
  /**
   * M3: set when the lesson lost a slot that has cover (she was absent), by
   * her choice for that slot: "lost" (she marked it lost), "swap" (it made
   * room for the lesson she swapped in) or "kept" (the class kept it as cover
   * work, but the plan moved it on all the same). Absent for a cancelled slot.
   */
  cover?: "lost" | "swap" | "kept";
}
export interface PlanDiff {
  entries: PlanDiffEntry[];
  changedByGroup: Record<GroupId, number>;
}
export interface PlanMetrics {
  perGroup: Record<
    GroupId,
    {
      /** Lessons of her scheme with a placement; extra lessons are not hers, so not counted. */
      placed: number;
      /** Extra lessons (M2c) still planned on a slot; history is not counted. */
      extra: number;
      /** Spare lessons outside the revision block. */
      spare: number;
      /** Lessons of the revision block ("Revision and exam practice"). */
      revision: number;
      overflow: number;
      lastContentDate: IsoDate | null;
      officialExam: { code: string; date: IsoDate } | null;
    }
  >;
}
export interface Proposal {
  planId: string;
  baseRevisionId: string | null;
  label: string;
  candidate: PlanSnapshot;
  diff: PlanDiff;
  before: PlanMetrics | null;
  after: PlanMetrics;
  conflicts: Conflict[];
}
export interface PlanRevision {
  id: string;
  planId: string;
  parentId: string | null;
  label: string;
  createdAt: string;
  snapshot: PlanSnapshot;
}
export interface PlanChain {
  planId: string;
  headId: string | null;
  revisions: Record<string, PlanRevision>;
}

/**
 * What changed between two plans, lesson by lesson (a lesson is a group and a
 * lesson id). Never listed: spare lessons (they are counted in the metrics),
 * history, lessons she pinned in both plans, and assessments. The one change
 * to history that is listed is a correction: a lesson that was planned,
 * assumed or taught and is now logged as skipped, with the slot it left and
 * the slot it now holds (null when it fits nowhere).
 *
 * Drafted assessments (M2b) are compared the same way, by group and draft id,
 * with `draft` set: `added`, `moved` or `removed`, and never their history. A
 * removed draft whose slot now holds one of the group's assessments is a
 * `state` change, with `draft.replacedBy` naming that item (she made it hers).
 *
 * A lesson that was planned on a slot and is now set as homework (M3: a
 * `homework` placement with no slot) is a `state` change from its slot to none.
 *
 * `hitByDisruption`: the lesson's old slot is cancelled in `slots`, is a
 * cover slot the lesson was not already placed on by choice, is a cover slot
 * she marked lost or gave to another lesson (`coverChoices`, M3), or is not in
 * `slots` at all (`slotGone`). Those entries come first, then the rest by
 * date, group and lesson.
 */
export function diffSnapshots(
  before: PlanSnapshot | null,
  after: PlanSnapshot,
  slots: readonly Slot[],
  coverChoices: readonly CoverChoice[] = [],
): PlanDiff {
  const slotOf = new Map(slots.map((s) => [s.key, s]));
  const choiceOf = new Map(coverChoices.map((c) => [c.slotKey, c.choice]));
  const givenAway = new Set(
    coverChoices
      .filter((c) => c.choice === "lost" || c.choice === "swap")
      .map((c) => c.slotKey),
  );
  const byLesson = new Map<string, { b: Placement[]; a: Placement[] }>();
  const bucket = (p: Placement) => {
    const key = `${p.groupId}\u0000${p.lessonId}`;
    const entry = byLesson.get(key) ?? { b: [], a: [] };
    byLesson.set(key, entry);
    return entry;
  };
  for (const p of before?.placements ?? []) bucket(p).b.push(p);
  for (const p of after.placements) bucket(p).a.push(p);

  const hit = (
    p: Pick<Placement, "slotKey" | "viaCover"> | undefined,
  ): boolean => {
    if (p?.slotKey == null) return false;
    const slot = slotOf.get(p.slotKey);
    return (
      slot === undefined ||
      slot.status === "cancelled" ||
      (slot.status === "cover" && (!p.viaCover || givenAway.has(slot.key)))
    );
  };
  const gone = (p: Pick<Placement, "slotKey"> | undefined): boolean =>
    p?.slotKey != null && !slotOf.has(p.slotKey);
  const live = (list: Placement[]) => list.find((p) => !isHistory(p));
  const entries: PlanDiffEntry[] = [];
  for (const { b, a } of byLesson.values()) {
    const [any] = a.length > 0 ? a : b;
    if (!any || isFlex(any.lessonId)) continue;
    const { groupId, lessonId } = any;
    const bLive = live(b);
    const aLive = live(a);
    const skipped = a.find((p) => isNotTaught(p) && p.slotKey !== null);
    const was = skipped
      ? b.find((p) => p.slotKey === skipped.slotKey && !isNotTaught(p))
      : undefined;
    if (skipped && was) {
      entries.push({
        groupId,
        lessonId,
        change: "correction",
        from: skipped.slotKey,
        to: aLive?.slotKey ?? null,
        fromState: was.state,
        toState: skipped.state,
        hitByDisruption: false,
        slotGone: false,
      });
      continue;
    }
    // she changed an earlier answer ("actually that one was skipped" is above;
    // this is "it was skipped" turned into taught, cover or homework, and the like)
    const changed = a.find(
      (p) =>
        p.slotKey !== null &&
        ANSWERS.has(p.state) &&
        ANSWERS.has(
          b.find((q) => q.slotKey === p.slotKey)?.state ?? "planned",
        ) &&
        b.find((q) => q.slotKey === p.slotKey)?.state !== p.state,
    );
    if (changed) {
      entries.push({
        groupId,
        lessonId,
        change: "correction",
        from: changed.slotKey,
        to: aLive?.slotKey ?? null,
        fromState: b.find((q) => q.slotKey === changed.slotKey)?.state ?? null,
        toState: changed.state,
        hitByDisruption: false,
        slotGone: false,
      });
      continue;
    }
    if (aLive?.pinned && bLive?.pinned) continue;
    const homework = a.find(
      (p) => p.state === "homework" && p.slotKey === null,
    );
    if (!aLive && homework && bLive?.slotKey != null) {
      entries.push({
        groupId,
        lessonId,
        change: "state",
        from: bLive.slotKey,
        to: null,
        fromState: bLive.state,
        toState: "homework",
        hitByDisruption: hit(bLive),
        slotGone: gone(bLive),
      });
      continue;
    }
    if (!aLive) {
      if (a.some(isHistory) || !bLive) continue;
      entries.push({
        groupId,
        lessonId,
        change: "removed",
        from: bLive.slotKey,
        to: null,
        fromState: bLive.state,
        toState: null,
        hitByDisruption: hit(bLive),
        slotGone: gone(bLive),
      });
      continue;
    }
    const prior = bLive ?? b.find((p) => p.slotKey === aLive.slotKey);
    if (!prior) {
      entries.push({
        groupId,
        lessonId,
        change: "added",
        from: null,
        to: aLive.slotKey,
        fromState: null,
        toState: aLive.state,
        hitByDisruption: false,
        slotGone: false,
      });
    } else if (
      prior.slotKey === aLive.slotKey &&
      prior.state === aLive.state &&
      !prior.viaCover &&
      aLive.viaCover &&
      prior.slotKey !== null &&
      slotOf.get(prior.slotKey)?.status === "cover"
    ) {
      // she was absent and the class did the planned lesson: it stays, as cover work
      entries.push({
        groupId,
        lessonId,
        change: "cover-work",
        from: prior.slotKey,
        to: aLive.slotKey,
        fromState: prior.state,
        toState: aLive.state,
        hitByDisruption: false,
        slotGone: false,
      });
    } else if (prior.slotKey !== aLive.slotKey || prior.state !== aLive.state) {
      entries.push({
        groupId,
        lessonId,
        change: prior.slotKey !== aLive.slotKey ? "moved" : "state",
        from: prior.slotKey,
        to: aLive.slotKey,
        fromState: prior.state,
        toState: aLive.state,
        hitByDisruption: hit(prior),
        slotGone: gone(prior),
      });
    }
  }

  for (const e of entries) {
    const parsed = parseLessonId(e.lessonId);
    if (parsed.kind !== "extra") continue;
    const from = e.change === "removed" ? before : after;
    if (from !== null) e.extra = extraWords(from, e.groupId, parsed);
  }

  // what her absence did to a lesson that lost a cover slot, by her choice for it
  for (const e of entries) {
    if (!e.hitByDisruption || e.slotGone || e.from === null) continue;
    if (slotOf.get(e.from)?.status !== "cover") continue;
    const choice = choiceOf.get(e.from);
    e.cover = choice === "lost" || choice === "swap" ? choice : "kept";
  }

  entries.push(...diffDrafts(before, after, hit, gone));

  const when = (e: PlanDiffEntry) => slotDate(e.to ?? e.from ?? "");
  entries.sort(
    (x, y) =>
      Number(y.hitByDisruption) - Number(x.hitByDisruption) ||
      cmp(when(x), when(y)) ||
      cmp(x.groupId, y.groupId) ||
      cmp(x.lessonId, y.lessonId),
  );
  const changedByGroup: Record<GroupId, number> = {};
  for (const id of groupIds(before)) changedByGroup[id] = 0;
  for (const id of groupIds(after)) changedByGroup[id] = 0;
  for (const e of entries)
    changedByGroup[e.groupId] = (changedByGroup[e.groupId] ?? 0) + 1;
  return { entries, changedByGroup };
}

/**
 * An extra lesson's words for the diff, from the plan that holds it: `of` and
 * the reason from the plan's spread summary, the summary being there whenever
 * the plan carries extras (taught and frozen ones too, with the spread off).
 * A summary that does not name the item falls back to the group's highest
 * extra of it in the plan, and the reason the sequencer gives when none is known.
 */
function extraWords(
  s: PlanSnapshot,
  groupId: GroupId,
  lesson: { itemId: string; n: number },
): { n: number; of: number; reason: string } {
  const given = spreadOf(s)?.given.find((g) => g.itemId === lesson.itemId);
  let most = lesson.n;
  for (const p of s.placements) {
    if (p.groupId !== groupId) continue;
    const x = parseLessonId(p.lessonId);
    if (x.kind === "extra" && x.itemId === lesson.itemId && x.n > most)
      most = x.n;
  }
  return {
    n: lesson.n,
    of: given?.extras ?? most,
    reason: given?.reason ?? "extra time",
  };
}

/** The draft entries of `diffSnapshots`: each group and draft id on its own, history never listed. */
function diffDrafts(
  before: PlanSnapshot | null,
  after: PlanSnapshot,
  hit: (p: Pick<Placement, "slotKey" | "viaCover">) => boolean,
  gone: (p: Pick<Placement, "slotKey">) => boolean,
): PlanDiffEntry[] {
  const byDraft = new Map<
    string,
    { b: DraftPlacement[]; a: DraftPlacement[] }
  >();
  const bucket = (d: DraftPlacement) => {
    const key = `${d.groupId}\u0000${d.draftId}`;
    const entry = byDraft.get(key) ?? { b: [], a: [] };
    byDraft.set(key, entry);
    return entry;
  };
  for (const d of before ? draftsOf(before) : []) bucket(d).b.push(d);
  for (const d of draftsOf(after)) bucket(d).a.push(d);
  const assessmentAt = new Map<string, string>();
  for (const x of [...after.assessments].sort((p, q) =>
    cmp(p.itemId, q.itemId),
  ))
    if (!assessmentAt.has(`${x.groupId}\u0000${x.slotKey}`))
      assessmentAt.set(`${x.groupId}\u0000${x.slotKey}`, x.itemId);
  const words = (d: DraftPlacement, replacedBy: string | null) => ({
    title: draftTitle(d.reportName),
    reason: draftReason(d),
    replacedBy,
  });
  const live = (list: DraftPlacement[]) =>
    list.find((d) => d.state === "planned");
  const entries: PlanDiffEntry[] = [];
  for (const { b, a } of byDraft.values()) {
    const bLive = live(b);
    const aLive = live(a);
    if (!aLive) {
      // gone, unless it is now history on the same slot
      if (!bLive || a.some((d) => d.slotKey === bLive.slotKey)) continue;
      const at = { slotKey: bLive.slotKey, viaCover: false };
      const replacedBy =
        assessmentAt.get(`${bLive.groupId}\u0000${bLive.slotKey}`) ?? null;
      entries.push({
        groupId: bLive.groupId,
        lessonId: bLive.draftId,
        change: replacedBy === null ? "removed" : "state",
        from: bLive.slotKey,
        to: replacedBy === null ? null : bLive.slotKey,
        fromState: "planned",
        toState: replacedBy === null ? null : "planned",
        hitByDisruption: replacedBy === null && hit(at),
        slotGone: replacedBy === null && gone(at),
        draft: words(bLive, replacedBy),
      });
      continue;
    }
    const prior = bLive ?? b.find((d) => d.slotKey === aLive.slotKey);
    if (!prior) {
      entries.push({
        groupId: aLive.groupId,
        lessonId: aLive.draftId,
        change: "added",
        from: null,
        to: aLive.slotKey,
        fromState: null,
        toState: "planned",
        hitByDisruption: false,
        slotGone: false,
        draft: words(aLive, null),
      });
    } else if (prior.slotKey !== aLive.slotKey) {
      const at = { slotKey: prior.slotKey, viaCover: false };
      entries.push({
        groupId: aLive.groupId,
        lessonId: aLive.draftId,
        change: "moved",
        from: prior.slotKey,
        to: aLive.slotKey,
        fromState: "planned",
        toState: "planned",
        hitByDisruption: hit(at),
        slotGone: gone(at),
        draft: words(aLive, null),
      });
    } else if (
      bLive &&
      bLive.covers.join("\u0000") !== aLive.covers.join("\u0000")
    ) {
      entries.push({
        groupId: aLive.groupId,
        lessonId: aLive.draftId,
        change: "covers",
        from: bLive.slotKey,
        to: aLive.slotKey,
        fromState: "planned",
        toState: "planned",
        hitByDisruption: false,
        slotGone: false,
        draft: {
          ...words(aLive, null),
          covers: { before: [...bLive.covers], after: [...aLive.covers] },
        },
      });
    }
  }
  return entries;
}

/** Every group a plan says anything about, including one that got no placement. */
function groupIds(s: PlanSnapshot | null): Set<GroupId> {
  const ids = new Set<GroupId>();
  if (s === null) return ids;
  for (const p of s.placements) ids.add(p.groupId);
  for (const a of s.assessments) ids.add(a.groupId);
  for (const o of s.overflow) ids.add(o.groupId);
  for (const c of s.conflicts) if ("groupId" in c) ids.add(c.groupId);
  return ids;
}

/**
 * The lessons each group never has placed: listed in an overflow entry (late
 * for some checkpoint) and with no placement that is not skipped. In the order
 * the overflow lists them, each once; groups with none are left out. The
 * proposal names these and `planMetrics` counts them.
 */
export function neverPlaced(s: PlanSnapshot): Record<GroupId, LessonId[]> {
  const placed = new Set(
    s.placements
      .filter((p) => !isNotTaught(p))
      .map((p) => `${p.groupId}\u0000${p.lessonId}`),
  );
  const out: Record<GroupId, LessonId[]> = {};
  for (const o of s.overflow)
    for (const id of o.lessonIds) {
      if (isFlex(id) || placed.has(`${o.groupId}\u0000${id}`)) continue;
      const list = out[o.groupId] ?? [];
      if (!list.includes(id)) list.push(id);
      out[o.groupId] = list;
    }
  return out;
}

/**
 * Numbers per group for the proposal summary.
 * - `placed`: lessons of her scheme that have a placement (a declared lesson
 *   counts; a skipped one does not, the lesson is waiting to be placed again).
 *   Extra lessons (M2c) are not hers and are counted apart.
 * - `extra`: extra lessons still planned on a slot (not history).
 * - `spare`: spare lessons in the whole plan, outside the revision block.
 * - `revision`: lessons of the revision block (`Placement.purpose`).
 * - `overflow`: lessons never placed, meaning not placed by the final content
 *   checkpoint. An overflow entry lists lessons that are late for one
 *   checkpoint, so a lesson can be listed at several and is counted once, and
 *   only when it has no placement at all. An extra that could not be placed
 *   is counted too (only one she already had can be: a new extra is never
 *   late), so placed plus overflow is her scheme's total when no extra is.
 * - `lastContentDate`: the date of the last content lesson, an extra included.
 * - `officialExam`: the plan's first official exam checkpoint, if any. A
 *   checkpoint does not say which groups sit it, so every group gets it.
 * `slots` is kept for the contract of the plan index; the numbers do not need it.
 */
export function planMetrics(
  s: PlanSnapshot,
  _slots: readonly Slot[],
): PlanMetrics {
  const exam = s.checkpoints
    .filter((c) => c.kind === "exam")
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.id, b.id))[0];
  const officialExam = exam
    ? { code: exam.id.replace(/^cp:exam:/, ""), date: exam.date }
    : null;
  const perGroup: PlanMetrics["perGroup"] = {};
  const never = neverPlaced(s);
  for (const g of groupIds(s)) {
    const mine = s.placements.filter((p) => p.groupId === g && !isNotTaught(p));
    const lessons = mine.filter((p) => !isFlex(p.lessonId));
    const flex = mine.filter((p) => isFlex(p.lessonId) && p.slotKey !== null);
    const placed = new Set(
      lessons.filter((p) => !isExtra(p.lessonId)).map((p) => p.lessonId),
    );
    const extra = lessons.filter(
      (p) => isExtra(p.lessonId) && p.state === "planned" && p.slotKey !== null,
    );
    const late = never[g] ?? [];
    const dates = lessons.flatMap((p) =>
      p.slotKey === null ? [] : [slotDate(p.slotKey)],
    );
    perGroup[g] = {
      placed: placed.size,
      extra: extra.length,
      spare: flex.filter((p) => p.purpose !== "revision").length,
      revision: flex.filter((p) => p.purpose === "revision").length,
      overflow: late.length,
      lastContentDate: dates.sort().at(-1) ?? null,
      officialExam,
    };
  }
  return { perGroup };
}

/**
 * A candidate plan from `inputs`, planned on top of `head` (the head replaces
 * `inputs.previous`), with its diff, the metrics before and after, and the
 * conflicts. Nothing is stored: she accepts or cancels.
 */
export function propose(args: {
  planId: string;
  baseRevisionId: string | null;
  head: PlanSnapshot | null;
  inputs: PlanInputs;
  label: string;
}): Proposal {
  const candidate = sequence({ ...args.inputs, previous: args.head });
  return {
    planId: args.planId,
    baseRevisionId: args.baseRevisionId,
    label: args.label,
    candidate,
    diff: diffSnapshots(
      args.head,
      candidate,
      args.inputs.slots,
      args.inputs.coverChoices,
    ),
    before: args.head ? planMetrics(args.head, args.inputs.slots) : null,
    after: planMetrics(candidate, args.inputs.slots),
    conflicts: candidate.conflicts,
  };
}

/**
 * The plan sequenced from today's inputs on top of the head: what a re-plan
 * would give now. `isUpToDate` compares it with the head; parity and the
 * catch-up options read it, so a disruption she recorded but has not yet
 * re-planned is counted (M3 pre-flight finding 13).
 */
export function freshOnHead(
  inputs: PlanInputs,
  head: PlanSnapshot,
): PlanSnapshot {
  return sequence({ ...inputs, previous: head });
}

/** The plan she is on now; null before the first accepted plan. */
export function headSnapshot(chain: PlanChain): PlanSnapshot | null {
  return chain.headId === null
    ? null
    : (chain.revisions[chain.headId]?.snapshot ?? null);
}

/**
 * Makes the proposal's candidate the new head, as an immutable revision whose
 * parent is the old head. Refused as `stale` unless the proposal was made on
 * the current head (and for this plan). The chain given is never changed.
 */
export function acceptProposal(
  chain: PlanChain,
  proposal: Proposal,
  meta: { id: string; createdAt: string },
): { ok: true; chain: PlanChain } | { ok: false; reason: "stale" } {
  if (
    proposal.planId !== chain.planId ||
    proposal.baseRevisionId !== chain.headId
  )
    return { ok: false, reason: "stale" };
  if (meta.id in chain.revisions)
    throw new Error(`revision ${meta.id} already exists`);
  const revision: PlanRevision = {
    id: meta.id,
    planId: chain.planId,
    parentId: chain.headId,
    label: proposal.label,
    createdAt: meta.createdAt,
    // A copy, so the proposal can never change a saved revision. A snapshot is plain JSON.
    snapshot: JSON.parse(JSON.stringify(proposal.candidate)) as PlanSnapshot,
  };
  return {
    ok: true,
    chain: {
      planId: chain.planId,
      headId: revision.id,
      revisions: { ...chain.revisions, [revision.id]: revision },
    },
  };
}

/**
 * Back to the parent revision. The undone revision stays in the chain, and the
 * facts behind it (log, disruptions) are not touched.
 */
export function undo(
  chain: PlanChain,
): { ok: true; chain: PlanChain } | { ok: false; reason: "nothing-to-undo" } {
  const head =
    chain.headId === null ? undefined : chain.revisions[chain.headId];
  if (!head || head.parentId === null)
    return { ok: false, reason: "nothing-to-undo" };
  return { ok: true, chain: { ...chain, headId: head.parentId } };
}

/**
 * Forward again to a revision she undid (M6b, Task R.1). Only while the head is
 * still that revision's parent: once anything newer was accepted, or it was
 * never undone, it is refused as `not-undone`. The chain given is never changed.
 * The API also requires it to be the revision stored by the last undo
 * (`plans.redo_id`, cleared by any new head or a redo), which it reads from the
 * store (`redoPlan`).
 */
export function redo(
  chain: PlanChain,
  revisionId: string,
): { ok: true; chain: PlanChain } | { ok: false; reason: "not-undone" } {
  const revision = chain.revisions[revisionId];
  if (
    !revision ||
    revision.planId !== chain.planId ||
    chain.headId === null ||
    revision.parentId !== chain.headId
  )
    return { ok: false, reason: "not-undone" };
  return { ok: true, chain: { ...chain, headId: revision.id } };
}

/**
 * JSON text with object keys sorted: the same text for deep-equal snapshots, a
 * different one otherwise. The report match (Task 4.2b) is left out: it is
 * bookkeeping that keys the inputs, and two equal plans from inputs that
 * differ (a log entry a change writes, say) are the same plan.
 */
export function snapshotKey({
  reportMatch: _match,
  ...s
}: PlanSnapshot): string {
  // a snapshot stored before M2b has no drafts list: it equals one with none;
  // one stored before M2c has no spread: it equals one with spread null
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([, x]) => x !== undefined)
              .sort(([x], [y]) => cmp(x, y))
              .map(([k, x]) => [k, canon(x)]),
          )
        : v;
  return JSON.stringify(
    canon({ ...s, drafts: draftsOf(s), spread: spreadOf(s) }),
  );
}

/**
 * True when the two plans differ in nothing but the state of history placements
 * (assumed to taught, cover or homework, and so on). A skip is not one of them:
 * a skipped lesson has to be taught again, so the plan behind it changes.
 * Drafts behind her are read the same way: assumed and taught are equal, a
 * draft that was not sat (`skipped`) is a change.
 *
 * The spread summary (M2c) is compared as what it gives (each item and its
 * number of extras) and what it holds back. Its budget falls as spare lessons
 * pass, and an item that starts becomes `kept`: neither is a change by itself,
 * nor is the reason's wording or the buffer warning. A plan with no summary is
 * not one with a summary, even an empty one. The report match (Task 4.2b) is
 * bookkeeping and is not compared (`snapshotKey` leaves it out): a plan stored
 * before it was carried equals one with it.
 *
 * A window spare lesson (`flex:${groupId}:${checkpointId}#n`) is compared by
 * its slot, its window and its purpose, never by its running number: the
 * numbers restart in a new plan once the window's earlier spares are behind
 * her, so they change as days pass. Stored ids are left as they are.
 */
export function sameExceptHistoryStates(
  a: PlanSnapshot,
  b: PlanSnapshot,
): boolean {
  const normal = (s: PlanSnapshot): PlanSnapshot => ({
    ...s,
    placements: s.placements.map((p) => ({
      ...p,
      lessonId: unnumbered(p.lessonId, p.groupId),
      state: isHistory(p) && !isNotTaught(p) ? "taught" : p.state,
    })),
    overflow: s.overflow.map((o) => ({
      ...o,
      lessonIds: o.lessonIds.map((id) => unnumbered(id, o.groupId)),
    })),
    drafts: draftsOf(s).map((d) =>
      d.state === "assumed" ? { ...d, state: "taught" } : d,
    ),
    spread: comparedSpread(spreadOf(s)),
  });
  return snapshotKey(normal(a)) === snapshotKey(normal(b));
}

/** A window spare's id without its running number (`flex:${groupId}:${checkpointId}#`); any other id as it is. */
function unnumbered(id: LessonId, groupId: GroupId): LessonId {
  const checkpointId = windowSpareCheckpoint(id, groupId);
  return checkpointId === null ? id : `flex:${groupId}:${checkpointId}#`;
}

/** The parts of a spread summary that are the plan, as a summary with the rest blanked. */
function comparedSpread(summary: SpreadSummary | null): SpreadSummary | null {
  if (summary === null) return null;
  return {
    buffer: 0,
    budget: 0,
    given: summary.given.map((g) => ({
      itemId: g.itemId,
      extras: g.extras,
      kept: false,
      reason: "",
    })),
    heldBack: summary.heldBack,
    belowBuffer: [],
  };
}

/**
 * The head as a new plan made today would show it if nothing else had changed:
 * lessons and drafts dated before today that were only planned are assumed, past spare
 * lessons on slots she did not edit are dropped (a new plan drops them), past
 * assessments stay as history (a new plan keeps them), and past checkpoints
 * and the overflow at them are gone.
 * Conflicts that a new plan no longer reports go too: a pin or deadline on a
 * lesson that is now behind her is moot, and so is a slot pin whose slot is, a frozen assessment whose slot is
 * past is no longer frozen, and a report with no lesson for a draft is moot
 * once its deadline (read from the head's drafts of that report) is before
 * today. Absorbed buffer lessons are kept as they are: they carry no date, and
 * a new plan absorbs them again while their checkpoint is ahead.
 */
function headAsOf(
  head: PlanSnapshot,
  today: IsoDate,
  editedSlots: ReadonlySet<SlotKey>,
): PlanSnapshot {
  const past = (key: SlotKey | null) => key !== null && slotDate(key) < today;
  const checkpoints = head.checkpoints.filter((c) => c.date >= today);
  const kept = new Set(checkpoints.map((c) => c.id));
  const placements = head.placements
    .filter(
      (p) =>
        !(
          past(p.slotKey) &&
          isFlex(p.lessonId) &&
          p.state === "planned" &&
          !editedSlots.has(p.slotKey ?? "")
        ),
    )
    .map((p) =>
      past(p.slotKey) && p.state === "planned"
        ? { ...p, state: "assumed" as const }
        : p,
    );
  const done = new Set(
    placements
      .filter((p) => DELIVERED_STATES.has(p.state))
      .map((p) => `${p.groupId}\u0000${p.lessonId}`),
  );
  const deadlineOf = new Map(
    draftsOf(head).map((d) => [d.reportKey, d.deadline]),
  );
  const moot = (c: Conflict): boolean => {
    switch (c.kind) {
      case "draft-no-lesson":
        // a new plan says nothing about a draft for a report already due
        return (
          c.itemId.startsWith("draft:") &&
          (deadlineOf.get(c.reportKey) ?? today) < today
        );
      case "pin-frozen":
      case "pin-slot-unavailable":
      case "pin-lesson-unknown":
        // a pin whose slot is behind her is moot, as is one on a lesson done
        return (
          (c.slotKey !== null && past(c.slotKey)) ||
          done.has(`${c.groupId}\u0000${c.lessonId}`)
        );
      case "not-after-missed":
      case "hl-prerequisite":
        return done.has(`${c.groupId}\u0000${c.lessonId}`);
      case "anchor-frozen":
      case "swap-unavailable":
        return past(c.slotKey);
      case "homework-unavailable":
        // a frozen lesson is soon behind her, and then homework on it is moot
        return (
          c.reason === "frozen" && done.has(`${c.groupId}\u0000${c.lessonId}`)
        );
      default:
        return false;
    }
  };
  const drafts = draftsOf(head).map((d) =>
    past(d.slotKey) && d.state === "planned"
      ? { ...d, state: "assumed" as const }
      : d,
  );
  return {
    ...head,
    today,
    placements,
    drafts,
    conflicts: head.conflicts.filter((c) => !moot(c)),
    checkpoints,
    overflow: head.overflow.filter(
      (o) => o.checkpointId === null || kept.has(o.checkpointId),
    ),
  };
}

/**
 * Whether the accepted plan still is the plan: `fresh` is a new plan made
 * today on top of `head` (`sequence` with `previous: head`). It is up to date
 * when the two differ in nothing but the passing of time and history states
 * (`sameExceptHistoryStates`; a skip is a change), and every lesson and
 * assessment of the head from today on still has a usable slot in `slots`.
 * The second rule covers lessons she cancelled after the plan was accepted:
 * the plan does not move until she accepts a new one.
 *
 * Once the head's revision block has begun (its "Before revision" checkpoint
 * is before today), a new plan's checkpoint is only the first revision lesson
 * from today on, a day later each day: its row is not compared. Lessons that
 * are never placed are compared per group wherever the overflow lists them
 * (`neverPlacedApart`), as they move on when the checkpoint listing them passes.
 */
export function isUpToDate(args: {
  head: PlanSnapshot;
  fresh: PlanSnapshot;
  slots: readonly Slot[];
  flexEdits: readonly FlexEdit[];
}): boolean {
  const { head, fresh } = args;
  const today = fresh.today;
  const status = new Map(args.slots.map((s) => [s.key, s.status]));
  const lost = (key: SlotKey) => {
    if (slotDate(key) < today) return false;
    const s = status.get(key);
    return s !== "open" && s !== "cover";
  };
  if (
    head.placements.some(
      (p) => p.slotKey !== null && !isHistory(p) && lost(p.slotKey),
    ) ||
    head.assessments.some((a) => lost(a.slotKey)) ||
    draftsOf(head).some((d) => d.state === "planned" && lost(d.slotKey))
  )
    return false;
  const edited = new Set(args.flexEdits.map((e) => e.slotKey));
  // once the head's revision block has begun, a new plan's checkpoint row
  // is only its first revision lesson from today on: not compared
  const begun = head.checkpoints.find(
    (c) => c.kind === "revision" && c.date < today,
  );
  const asOf = headAsOf(head, today, edited);
  return sameExceptHistoryStates(
    neverPlacedApart(
      undatedNoSlotAsOf(
        begun === undefined
          ? fresh
          : {
              ...fresh,
              checkpoints: fresh.checkpoints.filter((c) => c.id !== begun.id),
            },
      ),
      fresh,
    ),
    neverPlacedApart(undatedNoSlotAsOf(asOf, head.today, fresh), head),
  );
}

/**
 * `s` with its conflicts in a fixed order, and (given `headDay` and `fresh`)
 * each `assessment-no-slot` dated `headDay`, the head's own day, re-dated to
 * `fresh.today` when `fresh` reports the same group and item dated its today.
 * Such a conflict is an undated assessment's: it is dated the day the plan is
 * made, so its date moves each day while the conflict stays. A dated
 * assessment keeps its own date in both plans, so it never matches both days,
 * and a conflict that appears or goes is still a change.
 */
function undatedNoSlotAsOf(
  s: PlanSnapshot,
  headDay?: IsoDate,
  fresh?: PlanSnapshot,
): PlanSnapshot {
  const today = fresh?.today;
  const todays = new Set(
    (fresh?.conflicts ?? []).flatMap((c) =>
      c.kind === "assessment-no-slot" && c.date === today
        ? [`${c.groupId}\u0000${c.itemId}`]
        : [],
    ),
  );
  const conflicts = s.conflicts.map((c) =>
    c.kind === "assessment-no-slot" &&
    today !== undefined &&
    c.date === headDay &&
    todays.has(`${c.groupId}\u0000${c.itemId}`)
      ? { ...c, date: today }
      : c,
  );
  const text = (c: Conflict) => JSON.stringify(c);
  return {
    ...s,
    conflicts: [...conflicts].sort((x, y) => cmp(text(x), text(y))),
  };
}

/**
 * `s` with the lessons `whole` never places (`neverPlaced`) taken out of its
 * overflow entries and listed apart, one entry per group at no checkpoint,
 * sorted. Such a lesson moves to a later checkpoint, or to none, once the
 * checkpoint that listed it is behind her: it is compared as never placed,
 * wherever it is listed. Lessons late for a checkpoint but placed after it
 * stay in their entries.
 */
function neverPlacedApart(s: PlanSnapshot, whole: PlanSnapshot): PlanSnapshot {
  const never = neverPlaced(whole);
  const isNever = (groupId: GroupId, id: LessonId) =>
    never[groupId]?.includes(id) ?? false;
  return {
    ...s,
    overflow: [
      ...s.overflow
        .map((o) => ({
          ...o,
          lessonIds: o.lessonIds.filter((id) => !isNever(o.groupId, id)),
        }))
        .filter((o) => o.lessonIds.length > 0),
      ...Object.keys(never)
        .sort(cmp)
        .map((groupId) => ({
          checkpointId: null,
          groupId,
          lessonIds: [...(never[groupId] ?? [])].sort(cmp),
        })),
    ],
  };
}
