import { draftTitle } from "./assessment-rule.ts";
import type { Term } from "./calendar.ts";
import type { IsoDate } from "./dates.ts";
import {
  affectedBy,
  type DisruptionInput,
  disruptionsOf,
  teacherLedMissed,
} from "./disruptions.ts";
import type { EventClassification } from "./events.ts";
import { slotDate } from "./history.ts";
import { type LessonId, parseLessonId } from "./lessons.ts";
import {
  type CoverChoice,
  draftsOf,
  type HomeworkMode,
  type LessonLogEntry,
  type Merge,
  type PaceHold,
  type Pin,
  type PlanInputs,
  type PlanSnapshot,
} from "./plan.ts";
import {
  isUpToDate,
  type Proposal,
  propose,
  sameExceptHistoryStates,
} from "./revisions.ts";
import { sequence } from "./sequence.ts";
import { disruptionHitsSlot, type Slot, type SlotKey } from "./slots.ts";
import type { CourseId, GroupId, TimetableVersion } from "./timetable.ts";

/**
 * One change she can preview before it is stored (M3): a fact (a disruption,
 * its removal, event confirmations, the timetable, the terms) or a decision
 * (cover choices, pins, merges, homework, holds). The API stores it; the
 * engine only needs it for the proposal's label and for what it hits.
 * `decisions` names its course: decisions are kept per course.
 */
export type PlanChange =
  | {
      kind: "add-disruption";
      input: DisruptionInput;
      coverChoices: CoverChoice[];
    }
  | { kind: "remove-disruption"; batchId: string }
  | { kind: "classify-events"; classifications: EventClassification[] }
  | { kind: "set-cover-choices"; coverChoices: CoverChoice[] }
  | { kind: "set-timetable"; version: TimetableVersion }
  | { kind: "set-terms"; terms: Term[] }
  | {
      kind: "decisions";
      courseId: CourseId;
      pins?: Pin[] | undefined;
      merges?: Merge[] | undefined;
      homework?: HomeworkMode[] | undefined;
      holds?: PaceHold[] | undefined;
      removePinIds?: string[] | undefined;
      removeMergeIds?: string[] | undefined;
    };

/**
 * One plan a change may touch: its head, and the engine's inputs for today
 * before and after the change. `inputsAfter` is the stored inputs with the
 * change overlaid, before the log entries the change writes for past lessons
 * (`changeCorrections`): `previewChange` adds those itself.
 */
export interface ChangePlan {
  planId: string;
  baseRevisionId: string | null;
  head: PlanSnapshot | null;
  inputsBefore: PlanInputs;
  inputsAfter: PlanInputs;
}

/** A lesson of a head the change hits: one of her lessons, or a drafted assessment (`lessonId` is the draft id). */
export interface AffectedLesson {
  groupId: GroupId;
  lessonId: LessonId;
  slotKey: SlotKey;
  itemTitle: string;
  kind: "lesson" | "draft";
}

export interface ChangePreview {
  /** One per plan the change re-plans, by plan id. */
  proposals: Proposal[];
  /** The head lessons on slots the change hits, past ones included, in slot order. */
  affected: AffectedLesson[];
  /** Teacher-led lessons missed in the candidate minus in the head, per group; groups with no change are left out. */
  teacherLedLost: Record<GroupId, number>;
  /** How many lesson log entries the change writes for past lessons (`changeCorrections`). */
  corrections: number;
}

/** A log entry a change writes for a past lesson; the repository gives it its `seq`. */
export type CorrectionEntry = Omit<LessonLogEntry, "seq"> & {
  slotKey: SlotKey;
  outcome: "cover" | "skipped";
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);
const groupOf = (key: SlotKey) => key.split("|")[0] ?? "";
/** Slot order read from the key: date, then period, then group. */
const byKey = (a: SlotKey, b: SlotKey) =>
  cmp(slotDate(a), slotDate(b)) ||
  periodOf(a) - periodOf(b) ||
  cmp(groupOf(a), groupOf(b));

const range = (from: IsoDate, to: IsoDate) =>
  from === to ? from : `${from} to ${to}`;

/** The name of the revision a change becomes. */
export function changeLabel(change: PlanChange): string {
  switch (change.kind) {
    case "add-disruption":
      return change.input.effect === "cover"
        ? `Absent ${range(change.input.from, change.input.to)}`
        : `Lessons cancelled ${range(change.input.from, change.input.to)}`;
    case "remove-disruption":
      return "Cancellation removed";
    case "classify-events":
      return "Calendar events confirmed";
    case "set-cover-choices":
      return "Cover choices";
    case "set-timetable":
      return `Timetable from ${change.version.validFrom}`;
    case "set-terms":
      return "Term dates changed";
    case "decisions":
      return "Plan decisions";
  }
}

/** Her choice on each slot; with two for one slot (stored before M3), the first in sorted order, as `sequence` reads them. */
function choiceOf(
  choices: readonly CoverChoice[],
): Map<SlotKey, CoverChoice["choice"]> {
  const out = new Map<SlotKey, CoverChoice["choice"]>();
  const sorted = [...choices].sort(
    (a, b) =>
      cmp(a.slotKey, b.slotKey) ||
      cmp(a.choice, b.choice) ||
      cmp(a.swapLessonId ?? "", b.swapLessonId ?? ""),
  );
  for (const c of sorted) if (!out.has(c.slotKey)) out.set(c.slotKey, c.choice);
  return out;
}

/**
 * How much of a slot is left for the lesson planned on it: 0 open, 1 cover
 * kept, 2 cover given to another lesson, 3 lost (cancelled, cover marked
 * lost, or no slot at all).
 */
function loss(
  status: Slot["status"] | undefined,
  choice: CoverChoice["choice"] | undefined,
): number {
  if (status === undefined || status === "cancelled") return 3;
  if (status === "open") return 0;
  return choice === "lost" ? 3 : choice === "swap" ? 2 : 1;
}

/** Each slot key's loss before and after the change. */
function slotLoss(plan: ChangePlan) {
  const status = (inputs: PlanInputs) =>
    new Map(inputs.slots.map((s) => [s.key, s.status]));
  const before = status(plan.inputsBefore);
  const after = status(plan.inputsAfter);
  const choiceBefore = choiceOf(plan.inputsBefore.coverChoices);
  const choiceAfter = choiceOf(plan.inputsAfter.coverChoices);
  return (key: SlotKey) => ({
    before: loss(before.get(key), choiceBefore.get(key)),
    after: loss(after.get(key), choiceAfter.get(key)),
    statusBefore: before.get(key),
    statusAfter: after.get(key),
    choiceBefore: choiceBefore.get(key),
    choiceAfter: choiceAfter.get(key),
  });
}

/**
 * The log entries a change writes for lessons already behind her (spec 10.8:
 * a past disruption is a fact about what happened). `base` is the plan made
 * from `inputsBefore` on the head. Each of her lessons (own or extra) dated
 * before today that is still `assumed` there, on a slot the change turns
 * cancelled or cover (or whose cover choice it changes), gets `cover` when the
 * cover was kept, else `skipped` (cancelled, lost, or given to another lesson).
 * A lesson she has already answered for is left as she said. In slot order.
 */
function correctionsFrom(
  base: PlanSnapshot,
  plan: ChangePlan,
): CorrectionEntry[] {
  if (plan.head === null) return [];
  const today = plan.inputsAfter.today;
  const lossOf = slotLoss(plan);
  const out: CorrectionEntry[] = [];
  for (const p of base.placements) {
    if (p.state !== "assumed" || p.slotKey === null) continue;
    if (slotDate(p.slotKey) >= today) continue;
    const kind = parseLessonId(p.lessonId).kind;
    if (kind !== "lesson" && kind !== "extra") continue;
    const l = lossOf(p.slotKey);
    if (l.statusAfter !== "cancelled" && l.statusAfter !== "cover") continue;
    if (l.statusBefore === l.statusAfter && l.choiceBefore === l.choiceAfter)
      continue;
    out.push({
      groupId: p.groupId,
      lessonId: p.lessonId,
      slotKey: p.slotKey,
      outcome: l.after === 1 ? "cover" : "skipped",
      recordedOn: today,
      note: null,
    });
  }
  return out.sort(
    (a, b) =>
      byKey(a.slotKey, b.slotKey) ||
      cmp(a.groupId, b.groupId) ||
      cmp(a.lessonId, b.lessonId),
  );
}

/** The log entries the change writes for this plan's past lessons (see `previewChange`). The API's apply writes exactly these. */
export function changeCorrections(plan: ChangePlan): CorrectionEntry[] {
  return correctionsFrom(
    sequence({ ...plan.inputsBefore, previous: plan.head }),
    plan,
  );
}

/** The inputs with the entries appended to the log, numbered after every stored entry, as the repository would. */
function withLog(inputs: PlanInputs, entries: CorrectionEntry[]): PlanInputs {
  if (entries.length === 0) return inputs;
  const last = Math.max(0, ...inputs.log.map((e) => e.seq));
  return {
    ...inputs,
    log: [
      ...inputs.log,
      ...entries.map((e, n) => ({ ...e, seq: last + n + 1 })),
    ],
  };
}

/** The head lessons and drafts the change hits, with their topic. */
function affectedIn(change: PlanChange, plan: ChangePlan): AffectedLesson[] {
  const head = plan.head;
  if (head === null) return [];
  const after = plan.inputsAfter;
  const groups = after.groups;
  const mine = new Set(groups.map((g) => g.id));
  const titleOf = new Map(after.items.map((i) => [i.id, i.title]));
  const topic = (lessonId: LessonId) => {
    const parsed = parseLessonId(lessonId);
    return parsed.kind === "lesson" || parsed.kind === "extra"
      ? (titleOf.get(parsed.itemId) ?? parsed.itemId)
      : lessonId;
  };
  let hit: (key: SlotKey) => boolean;
  let lessons: AffectedLesson[];
  if (change.kind === "add-disruption") {
    // the disruption's own reach, past slots included
    const rows = disruptionsOf(change.input, () => "preview");
    const yearOf = new Map(groups.map((g) => [g.id, g.yearGroup]));
    const slotOf = new Map(after.slots.map((s) => [s.key, s]));
    hit = (key) => {
      const slot = slotOf.get(key);
      return (
        slot !== undefined &&
        rows.some((d) => disruptionHitsSlot(d, slot, yearOf))
      );
    };
    lessons = affectedBy(head, after.slots, rows, groups).map(
      ({ placement, slot }) => ({
        groupId: placement.groupId,
        lessonId: placement.lessonId,
        slotKey: slot.key,
        itemTitle: topic(placement.lessonId),
        kind: "lesson",
      }),
    );
  } else {
    // anything else hits the slots it leaves with less for the lesson on them
    const lossOf = slotLoss(plan);
    hit = (key) => {
      const l = lossOf(key);
      return l.after > l.before;
    };
    lessons = head.placements
      .filter(
        (p): p is typeof p & { slotKey: SlotKey } =>
          p.slotKey !== null &&
          mine.has(p.groupId) &&
          parseLessonId(p.lessonId).kind !== "spare" &&
          hit(p.slotKey),
      )
      .map((p) => ({
        groupId: p.groupId,
        lessonId: p.lessonId,
        slotKey: p.slotKey,
        itemTitle: topic(p.lessonId),
        kind: "lesson",
      }));
  }
  const drafts = draftsOf(head)
    .filter((d) => mine.has(d.groupId) && hit(d.slotKey))
    .map(
      (d): AffectedLesson => ({
        groupId: d.groupId,
        lessonId: d.draftId,
        slotKey: d.slotKey,
        itemTitle: draftTitle(d.reportName),
        kind: "draft",
      }),
    );
  return [...lessons, ...drafts];
}

/**
 * What a change would do to every plan it touches, before anything is
 * stored (spec 10.8). For each plan: the change's log entries for past
 * lessons are added to `inputsAfter`, and a proposal is made on the head. A
 * plan is proposed when the change alters its plan beyond history states
 * (the plan made from `inputsBefore` on the head and the candidate differ by
 * `sameExceptHistoryStates`, conflicts included) and the head is then no
 * longer up to date. So a plan the change cannot touch is not listed, and
 * neither is one where only history changes (a past absence with cover kept).
 * `teacherLedLost` compares the candidate with the head (the plan she is on,
 * which a recorded but undecided absence has not changed), per group.
 */
export function previewChange(args: {
  change: PlanChange;
  plans: readonly ChangePlan[];
}): ChangePreview {
  const label = changeLabel(args.change);
  const proposals: Proposal[] = [];
  const affected: AffectedLesson[] = [];
  const lost = new Map<GroupId, number>();
  let corrections = 0;
  const plans = [...args.plans].sort((a, b) => cmp(a.planId, b.planId));
  for (const plan of plans) {
    const base = sequence({ ...plan.inputsBefore, previous: plan.head });
    const entries = correctionsFrom(base, plan);
    corrections += entries.length;
    const inputs = withLog(plan.inputsAfter, entries);
    const proposal = propose({
      planId: plan.planId,
      baseRevisionId: plan.baseRevisionId,
      head: plan.head,
      inputs,
      label,
    });
    const touched = !sameExceptHistoryStates(base, proposal.candidate);
    if (
      touched &&
      (plan.head === null ||
        !isUpToDate({
          head: plan.head,
          fresh: proposal.candidate,
          slots: inputs.slots,
          flexEdits: inputs.flexEdits,
        }))
    )
      proposals.push(proposal);
    affected.push(...affectedIn(args.change, plan));
    const missedBefore = teacherLedMissed(plan.head ?? base);
    const missedAfter = teacherLedMissed(proposal.candidate);
    for (const g of new Set([
      ...Object.keys(missedBefore),
      ...Object.keys(missedAfter),
    ])) {
      const delta =
        (missedAfter[g]?.length ?? 0) - (missedBefore[g]?.length ?? 0);
      if (delta !== 0) lost.set(g, (lost.get(g) ?? 0) + delta);
    }
  }
  return {
    proposals,
    affected: affected.sort(
      (a, b) =>
        byKey(a.slotKey, b.slotKey) ||
        cmp(a.lessonId, b.lessonId) ||
        cmp(a.kind, b.kind),
    ),
    teacherLedLost: Object.fromEntries([...lost].sort(([a], [b]) => cmp(a, b))),
    corrections,
  };
}
