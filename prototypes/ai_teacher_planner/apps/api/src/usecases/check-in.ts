import {
  CHANGE_LOG_NOTE,
  type CourseId,
  draftsOf,
  draftTitle,
  type ExtraNote,
  extraNote,
  extraTotals,
  type GroupId,
  type IsoDate,
  type LessonLogEntry,
  LOG_NOTE_LIMIT,
  lessonsFor,
  mondayOf,
  parseLessonId,
  type SlotKey,
  sequence,
  sittingReader,
  undatedBehind,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { NewLogEntry, PackStore, Repos } from "../repos/ports.ts";
import { sittingsOf } from "./assessment-calendar.ts";
import { CONTINUED, defaultFlexTitle } from "./placements.ts";
import { loadPlanInputs } from "./plan-inputs.ts";
import { planStatus } from "./propose-plan.ts";

export interface CheckInLesson {
  /**
   * A drafted assessment is answered "sat" or "not sat" only, and so is one of
   * her assessments (`assessment`, Task 6.4: `lessonId` is its item id); her
   * answer for that one is stored as a sitting, not in the lesson log.
   */
  kind: "lesson" | "draft" | "assessment";
  courseId: CourseId;
  groupId: GroupId;
  lessonId: string;
  /** "" for one of her undated assessments behind the group's position: it has no slot, and `date` is the day of her position. */
  slotKey: SlotKey;
  date: IsoDate;
  title: string;
  /** "Demand 2 of 3": the lesson's number and the item's count for this group, extras included. Null for a spare lesson. */
  index: number | null;
  of: number | null;
  /** Set on an extra lesson (M2c): "Prices 3 of 3 · extra". */
  extra?: ExtraNote;
  /**
   * Set on one of her assessments whose slot was cancelled since, or whose
   * lesson she logged as skipped or not finished: the planner does not assume
   * it was sat, so it is never confirmed with its week, only answered alone.
   */
  missed?: true;
}
export interface CheckInWeek {
  /** The Monday. */
  weekOf: IsoDate;
  lessons: CheckInLesson[];
}
export interface CheckInEntry {
  groupId: GroupId;
  lessonId: string;
  outcome: LessonLogEntry["outcome"];
  note: string | null;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const period = (key: SlotKey) => Number(key.split("|")[2] ?? 0);

/**
 * Past lessons that were planned and that she has not said anything about, for
 * every course with a plan. They are the `assumed` placements of a plan made
 * today on top of the head. A past spare lesson she did not edit is never one
 * (a new plan drops it, ruling 14); one she edited (a title or a purpose) is a
 * lesson she planned, so it is listed. A lesson she logged is no longer one.
 */
function assumedLessons(
  repos: Repos,
  packs: PackStore,
  today: IsoDate,
): CheckInLesson[] {
  const out: CheckInLesson[] = [];
  for (const head of repos.plans.heads()) {
    const courseId = head.planId;
    if (packs.locked(courseId) === null) continue;
    const inputs = loadPlanInputs(repos, packs, courseId, today);
    const itemsById = new Map(inputs.items.map((i) => [i.id, i]));
    // her spare-lesson edits are keyed by slot (M2c)
    const flexTitles = new Map(
      inputs.flexEdits.flatMap((e) =>
        e.title === null ? [] : [[e.slotKey, e.title] as const],
      ),
    );
    const fresh = sequence(inputs);
    const totals = extraTotals(fresh);
    for (const p of fresh.placements) {
      if (p.state !== "assumed" || p.slotKey === null) continue;
      const id = parseLessonId(p.lessonId);
      const spare = id.kind === "spare";
      const [itemId = "", n = ""] =
        id.kind === "lesson" || id.kind === "extra"
          ? [id.itemId, String(id.n)]
          : p.lessonId.split("#");
      const item = itemsById.get(itemId);
      const own = item ? lessonsFor(item, inputs.overrides, p.groupId) : 0;
      const total = item && own > 0 ? (totals.get(itemId)?.count ?? 0) : 0;
      const extra =
        id.kind === "extra" ? extraNote(totals, itemId, id.n) : null;
      out.push({
        kind: "lesson",
        courseId,
        groupId: p.groupId,
        lessonId: p.lessonId,
        slotKey: p.slotKey,
        date: p.slotKey.split("|")[1] ?? "",
        title: spare
          ? (flexTitles.get(p.slotKey) ?? defaultFlexTitle(p))
          : `${item?.title ?? itemId}${
              fresh.placements.some(
                (q) =>
                  q.groupId === p.groupId &&
                  q.lessonId === p.lessonId &&
                  q.state === "half" &&
                  q.slotKey !== null &&
                  q.slotKey < (p.slotKey ?? ""),
              )
                ? CONTINUED
                : ""
            }`,
        index: spare || !item ? null : extra ? own + extra.n : Number(n),
        of: spare || !item ? null : own + total,
        ...(extra ? { extra } : {}),
      });
    }
    // her assessments whose slot has passed with no answer: asked as coverage
    // and the calendar read them (assumed, or missed: cancelled since, or in a
    // lesson she logged as skipped or not finished)
    const sitting = sittingReader({
      head: fresh,
      log: inputs.log,
      slots: inputs.slots,
      sittings: sittingsOf(repos, courseId),
      today,
      behind: undatedBehind(
        inputs.items,
        inputs.positions,
        inputs.groups,
        inputs.overrides,
      ),
    });
    for (const a of fresh.assessments) {
      const item = itemsById.get(a.itemId);
      if (!item) continue;
      const state = sitting.hers(item, a.groupId);
      if (state !== "assumed" && state !== "missed") continue;
      out.push({
        kind: "assessment",
        courseId,
        groupId: a.groupId,
        lessonId: a.itemId,
        slotKey: a.slotKey,
        date: a.slotKey.split("|")[1] ?? "",
        title: item.title,
        index: null,
        of: null,
        ...(state === "missed" ? { missed: true as const } : {}),
      });
    }
    // her undated assessments behind a group's position (M6 gate fix): never
    // placed, assumed sat, asked about on the day she gave the position, with
    // no slot
    for (const g of inputs.groups) {
      const position = inputs.positions.find((p) => p.groupId === g.id);
      if (!position) continue;
      for (const item of inputs.items) {
        if (item.track !== g.track || item.kind !== "assessment") continue;
        if (
          fresh.assessments.some(
            (a) => a.groupId === g.id && a.itemId === item.id,
          )
        )
          continue;
        if (sitting.hers(item, g.id) !== "assumed") continue;
        out.push({
          kind: "assessment",
          courseId,
          groupId: g.id,
          lessonId: item.id,
          slotKey: "",
          date: position.asOf,
          title: item.title,
          index: null,
          of: null,
        });
      }
    }
    for (const d of draftsOf(fresh)) {
      if (d.state !== "assumed") continue;
      out.push({
        kind: "draft",
        courseId,
        groupId: d.groupId,
        lessonId: d.draftId,
        slotKey: d.slotKey,
        date: d.slotKey.split("|")[1] ?? "",
        title: draftTitle(d.reportName),
        index: null,
        of: null,
      });
    }
  }
  return out.sort(
    (a, b) =>
      cmp(a.date, b.date) ||
      period(a.slotKey) - period(b.slotKey) ||
      cmp(a.groupId, b.groupId) ||
      cmp(a.lessonId, b.lessonId),
  );
}

/** "Did these happen as planned?": the assumed lessons, one section per week, oldest first. */
export function checkInWeeks(
  repos: Repos,
  packs: PackStore,
  today: IsoDate,
): CheckInWeek[] {
  const weeks = new Map<IsoDate, CheckInLesson[]>();
  for (const l of assumedLessons(repos, packs, today)) {
    const monday = mondayOf(l.date);
    weeks.set(monday, [...(weeks.get(monday) ?? []), l]);
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => cmp(a, b))
    .map(([weekOf, lessons]) => ({ weekOf, lessons }));
}

/**
 * Writes her answers to the lesson log, recorded today, each on the slot the
 * lesson was assumed on; an answer for one of her assessments ("taught" is
 * Sat, "skipped" Not sat) is stored as a sitting instead. Refused as a whole
 * (422) when an entry is not waiting for her answer, its note is too long, or
 * an assessment's answer is not sat or not sat, or has a note. Returns the courses of the entries
 * whose plan is not up to date any more, such as after a skip.
 */
export function recordCheckIn(
  repos: Repos,
  packs: PackStore,
  today: IsoDate,
  entries: readonly CheckInEntry[],
): { written: number; outOfDate: CourseId[] } {
  return repos.transaction(() => {
    const waiting = new Map(
      assumedLessons(repos, packs, today).map((l) => [
        `${l.groupId}\u0000${l.lessonId}`,
        l,
      ]),
    );
    const issues: string[] = [];
    let notWaiting = false;
    const log: NewLogEntry[] = [];
    const sat: {
      courseId: CourseId;
      itemId: string;
      groupId: GroupId;
      sat: boolean;
    }[] = [];
    const courses = new Set<CourseId>();
    const seen = new Set<string>();
    for (const e of entries) {
      const key = `${e.groupId}\u0000${e.lessonId}`;
      const lesson = waiting.get(key);
      const note = e.note?.trim() || null;
      if (!lesson || seen.has(key)) {
        notWaiting = true;
        issues.push(
          `${e.groupId} ${e.lessonId} is not waiting for an answer${seen.has(key) ? " (it is given twice)" : ""}.`,
        );
        continue;
      }
      seen.add(key);
      if (
        lesson.kind !== "lesson" &&
        e.outcome !== "taught" &&
        e.outcome !== "skipped"
      ) {
        issues.push("An assessment is sat or not sat.");
        continue;
      }
      if (lesson.kind === "assessment") {
        if (note !== null) {
          issues.push(
            `${e.groupId} ${e.lessonId} is an assessment: it is sat or not sat, with no note.`,
          );
          continue;
        }
        sat.push({
          courseId: lesson.courseId,
          itemId: lesson.lessonId,
          groupId: e.groupId,
          sat: e.outcome === "taught",
        });
        continue;
      }
      if (note === CHANGE_LOG_NOTE) {
        issues.push(
          `The note for ${e.groupId} ${e.lessonId} is the planner's own wording. Write it in your own words.`,
        );
        continue;
      }
      if (note !== null && [...note].length > LOG_NOTE_LIMIT) {
        issues.push(
          `The note for ${e.groupId} ${e.lessonId} is longer than ${LOG_NOTE_LIMIT} characters.`,
        );
        continue;
      }
      courses.add(lesson.courseId);
      log.push({
        groupId: e.groupId,
        lessonId: e.lessonId,
        slotKey: lesson.slotKey,
        outcome: e.outcome,
        recordedOn: today,
        note,
      });
    }
    if (issues.length > 0)
      throw new ApiError(
        422,
        notWaiting ? "not-assumed" : "invalid-checkin",
        "Nothing was saved from this check-in.",
        issues,
      );
    repos.facts.append(log);
    for (const a of sat)
      repos.sittings.set(a.courseId, a.itemId, a.groupId, a.sat, today);
    const outOfDate = [...courses]
      .sort()
      .filter((c) => !planStatus(repos, packs, c, today).upToDate);
    return { written: log.length + sat.length, outOfDate };
  });
}
