import { z } from "@hono/zod-openapi";
import type { SkillId } from "@planner/ai";
import {
  CHANGE_LOG_NOTE,
  type Conflict,
  type CurriculumPack,
  isIsoDate,
  type ParityReport,
  type PlanInputs,
  type PlanSnapshot,
  type Proposal,
  SPARE_PURPOSES,
} from "@planner/domain";
import { draftNotesSchema } from "../repos/draft-notes.ts";
import type { HlHelperView } from "../usecases/hl-helper.ts";
import type { CatchUpOptionView } from "../usecases/parity.ts";

export const isoDate = z
  .string()
  .refine(isIsoDate, "must be a real date written like 2026-11-20")
  .openapi({ example: "2026-11-20" });
export const weekLabel = z.enum(["W1", "W2"]);
const weekday = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
]);
export const period = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);
export const yearGroup = z.union([
  z.literal(7),
  z.literal(8),
  z.literal(9),
  z.literal(10),
  z.literal(11),
  z.literal(12),
  z.literal(13),
]);

export const errorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    issues: z.array(z.string()).optional(),
    /** A page of the app where she can put it right. */
    link: z.string().optional(),
  }),
});
export const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBody } },
});

export const term = z.object({
  id: z.enum(["T1", "T2", "T3"]),
  firstPupilDay: isoDate,
  lastPupilDay: isoDate,
});
export const calendarDay = z.object({
  date: isoDate,
  weekLabel: weekLabel.nullable(),
  labelSource: z.enum(["calendar", "teacher"]),
  kind: z.enum(["pupil", "weekend", "outside-term", "unlabelled", "holiday"]),
  pupilDay: z.boolean(),
  text: z.string().nullable(),
});
export const timetableEntry = z.object({
  week: weekLabel,
  weekday,
  period,
  groupId: z.string(),
  room: z.string().nullable(),
});
export const dutyEntry = z.object({
  week: weekLabel,
  weekday,
  period,
  label: z.string(),
});
export const timetableVersion = z.object({
  id: z.string(),
  validFrom: isoDate,
  entries: z.array(timetableEntry),
  duties: z.array(dutyEntry),
});
export const group = z.object({
  id: z.string(),
  yearGroup,
  programme: z.enum(["IGCSE", "IB", "A level"]),
  courseId: z.string(),
  track: z.enum(["core", "hl"]),
  colour: z.string(),
});
export const slot = z.object({
  key: z.string(),
  groupId: z.string(),
  date: isoDate,
  period,
  weekLabel,
  room: z.string().nullable(),
  status: z.enum(["open", "cancelled", "cover"]),
  reasons: z.array(
    z.object({
      disruptionId: z.string(),
      text: z.string(),
      source: z.enum(["calendar", "teacher"]),
    }),
  ),
  doubleWith: z.string().nullable(),
});
export const reminder = z.object({
  kind: z.enum(["report-data-deadline", "parents-evening", "exam"]),
  date: isoDate,
  daysLeft: z.number(),
  label: z.string(),
  groupIds: z.array(z.string()),
});

export const dateRangeQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

const disruptionScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("school") }),
  z.object({ kind: z.literal("year"), yearGroup }),
  z.object({ kind: z.literal("group"), groupId: z.string() }),
  z.object({ kind: z.literal("teacher") }),
]);
export const storedDisruption = z.object({
  id: z.string(),
  batchId: z.string(),
  scope: disruptionScope,
  from: isoDate,
  to: isoDate,
  periods: z.array(period).nullable(),
  effect: z.enum(["cancelled", "cover"]),
  reason: z.string(),
  source: z.enum(["calendar", "teacher"]),
  createdAt: z.string(),
});
/** What she fills in. The use case checks the reason, so a preview works while she is still typing it. */
/** M3: scope "teacher" is her own timetable; effect "cover" (her absence) goes only with it. No effect: cancelled. */
export const disruptionInput = z.object({
  scope: z.enum(["school", "year", "groups", "teacher"]),
  yearGroup: yearGroup.optional(),
  groupIds: z.array(z.string()).optional(),
  from: isoDate,
  to: isoDate,
  periods: z.array(period).nullable(),
  effect: z.enum(["cancelled", "cover"]).optional(),
  reason: z.string(),
});

export const eventClassification = z.object({
  id: z.string(),
  wordingKey: z.string(),
  yearGroup: yearGroup.nullable(),
  onlyDates: z.array(isoDate).nullable(),
  decision: z.enum(["cancels", "no-effect"]),
  groupIds: z.array(z.string()).nullable(),
  periods: z.array(period).nullable(),
  until: isoDate.nullable(),
  provenance: z.enum(["engine", "ai", "teacher", "import"]),
});
/** What she decides; the id is in the address and the provenance is always "teacher". */
/** The dates are always the explicit list she saw, never "every date", so a date added by a later import is not cancelled unconfirmed. */
export const eventClassificationInput = eventClassification
  .omit({ id: true, provenance: true })
  .extend({ onlyDates: z.array(isoDate) });
export const eventCandidate = z.object({
  wordingKey: z.string(),
  text: z.string(),
  column: z.enum(["secondary", "events", "assessments"]),
  yearGroup: yearGroup.nullable(),
  dates: z.array(isoDate),
  presort: z.object({
    category: z.enum([
      "staff-only",
      "mock-exams",
      "external-exam",
      "study-leave",
      "coursework",
      "half-day",
      "trip",
      "assembly",
      "meeting",
      "other",
    ]),
    suggestion: z.enum(["cancels", "no-effect", "unsure"]),
    rule: z.string().nullable(),
  }),
});

/** The text limits (120 and 20) are checked by the use case, which says why in her words. */
export const examInput = z.object({
  code: z.string(),
  title: z.string(),
  date: isoDate,
  session: z.enum(["morning", "afternoon"]),
  durationMinutes: z.number().int(),
  groupIds: z.array(z.string()),
  source: z.string().nullable(),
});
export const exam = examInput.extend({ id: z.string() });

export const todoNote = z.object({
  id: z.string(),
  text: z.string(),
  scope: z.enum(["day", "week"]),
  date: isoDate,
  done: z.boolean(),
  createdAt: z.string(),
});
/** The text is checked by the use case, so the 200-character rule has one home. */
export const todoInput = z.object({
  text: z.string(),
  scope: z.enum(["day", "week"]),
  date: isoDate,
});
export const todoPatch = z.object({
  text: z.string().optional(),
  done: z.boolean().optional(),
});
export const todoLists = z.object({
  today: z.array(todoNote),
  week: z.array(todoNote),
  stillToDo: z.array(todoNote),
});

// ---- M5b: homework reminders ----

export const homeworkDue = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("next-lesson") }),
  z.object({ kind: z.literal("date"), date: isoDate }),
]);
/** The text is checked by the use case (200 characters, not empty), so the rule has one home. The course is the group's. */
export const homeworkInput = z.object({
  groupId: z.string().min(1),
  lessonId: z.string().min(1),
  /** The slot of the card she sets it on: which placement of a lesson placed twice, and a spare lesson's anchor. */
  slotKey: z.string().min(1),
  text: z.string(),
  due: homeworkDue,
});
export const homeworkPatch = z.object({ checked: z.boolean() });
const homeworkLesson = z.object({ slotKey: z.string(), date: isoDate });
export const homeworkView = z.object({
  id: z.string(),
  courseId: z.string(),
  groupId: z.string(),
  lessonId: z.string(),
  setInSlotKey: z.string(),
  text: z.string(),
  due: homeworkDue,
  checkedAt: z.string().nullable(),
  createdAt: z.string(),
  /** The lesson it was set in: the lesson's first placement in the head plan; null when the plan does not place it. */
  setIn: homeworkLesson.nullable(),
  /** The one lesson she checks it in; null when there is none. */
  checkIn: homeworkLesson.nullable(),
  status: z.enum(["upcoming", "due", "overdue", "no-lesson", "checked"]),
});

// ---- M2: courses, packs, scheme, positions, plans ----

/** Engine shapes the API only passes through; their TypeScript type comes from the domain. */
const passThrough = <T>(description: string) =>
  z.custom<T>(() => true).openapi({ type: "object", description });

export const planSnapshot = passThrough<PlanSnapshot>(
  "A PlanSnapshot (packages/domain plan.ts)",
);
export const planInputs = passThrough<PlanInputs>(
  "The PlanInputs for today (packages/domain plan.ts), for fitFor in the browser",
);
/** A Conflict (packages/domain plan.ts), as the engine gives it. */
export const conflict = passThrough<Conflict>(
  "A Conflict (packages/domain plan.ts)",
);
export const proposal = passThrough<Proposal & { candidateKey: string }>(
  "A Proposal (packages/domain revisions.ts) and the key of its candidate",
);
export const curriculumPack = passThrough<CurriculumPack>(
  "A CurriculumPack (packages/domain pack.ts)",
);

// ---- M3: a change's preview ----

/**
 * POST /api/changes/preview: a ChangePreview (packages/domain reflow.ts), one
 * proposal per plan the change re-plans, each with the key the apply sends back.
 */
export const changePreview = z.object({
  proposals: z.array(proposal),
  /** The head lessons on slots the change hits, past ones included, in slot order. */
  affected: z.array(
    z.object({
      groupId: z.string(),
      lessonId: z.string(),
      slotKey: z.string(),
      itemTitle: z.string(),
      kind: z.enum(["lesson", "draft"]),
    }),
  ),
  /** Teacher-led lessons lost per group; groups with no change are left out. */
  teacherLedLost: z.record(z.string(), z.number().int()),
  /** How many lesson log entries of past lessons it writes. */
  corrections: z.number().int(),
  logChanges: z.array(
    z.object({
      groupId: z.string(),
      lessonId: z.string(),
      slotKey: z.string(),
      outcome: z.enum(["cover", "skipped", "assumed"]),
      recordedOn: isoDate,
      note: z.literal(CHANGE_LOG_NOTE),
    }),
  ),
});

// ---- M3: parity ----

/** GET /api/parity/{courseId}: the reports and whether they count lessons not yet re-planned. */
export const parityView = z.object({
  against: z.enum(["groups", "department"]).openapi({
    description:
      "What the groups are measured against: each other, or for an IGCSE course (11D alone) the department's assessment dates",
  }),
  revisionId: z.string().nullable(),
  upToDate: z.boolean(),
  reports: z.array(
    passThrough<ParityReport>(
      "A ParityReport (packages/domain parity.ts): what it is measured against, slack and lessons short before each checkpoint, jitter, the gap today and teacher-led lessons missed per unit",
    ),
  ),
  positions: z
    .array(
      z.object({
        groupId: z.string(),
        nextLessonId: z.string().nullable(),
        itemTitle: z.string().nullable(),
        lessonName: z.string().nullable(),
        slotKey: z.string().nullable(),
        delivered: z.number().int().nonnegative(),
      }),
    )
    .openapi({
      description:
        "Where each group of the reports is today, on the same plan: its next lesson from today on (never a spare lesson, never one on a slot that is gone) and the course's lessons it has delivered",
    }),
});

/** GET /api/parity/{courseId}/options: one group's catch-up options at one checkpoint. */
export const catchUpView = z.object({
  revisionId: z.string().nullable(),
  options: z.array(
    passThrough<CatchUpOptionView>(
      "A CatchUpOption (packages/domain catchup.ts): kind, title, detail, the change to apply (or null), its proposal with candidateKey (or null), lessons short before and after, and the date the group is level again",
    ),
  ),
});

/** GET /api/hl/{courseId}: the HL helper (Task 4.6). */
export const hlHelperView = passThrough<HlHelperView>(
  "An HlHelperView (apps/api usecases/hl-helper.ts): statuses, teachable now, runway, the next fortnight's lessons with ready and not-ready alternatives, HL topics for Finish by, the Paper 3 mock and hl-prerequisite flags",
);

export const draftNotes = draftNotesSchema;

const origin = z.enum(["engine", "ai", "teacher", "import"]);
export const provenance = z.object({
  origin,
  ai: z
    .object({
      runId: z.string(),
      provider: z.string(),
      model: z.string(),
      skillId: z.string(),
      at: z.string(),
      sources: z.array(
        z.object({
          url: z.string(),
          title: z.string().nullable(),
          opened: z.boolean(),
        }),
      ),
      review: z.enum(["suggested", "accepted", "edited", "rejected"]),
    })
    .nullable(),
});

export const course = z.object({
  id: z.string(),
  title: z.string(),
  board: z.enum(["IAL", "IB", "IGCSE"]),
  revisionWeeks: z.number().int().nonnegative(),
  endsOn: isoDate.nullable().openapi({
    description:
      "The day the course ends when it runs past this school year (IB: May of the second year); null when it ends with this year",
  }),
});

const wholeCount = z.number().int();
export const sowItem = z.object({
  id: z.string().min(1),
  courseId: z.string().min(1),
  order: z.number(),
  kind: z.enum(["teaching", "project", "revision", "buffer", "assessment"]),
  title: z.string(),
  lessons: wholeCount,
  track: z.enum(["core", "hl"]),
  packRefs: z.array(z.string()),
  prerequisites: z.array(z.string()),
  /** Exact, so the parsed item fits `SowItem.prerequisitesProvenance?` under exactOptionalPropertyTypes. */
  prerequisitesProvenance: provenance.exactOptional(),
  /** Exact, so the parsed item fits `SowItem.addedByHer?` under exactOptionalPropertyTypes. */
  addedByHer: z.literal(true).exactOptional(),
  availableFrom: isoDate.nullable(),
  note: z.string().nullable(),
  assessment: z
    .object({
      date: isoDate.nullable(),
      type: z.string(),
      marks: z.number().int().nonnegative().nullable(),
      /** Whole minutes: a computed default with half a minute is rounded up before it is stored. */
      durationMinutes: z.number().int().positive().nullable(),
      slotUse: z.enum(["whole", "in-lesson"]),
      status: z.enum(["planned", "sat"]),
      covers: z.array(z.string()),
      /** Exact, so the parsed item fits `AssessmentSpec.forReport?` under exactOptionalPropertyTypes. */
      forReport: z.string().min(1).exactOptional(),
    })
    .nullable(),
  provenance,
});
export const groupOverride = z.object({
  groupId: z.string(),
  itemId: z.string(),
  lessons: wholeCount,
});
export const position = z.object({
  groupId: z.string(),
  nextLessonId: z.string().nullable(),
  doneItemIds: z.array(z.string()),
  asOf: isoDate,
});
export const planRevision = z.object({
  id: z.string(),
  planId: z.string(),
  parentId: z.string().nullable(),
  label: z.string(),
  createdAt: z.string(),
  snapshot: planSnapshot,
});
const placementState = z.enum([
  "planned",
  "assumed",
  "taught",
  "cover",
  "homework",
  "skipped",
  "half",
  "declared",
]);
/** A Placement (packages/domain plan.ts), as the engine stores it in a snapshot. */
export const placement = z.object({
  groupId: z.string(),
  lessonId: z.string(),
  slotKey: z.string().nullable(),
  state: placementState,
  pinned: z.boolean(),
  mergedInto: z.string().nullable(),
  viaCover: z.boolean(),
  purpose: z.literal("revision").exactOptional(),
});
export const planStatus = z.object({
  head: planRevision.nullable(),
  canUndo: z.boolean(),
  /** M6b: the plan undo goes back to (the head's parent); null for a first plan. */
  parent: z.object({ id: z.string(), label: z.string() }).nullable(),
  /** M6b: the change she undid last, which redo puts back; stored by undo, and null until an undo, once a redo or a newer plan is accepted, and for anything undone before the Redo button (migration 0023). */
  redo: z.object({ id: z.string(), label: z.string() }).nullable(),
  upToDate: z.boolean(),
  /** Head lessons and assessments from today on whose slot no longer exists. */
  withoutSlot: z.array(
    z.object({
      groupId: z.string(),
      id: z.string(),
      kind: z.enum(["lesson", "assessment"]),
      slotKey: z.string(),
    }),
  ),
  /** M3: head lessons from today on that need a decision (strandedPlacements). */
  stranded: z.array(placement),
});

/** An extra lesson (M2c): its number among the chapter's extras, how many there are, and why. */
export const extraNote = z.object({
  n: z.number().int(),
  of: z.number().int(),
  reason: z.string(),
});
export const placementView = z.object({
  courseId: z.string(),
  groupId: z.string(),
  lessonId: z.string(),
  slotKey: z.string().nullable(),
  date: isoDate,
  period: z.number().int(),
  state: placementState,
  pinned: z.boolean(),
  mergedInto: z.string().nullable(),
  viaCover: z.boolean(),
  itemId: z.string().nullable(),
  index: z.number().int().nullable(),
  of: z.number().int().nullable(),
  title: z.string(),
  kind: z.enum([
    "teaching",
    "project",
    "revision",
    "buffer",
    "assessment",
    "flex",
  ]),
  provenance,
  purpose: z.enum(SPARE_PURPOSES).nullable(),
  purposeFrom: z.enum(["teacher", "rule"]).nullable(),
  inRevisionBlock: z.boolean(),
  extra: extraNote.nullable(),
});
export const assessmentView = z.object({
  courseId: z.string(),
  groupId: z.string(),
  itemId: z.string(),
  slotKey: z.string(),
  date: isoDate,
  period: z.number().int(),
  slotUse: z.enum(["whole", "in-lesson"]),
  title: z.string(),
  provenance,
  /** Set for an assessment drafted from her rule (its itemId is the draft id). */
  draft: z
    .object({
      reportKey: z.string(),
      reason: z.string(),
      notice: z.string().nullable(),
      state: z.enum(["planned", "assumed", "taught", "skipped"]),
      covers: z.array(z.string()),
    })
    .nullable(),
});
export const declaredView = z.object({
  courseId: z.string(),
  groupId: z.string(),
  before: isoDate,
  topics: z.array(z.string()),
});
/** The assessment a plan puts in one of today's slots (whole slot, or inside the lesson), or null. */
export const todayAssessment = z
  .object({
    itemId: z.string(),
    title: z.string(),
    slotUse: z.enum(["whole", "in-lesson"]),
    fromRule: z.boolean(),
  })
  .nullable();
/** The lesson a plan puts in one of today's slots, or null when no plan does. */
export const todayLesson = z
  .object({
    lessonId: z.string(),
    title: z.string(),
    kind: placementView.shape.kind,
    /** Set when the lesson is an extra lesson. */
    extra: extraNote.optional(),
  })
  .nullable();

/** A run of the AI, as every route that starts or lists one answers it. */
export const SKILL_IDS = [
  "planner-import-timetable",
  "planner-build-curriculum-pack",
  "planner-classify-calendar-events",
  "planner-suggest-lesson-counts",
  "planner-rank-extra-time",
  "planner-hl-prerequisites",
  "content-refresh-resource",
  "content-cover-lesson",
  "content-independent-task",
] as const satisfies readonly SkillId[];

export const aiRun = z.object({
  id: z.string(),
  skillId: z.enum(SKILL_IDS),
  status: z.enum(["queued", "running", "done", "failed", "cancelled"]),
  startedAt: z.string(),
  durationMs: z.number().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  failure: z.string().nullable(),
  note: z.string().nullable(),
  itemIds: z.array(z.string()),
});

const coverageState = z.enum([
  "out-of-scope",
  "unmapped",
  "not-in-scheme",
  "not-started",
  "partial",
  "taught",
]);
/** GET /api/coverage/{courseId}?groupId=: coverage of the locked pack for one group (Task 6.3; the screen is Task 6.5). */
export const coverageView = z.object({
  courseId: z.string(),
  groupId: z.string(),
  revisionId: z.string(),
  pack: z.object({
    version: z.string(),
    lockedAt: z.string().nullable(),
    unlockedChanges: z.boolean(),
  }),
  note: z.string().nullable(),
  units: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      title: z.string(),
      inScope: z.boolean(),
    }),
  ),
  rows: z.array(
    z.object({
      specPointId: z.string(),
      code: z.string(),
      title: z.string(),
      unitId: z.string(),
      level: z.enum(["core", "hl-only"]),
      state: coverageState,
      linkedItems: z.array(z.string()),
      deliveredItems: z.array(z.string()),
      basis: z.array(
        z.enum(["declared", "assumed", "logged", "cover", "homework"]),
      ),
      assessedBy: z.array(
        z.object({
          itemId: z.string(),
          confirmed: z.boolean(),
          title: z.string(),
          text: z.string(),
        }),
      ),
      comingAssessment: z
        .object({
          itemId: z.string(),
          date: isoDate,
          title: z.string(),
          text: z.string(),
        })
        .nullable(),
      flag: z.literal("taught-never-assessed").nullable(),
      readFrom: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
  summary: z.object({
    "out-of-scope": z.number().int(),
    unmapped: z.number().int(),
    "not-in-scheme": z.number().int(),
    "not-started": z.number().int(),
    partial: z.number().int(),
    taught: z.number().int(),
    flagged: z.number().int(),
  }),
  sentence: z.string(),
  titles: z.record(z.string(), z.string()),
});

/** Where one group is with one assessment (`SittingState`, Task 6.4). */
export const sittingState = z.enum([
  "planned",
  "sat",
  "assumed",
  "not-sat",
  "missed",
]);
/** One assessment of one group on the calendar (`AssessmentEntry`). */
export const assessmentEntry = z.object({
  courseId: z.string(),
  groupId: z.string(),
  itemId: z.string(),
  origin: z.enum(["scheme", "rule"]),
  title: z.string(),
  type: z.string(),
  marks: z.number().int().nullable(),
  durationMinutes: z.number().int().nullable(),
  extraTimeMinutes: z.number().int().nullable(),
  extraTimeWarning: z.string().nullable(),
  date: isoDate.nullable(),
  scheduledDate: isoDate.nullable(),
  slotKey: z.string().nullable(),
  slotUse: z.enum(["whole", "in-lesson"]),
  state: sittingState,
  termId: z.enum(["T1", "T2", "T3"]).nullable(),
  planned: z.boolean(),
  noSlot: z.boolean(),
});
export const assessmentWarning = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("same-week"),
    groupId: z.string(),
    weekOf: isoDate,
    itemIds: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("in-exam-week"),
    groupId: z.string(),
    itemId: z.string(),
    date: isoDate,
    eventText: z.string(),
  }),
  z.object({
    kind: z.literal("too-few-in-term"),
    groupId: z.string(),
    termId: z.enum(["T1", "T2", "T3"]),
    count: z.number().int(),
    needed: z.literal(2),
  }),
  z.object({
    kind: z.literal("no-date"),
    groupId: z.string(),
    itemId: z.string(),
  }),
  z.object({
    kind: z.literal("no-slot"),
    groupId: z.string(),
    itemId: z.string(),
    date: isoDate,
  }),
]);
/** GET /api/assessments (Task 6.4; the screen is Task 6.6). */
export const assessmentCalendarView = z.object({
  courses: z.array(
    z.object({
      courseId: z.string(),
      title: z.string(),
      board: z.enum(["IAL", "IB", "IGCSE"]),
      groupIds: z.array(z.string()),
      hasPlan: z.boolean(),
      revisionId: z.string().nullable(),
      upToDate: z.boolean(),
      note: z.string().nullable(),
    }),
  ),
  entries: z.array(assessmentEntry),
  warnings: z.array(assessmentWarning),
  examEvents: z.array(
    z.object({
      groupIds: z.array(z.string()),
      from: isoDate,
      to: isoDate,
      text: z.string(),
      category: z.enum(["mock-exams", "external-exam"]),
      /** The groups whose term it counts for as a mock. */
      countsFor: z.array(z.string()),
    }),
  ),
  reportWindows: z.array(
    z.object({
      id: z.string(),
      yearGroup,
      programme: z.enum(["A level", "IB"]).nullable(),
      name: z.string(),
      dataDeadline: isoDate.nullable(),
      hodReview: isoDate.nullable(),
      sentHome: isoDate.nullable(),
    }),
  ),
  parentsEvenings: z.array(
    z.object({
      id: z.string(),
      yearGroup: yearGroup.nullable(),
      label: z.string(),
      date: isoDate.nullable(),
    }),
  ),
});
/** One group's answer for one of her assessments (PUT …/groups/{groupId}). */
export const sitting = z.object({
  courseId: z.string(),
  itemId: z.string(),
  groupId: z.string(),
  sat: z.boolean(),
  recordedOn: isoDate,
});
