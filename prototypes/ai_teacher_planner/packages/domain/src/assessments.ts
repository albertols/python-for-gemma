// The assessment calendar (M6, Task 6.4): every assessment of every group, hers
// and the drafts from her rule, with the warnings she plans by. It reads plans
// and stores nothing; whether a group sat one is read by `sittingReader`, the
// same reading coverage and the check-in use.
import { draftTitle } from "./assessment-rule.ts";
import type { Term } from "./calendar.ts";
import {
  type AssessmentSitting,
  type SittingState,
  sittingReader,
} from "./coverage.ts";
import { addDays, type IsoDate, mondayOf } from "./dates.ts";
import { presortOf } from "./events.ts";
import type { ExternalExam } from "./exams.ts";
import { slotDate } from "./history.ts";
import { undatedBehind } from "./lessons.ts";
import {
  draftsOf,
  type LessonLogEntry,
  type PlanSnapshot,
  type Position,
} from "./plan.ts";
import {
  extraTimeWarning,
  type GroupOverride,
  type SowItem,
  withExtraTime,
} from "./scheme.ts";
import type { Disruption, Slot, SlotKey } from "./slots.ts";
import type { CourseId, Group, GroupId } from "./timetable.ts";

export interface AssessmentEntry {
  courseId: CourseId;
  groupId: GroupId;
  /** Her scheme item's id, or the draft's id (`draft:…`). */
  itemId: string;
  /** Her own assessment from the scheme, or one drafted from her rule. */
  origin: "scheme" | "rule";
  title: string;
  /** Her type ("Test", "20 mark"); "Drafted from your rule" for a draft. */
  type: string;
  marks: number | null;
  durationMinutes: number | null;
  /** The length with 25% extra time; null when the length is not set. */
  extraTimeMinutes: number | null;
  /** Said when the length with extra time is more than the lesson; else null. */
  extraTimeWarning: string | null;
  /** The date of the group's slot for it, else the date she gave (null: none). */
  date: IsoDate | null;
  /** The date she gave in the scheme (the department's date); null for an undated one and for a draft. */
  scheduledDate: IsoDate | null;
  slotKey: SlotKey | null;
  slotUse: "whole" | "in-lesson";
  /** Whether the group sat it, read as coverage reads it (`sittingReader`). */
  state: SittingState;
  /** The term it counts in: the term of `date`; null for one of hers with no date of its own, or a date in no term. */
  termId: Term["id"] | null;
  /** False when the course has no plan yet: the entry is her date, not a placement. */
  planned: boolean;
  /** The plan could not place her dated assessment (the engine's `assessment-no-slot`); never true for a placed one. */
  noSlot: boolean;
}

export type AssessmentWarning =
  | { kind: "same-week"; groupId: GroupId; weekOf: IsoDate; itemIds: string[] }
  | {
      kind: "in-exam-week";
      groupId: GroupId;
      itemId: string;
      date: IsoDate;
      eventText: string;
    }
  | {
      kind: "too-few-in-term";
      groupId: GroupId;
      termId: Term["id"];
      count: number;
      needed: 2;
    }
  | { kind: "no-date"; groupId: GroupId; itemId: string }
  | { kind: "no-slot"; groupId: GroupId; itemId: string; date: IsoDate };

/**
 * Days a group sits mocks or an official exam (pre-flight finding 4): a
 * cancellation, hers or a calendar event she confirmed, whose wording sorts as
 * mock exams or an external exam, or one of the official exams.
 */
export interface ExamEvent {
  groupIds: GroupId[];
  from: IsoDate;
  to: IsoDate;
  text: string;
  category: "mock-exams" | "external-exam";
  /**
   * The groups whose term it counts for as a mock (one of the two): every
   * group of a mock event, except that a cancellation of her own lessons
   * (scope teacher) counts only for the groups whose year or board its
   * wording names, and for none when it names neither. Empty for an
   * external exam.
   */
  countsFor: GroupId[];
}

/** Her rule: at least this many assessments per group per term. */
export const PER_TERM = 2;
/** Years whose term 3 is external exams: it is not checked. */
const EXAM_YEARS: ReadonlySet<number> = new Set([11, 13]);
const DRAFT_TYPE = "Drafted from your rule";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const termOf = (date: IsoDate, terms: readonly Term[]) =>
  terms.find((t) => date >= t.firstPupilDay && date <= t.lastPupilDay)?.id ??
  null;
const lengthOf = (minutes: number | null) => ({
  durationMinutes: minutes,
  extraTimeMinutes: minutes === null ? null : withExtraTime(minutes),
  extraTimeWarning: extraTimeWarning(minutes),
});

/**
 * One entry per assessment per group, for every course given (spec scenario
 * 11, pre-flight findings 5 and 13). For a course with a plan (`snapshot`, the
 * plan made today on the head): each of her assessment items of the group's
 * track, at the group's slot, or at her date when the plan has none for it;
 * and each draft from her rule. For a course with no plan (`snapshot: null`):
 * her dated assessments at her dates, `planned: false`. Sorted by date
 * (undated last), group, then item.
 */
export function assessmentEntries(args: {
  plans: readonly {
    snapshot: PlanSnapshot | null;
    items: readonly SowItem[];
    groups: readonly Group[];
    log: readonly LessonLogEntry[];
    /** The groups' positions: her undated assessment behind one is assumed sat, never placed. */
    positions?: readonly Position[];
    /** The groups' lesson counts: an item set to 0 does not count as taught since. */
    overrides?: readonly GroupOverride[];
  }[];
  slots: readonly Slot[];
  terms: readonly Term[];
  sittings: readonly AssessmentSitting[];
  today: IsoDate;
}): AssessmentEntry[] {
  const out: AssessmentEntry[] = [];
  for (const plan of args.plans) {
    const reader =
      plan.snapshot === null
        ? null
        : sittingReader({
            head: plan.snapshot,
            log: plan.log,
            slots: args.slots,
            sittings: args.sittings,
            today: args.today,
            behind: undatedBehind(
              plan.items,
              plan.positions ?? [],
              plan.groups,
              plan.overrides ?? [],
            ),
          });
    const noSlot = new Set(
      (plan.snapshot?.conflicts ?? []).flatMap((c) =>
        c.kind === "assessment-no-slot"
          ? [`${c.groupId}\u0000${c.itemId}`]
          : [],
      ),
    );
    const ordered = [...plan.items].sort((a, b) => a.order - b.order);
    for (const g of plan.groups) {
      for (const item of ordered) {
        const spec = item.assessment;
        if (item.kind !== "assessment" || !spec || item.track !== g.track)
          continue;
        if (plan.snapshot === null && spec.date === null) continue;
        const placed = plan.snapshot?.assessments.find(
          (a) => a.groupId === g.id && a.itemId === item.id,
        );
        const date = placed ? slotDate(placed.slotKey) : spec.date;
        out.push({
          courseId: item.courseId,
          groupId: g.id,
          itemId: item.id,
          origin: "scheme",
          title: item.title,
          type: spec.type,
          marks: spec.marks,
          ...lengthOf(spec.durationMinutes),
          date,
          scheduledDate: spec.date,
          slotKey: placed?.slotKey ?? null,
          slotUse: placed?.slotUse ?? spec.slotUse,
          state: reader
            ? reader.hers(item, g.id)
            : spec.status === "sat"
              ? "sat"
              : "planned",
          // one with no date of her own is not counted in any term
          termId:
            spec.date === null || date === null
              ? null
              : termOf(date, args.terms),
          planned: plan.snapshot !== null,
          // a placed assessment is never no-slot, whatever the conflicts say
          noSlot: !placed && noSlot.has(`${g.id}\u0000${item.id}`),
        });
      }
    }
    if (plan.snapshot === null || reader === null) continue;
    const ids = new Set(plan.groups.map((g) => g.id));
    for (const d of draftsOf(plan.snapshot)) {
      if (!ids.has(d.groupId)) continue;
      const date = slotDate(d.slotKey);
      out.push({
        courseId: plan.snapshot.courseId,
        groupId: d.groupId,
        itemId: d.draftId,
        origin: "rule",
        title: draftTitle(d.reportName),
        type: DRAFT_TYPE,
        marks: d.marks,
        ...lengthOf(d.durationMinutes),
        date,
        scheduledDate: null,
        slotKey: d.slotKey,
        slotUse: d.slotUse,
        state: reader.draft(d),
        termId: termOf(date, args.terms),
        planned: true,
        noSlot: false,
      });
    }
  }
  return out.sort(
    (a, b) =>
      (a.date === null ? 1 : 0) - (b.date === null ? 1 : 0) ||
      cmp(a.date ?? "", b.date ?? "") ||
      cmp(a.groupId, b.groupId) ||
      cmp(a.slotKey ?? "", b.slotKey ?? "") ||
      cmp(a.itemId, b.itemId),
  );
}

/** States that stand for an assessment that happened or will: not one she said was not sat, nor one whose lesson did not happen. */
const COUNTS: ReadonlySet<SittingState> = new Set([
  "planned",
  "assumed",
  "sat",
]);

/**
 * The calendar's warnings (Task 6.4), for groups with a plan only (`groups`;
 * entries of a course with no plan are ignored):
 * - `same-week`: one group has two or more assessments in one Monday-to-Friday week;
 * - `in-exam-week`: the date she gave (a draft's slot date) is a day of an
 *   exam event of the group; the entry itself shows where the plan moved it;
 * - `too-few-in-term`: fewer than two in a term that has not ended. A mock
 *   event of the group in the term counts as one. Term 3 is not checked for
 *   Years 11 and 13 (external exams). An HL group's students also sit its
 *   course's core group's assessments, so those count for it too;
 * - `no-date`: one of hers with no date, not yet sat;
 * - `no-slot`: the plan could not place her dated assessment.
 * An assessment she said was not sat, or whose lesson did not happen, counts
 * for nothing. A same-week or exam-week warning about a week that has
 * already ended is not given.
 * A no-slot warning stays until she acts, however old.
 * Sorted by date (a term's first day; no-date last), then group.
 */
export function assessmentWarnings(args: {
  entries: readonly AssessmentEntry[];
  groups: readonly Group[];
  terms: readonly Term[];
  examEvents: readonly ExamEvent[];
  today: IsoDate;
}): AssessmentWarning[] {
  const { terms, today } = args;
  const groupIds = new Set(args.groups.map((g) => g.id));
  const entries = args.entries.filter(
    (e) => e.planned && groupIds.has(e.groupId) && COUNTS.has(e.state),
  );
  /** A week (or day) that ended before today's week: too late to act on. */
  const over = (date: IsoDate) => addDays(mondayOf(date), 4) < today;
  const dated: { date: IsoDate; w: AssessmentWarning }[] = [];

  // same-week
  const weeks = new Map<string, AssessmentEntry[]>();
  for (const e of entries) {
    if (e.date === null || e.noSlot) continue;
    const key = `${e.groupId}\u0000${mondayOf(e.date)}`;
    weeks.set(key, [...(weeks.get(key) ?? []), e]);
  }
  for (const [key, list] of weeks) {
    const [groupId = "", weekOf = ""] = key.split("\u0000");
    if (list.length < 2 || over(weekOf)) continue;
    dated.push({
      date: weekOf,
      w: {
        kind: "same-week",
        groupId,
        weekOf,
        itemIds: list.map((e) => e.itemId),
      },
    });
  }

  // in-exam-week and no-slot
  for (const e of entries) {
    const date = e.scheduledDate ?? (e.origin === "rule" ? e.date : null);
    if (date !== null && !over(date)) {
      const event = args.examEvents.find(
        (x) => x.groupIds.includes(e.groupId) && date >= x.from && date <= x.to,
      );
      if (event)
        dated.push({
          date,
          w: {
            kind: "in-exam-week",
            groupId: e.groupId,
            itemId: e.itemId,
            date,
            eventText: event.text,
          },
        });
    }
    // kept once its week is over: the plan never placed it, so it still needs her
    // and only while she has not answered for it
    if (e.noSlot && e.scheduledDate !== null && e.state === "planned")
      dated.push({
        date: e.scheduledDate,
        w: {
          kind: "no-slot",
          groupId: e.groupId,
          itemId: e.itemId,
          date: e.scheduledDate,
        },
      });
  }

  // too-few-in-term
  for (const g of args.groups) {
    const core =
      g.track === "hl"
        ? args.groups.find(
            (c) => c.courseId === g.courseId && c.track === "core",
          )
        : undefined;
    const sitters = new Set([g.id, ...(core ? [core.id] : [])]);
    for (const t of terms) {
      if (t.lastPupilDay < today) continue;
      if (t.id === "T3" && EXAM_YEARS.has(g.yearGroup)) continue;
      const own = entries.filter(
        (e) => sitters.has(e.groupId) && e.termId === t.id,
      ).length;
      const mock = args.examEvents.some(
        (x) =>
          x.category === "mock-exams" &&
          x.countsFor.includes(g.id) &&
          x.from <= t.lastPupilDay &&
          x.to >= t.firstPupilDay,
      );
      const count = own + (mock ? 1 : 0);
      if (count < PER_TERM)
        dated.push({
          date: t.firstPupilDay,
          w: {
            kind: "too-few-in-term",
            groupId: g.id,
            termId: t.id,
            count,
            needed: PER_TERM,
          },
        });
    }
  }

  const undated = entries
    .filter(
      (e) =>
        e.origin === "scheme" &&
        e.scheduledDate === null &&
        e.state === "planned",
    )
    .map(
      (e): AssessmentWarning => ({
        kind: "no-date",
        groupId: e.groupId,
        itemId: e.itemId,
      }),
    )
    .sort((a, b) => cmp(a.groupId, b.groupId));
  return [
    ...dated
      .sort(
        (a, b) =>
          cmp(a.date, b.date) ||
          cmp(a.w.groupId, b.w.groupId) ||
          cmp(a.w.kind, b.w.kind),
      )
      .map((d) => d.w),
    ...undated,
  ];
}

/**
 * The exam events the calendar warns by (pre-flight finding 4): each
 * cancellation (hers, or a calendar event she confirmed) whose wording sorts
 * as mock exams or an external exam, for the groups its scope cancels, and
 * each official exam, one day for its own groups. Her absence covered by
 * someone else cancels nothing, so it is not one. A mock counts towards a
 * term's two only for the groups in `countsFor`. Sorted by date, then text.
 */
export function examEventsOf(args: {
  disruptions: readonly Disruption[];
  groups: readonly Group[];
  exams: readonly ExternalExam[];
}): ExamEvent[] {
  const out: ExamEvent[] = [];
  const ids = (pick: (g: Group) => boolean) =>
    args.groups
      .filter(pick)
      .map((g) => g.id)
      .sort(cmp);
  for (const d of args.disruptions) {
    if (d.effect !== "cancelled") continue;
    const { category } = presortOf(d.reason);
    if (category !== "mock-exams" && category !== "external-exam") continue;
    const scope = d.scope;
    const groupIds =
      scope.kind === "year"
        ? ids((g) => g.yearGroup === scope.yearGroup)
        : scope.kind === "group"
          ? [scope.groupId]
          : ids(() => true);
    if (groupIds.length === 0) continue;
    const named = new Set(namedGroups(d.reason, args.groups));
    const event: ExamEvent = {
      groupIds,
      from: d.from,
      to: d.to,
      text: d.reason,
      category,
      countsFor:
        category !== "mock-exams"
          ? []
          : scope.kind === "teacher"
            ? groupIds.filter((id) => named.has(id))
            : groupIds,
    };
    // a calendar event confirmed once per date and year gives one row each: keep one
    if (
      !out.some(
        (x) =>
          x.from === event.from &&
          x.to === event.to &&
          x.text === event.text &&
          x.groupIds.join() === event.groupIds.join(),
      )
    )
      out.push(event);
  }
  for (const x of args.exams)
    out.push({
      groupIds: [...x.groupIds].sort(cmp),
      from: x.date,
      to: x.date,
      text: `${x.title} (${x.code})`,
      category: "external-exam",
      countsFor: [],
    });
  return out.sort((a, b) => cmp(a.from, b.from) || cmp(a.text, b.text));
}

/**
 * The groups a wording names by year ("Year 13", "Yr 13", "Y13") or by board
 * ("IGCSE", "IB", "A level", "IAL"), sorted. None when it names neither.
 */
function namedGroups(text: string, groups: readonly Group[]): GroupId[] {
  const key = text.toLowerCase();
  const years = new Set(
    [...key.matchAll(/\b(?:year|yr|y)\s*(7|8|9|10|11|12|13)\b/g)].map((m) =>
      Number(m[1]),
    ),
  );
  const programmes = new Set<Group["programme"]>();
  if (/\bigcse\b/.test(key)) programmes.add("IGCSE");
  if (/\bib\b/.test(key)) programmes.add("IB");
  if (/\ba[\s-]?levels?\b|\bial\b/.test(key)) programmes.add("A level");
  return groups
    .filter((g) => years.has(g.yearGroup) || programmes.has(g.programme))
    .map((g) => g.id)
    .sort(cmp);
}
