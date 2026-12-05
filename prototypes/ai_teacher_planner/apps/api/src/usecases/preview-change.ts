import {
  type ChangePlan,
  type ChangePreview,
  type CourseId,
  type CoverChoice,
  can,
  type EventClassification,
  type GroupId,
  type IsoDate,
  type LessonId,
  lessonsFor,
  NOT_A_SPARE,
  type Pin,
  type PlanChange,
  type PlanInputs,
  type PlanRevision,
  parseLessonId,
  pinRefusal,
  placementRefusalFor,
  previewChange,
  REVISION_BLOCK,
  spareEditRefusal,
  spareMoveRefusal,
  type Term,
  type TimetableVersion,
  validateTimetable,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type {
  CalendarImport,
  Decisions,
  PackStore,
  Repos,
  StoredDisruption,
} from "../repos/ports.ts";
import type { Principal } from "../routes/require-access.ts";
import { checkedClassification } from "./calendar-events.ts";
import { disruptionBatch, storedBatch } from "./disruptions.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";
import { loadPlanning } from "./planning.ts";
import { candidateKey, requireCounts } from "./propose-plan.ts";
import { mergeIssues } from "./scheme.ts";
import { checkedTerms } from "./terms.ts";

/** A change, checked, with everything it stores worked out. Nothing is stored yet. */
export interface ResolvedChange {
  change: PlanChange;
  /** Rows of one new batch (add-disruption). */
  addRows: StoredDisruption[];
  /** The batch it removes (remove-disruption). */
  removeBatch: string | null;
  /** Her confirmations, each replacing a stored one with its id. */
  classifications: EventClassification[];
  timetable: TimetableVersion | null;
  terms: Term[] | null;
  /** Per course, the full new list of each kind of decision it changes. */
  decisions: Map<CourseId, Partial<Decisions>>;
  /** The import that replaces the stored calendar (calendar-reimport). Her own layer is not in it. */
  calendar: CalendarImport | null;
}

/** A change's preview, with the key of each candidate that the apply sends back. */
export type ChangePreviewResult = Omit<ChangePreview, "proposals"> & {
  proposals: (ChangePreview["proposals"][number] & { candidateKey: string })[];
};

/** A change that stores nothing yet. */
function nothingYet(change: PlanChange): ResolvedChange {
  return {
    change,
    addRows: [],
    removeBatch: null,
    classifications: [],
    timetable: null,
    terms: null,
    decisions: new Map(),
    calendar: null,
  };
}

/**
 * A re-import of the workbook as a change: the new import replaces the stored
 * calendar, its report windows and parents' evenings. Her corrections,
 * decisions, confirmations and cancellations live in their own tables and are
 * not part of it. The import is read through the gateway by its use case.
 */
export function reimportChange(imported: CalendarImport): ResolvedChange {
  return {
    ...nothingYet({ kind: "calendar-reimport", rows: imported.rows }),
    calendar: imported,
  };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Each kind sorted by its key, as the decision repository lists them. */
export const DECISION_KEY: {
  [K in keyof Decisions]: (row: Decisions[K][number]) => string;
} = {
  pins: (r) => r.id,
  merges: (r) => r.id,
  flexEdits: (r) => r.slotKey,
  coverChoices: (r) => r.slotKey,
  homework: (r) => `${r.groupId}\u0000${r.lessonId}`,
  holds: (r) => r.id,
};
/** The rows with one per key, the later of two winning, sorted by key. */
function byKey<K extends keyof Decisions>(
  kind: K,
  rows: Decisions[K],
): Decisions[K] {
  const key = DECISION_KEY[kind] as (row: Decisions[K][number]) => string;
  const out = new Map<string, Decisions[K][number]>();
  for (const row of rows) out.set(key(row), row);
  return [...out]
    .sort(([a], [b]) => cmp(a, b))
    .map(([, row]) => row) as Decisions[K];
}

const SLOT_KEY = /^[^|]+\|\d{4}-\d{2}-\d{2}\|[1-6]$/;

/**
 * Her cover choices, checked and filed under each slot's course: one choice
 * per slot (the last one given wins), replacing any choice already stored
 * for that slot. A swap names its lesson; keep and lost name none.
 */
function coverChoicesByCourse(
  repos: Repos,
  given: readonly CoverChoice[],
  into: Map<CourseId, Partial<Decisions>>,
): void {
  const courseOf = new Map(
    repos.timetable.groups().map((g) => [g.id, g.courseId]),
  );
  const added = new Map<CourseId, CoverChoice[]>();
  for (const c of given) {
    const courseId = SLOT_KEY.test(c.slotKey)
      ? courseOf.get(c.slotKey.split("|")[0] ?? "")
      : undefined;
    if (courseId === undefined)
      throw new ApiError(
        422,
        "unknown-slot",
        `There is no lesson ${c.slotKey} to choose for.`,
      );
    if (c.choice === "swap" && !c.swapLessonId)
      throw new ApiError(
        422,
        "swap-needs-lesson",
        "Choose the lesson to teach under cover instead.",
      );
    const choice: CoverChoice = {
      slotKey: c.slotKey,
      choice: c.choice,
      swapLessonId: c.choice === "swap" ? c.swapLessonId : null,
    };
    added.set(courseId, [...(added.get(courseId) ?? []), choice]);
  }
  for (const [courseId, rows] of added) {
    const decisions = into.get(courseId) ?? {};
    const stored = repos.decisions.forCourse(courseId).coverChoices;
    decisions.coverChoices = byKey("coverChoices", [...stored, ...rows]);
    into.set(courseId, decisions);
  }
}

type DecisionsChange = Extract<PlanChange, { kind: "decisions" }>;

/**
 * The course's stored pins a change names as replaced or removed: those in
 * `removePinIds`, and those with the id of one of its pins. Not the slot pins
 * the one-per-slot rule drops (`clashes`): a lesson she pinned on the target
 * is refused unless the change itself takes that pin away.
 */
function replacedPins(stored: readonly Pin[], change: DecisionsChange): Pin[] {
  const ids = new Set([
    ...(change.removePinIds ?? []),
    ...(change.pins ?? []).map((p) => p.id),
  ]);
  return stored.filter((p) => ids.has(p.id));
}

/**
 * One slot pin per slot and per lesson, whoever made it (pre-flight finding
 * 6): a stored slot pin under another id is dropped when the change adds a
 * slot pin of the same group on the same slot or for the same lesson.
 */
function clashes(stored: Pin, change: DecisionsChange): boolean {
  if (stored.kind !== "slot") return false;
  return (change.pins ?? []).some(
    (p) =>
      p.kind === "slot" &&
      p.id !== stored.id &&
      p.groupId === stored.groupId &&
      (p.slotKey === stored.slotKey || p.lessonId === stored.lessonId),
  );
}

/**
 * The slot of the spare lesson a `moveSpare` names, as the head places it in
 * the target's group: her edited spare or a window spare. Refused 422
 * `not-a-spare` when the head has no such spare, and for one of the revision
 * block (it cannot move).
 */
function spareSource(
  repos: Repos,
  courseId: string,
  move: { lessonId: string; to: string },
): string {
  const groupId = move.to.split("|")[0] ?? "";
  const spare = repos.plans
    .head(courseId)
    ?.snapshot.placements.find(
      (p) =>
        p.groupId === groupId &&
        p.lessonId === move.lessonId &&
        p.slotKey !== null &&
        parseLessonId(p.lessonId).kind === "spare",
    );
  if (!spare?.slotKey) throw new ApiError(422, "not-a-spare", NOT_A_SPARE);
  if (spare.purpose === "revision")
    throw new ApiError(422, "not-a-spare", REVISION_BLOCK);
  return spare.slotKey;
}

/** The homework rows' key: one per group and lesson. */
const homeworkKey = (h: { groupId: string; lessonId: string }) =>
  DECISION_KEY.homework(h);

/**
 * The new decision lists for a `decisions` change: added or replaced by key,
 * and pins, merges, edits and homework removed. A spare lesson's move
 * (`moveSpare`) moves her edit: the target gets the title and purpose of her
 * edit on the spare's slot, which loses it. Refused (422) when it names a
 * group of another course (`group-not-in-course`), when an edit (always a
 * rename) names a slot with no spare lesson in the head, or a move names a
 * spare the head does not place (`not-a-spare`, M5 Task 5.4), or when a merge
 * it adds cannot be stored (`invalid-merges`, `mergeIssues`). Lessons behind
 * her or frozen are refused by `decisionRefusalOf`, which knows today.
 */
function decisionsFor(
  repos: Repos,
  change: DecisionsChange,
): Partial<Decisions> {
  courseOrThrow(repos, change.courseId);
  const mine = new Set(
    repos.timetable
      .groups()
      .filter((g) => g.courseId === change.courseId)
      .map((g) => g.id),
  );
  const outside = [
    ...[
      ...(change.pins ?? []),
      ...(change.merges ?? []),
      ...(change.homework ?? []),
      ...(change.removeHomework ?? []),
    ].map((d) => d.groupId),
    ...[
      ...(change.flexEdits ?? []).map((e) => e.slotKey),
      ...(change.removeFlexEdits ?? []),
      ...(change.moveSpare ? [change.moveSpare.to] : []),
    ].map((k) => k.split("|")[0] ?? ""),
  ].filter((g) => !mine.has(g));
  if (outside.length > 0)
    throw new ApiError(
      422,
      "group-not-in-course",
      `${[...new Set(outside)].sort().join(", ")} does not follow this course.`,
    );
  if (change.flexEdits?.length) {
    const head = repos.plans.head(change.courseId)?.snapshot ?? null;
    for (const edit of change.flexEdits) {
      const refused = spareEditRefusal(head, edit.slotKey);
      if (refused !== null) throw new ApiError(422, "not-a-spare", refused);
    }
  }
  const stored = repos.decisions.forCourse(change.courseId);
  const out: Partial<Decisions> = {};
  if (change.pins || change.removePinIds) {
    const gone = new Set(change.removePinIds ?? []);
    out.pins = byKey("pins", [
      ...stored.pins.filter((p) => !clashes(p, change)),
      ...(change.pins ?? []),
    ]).filter((p) => !gone.has(p.id));
  }
  if (change.flexEdits || change.removeFlexEdits || change.moveSpare) {
    const move = change.moveSpare;
    const from = move ? spareSource(repos, change.courseId, move) : null;
    const old = stored.flexEdits.find((e) => e.slotKey === from);
    // removed first, so a rename or the move's edit on that slot is kept
    const gone = new Set([...(change.removeFlexEdits ?? []), from ?? ""]);
    out.flexEdits = byKey("flexEdits", [
      ...stored.flexEdits.filter((e) => !gone.has(e.slotKey)),
      ...(change.flexEdits ?? []),
      ...(move
        ? [
            {
              slotKey: move.to,
              title: old?.title ?? null,
              purpose: old?.purpose ?? null,
            },
          ]
        : []),
    ]);
  }
  if (change.merges || change.removeMergeIds) {
    const gone = new Set(change.removeMergeIds ?? []);
    const added = new Set((change.merges ?? []).map((m) => m.id));
    const kept = stored.merges.filter(
      (m) => !gone.has(m.id) && !added.has(m.id),
    );
    const issues = mergeIssues(
      repos,
      change.courseId,
      (change.merges ?? []).filter((m) => !gone.has(m.id)),
      kept,
    );
    if (issues.length > 0)
      throw new ApiError(
        422,
        "invalid-merges",
        "These lessons cannot be merged.",
        issues,
      );
    out.merges = byKey("merges", [
      ...stored.merges,
      ...(change.merges ?? []),
    ]).filter((m) => !gone.has(m.id));
  }
  if (change.homework || change.removeHomework) {
    const gone = new Set((change.removeHomework ?? []).map(homeworkKey));
    out.homework = byKey("homework", [
      ...stored.homework,
      ...(change.homework ?? []),
    ]).filter((h) => !gone.has(homeworkKey(h)));
  }
  if (change.holds)
    out.holds = byKey("holds", [...stored.holds, ...change.holds]);
  return out;
}

/** A lesson's title as the HL helper words it: "Markets 2 of 4", "Markets, extra lesson 1", else its id. */
export function lessonTitle(
  inputs: PlanInputs,
  groupId: GroupId,
): (lessonId: LessonId) => string {
  const itemOf = new Map(inputs.items.map((i) => [i.id, i]));
  return (lessonId) => {
    const id = parseLessonId(lessonId);
    const item =
      id.kind === "lesson" || id.kind === "extra"
        ? itemOf.get(id.itemId)
        : undefined;
    if (!item || (id.kind !== "lesson" && id.kind !== "extra")) return lessonId;
    return id.kind === "extra"
      ? `${item.title}, extra lesson ${id.n}`
      : `${item.title} ${id.n} of ${lessonsFor(item, inputs.overrides, groupId)}`;
  };
}

/**
 * Why a `decisions` change cannot be previewed or stored, before the engine
 * runs (pre-flight finding 3; Task 5.1 review; Task 5.4 fix round), on the
 * head of the change's course:
 * - a new slot pin `pinRefusal` refuses (with the pins the change replaces or
 *   removes as `replacing`);
 * - a spare lesson's move `spareMoveRefusal` refuses (the spare frozen or
 *   behind her, its own slot, or a target that cannot take it);
 * - a lesson of a merge or homework the change adds that the head places
 *   behind her or inside the freeze horizon (`placementRefusalFor`: the engine
 *   would skip the merge silently, and cannot honour the homework).
 * Null for any other change, for one with none of these, or for a course with
 * no plan. The preview answers 422 `move-not-allowed` with it, the apply 409
 * `pin-unavailable`.
 */
export function decisionRefusalOf(
  repos: Repos,
  packs: PackStore,
  change: PlanChange,
  today: IsoDate,
): string | null {
  if (change.kind !== "decisions") return null;
  const pins = (change.pins ?? []).filter((p) => p.kind === "slot");
  const lessons = [
    ...(change.merges ?? []).flatMap((m) => [
      { groupId: m.groupId, lessonId: m.first },
      { groupId: m.groupId, lessonId: m.second },
    ]),
    ...(change.homework ?? []),
  ];
  if (pins.length === 0 && lessons.length === 0 && !change.moveSpare)
    return null;
  const head = headsToPlan(repos, packs).find(
    (h) => h.planId === change.courseId,
  );
  if (!head) return null;
  const inputs = loadPlanInputs(repos, packs, change.courseId, today);
  const replacing = replacedPins(inputs.pins, change);
  for (const pin of pins) {
    const reason = pinRefusal({
      head: head.snapshot,
      slots: inputs.slots,
      today,
      pin,
      replacing,
      exams: inputs.exams,
      titleOf: lessonTitle(inputs, pin.groupId),
    });
    if (reason !== null) return reason;
  }
  if (change.moveSpare) {
    const reason = spareMoveRefusal({
      head: head.snapshot,
      slots: inputs.slots,
      today,
      lessonId: change.moveSpare.lessonId,
      to: change.moveSpare.to,
      exams: inputs.exams,
      titleOf: lessonTitle(inputs, change.moveSpare.to.split("|")[0] ?? ""),
    });
    if (reason !== null) return reason;
  }
  for (const lesson of lessons) {
    const reason = placementRefusalFor({
      head: head.snapshot,
      slots: inputs.slots,
      today,
      ...lesson,
    });
    if (reason !== null) return reason;
  }
  return null;
}

/** A new or changed timetable version, checked as Setup checks a grid. */
function checkedVersion(
  repos: Repos,
  version: TimetableVersion,
): TimetableVersion {
  const problems = validateTimetable(version, repos.timetable.groups());
  if (problems.length > 0)
    throw new ApiError(
      422,
      "invalid-timetable",
      "This timetable has problems. Nothing was saved.",
      problems,
    );
  if (
    repos.timetable
      .versions()
      .some((v) => v.validFrom === version.validFrom && v.id !== version.id)
  )
    throw new ApiError(
      422,
      "version-date-taken",
      `A timetable version already starts on ${version.validFrom}. Choose another date.`,
    );
  return version;
}

/**
 * Checks a change and works out what it would store, reading only. `check`
 * is "preview" while she is still filling it in (a disruption's reason and
 * its lesson count are checked at "save").
 */
export function resolveChange(
  repos: Repos,
  change: PlanChange,
  now: Date,
  check: "save" | "preview",
): ResolvedChange {
  const out = nothingYet(change);
  switch (change.kind) {
    case "add-disruption":
      out.addRows = disruptionBatch(repos, change.input, now, check);
      coverChoicesByCourse(repos, change.coverChoices, out.decisions);
      break;
    case "remove-disruption":
      storedBatch(repos, change.batchId);
      out.removeBatch = change.batchId;
      break;
    case "classify-events": {
      const planning = loadPlanning(repos);
      let classifications = planning.classifications;
      for (const k of change.classifications) {
        const saved = checkedClassification(
          { ...planning, classifications },
          k.id,
          { ...k, onlyDates: k.onlyDates ?? [] },
        );
        classifications = [
          ...classifications.filter((c) => c.id !== saved.id),
          saved,
        ];
        out.classifications = [
          ...out.classifications.filter((c) => c.id !== saved.id),
          saved,
        ];
      }
      break;
    }
    case "set-cover-choices":
      coverChoicesByCourse(repos, change.coverChoices, out.decisions);
      break;
    case "set-timetable":
      out.timetable = checkedVersion(repos, change.version);
      break;
    case "set-terms":
      out.terms = checkedTerms(change.terms);
      break;
    case "decisions":
      out.decisions.set(change.courseId, decisionsFor(repos, change));
      break;
    case "calendar-reimport":
      // its rows come from the workbook, read through the gateway (`reimportChange`), never from a request
      throw new ApiError(
        422,
        "reimport-from-the-file",
        "Re-import the calendar from Setup: the planner reads the file itself.",
      );
  }
  return out;
}

/** The stored state as it would read with the change stored: the same loaders then give the inputs after it. */
export function withChange(repos: Repos, r: ResolvedChange): Repos {
  const imported = r.calendar;
  return {
    ...repos,
    calendar:
      imported === null
        ? repos.calendar
        : {
            ...repos.calendar,
            latestImport: () => ({
              id: (repos.calendar.latestImport()?.id ?? 0) + 1,
              ...imported.file,
            }),
            rows: () => [...imported.rows].sort((a, b) => cmp(a.date, b.date)),
            windows: () =>
              [...imported.windows].sort((a, b) => cmp(a.id, b.id)),
            evenings: () =>
              [...imported.evenings].sort((a, b) => cmp(a.id, b.id)),
          },
    disruptions: {
      ...repos.disruptions,
      list: () =>
        [
          ...repos.disruptions
            .list()
            .filter((d) => d.batchId !== r.removeBatch),
          ...r.addRows,
        ].sort((a, b) => cmp(a.from, b.from) || cmp(a.id, b.id)),
    },
    events: {
      ...repos.events,
      list: () => {
        const ids = new Set(r.classifications.map((k) => k.id));
        return [
          ...repos.events.list().filter((k) => !ids.has(k.id)),
          ...r.classifications,
        ].sort((a, b) => cmp(a.id, b.id));
      },
    },
    timetable: {
      ...repos.timetable,
      versions: () => {
        const stored = repos.timetable.versions();
        const version = r.timetable;
        if (version === null) return stored;
        return [...stored.filter((v) => v.id !== version.id), version].sort(
          (a, b) => cmp(a.validFrom, b.validFrom) || cmp(a.id, b.id),
        );
      },
    },
    settings: {
      ...repos.settings,
      terms: () => r.terms ?? repos.settings.terms(),
    },
    decisions: {
      ...repos.decisions,
      forCourse: (courseId) => ({
        ...repos.decisions.forCourse(courseId),
        ...r.decisions.get(courseId),
      }),
    },
  };
}

/** Refuses unless she may change the report calendar. */
export function requireCalendarAccess(principal: Principal): void {
  if (!can(principal.role, "report-calendar", "edit"))
    throw new ApiError(
      403,
      "forbidden",
      "You are not allowed to change report calendar.",
    );
}

/** Disruptions, calendar confirmations and re-imports are the report calendar's too. */
export function requireChangeAccess(
  principal: Principal,
  change: PlanChange,
): void {
  const calendar =
    change.kind === "add-disruption" ||
    change.kind === "remove-disruption" ||
    change.kind === "classify-events" ||
    change.kind === "calendar-reimport";
  if (calendar) requireCalendarAccess(principal);
}

/** Every plan with a head whose pack is locked (only those can be planned), by plan id. */
export function headsToPlan(repos: Repos, packs: PackStore): PlanRevision[] {
  return repos.plans
    .heads()
    .filter((h) => repos.courses.get(h.planId) && packs.locked(h.planId));
}

/**
 * What the change would do to every plan, from what is stored now. Stores
 * nothing: the inputs after the change are read through `withChange`, by
 * the same loader the apply reads with once the change is stored, so the
 * preview and the apply cannot disagree.
 */
export function previewPlanChange(
  repos: Repos,
  packs: PackStore,
  principal: Principal,
  change: PlanChange,
  today: IsoDate,
  now: Date,
): ChangePreviewResult {
  requireChangeAccess(principal, change);
  const resolved = resolveChange(repos, change, now, "preview");
  const refused = decisionRefusalOf(repos, packs, change, today);
  if (refused !== null) throw new ApiError(422, "move-not-allowed", refused);
  return previewResolved(repos, packs, principal, resolved, today);
}

/** `previewPlanChange` for a change already resolved (a re-import, whose import its use case reads). */
export function previewResolved(
  repos: Repos,
  packs: PackStore,
  principal: Principal,
  resolved: ResolvedChange,
  today: IsoDate,
): ChangePreviewResult {
  const change = resolved.change;
  requireChangeAccess(principal, change);
  const after = withChange(repos, resolved);
  const plans: ChangePlan[] = headsToPlan(repos, packs).map((head) => ({
    planId: head.planId,
    baseRevisionId: head.id,
    head: head.snapshot,
    inputsBefore: loadPlanInputs(repos, packs, head.planId, today),
    inputsAfter: loadPlanInputs(after, packs, head.planId, today),
  }));
  // each plan the change re-plans is planned again: it needs every topic's number of lessons
  for (const plan of plans) requireCounts(plan.inputsAfter);
  const preview = previewChange({ change, plans });
  return {
    ...preview,
    proposals: preview.proposals.map((p) => ({
      ...p,
      candidateKey: candidateKey(p.candidate),
    })),
  };
}
