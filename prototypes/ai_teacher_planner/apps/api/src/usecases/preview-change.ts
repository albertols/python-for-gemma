import {
  type ChangePlan,
  type ChangePreview,
  type CourseId,
  type CoverChoice,
  can,
  type EventClassification,
  type IsoDate,
  type PlanChange,
  type PlanRevision,
  previewChange,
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

/** The new decision lists for a `decisions` change: added or replaced by key, and pins or merges removed by id. */
function decisionsFor(
  repos: Repos,
  change: Extract<PlanChange, { kind: "decisions" }>,
): Partial<Decisions> {
  courseOrThrow(repos, change.courseId);
  const mine = new Set(
    repos.timetable
      .groups()
      .filter((g) => g.courseId === change.courseId)
      .map((g) => g.id),
  );
  const outside = [
    ...(change.pins ?? []),
    ...(change.merges ?? []),
    ...(change.homework ?? []),
  ]
    .map((d) => d.groupId)
    .filter((g) => !mine.has(g));
  if (outside.length > 0)
    throw new ApiError(
      422,
      "group-not-in-course",
      `${[...new Set(outside)].sort().join(", ")} does not follow this course.`,
    );
  const stored = repos.decisions.forCourse(change.courseId);
  const out: Partial<Decisions> = {};
  if (change.pins || change.removePinIds) {
    const gone = new Set(change.removePinIds ?? []);
    out.pins = byKey("pins", [...stored.pins, ...(change.pins ?? [])]).filter(
      (p) => !gone.has(p.id),
    );
  }
  if (change.merges || change.removeMergeIds) {
    const gone = new Set(change.removeMergeIds ?? []);
    out.merges = byKey("merges", [
      ...stored.merges,
      ...(change.merges ?? []),
    ]).filter((m) => !gone.has(m.id));
  }
  if (change.homework)
    out.homework = byKey("homework", [...stored.homework, ...change.homework]);
  if (change.holds)
    out.holds = byKey("holds", [...stored.holds, ...change.holds]);
  return out;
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
  return previewResolved(
    repos,
    packs,
    principal,
    resolveChange(repos, change, now, "preview"),
    today,
  );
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
