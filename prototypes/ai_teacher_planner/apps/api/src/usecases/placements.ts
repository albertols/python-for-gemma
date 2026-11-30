import {
  type AssessmentPlacement,
  type CourseId,
  type DraftState,
  draftNotice,
  draftReason,
  draftsOf,
  draftTitle,
  ENGINE,
  type ExtraNote,
  extraNote,
  extraTotals,
  type FlexEdit,
  type GroupId,
  type IsoDate,
  type LessonLogEntry,
  lessonsFor,
  type Placement,
  type Provenance,
  parseLessonId,
  type ReportKey,
  type SowItem,
} from "@planner/domain";
import type { Repos } from "../repos/ports.ts";

export type PlacementView = Omit<Placement, "purpose"> & {
  courseId: CourseId;
  date: IsoDate;
  period: number;
  /** Null for a spare lesson; for an extra lesson, the item it is extra time for (never `x:…`). */
  itemId: string | null;
  /** The lesson's number among the item's lessons: her own first, then its extras (an extra is 3 of 3 on an item of 2 and 1). */
  index: number | null;
  /** The item's lessons for this group, her own and its extras: "1 of 3" on her lessons too. */
  of: number | null;
  title: string;
  kind: SowItem["kind"] | "flex";
  provenance: Provenance;
  /** What a spare lesson is for: her edit's purpose, else "exam-practice" by the course rule's default; null for a content lesson. */
  purpose: FlexEdit["purpose"];
  /**
   * Who the purpose is from: "teacher" when she edited this spare lesson (title
   * or purpose, so her rename stops the default), "rule" when it is the
   * course's Exam practice default, null otherwise.
   */
  purposeFrom: "teacher" | "rule" | null;
  /**
   * A lesson of the group's revision block: the engine's `Placement.purpose`,
   * the one source for it. Her own purpose never changes it (she can mark an
   * ordinary spare lesson for revision, or give a block lesson another purpose).
   */
  inRevisionBlock: boolean;
  /**
   * Set on an extra lesson (M2c): its number among the item's extras, how many
   * extras the item has, and why (the locked list's reason, or the head's when
   * the spread has been switched off after it was taught or frozen). Null otherwise.
   */
  extra: ExtraNote | null;
};

/** A spare lesson's title when she has not given it one. */
export const SPARE_TITLE = "Spare lesson";
/** A revision-block lesson's title when she has not given it one (plan Task 2.3). */
export const REVISION_TITLE = "Revision and exam practice";
/** The title of a spare lesson she has not renamed: from the engine's purpose. */
export const defaultFlexTitle = (p: Pick<Placement, "purpose">): string =>
  p.purpose === "revision" ? REVISION_TITLE : SPARE_TITLE;
export type AssessmentView = AssessmentPlacement & {
  courseId: CourseId;
  date: IsoDate;
  period: number;
  title: string;
  provenance: Provenance;
  /** Set for an assessment drafted from her rule; its `itemId` is then the draft id. */
  draft: {
    reportKey: ReportKey;
    reason: string;
    notice: string | null;
    state: DraftState;
    /** The titles of the lessons it covers, as the scheme has them. */
    covers: string[];
  } | null;
};
/**
 * The topics a group's position declares as taught before the day she gave it
 * (the lessons before her "next lesson", and the items done out of order). The
 * board draws them as one band before that day, never as dated lessons.
 */
export interface DeclaredView {
  courseId: CourseId;
  groupId: GroupId;
  /** The day she gave the position (`Position.asOf`). */
  before: IsoDate;
  /** Item titles, in scheme order. */
  topics: string[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const partsOf = (slotKey: string) => {
  const [, date = "", period = "0"] = slotKey.split("|");
  return { date, period: Number(period) };
};

/**
 * The latest log entry that points at each past placement, keyed by group,
 * lesson and slot. An entry with a slot points at that slot; one without points
 * at the lesson's latest placement dated on or before the day she recorded it.
 */
export function loggedOutcomes(
  log: readonly LessonLogEntry[],
  placements: readonly Placement[],
): Map<string, LessonLogEntry["outcome"]> {
  const key = (groupId: string, lessonId: string, slotKey: string) =>
    `${groupId}\u0000${lessonId}\u0000${slotKey}`;
  const out = new Map<string, LessonLogEntry["outcome"]>();
  // in the order written, whatever order `log` arrives in: for one placement
  // the highest `seq` wins, whatever day it says it was recorded on
  for (const e of [...log].sort((a, b) => a.seq - b.seq)) {
    let slotKey = e.slotKey;
    if (slotKey === null)
      slotKey =
        placements
          .filter(
            (p) =>
              p.groupId === e.groupId &&
              p.lessonId === e.lessonId &&
              p.slotKey !== null &&
              partsOf(p.slotKey).date <= e.recordedOn,
          )
          .map((p) => p.slotKey as string)
          .sort((a, b) => cmp(partsOf(a).date, partsOf(b).date))
          .at(-1) ?? null;
    if (slotKey !== null)
      out.set(key(e.groupId, e.lessonId, slotKey), e.outcome);
  }
  return out;
}

/**
 * What every plan's head puts in the days from `from` to `to`, for the board:
 * each lesson with its title, kind and provenance from the scheme (a spare
 * lesson is the engine's, titled by her edit, else "Revision and exam
 * practice" in the revision block, else "Spare lesson"), and each
 * assessment. The head is never changed; only the state shown is worked out:
 * her logged outcome first, then a history state as stored, then `assumed` for
 * a lesson still `planned` on a day before `today`. A past spare lesson she did
 * not edit is not shown (a new plan drops it); one she edited shows as assumed.
 */
export function placementsIn(
  repos: Repos,
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
): {
  placements: PlacementView[];
  assessments: AssessmentView[];
  declared: DeclaredView[];
} {
  const placements: PlacementView[] = [];
  const assessments: AssessmentView[] = [];
  const declared: DeclaredView[] = [];
  for (const head of repos.plans.heads()) {
    const courseId = head.planId;
    const items = new Map(repos.scheme.items(courseId).map((i) => [i.id, i]));
    const overrides = repos.scheme.overrides(courseId);
    // her edits are keyed by slot (M2c): an edit names whatever spare lesson is on its slot
    const flexEdits = repos.decisions.forCourse(courseId).flexEdits;
    const flexTitles = new Map(flexEdits.map((e) => [e.slotKey, e.title]));
    const flexPurposes = new Map(flexEdits.map((e) => [e.slotKey, e.purpose]));
    const examPractice = repos.rules.get(courseId)?.examPractice === true;
    const totals = extraTotals(head.snapshot);
    const groupIds = [
      ...new Set(head.snapshot.placements.map((p) => p.groupId)),
    ];
    const logged = loggedOutcomes(
      repos.facts.log(groupIds),
      head.snapshot.placements,
    );
    const shown = (p: Placement, date: IsoDate): Placement["state"] => {
      const outcome = logged.get(
        `${p.groupId}\u0000${p.lessonId}\u0000${p.slotKey}`,
      );
      if (outcome) return outcome;
      if (p.state === "planned" && date < today) return "assumed";
      return p.state;
    };
    for (const p of head.snapshot.placements) {
      if (p.slotKey === null) continue;
      const { date, period } = partsOf(p.slotKey);
      if (date < from || date > to) continue;
      const id = parseLessonId(p.lessonId);
      if (id.kind === "spare") {
        if (date < today && p.state === "planned" && !flexTitles.has(p.slotKey))
          continue;
        // any edit of hers stops the rule's default; the revision block keeps its own name
        const edited = flexPurposes.has(p.slotKey);
        const byRule = !edited && examPractice && p.purpose !== "revision";
        placements.push({
          ...p,
          state: shown(p, date),
          courseId,
          date,
          period,
          itemId: null,
          index: null,
          of: null,
          title: flexTitles.get(p.slotKey) ?? defaultFlexTitle(p),
          kind: "flex",
          provenance: ENGINE,
          purpose: edited
            ? (flexPurposes.get(p.slotKey) ?? null)
            : byRule
              ? "exam-practice"
              : null,
          purposeFrom: edited ? "teacher" : byRule ? "rule" : null,
          inRevisionBlock: p.purpose === "revision",
          extra: null,
        });
        continue;
      }
      // an id that is neither her lesson nor an extra (an item taken out, an old id) is named as it is
      const [itemId = "", n = "0"] =
        id.kind === "lesson" || id.kind === "extra"
          ? [id.itemId, String(id.n)]
          : p.lessonId.split("#");
      const item = items.get(itemId);
      const own = item ? lessonsFor(item, overrides, p.groupId) : 0;
      // her lessons and the item's extras make one count: "1 of 3", "3 of 3 · extra"
      const more = own > 0 ? (totals.get(itemId)?.count ?? 0) : 0;
      const extra =
        id.kind === "extra" ? extraNote(totals, itemId, id.n) : null;
      placements.push({
        ...p,
        state: shown(p, date),
        courseId,
        date,
        period,
        itemId,
        index: extra ? own + extra.n : Number(n),
        of: item ? own + more : null,
        // an item taken out of the scheme after the plan was accepted keeps its id
        title: item?.title ?? itemId,
        kind: item?.kind ?? "teaching",
        // an extra lesson is the engine's, whoever made the chapter
        provenance: extra ? ENGINE : (item?.provenance ?? ENGINE),
        purpose: null,
        purposeFrom: null,
        inRevisionBlock: false,
        extra,
      });
    }
    declared.push(
      ...declaredOf(head.snapshot.placements, courseId, items, repos),
    );
    for (const a of head.snapshot.assessments) {
      const { date, period } = partsOf(a.slotKey);
      if (date < from || date > to) continue;
      const item = items.get(a.itemId);
      assessments.push({
        ...a,
        courseId,
        date,
        period,
        title: item?.title ?? a.itemId,
        provenance: item?.provenance ?? ENGINE,
        draft: null,
      });
    }
    // a draft's state follows a lesson's: her log entry first, then the stored state, then assumed
    const answers = new Map<string, DraftState>();
    for (const e of [...repos.facts.log(groupIds)].sort(
      (a, b) => a.seq - b.seq,
    ))
      if (
        e.lessonId.startsWith("draft:") &&
        e.slotKey !== null &&
        (e.outcome === "taught" || e.outcome === "skipped")
      )
        answers.set(
          `${e.groupId}\u0000${e.lessonId}\u0000${e.slotKey}`,
          e.outcome,
        );
    for (const d of draftsOf(head.snapshot)) {
      const { date, period } = partsOf(d.slotKey);
      if (date < from || date > to) continue;
      const state: DraftState =
        answers.get(`${d.groupId}\u0000${d.draftId}\u0000${d.slotKey}`) ??
        (d.state === "planned" && date < today ? "assumed" : d.state);
      assessments.push({
        groupId: d.groupId,
        itemId: d.draftId,
        slotKey: d.slotKey,
        slotUse: d.slotUse,
        courseId,
        date,
        period,
        title: draftTitle(d.reportName),
        provenance: ENGINE,
        draft: {
          reportKey: d.reportKey,
          reason: draftReason(d),
          notice: draftNotice(d),
          state,
          covers: d.covers.map((id) => items.get(id)?.title ?? id),
        },
      });
    }
  }
  const bySlot = (
    a: { date: string; period: number; groupId: string },
    b: { date: string; period: number; groupId: string },
  ) => cmp(a.date, b.date) || a.period - b.period || cmp(a.groupId, b.groupId);
  placements.sort((a, b) => bySlot(a, b) || cmp(a.lessonId, b.lessonId));
  assessments.sort((a, b) => bySlot(a, b) || cmp(a.itemId, b.itemId));
  declared.sort(
    (a, b) => cmp(a.courseId, b.courseId) || cmp(a.groupId, b.groupId),
  );
  return { placements, assessments, declared };
}

/** Each group's declared topics in one head (declared placements have no slot), dated by its position. */
function declaredOf(
  snapshot: readonly Placement[],
  courseId: CourseId,
  items: ReadonlyMap<string, SowItem>,
  repos: Repos,
): DeclaredView[] {
  const asOf = new Map(
    repos.facts.positions(courseId).map((p) => [p.groupId, p.asOf]),
  );
  const byGroup = new Map<GroupId, Set<string>>();
  for (const p of snapshot) {
    if (p.state !== "declared" || p.slotKey !== null) continue;
    const id = parseLessonId(p.lessonId);
    const itemId =
      id.kind === "lesson" || id.kind === "extra"
        ? id.itemId
        : (p.lessonId.split("#")[0] ?? "");
    const set = byGroup.get(p.groupId) ?? new Set<string>();
    set.add(itemId);
    byGroup.set(p.groupId, set);
  }
  const out: DeclaredView[] = [];
  for (const [groupId, itemIds] of byGroup) {
    const before = asOf.get(groupId);
    if (!before) continue;
    const order = (id: string) => items.get(id)?.order ?? Number.MAX_VALUE;
    const topics = [...itemIds]
      .sort((a, b) => order(a) - order(b) || cmp(a, b))
      .map((id) => items.get(id)?.title ?? id);
    out.push({ courseId, groupId, before, topics });
  }
  return out;
}
