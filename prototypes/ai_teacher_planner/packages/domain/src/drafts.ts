import {
  countsFor,
  draftId,
  type ReportKey,
  type ReportPeriod,
  type ReportRow,
  reportKey,
  reportPeriods,
  reportRows,
  reportsFor,
} from "./assessment-rule.ts";
import { addDays, daysBetween, type IsoDate } from "./dates.ts";
import { freezeHorizonEnd, isNotTaught, slotDate } from "./history.ts";
import { expandLessons } from "./lessons.ts";
import type {
  AssessmentPlacement,
  Conflict,
  DraftPlacement,
  DraftState,
  LessonLogEntry,
  PlanInputs,
  PlanSnapshot,
  ReportMatch,
  ReportMatchEntry,
} from "./plan.ts";
import { draftsOf } from "./plan.ts";
import { defaultDuration, defaultSlotUse, type SowItem } from "./scheme.ts";
import { bySlotOrder, type Slot, type SlotKey } from "./slots.ts";
import type { GroupId } from "./timetable.ts";

/**
 * Assessments drafted from her rule (M2b, ADR-017): for each report she marks
 * "Class assessment" and that no assessment of hers counts for, one draft per
 * core-track group, in the group's latest free lesson 7 to 14 days before the
 * deadline. Pure: it reads the first sequencing pass and never imports `sequence.ts`.
 */

/** What happened to each report of the course, and the ids of her assessments that count for it. */
export interface ReportOutcome extends ReportRow {
  status:
    | "date-unknown"
    | "past"
    | "not-class"
    | "skipped"
    | "yours"
    | "drafted"
    | "no-lesson";
  yours: string[];
}

/** A slot the second pass treats as an assessment: a draft, or her item linked to the report (`draft` null). */
export interface ReportAnchor {
  groupId: GroupId;
  itemId: string;
  slotKey: SlotKey;
  slotUse: "whole" | "in-lesson";
  draft: DraftPlacement | null;
}

/**
 * From the previous plan (`carryDrafts` fills it): drafts behind her, drafts in the
 * freeze horizon, and the frozen placements of her items linked to a report.
 */
export interface CarriedDrafts {
  history: DraftPlacement[];
  frozen: DraftPlacement[];
  frozenLinked: AssessmentPlacement[];
}
export const NO_CARRIED: CarriedDrafts = {
  history: [],
  frozen: [],
  frozenLinked: [],
};

export interface DraftResult {
  anchors: ReportAnchor[];
  reports: ReportOutcome[];
  conflicts: Conflict[];
  /** The report match this run made (null when the rule is off). */
  reportMatch: ReportMatch | null;
}

const NOTHING: DraftResult = {
  anchors: [],
  reports: [],
  conflicts: [],
  reportMatch: null,
};

/** FNV-1a, 32 bits, as 8 hex digits. */
function fnv1a(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * A key of the inputs the sequencer reads (Task 4.2b fix round), so a re-plan
 * can tell a real change from days passing. It holds: each item's counts,
 * kind, order, track, prerequisites, "available from", and the assessment
 * fields that place it or count it (date, slot use, status, covers, link);
 * the groups, teaching blocks, slots (key, status, week label, double) and
 * her decisions (overrides, positions, pins, merges, cover choices, homework,
 * holds, spare edits by slot and purpose); her skips; the exams' dates and
 * groups; the revision weeks; her rule, board, skips and the report windows'
 * keys and deadlines; the spread's rows (item, priority, cap) and buffer, or
 * none; the exams' codes too (one checkpoint per code). Never a title, note,
 * reference, type, marks, provenance, AI review, reason, room or colour: an
 * edit to those changes no plan (a held-back note follows her assessment by
 * its id, `guardStands`). Lists are read in any order, and every record is
 * read field by field, by name: a list here never holds values whose place
 * carries meaning, or (priority 1, cap 2) would read as (priority 2, cap 1).
 * Two 32-bit hashes of the canonical text.
 */
export function realInputsKey(inputs: PlanInputs): string {
  // canonical text: object keys sorted, arrays sorted (the engine is order-free);
  // so an array is only ever a list of like things, never a record
  const canon = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.map(canon).sort().join(",")}]`;
    if (v !== null && typeof v === "object")
      return `{${Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`)
        .join(",")}}`;
    return JSON.stringify(v) ?? "null";
  };
  const d = inputs.drafting;
  const text = canon({
    courseId: inputs.courseId,
    groups: inputs.groups.map((g) => ({
      id: g.id,
      yearGroup: g.yearGroup,
      programme: g.programme,
      courseId: g.courseId,
      track: g.track,
    })),
    blocks: inputs.blocks,
    slots: inputs.slots.map((x) => ({
      key: x.key,
      status: x.status,
      weekLabel: x.weekLabel,
      doubleWith: x.doubleWith,
    })),
    items: inputs.items.map((i) => ({
      id: i.id,
      courseId: i.courseId,
      order: i.order,
      kind: i.kind,
      lessons: i.lessons,
      track: i.track,
      prerequisites: i.prerequisites,
      availableFrom: i.availableFrom,
      assessment: i.assessment && {
        date: i.assessment.date,
        slotUse: i.assessment.slotUse,
        status: i.assessment.status,
        covers: i.assessment.covers,
        forReport: i.assessment.forReport ?? null,
      },
    })),
    overrides: inputs.overrides,
    positions: inputs.positions,
    pins: inputs.pins,
    merges: inputs.merges,
    coverChoices: inputs.coverChoices,
    homework: inputs.homework,
    holds: inputs.holds,
    flexEdits: inputs.flexEdits.map((e) => ({
      slotKey: e.slotKey,
      purpose: e.purpose,
    })),
    skips: inputs.log
      .filter((e) => e.outcome === "skipped" || e.outcome === "half")
      .map((e) => ({
        groupId: e.groupId,
        lessonId: e.lessonId,
        slotKey: e.slotKey,
      })),
    exams: inputs.exams.map((e) => ({
      code: e.code,
      date: e.date,
      groupIds: e.groupIds,
    })),
    revisionWeeks: inputs.revisionWeeks,
    drafting: d && {
      rule: d.rule,
      board: d.board,
      skips: d.skips,
      reports: d.reports.map((w) => ({
        reportKey: reportKey(w),
        dataDeadline: w.dataDeadline,
      })),
    },
    spread: inputs.spread && {
      buffer: inputs.spread.buffer,
      rows: inputs.spread.rows.map((r) => ({
        itemId: r.itemId,
        priority: r.priority,
        cap: r.cap,
      })),
    },
  });
  return fnv1a(text) + fnv1a(text, 0x01000193);
}

/**
 * The report match of her planned assessments (Task 4.2b fix round): for each
 * planned one not linked to a report and each group, the report whose period
 * holds its date in `matching` (its own date when no group has it there), or
 * none. While nothing real changed (`inputs` is the head's key) the head's
 * match is kept as it is. Otherwise an entry of `previous` is reused while her
 * assessment (its spec) and the report periods are unchanged and it is not in
 * `afresh` (its lesson moved: the plan no longer places it where the head
 * did); the others are matched afresh. `extras` is the basis `matching` was
 * made on. `slotKey` is where `matching` places it; the caller stores where
 * the plan does.
 */
export function matchReports(args: {
  items: readonly SowItem[];
  matching: PlanSnapshot;
  groupIds: readonly GroupId[];
  periods: readonly ReportPeriod[];
  extras: ReadonlyMap<string, number>;
  previous: ReportMatch | undefined;
  /** `realInputsKey` of this run's inputs: the head's entries stay as they are while it is the head's. */
  inputs: string;
  /** Entries to match afresh (`${groupId}\u0000${itemId}`): their lesson moved. */
  afresh?: ReadonlySet<string>;
}): ReportMatch {
  const { matching, groupIds, periods, previous } = args;
  if (previous !== undefined && previous.inputs === args.inputs)
    return { ...previous, entries: previous.entries.map((e) => ({ ...e })) };
  const periodsText = JSON.stringify(periods);
  const before = new Map(
    (previous?.periods === periodsText ? previous.entries : []).map((e) => [
      `${e.groupId}\u0000${e.itemId}`,
      e,
    ]),
  );
  const periodOf = (date: IsoDate | null): ReportKey | null =>
    date === null
      ? null
      : (periods.find(
          (p) => (p.after === null || date > p.after) && date <= p.to,
        )?.reportKey ?? null);
  const entries: ReportMatchEntry[] = [];
  for (const item of args.items) {
    const spec = item.assessment;
    if (item.kind !== "assessment" || spec === null || spec.status === "sat")
      continue;
    if (spec.date === null && spec.forReport !== undefined) continue;
    const specText = JSON.stringify([
      spec.date,
      spec.slotUse,
      spec.forReport ?? null,
      spec.status,
    ]);
    const rows = matching.assessments.filter(
      (a) => a.itemId === item.id && groupIds.includes(a.groupId),
    );
    for (const g of groupIds) {
      const slotKey = rows.find((a) => a.groupId === g)?.slotKey ?? null;
      const was = before.get(`${g}\u0000${item.id}`);
      const reportKey =
        was !== undefined &&
        was.spec === specText &&
        !args.afresh?.has(`${g}\u0000${item.id}`)
          ? was.reportKey
          : periodOf(
              slotKey !== null
                ? slotDate(slotKey)
                : rows.length === 0
                  ? spec.date
                  : null,
            );
      entries.push({
        itemId: item.id,
        groupId: g,
        spec: specText,
        slotKey,
        reportKey,
      });
    }
  }
  return {
    extras: Object.fromEntries([...args.extras].sort(([a], [b]) => cmp(a, b))),
    periods: periodsText,
    inputs: args.inputs,
    entries,
  };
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

/** "12 Mar". */
function shortDate(d: IsoDate): string {
  const [, m = "1", day = "1"] = d.split("-");
  return `${Number(day)} ${MONTHS[Number(m) - 1]}`;
}

/** The report's name inside its key (`year/programme/name`). */
export function reportNameOf(key: ReportKey): string {
  return key.split("/").slice(2).join("/");
}

/** The name up to its first colon: "Report 4: Long" is "Report 4". */
export function shortReportName(name: string): string {
  const colon = name.indexOf(":");
  return (colon < 0 ? name : name.slice(0, colon)).trim();
}

/** "8 days before Report 4 (12 Mar)"; "1 day before …"; "on the day of …" when the window reaches the deadline. */
export function draftReason(
  d: Pick<DraftPlacement, "slotKey" | "deadline" | "reportName">,
): string {
  const days = daysBetween(slotDate(d.slotKey), d.deadline);
  const report = `${shortReportName(d.reportName)} (${shortDate(d.deadline)})`;
  if (days === 0) return `on the day of ${report}`;
  return `${days} ${days === 1 ? "day" : "days"} before ${report}`;
}

/** Said only for a fallback: "No lesson for 13 3 between 26 Feb and 5 Mar for Report 4; placed on 25 Feb". */
export function draftNotice(d: DraftPlacement): string | null {
  if (!d.fallback) return null;
  return `No lesson for ${d.groupId} between ${shortDate(d.window.from)} and ${shortDate(d.window.to)} for ${shortReportName(d.reportName)}; placed on ${shortDate(slotDate(d.slotKey))}`;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** History that counts as done for covers: declared, assumed, taught, cover and homework. */
const DONE_STATES: ReadonlySet<PlanSnapshot["placements"][number]["state"]> =
  new Set(["declared", "assumed", "taught", "cover", "homework"]);

/** Her undated planned assessment linked to a report: the drafting step places it, never the stream. */
export const isLinked = (i: SowItem): boolean =>
  i.kind === "assessment" &&
  i.assessment !== null &&
  i.assessment.status === "planned" &&
  i.assessment.date === null &&
  i.assessment.forReport !== undefined;

/**
 * Whether a plan run drafts: her rule is on and the course has a core-track group.
 * When it does not, the sequencer makes one pass exactly as before M2b.
 */
export function draftingOn(inputs: PlanInputs): boolean {
  return (
    inputs.drafting?.rule.enabled === true &&
    inputs.groups.some(
      (g) => g.courseId === inputs.courseId && g.track === "core",
    )
  );
}

/** The ids of her items linked to a report, which the drafting step places when it runs. */
export function linkedItemIds(inputs: PlanInputs): Set<string> {
  return new Set(
    inputs.items
      .filter((i) => i.courseId === inputs.courseId && isLinked(i))
      .map((i) => i.id),
  );
}

const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Her undated assessment that is not linked to a report: matched to a report by where it is placed. */
const isUndatedUnlinked = (i: SowItem): boolean =>
  i.kind === "assessment" &&
  i.assessment !== null &&
  i.assessment.status === "planned" &&
  i.assessment.date === null &&
  !isLinked(i);

/**
 * Her undated, unlinked assessments placed from today on in `s`, by
 * `${groupId}\u0000${itemId}` (Task 4.2b): report matching dates them.
 */
export function undatedPlacements(
  inputs: PlanInputs,
  s: PlanSnapshot,
): Map<string, SlotKey> {
  const out = new Map<string, SlotKey>();
  const ids = new Set(inputs.items.filter(isUndatedUnlinked).map((i) => i.id));
  for (const a of s.assessments)
    if (ids.has(a.itemId) && slotDate(a.slotKey) >= inputs.today)
      out.set(`${a.groupId}\u0000${a.itemId}`, a.slotKey);
  return out;
}

/**
 * The drafts for one plan run, between the sequencer's two passes. `firstPass`
 * is the plan without drafts: it says which slots her pins already hold.
 * `matching` (default `firstPass`) decides which of her assessments count for
 * each report and which slots they hold: the plan without drafts but with the
 * plan's extra lessons (Task 4.2b), so a draft never changes it and neither
 * does an extra lesson passing into history.
 */
export function draftAssessments(
  inputs: PlanInputs,
  firstPass: PlanSnapshot,
  carried: CarriedDrafts,
  matching: PlanSnapshot = firstPass,
  basis: {
    extras: ReadonlyMap<string, number>;
    previous: ReportMatch | undefined;
    inputs: string;
    afresh?: ReadonlySet<string>;
  } = { extras: new Map(), previous: undefined, inputs: "" },
): DraftResult {
  const drafting = inputs.drafting;
  if (drafting === null || !drafting.rule.enabled) return NOTHING;
  const { rule, board, skips } = drafting;
  const { today } = inputs;

  const groups = inputs.groups
    .filter((g) => g.courseId === inputs.courseId && g.track === "core")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const G = groups.map((g) => g.id);
  const ours = new Set(G);
  const examOf = new Map<GroupId, IsoDate>();
  for (const e of inputs.exams)
    for (const g of e.groupIds)
      if (ours.has(g) && (examOf.get(g) ?? "9999-12-31") > e.date)
        examOf.set(g, e.date);
  const firstExam = [...examOf.values()].sort()[0] ?? null;

  const reports = reportsFor(drafting.reports, groups);
  const periods = reportPeriods(reports);
  const afterOf = new Map(periods.map((p) => [p.reportKey, p.after]));
  const rows = reportRows(drafting, groups, firstExam);
  const reportMatch = matchReports({
    items: inputs.items,
    matching,
    groupIds: G,
    periods,
    extras: basis.extras,
    previous: basis.previous,
    inputs: basis.inputs,
    ...(basis.afresh ? { afresh: basis.afresh } : {}),
  });
  const counted = countsFor({
    items: inputs.items,
    firstPass: matching,
    groupIds: G,
    periods,
    matched: new Map(
      reportMatch.entries.map((e) => [
        `${e.groupId}\u0000${e.itemId}`,
        e.reportKey,
      ]),
    ),
  });
  const linkedItems = inputs.items
    .filter((i) => i.courseId === inputs.courseId && isLinked(i))
    .sort(byOrder);
  const linkedIds = new Set(linkedItems.map((i) => i.id));

  const end = freezeHorizonEnd(
    today,
    inputs.slots.filter((s) => ours.has(s.groupId)),
  );
  const revisionStart =
    firstPass.checkpoints.find((c) => c.id === "cp:revision")?.perGroupDate ??
    {};
  // Her own assessments (where matching places them: with the plan's extra
  // lessons) and pins in the first pass; her linked items are about to be placed here instead.
  const hersWhole = new Set<SlotKey>();
  const hersAny = new Set<SlotKey>();
  for (const a of matching.assessments) {
    if (linkedIds.has(a.itemId)) continue;
    hersAny.add(a.slotKey);
    if (a.slotUse === "whole") hersWhole.add(a.slotKey);
  }
  const pinned = new Set(
    firstPass.placements
      .filter((p) => p.pinned && p.slotKey !== null)
      .map((p) => p.slotKey as SlotKey),
  );
  /** Open slots after the freeze horizon, before the group's first exam and its revision block, in slot order. */
  const freeOf = new Map<GroupId, Slot[]>();
  for (const g of G) {
    const exam = examOf.get(g);
    const revision = revisionStart[g];
    freeOf.set(
      g,
      end === null
        ? []
        : inputs.slots
            .filter(
              (s) =>
                s.groupId === g &&
                s.status === "open" &&
                s.date > end &&
                (exam === undefined || s.date < exam) &&
                (revision === undefined || s.date < revision) &&
                !pinned.has(s.key),
            )
            .sort(bySlotOrder),
    );
  }

  const marks = rule.usualMarks;
  const durationMinutes = defaultDuration(board, marks);
  const draftUse = defaultSlotUse(durationMinutes);
  const sat = (key: ReportKey, g: GroupId) =>
    carried.history.some(
      (d) =>
        d.reportKey === key &&
        d.groupId === g &&
        (d.state === "assumed" || d.state === "taught"),
    );

  const anchors: ReportAnchor[] = [];
  const conflicts: Conflict[] = [];
  const outcomes: ReportOutcome[] = [];
  const taken = new Set<SlotKey>();
  const noLesson = (g: GroupId, key: ReportKey, itemId: string) =>
    conflicts.push({
      kind: "draft-no-lesson",
      groupId: g,
      reportKey: key,
      itemId,
    });

  for (const row of rows) {
    const key = row.reportKey;
    const yours = counted.get(key) ?? [];
    const outcome = (status: ReportOutcome["status"]) =>
      outcomes.push({ ...row, status, yours });
    const linked = linkedItems.find((i) => i.assessment?.forReport === key);
    // Her linked item behind her for a group: history in the first pass, done with.
    const linkedBehind = (g: GroupId) =>
      linked !== undefined &&
      firstPass.assessments.some(
        (a) =>
          a.itemId === linked.id &&
          a.groupId === g &&
          slotDate(a.slotKey) < today,
      );
    const deadline = row.deadline;
    // Her linked item cannot be placed without a deadline in the future: say so, never drop it silently.
    if (deadline === null || deadline < today) {
      outcome(deadline === null ? "date-unknown" : "past");
      if (linked)
        for (const g of G) if (!linkedBehind(g)) noLesson(g, key, linked.id);
      continue;
    }
    const wants =
      !linked &&
      row.choice === "class" &&
      yours.length === 0 &&
      !skips.includes(key);
    if (!linked && !wants) {
      outcome(
        row.choice !== "class"
          ? "not-class"
          : yours.length > 0
            ? "yours"
            : "skipped",
      );
      continue;
    }
    const from = addDays(deadline, -rule.maxDaysBefore);
    const to = addDays(deadline, -rule.minDaysBefore);
    const prev = afterOf.get(key) ?? null;
    const itemId = linked ? linked.id : draftId(inputs.courseId, key);
    const slotUse = linked?.assessment?.slotUse ?? draftUse;
    let placed = false;
    for (const g of G) {
      // A group that sat this report's draft, or her linked item, is done with it.
      if (sat(key, g) || linkedBehind(g)) {
        placed = true;
        continue;
      }
      const keptLinked = linked
        ? carried.frozenLinked.find(
            (a) => a.itemId === linked.id && a.groupId === g,
          )
        : undefined;
      const keptDraft = carried.frozen.find(
        (d) => d.reportKey === key && d.groupId === g,
      );
      if (keptLinked) {
        anchors.push({ ...keptLinked, draft: null });
        taken.add(keptLinked.slotKey);
        placed = true;
        continue;
      }
      if (keptDraft) {
        // A frozen draft she has just made hers stays on its slot, as her item.
        anchors.push({
          groupId: g,
          itemId,
          slotKey: keptDraft.slotKey,
          slotUse: linked ? slotUse : keptDraft.slotUse,
          draft: linked ? null : keptDraft,
        });
        taken.add(keptDraft.slotKey);
        placed = true;
        continue;
      }
      const hers = slotUse === "whole" ? hersAny : hersWhole;
      const cand = (freeOf.get(g) ?? []).filter(
        (s) => !taken.has(s.key) && !hers.has(s.key),
      );
      let fallback = false;
      let pick = cand.findLast((s) => s.date >= from && s.date <= to);
      if (pick === undefined) {
        fallback = true;
        pick = cand.findLast(
          (s) => s.date < from && (prev === null || s.date > prev),
        );
      }
      if (pick === undefined) {
        noLesson(g, key, itemId);
        continue;
      }
      taken.add(pick.key);
      placed = true;
      anchors.push({
        groupId: g,
        itemId,
        slotKey: pick.key,
        slotUse,
        draft: linked
          ? null
          : {
              draftId: itemId,
              reportKey: key,
              reportName: row.name,
              deadline,
              groupId: g,
              slotKey: pick.key,
              slotUse,
              marks,
              durationMinutes,
              covers: [],
              window: { from, to },
              fallback,
              state: "planned",
            },
      });
    }
    outcome(linked ? "yours" : placed ? "drafted" : "no-lesson");
  }

  const known = new Set(rows.map((r) => r.reportKey));
  for (const item of linkedItems) {
    const key = item.assessment?.forReport as ReportKey;
    if (!known.has(key))
      for (const g of G)
        conflicts.push({
          kind: "report-gone",
          groupId: g,
          itemId: item.id,
          reportKey: key,
        });
  }
  return { anchors, reports: outcomes, conflicts, reportMatch };
}

/** States of a past draft that mean it was sat (an answer of "Sat as planned", or no answer yet). */
const SAT_STATES: ReadonlySet<DraftState> = new Set(["assumed", "taught"]);

const bySlotThenId = (a: DraftPlacement, b: DraftPlacement) =>
  cmp(a.groupId, b.groupId) ||
  cmp(a.slotKey, b.slotKey) ||
  cmp(a.draftId, b.draftId);

/** Drafts sorted by group, slot and id, as a snapshot holds them. */
export function sortDrafts(
  drafts: readonly DraftPlacement[],
): DraftPlacement[] {
  return [...drafts].sort(bySlotThenId);
}

/**
 * Carries the previous plan's drafts and her linked items into a new plan.
 * - A draft dated before today is history. Its state is her latest answer in
 *   the log for that group, draft id and slot (`taught` or `skipped`); with no
 *   answer it is `assumed` if it was planned, and keeps its state otherwise.
 * - A planned draft from today to `horizonEnd` on a slot still in `usable` is frozen.
 * - `frozenLinked`: the previous plan's assessments from today to `horizonEnd`
 *   on slots still in `usable`. The drafting step reads only those of her items
 *   linked to a report (the others are frozen by `carryHistory`).
 * `usable` holds the open slots of the course from today: a draft never uses a cover slot.
 */
export function carryDrafts(args: {
  previous: PlanSnapshot | null;
  today: IsoDate;
  horizonEnd: IsoDate | null;
  usable: ReadonlySet<SlotKey>;
  log: readonly LessonLogEntry[];
}): CarriedDrafts {
  const { previous, today, usable } = args;
  if (previous === null) return { history: [], frozen: [], frozenLinked: [] };
  const end = args.horizonEnd ?? "9999-12-31";
  const answers = args.log
    .filter(
      (e) =>
        e.lessonId.startsWith("draft:") &&
        (e.outcome === "taught" || e.outcome === "skipped"),
    )
    .sort((a, b) => a.seq - b.seq);
  const history: DraftPlacement[] = [];
  const frozen: DraftPlacement[] = [];
  for (const d of draftsOf(previous)) {
    const date = slotDate(d.slotKey);
    if (date < today) {
      const answer = answers
        .filter(
          (e) =>
            e.groupId === d.groupId &&
            e.lessonId === d.draftId &&
            e.slotKey === d.slotKey,
        )
        .at(-1);
      const state: DraftState =
        answer?.outcome === "taught" || answer?.outcome === "skipped"
          ? answer.outcome
          : d.state === "planned"
            ? "assumed"
            : d.state;
      history.push({ ...d, covers: [...d.covers], state });
    } else if (d.state === "planned" && date <= end && usable.has(d.slotKey))
      frozen.push({ ...d, covers: [...d.covers] });
  }
  const frozenLinked = previous.assessments
    .filter((a) => {
      const date = slotDate(a.slotKey);
      return date >= today && date <= end && usable.has(a.slotKey);
    })
    .map((a) => ({ ...a }))
    .sort(
      (a, b) =>
        cmp(a.groupId, b.groupId) ||
        cmp(a.slotKey, b.slotKey) ||
        cmp(a.itemId, b.itemId),
    );
  return {
    history: sortDrafts(history),
    frozen: sortDrafts(frozen),
    frozenLinked,
  };
}

/** A group's sat drafts: assumed or taught. */
export function isSat(d: DraftPlacement): boolean {
  return SAT_STATES.has(d.state);
}

const slotRank = (key: SlotKey): [IsoDate, number] => [
  slotDate(key),
  Number(key.split("|")[2] ?? 0),
];
/** Whether slot `a` comes before slot `b` of the same group (or is `b`, when `orSame`). */
function before(a: SlotKey, b: SlotKey, orSame: boolean): boolean {
  const [da, pa] = slotRank(a);
  const [db, pb] = slotRank(b);
  if (da !== db) return da < db;
  return orSame ? pa <= pb : pa < pb;
}

/**
 * What each report's drafts cover (Task 2b.3), once per report and the same
 * for every group: the teaching items, in scheme order, of which every group
 * with a planned draft of the report has each lesson declared, delivered in
 * history, or placed before its draft's slot (the same slot counts for an
 * in-lesson draft). A group whose draft of the report is sat and behind her
 * still counts, by the lessons placed before its slot and its delivered
 * history with no slot (declared, homework), so the covers do not change as
 * the groups' drafts pass one by one. An item with no lesson for a group asks
 * nothing of that group; an item with no lesson for any of them is not
 * covered. Left out:
 * items covered by her assessments dated before a group's draft (dated as
 * `countsFor` dates them: a sat one by its date, a planned one by the first
 * pass, her linked item by its place in this plan, either of them behind her
 * by the slot it kept as history), and items covered by the
 * drafts of earlier reports. History drafts keep the covers they had.
 */
export function draftCovers(args: {
  inputs: PlanInputs;
  firstPass: PlanSnapshot;
  plan: PlanSnapshot;
  drafts: readonly DraftPlacement[];
  matching?: PlanSnapshot;
}): DraftPlacement[] {
  const { inputs, plan, drafts } = args;
  const firstPass = args.matching ?? args.firstPass;
  const live = drafts.filter((d) => d.state === "planned");
  if (live.length === 0) return [...drafts];
  const trackOf = new Map(inputs.groups.map((g) => [g.id, g.track]));
  const teaching = inputs.items
    .filter((i) => i.kind === "teaching" && i.courseId === inputs.courseId)
    .sort(byOrder);
  const hers = inputs.items.filter(
    (i) => i.kind === "assessment" && i.assessment !== null,
  );
  const placementsOf = new Map<string, PlanSnapshot["placements"]>();
  for (const p of plan.placements) {
    const k = `${p.groupId}\u0000${p.lessonId}`;
    placementsOf.set(k, [...(placementsOf.get(k) ?? []), p]);
  }
  const lessonsOf = new Map<GroupId, ReturnType<typeof expandLessons>>();
  const lessons = (g: GroupId) => {
    let out = lessonsOf.get(g);
    if (!out) {
      out = expandLessons(
        inputs.items,
        inputs.overrides,
        g,
        trackOf.get(g) ?? "core",
      );
      lessonsOf.set(g, out);
    }
    return out;
  };
  /** Her assessment's date for one group, as `countsFor` reads it (her linked item: where this plan puts it). */
  const dateFor = (i: SowItem, g: GroupId): IsoDate | null => {
    const spec = i.assessment;
    if (spec === null) return null;
    if (spec.status === "sat") return spec.date;
    const from = isLinked(i) ? plan : firstPass;
    const at = from.assessments.find(
      (a) => a.itemId === i.id && a.groupId === g,
    );
    return at ? slotDate(at.slotKey) : spec.date;
  };

  const order = [...new Set(drafts.map((d) => d.reportKey))]
    .map((key) => {
      const d = drafts.find((x) => x.reportKey === key) as DraftPlacement;
      return { key, deadline: d.deadline };
    })
    .sort((a, b) => cmp(a.deadline, b.deadline) || cmp(a.key, b.key));
  const coversOf = new Map<ReportKey, string[]>();
  const earlier = new Set<string>();
  for (const { key } of order) {
    if (!live.some((d) => d.reportKey === key)) {
      for (const d of drafts)
        if (d.reportKey === key) for (const c of d.covers) earlier.add(c);
      continue;
    }
    // the report's planned drafts, and its sat ones behind her: a group's draft
    // passing does not change what the others cover
    const mine = drafts.filter(
      (d) => d.reportKey === key && (d.state === "planned" || isSat(d)),
    );
    const done = (d: DraftPlacement, lessonId: string) =>
      (placementsOf.get(`${d.groupId}\u0000${lessonId}`) ?? []).some((p) =>
        d.state === "planned"
          ? DONE_STATES.has(p.state) ||
            (p.state === "planned" &&
              p.slotKey !== null &&
              before(p.slotKey, d.slotKey, d.slotUse === "in-lesson"))
          : // a sat draft: what came before its own slot, as it was then,
            // and delivered history with no slot (declared, homework, …)
            p.slotKey === null
            ? DONE_STATES.has(p.state)
            : !isNotTaught(p) &&
              before(p.slotKey, d.slotKey, d.slotUse === "in-lesson"),
      );
    const covered = new Set<string>();
    for (const d of mine) {
      const draftDate = slotDate(d.slotKey);
      for (const i of hers) {
        const date = dateFor(i, d.groupId);
        if (date !== null && date < draftDate)
          for (const c of i.assessment?.covers ?? []) covered.add(c);
      }
    }
    const covers = teaching
      .filter((item) => {
        let any = false;
        for (const d of mine) {
          const own = lessons(d.groupId).filter((l) => l.itemId === item.id);
          if (own.length === 0) continue;
          any = true;
          if (!own.every((l) => done(d, l.id))) return false;
        }
        return any;
      })
      .map((i) => i.id)
      .filter((id) => !covered.has(id) && !earlier.has(id));
    coversOf.set(key, covers);
    for (const c of covers) earlier.add(c);
    for (const d of drafts)
      if (d.reportKey === key && d.state !== "planned")
        for (const c of d.covers) earlier.add(c);
  }
  return drafts.map((d) =>
    d.state === "planned"
      ? { ...d, covers: [...(coversOf.get(d.reportKey) ?? [])] }
      : d,
  );
}
