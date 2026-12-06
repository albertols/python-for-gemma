// Specification coverage for one group (M6, Task 6.3; spec section 10.11).
// It reads the head as the board does (`itemSpans`, `shownState`): her log
// first, a lesson still planned on a past day assumed. It plans nothing.
import type { IsoDate } from "./dates.ts";
import { slotDate } from "./history.ts";
import { dayMonth } from "./hl.ts";
import { undatedBehind } from "./lessons.ts";
import type { CurriculumPack, SpecPoint } from "./pack.ts";
import {
  type DraftPlacement,
  draftsOf,
  type LessonLogEntry,
  type PlanSnapshot,
  type Position,
} from "./plan.ts";
import type { GroupOverride, SowItem } from "./scheme.ts";
import type { Slot, SlotKey } from "./slots.ts";
import type { Group, GroupId } from "./timetable.ts";
import {
  type ItemSpan,
  itemSpans,
  loggedOutcomes,
  type TaughtBasis,
} from "./views.ts";

export type CoverageState =
  | "out-of-scope"
  | "unmapped"
  | "not-in-scheme"
  | "not-started"
  | "partial"
  | "taught";

/** Every coverage state, in the order the summary counts them. */
export const COVERAGE_STATES: readonly CoverageState[] = [
  "out-of-scope",
  "unmapped",
  "not-in-scheme",
  "not-started",
  "partial",
  "taught",
];

/**
 * Whether one group sat one of her assessments, as she said (Task 6.4 stores
 * it in `assessment_sittings`, a fact the sequencer never reads).
 */
export interface AssessmentSitting {
  itemId: string;
  groupId: GroupId;
  sat: boolean;
}

/**
 * Where one group is with one assessment (hers or a draft), as coverage, the
 * assessment calendar and the check-in all read it (Task 6.4):
 * - `sat`: she said so (a sitting `sat: true`, a draft logged or stored as
 *   taught), or her schedule says it was sat (`status: "sat"`);
 * - `not-sat`: she said it was not (a sitting `sat: false`, a draft skipped);
 * - `assumed`: its slot for the group is on a day before today, not cancelled
 *   since, and its lesson was not logged as skipped or not finished; or one
 *   of hers with no date is behind the group's position (M6 gate fix);
 * - `missed`: its slot is before today but cancelled since, or in a lesson
 *   she logged as skipped or not finished: it is not assumed to have happened;
 * - `planned`: its slot is today or later, or it has none.
 */
export type SittingState = "planned" | "sat" | "assumed" | "not-sat" | "missed";

/**
 * The one reading of whether a group sat an assessment, on one plan (`head`):
 * her answers first (sittings, then the lesson log for drafts), then the
 * schedule's status, then the slot. Coverage counts `sat` (confirmed) and
 * `assumed`; the calendar shows every state; the check-in asks about
 * `assumed` and `missed`.
 */
export function sittingReader(args: {
  head: PlanSnapshot;
  log: readonly LessonLogEntry[];
  slots: readonly Slot[];
  sittings: readonly AssessmentSitting[];
  today: IsoDate;
  /** Her undated assessments behind the group's position (`undatedBehind`): assumed sat, as the lessons there are taught. */
  behind?: (item: SowItem, groupId: GroupId) => boolean;
}): {
  hers(item: SowItem, groupId: GroupId): SittingState;
  draft(d: DraftPlacement): SittingState;
} {
  const { head, today } = args;
  const logged = loggedOutcomes(args.log, head.placements);
  const slotStatus = new Map(args.slots.map((s) => [s.key, s.status]));
  /** Slots whose lesson she logged as skipped or not finished (half): an assessment in that lesson did not happen as planned. */
  const notTaughtThere = new Set<string>();
  for (const p of head.placements) {
    if (p.slotKey === null) continue;
    const shown =
      logged.get(`${p.groupId}\u0000${p.lessonId}\u0000${p.slotKey}`) ??
      p.state;
    if (shown === "skipped" || shown === "half") notTaughtThere.add(p.slotKey);
  }
  const bySlot = (slotKey: SlotKey): SittingState =>
    slotDate(slotKey) >= today
      ? "planned"
      : slotStatus.get(slotKey) !== "cancelled" && !notTaughtThere.has(slotKey)
        ? "assumed"
        : "missed";
  return {
    hers(item, groupId) {
      const row = args.sittings.find(
        (s) => s.itemId === item.id && s.groupId === groupId,
      );
      if (row) return row.sat ? "sat" : "not-sat";
      if (item.assessment?.status === "sat") return "sat";
      const placed = head.assessments.find(
        (a) => a.groupId === groupId && a.itemId === item.id,
      );
      if (placed) return bySlot(placed.slotKey);
      return args.behind?.(item, groupId) ? "assumed" : "planned";
    },
    draft(d) {
      const state =
        logged.get(`${d.groupId}\u0000${d.draftId}\u0000${d.slotKey}`) ??
        d.state;
      if (state === "taught") return "sat";
      if (state === "skipped") return "not-sat";
      return bySlot(d.slotKey);
    },
  };
}

export interface SpecCoverage {
  specPointId: string;
  code: string;
  title: string;
  unitId: string;
  level: "core" | "hl-only";
  state: CoverageState;
  /** The scheme items, in scheme order, whose chapters link to the point: the reading track's, less those set to 0 lessons for the group read. */
  linkedItems: string[];
  /** Those of `linkedItems` whose every lesson is delivered for the group read. */
  deliveredItems: string[];
  /** How the delivered lessons of the linked items were delivered: sorted, each once. */
  basis: TaughtBasis[];
  /** Her assessments (scheme order) then the drafts from her rule (slot order) that cover a linked item and that the group read has sat. */
  assessedBy: { itemId: string; confirmed: boolean }[];
  /**
   * The first assessment (hers or a draft) still to come that would assess the
   * point: planned for the group read on a slot today or later. Null when none.
   */
  comingAssessment: { itemId: string; date: IsoDate } | null;
  /** Raised only when the point is taught, nothing assessed it, nothing that would is still to come, and the unit has ended for the group read. */
  flag: "taught-never-assessed" | null;
  /**
   * The group whose lessons are read: the group itself, or, for an HL group's
   * core point, the course's core group (HL students sit its lessons). Null
   * when no lessons are read (out of scope, unmapped).
   */
  readFrom: GroupId | null;
  /** The words for a state that depends on where it comes from: out of scope, not in the scheme; else null. */
  note: string | null;
}

const NOT_IN_SCHEME = "Not in your scheme";
const NOT_IN_THIS_YEAR = "Not in this year's scheme";
const ANOTHER_YEAR = "Taught in another year";

/**
 * Coverage of every spec point of the pack for one group, in pack order.
 *
 * - A point in a unit out of scope is `out-of-scope`, and so is an HL-only
 *   point for a core group ("HL only (IB H)").
 * - An in-scope point no chapter links to is `unmapped` (a draft pack only:
 *   the lock refuses one).
 * - Its linked items are the non-assessment items of the reading track whose
 *   `packRefs` hold a chapter linking it, without those `overrides` set to 0
 *   for the group read. None: `not-in-scheme` ("Not in this year's scheme"
 *   when `continuesAfter`, a course that runs past this school year).
 * - An item is delivered when every one of its lessons is, as `itemSpans`
 *   counts them; a lesson the plan could not place counts as not delivered.
 *   `taught` when every linked item is delivered, `not-started` when no lesson
 *   of any is, else `partial`.
 * - For an HL group, a core point reads the course's core group (its track
 *   and its lessons) and an HL-only point the HL group's own.
 *
 * Sat assessments: one of hers with a sitting row `sat: true` or status `sat`
 * is confirmed; a `sat: false` row leaves it out; else its slot for the group,
 * on a day before `today`, not cancelled since and not a lesson she logged as
 * skipped or not finished, makes it assumed sat (`confirmed: false`). A draft:
 * logged or stored as sat is confirmed, logged or stored as not sat is left
 * out, else its slot passed in the same sense makes it assumed sat.
 *
 * An HL group's HL-only point is also assessed by the core group's
 * assessments (hers and drafts, read for the core group) whose covered items
 * share a chapter with one of its linked HL items.
 *
 * "Taught, never assessed" is raised at the unit's end (every item of the
 * reading track that reaches the unit is delivered) and only when no
 * assessment that would assess the point is still to come
 * (`comingAssessment`): one not sat or missed does not hold the flag back. For a course that
 * continues after this year (`continuesAfter`), a unit with a point not in
 * this year's scheme has not ended, so none of its points is flagged.
 */
export function coverage(args: {
  pack: CurriculumPack;
  items: readonly SowItem[];
  head: PlanSnapshot;
  log: readonly LessonLogEntry[];
  slots: readonly Slot[];
  groups: readonly Group[];
  overrides?: readonly GroupOverride[];
  groupId: GroupId;
  today: IsoDate;
  sittings: readonly AssessmentSitting[];
  continuesAfter?: boolean;
  /** The groups' positions: an undated assessment behind one is assumed sat. */
  positions?: readonly Position[];
}): SpecCoverage[] {
  const { pack, items, head, log, slots, groups, groupId, today } = args;
  const overrides = args.overrides ?? [];
  const group = groups.find((g) => g.id === groupId);
  if (!group) throw new Error(`There is no group ${groupId} in this course.`);
  const courseGroups = groups.filter((g) => g.courseId === group.courseId);
  const coreGroup = courseGroups.find((g) => g.track === "core") ?? group;
  const hlGroupIds = courseGroups
    .filter((g) => g.track === "hl")
    .map((g) => g.id);
  const hlOnly =
    hlGroupIds.length > 0 ? `HL only (${hlGroupIds.join(", ")})` : "HL only";

  const inScope = new Set(pack.units.filter((u) => u.inScope).map((u) => u.id));
  const pointUnit = new Map(pack.specPoints.map((p) => [p.id, p.unitId]));
  /** The chapters linking each point, and the units each chapter reaches. */
  const chaptersOf = new Map<string, Set<string>>();
  const unitsOfChapter = new Map<string, Set<string>>();
  for (const c of pack.chapters)
    for (const id of c.specPointIds) {
      const set = chaptersOf.get(id) ?? new Set<string>();
      set.add(c.id);
      chaptersOf.set(id, set);
      const unit = pointUnit.get(id);
      if (unit !== undefined) {
        const units = unitsOfChapter.get(c.id) ?? new Set<string>();
        units.add(unit);
        unitsOfChapter.set(c.id, units);
      }
    }

  const ordered = [...items].sort((a, b) => a.order - b.order);
  const spans = itemSpans(head, items, groups, today, log);
  const spanOf = (itemId: string, g: GroupId): ItemSpan | undefined =>
    spans.find((s) => s.itemId === itemId && s.groupId === g);
  const lessonsFor = (item: SowItem, g: GroupId) =>
    overrides.find((o) => o.groupId === g && o.itemId === item.id)?.lessons ??
    item.lessons;
  /** The items a group of `track` teaches: not assessments, not set to 0 for it. */
  const taughtBy = (track: "core" | "hl", g: GroupId) =>
    ordered.filter(
      (i) =>
        i.kind !== "assessment" && i.track === track && lessonsFor(i, g) > 0,
    );
  const isDelivered = (item: SowItem, g: GroupId) => {
    const span = spanOf(item.id, g);
    if (!span) return false;
    const needed = Math.max(span.lessons, lessonsFor(item, g));
    return needed > 0 && span.delivered === needed;
  };

  const sitting = sittingReader({
    head,
    log,
    slots,
    sittings: args.sittings,
    today,
    behind: undatedBehind(items, args.positions ?? [], groups, overrides),
  });
  /** One assessment (hers or a draft) for one group: where it stands and the date of its slot, if placed. */
  interface Candidate {
    itemId: string;
    state: SittingState;
    date: IsoDate | null;
  }
  /** The assessments group `g` sits that cover an item `covers` accepts: hers in scheme order, then the drafts in slot order. */
  const candidates = (
    covers: (ids: readonly string[]) => boolean,
    g: GroupId,
  ): Candidate[] => {
    const out: Candidate[] = [];
    for (const item of ordered) {
      if (item.kind !== "assessment" || !item.assessment) continue;
      if (!covers(item.assessment.covers)) continue;
      const placed = head.assessments.find(
        (a) => a.groupId === g && a.itemId === item.id,
      );
      out.push({
        itemId: item.id,
        state: sitting.hers(item, g),
        date: placed ? slotDate(placed.slotKey) : null,
      });
    }
    const drafts = draftsOf(head)
      .filter((d) => d.groupId === g && covers(d.covers))
      .sort((a, b) =>
        a.slotKey < b.slotKey ? -1 : a.slotKey > b.slotKey ? 1 : 0,
      );
    for (const d of drafts)
      if (!out.some((c) => c.itemId === d.draftId))
        out.push({
          itemId: d.draftId,
          state: sitting.draft(d),
          date: slotDate(d.slotKey),
        });
    return out;
  };
  const itemById = new Map(items.map((i) => [i.id, i]));
  /**
   * The assessments that would assess a point whose linked items are
   * `linked`, read for group `reader`. For an HL group's HL-only point, IB S's
   * assessments count too (her answer of 6 Dec: the HL content is in the same
   * assessment as an extra or a different question) when what they cover
   * shares a chapter with a linked HL item; they are read for the core group.
   */
  const assessmentsFor = (
    linked: readonly SowItem[],
    reader: GroupId,
    track: "core" | "hl",
  ): Candidate[] => {
    const ids = new Set(linked.map((i) => i.id));
    const own = candidates(
      (covers) => covers.some((id) => ids.has(id)),
      reader,
    );
    if (track !== "hl" || coreGroup.id === reader) return own;
    const chapters = new Set(linked.flatMap((i) => i.packRefs));
    const shares = (covers: readonly string[]) =>
      covers.some((id) =>
        (itemById.get(id)?.packRefs ?? []).some((c) => chapters.has(c)),
      );
    const core = candidates(shares, coreGroup.id).filter(
      (c) => !own.some((o) => o.itemId === c.itemId),
    );
    return [...own, ...core];
  };
  /** Sat for coverage: true when confirmed, false when assumed, null when left out. */
  const asSat = (s: SittingState): boolean | null =>
    s === "sat" ? true : s === "assumed" ? false : null;
  const assessedBy = (list: readonly Candidate[]) =>
    list.flatMap((c) => {
      const confirmed = asSat(c.state);
      return confirmed === null ? [] : [{ itemId: c.itemId, confirmed }];
    });
  /** The first assessment still to come on a placed slot, today or later. */
  const coming = (list: readonly Candidate[]) =>
    list
      .filter(
        (c): c is Candidate & { date: IsoDate } =>
          c.state === "planned" && c.date !== null && c.date >= today,
      )
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map((c) => ({ itemId: c.itemId, date: c.date }))[0] ?? null;
  /** Every item of the track that reaches the unit is delivered for the group: the unit has ended. */
  const unitEnded = (unitId: string, track: "core" | "hl", g: GroupId) =>
    taughtBy(track, g)
      .filter((i) => i.packRefs.some((c) => unitsOfChapter.get(c)?.has(unitId)))
      .every((i) => isDelivered(i, g));

  const base = (p: SpecPoint) => ({
    specPointId: p.id,
    code: p.code,
    title: p.title,
    unitId: p.unitId,
    level: p.level,
    linkedItems: [] as string[],
    deliveredItems: [] as string[],
    basis: [] as TaughtBasis[],
    assessedBy: [] as { itemId: string; confirmed: boolean }[],
    comingAssessment: null,
    flag: null,
    readFrom: null,
  });

  const rows = pack.specPoints.map((p): SpecCoverage => {
    if (!inScope.has(p.unitId))
      return { ...base(p), state: "out-of-scope", note: ANOTHER_YEAR };
    if (p.level === "hl-only" && group.track === "core")
      return { ...base(p), state: "out-of-scope", note: hlOnly };
    const chapters = chaptersOf.get(p.id);
    if (!chapters || chapters.size === 0)
      return { ...base(p), state: "unmapped", note: null };
    const track = p.level === "hl-only" ? "hl" : "core";
    const reader =
      group.track === "hl" && track === "core" ? coreGroup.id : group.id;
    const linked = taughtBy(track, reader).filter((i) =>
      i.packRefs.some((c) => chapters.has(c)),
    );
    if (linked.length === 0)
      return {
        ...base(p),
        state: "not-in-scheme",
        readFrom: reader,
        note: args.continuesAfter ? NOT_IN_THIS_YEAR : NOT_IN_SCHEME,
      };
    const done = linked.filter((i) => isDelivered(i, reader));
    const linkedSpans = linked.flatMap((i) => spanOf(i.id, reader) ?? []);
    const started = linkedSpans.some((s) => s.delivered > 0);
    const state: CoverageState =
      done.length === linked.length
        ? "taught"
        : started
          ? "partial"
          : "not-started";
    const linkedIds = linked.map((i) => i.id);
    const list = assessmentsFor(linked, reader, track);
    const assessed = assessedBy(list);
    const next = coming(list);
    return {
      ...base(p),
      state,
      linkedItems: linkedIds,
      deliveredItems: done.map((i) => i.id),
      basis: [...new Set(linkedSpans.flatMap((s) => s.basis))].sort(),
      assessedBy: assessed,
      comingAssessment: next,
      flag:
        state === "taught" &&
        assessed.length === 0 &&
        next === null &&
        unitEnded(p.unitId, track, reader)
          ? "taught-never-assessed"
          : null,
      readFrom: reader,
      note: null,
    };
  });
  if (!args.continuesAfter) return rows;
  // A course that runs past this school year has this year's scheme only: a
  // unit with a point not in it carries on next year, so it has not ended.
  const continuing = new Set(
    rows.filter((r) => r.state === "not-in-scheme").map((r) => r.unitId),
  );
  return rows.map((r) =>
    r.flag !== null && continuing.has(r.unitId) ? { ...r, flag: null } : r,
  );
}

/** How many points are in each state, and how many are flagged. */
export function coverageSummary(
  rows: readonly SpecCoverage[],
): Record<CoverageState, number> & { flagged: number } {
  const out = {
    ...(Object.fromEntries(COVERAGE_STATES.map((s) => [s, 0])) as Record<
      CoverageState,
      number
    >),
    flagged: 0,
  };
  for (const r of rows) {
    out[r.state] += 1;
    if (r.flag !== null) out.flagged += 1;
  }
  return out;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * The summary in one line: "Taught 12, partly 3, not started 9, not in your
 * scheme 1". `courseEnds` is the course's end, given only when it runs past
 * this school year: then the scheme is this year's, and the line says when
 * the course ends. Unmapped points are counted only when there are some.
 */
export function coverageSentence(
  summary: Record<CoverageState, number>,
  courseEnds: IsoDate | null,
): string {
  const scheme =
    courseEnds === null ? "not in your scheme" : "not in this year's scheme";
  const parts = [
    `Taught ${summary.taught}`,
    `partly ${summary.partial}`,
    `not started ${summary["not-started"]}`,
    `${scheme} ${summary["not-in-scheme"]}`,
  ];
  if (summary.unmapped > 0)
    parts.push(`not linked to a chapter ${summary.unmapped}`);
  const [year = "", month = "1"] = (courseEnds ?? "").split("-");
  const ends =
    courseEnds === null
      ? ""
      : ` (the course ends ${MONTHS[Number(month) - 1] ?? month} ${year})`;
  return `${parts.join(", ")}${ends}`;
}

/** "Assessment coming: {title}, 17 December". */
export function comingSentence(title: string, date: IsoDate): string {
  return `Assessment coming: ${title}, ${dayMonth(date)}`;
}

/** "Assessed at chapter level by {title}", and whether she confirmed it or it is assumed. */
export function assessedSentence(title: string, confirmed: boolean): string {
  return `Assessed at chapter level by ${title} ${
    confirmed ? "(you confirmed it)" : "(assumed: its lesson has passed)"
  }`;
}
