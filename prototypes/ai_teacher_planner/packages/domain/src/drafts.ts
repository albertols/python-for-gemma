import {
  countsFor,
  draftId,
  type ReportKey,
  type ReportRow,
  reportPeriods,
  reportRows,
  reportsFor,
} from "./assessment-rule.ts";
import { addDays, daysBetween, type IsoDate } from "./dates.ts";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import type {
  AssessmentPlacement,
  Conflict,
  DraftPlacement,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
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
 * From the previous plan (Task 2b.3 fills it): drafts behind her, drafts in the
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
}

const NOTHING: DraftResult = { anchors: [], reports: [], conflicts: [] };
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

const isLinked = (i: SowItem) =>
  i.kind === "assessment" &&
  i.assessment !== null &&
  i.assessment.status === "planned" &&
  i.assessment.date === null &&
  i.assessment.forReport !== undefined;

const byOrder = (a: SowItem, b: SowItem) =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The drafts for one plan run, between the sequencer's two passes. `firstPass`
 * is the plan without drafts: it decides which of her assessments count for
 * each report, and which slots her own assessments and pins already hold.
 */
export function draftAssessments(
  inputs: PlanInputs,
  firstPass: PlanSnapshot,
  carried: CarriedDrafts,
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
  const counted = countsFor({
    items: inputs.items,
    firstPass,
    groupIds: G,
    periods,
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
  // Her own assessments and pins in the first pass; her linked items are about to be placed here instead.
  const hersWhole = new Set<SlotKey>();
  const hersAny = new Set<SlotKey>();
  for (const a of firstPass.assessments) {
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
    const deadline = row.deadline;
    // Her linked item cannot be placed without a deadline in the future: say so, never drop it silently.
    if (deadline === null || deadline < today) {
      outcome(deadline === null ? "date-unknown" : "past");
      if (linked) for (const g of G) noLesson(g, key, linked.id);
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
      // A group that sat this report's draft is done with it, whether or not she made it hers since.
      if (sat(key, g)) {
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
  return { anchors, reports: outcomes, conflicts };
}
