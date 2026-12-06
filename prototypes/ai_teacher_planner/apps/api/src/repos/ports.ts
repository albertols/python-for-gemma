import type { SkillId } from "@planner/ai";
import type {
  AssessmentRule,
  CalendarRow,
  Course,
  CourseId,
  CoverChoice,
  CurriculumPack,
  Disruption,
  EventClassification,
  ExternalExam,
  ExtraTimeRow,
  ExtraTimeSettings,
  FindingResolution,
  FlexEdit,
  Group,
  GroupId,
  GroupOverride,
  Homework,
  HomeworkMode,
  IsoDate,
  LabelCorrection,
  LessonLogEntry,
  Merge,
  PaceHold,
  ParentsEvening,
  Pin,
  PlanRevision,
  Position,
  ReportKey,
  ReportWindow,
  ReviewState,
  Source,
  SowItem,
  Term,
  TimetableVersion,
  TodoNote,
} from "@planner/domain";
import type { ImportFinding } from "@planner/importers";

/** The text of a date cell as written, kept so Setup can list the ones that could not be read. */
export type StoredReportWindow = ReportWindow & {
  raw: {
    dataDeadline: string | null;
    hodReview: string | null;
    sentHome: string | null;
  };
};
export type StoredParentsEvening = ParentsEvening & { raw: string | null };

export interface StoredImport {
  id: number;
  fileName: string;
  fileHash: string;
  importedAt: string;
  findings: ImportFinding[];
}

/** Everything one import of the workbook stores, together. */
export interface CalendarImport {
  file: Omit<StoredImport, "id">;
  rows: CalendarRow[];
  windows: StoredReportWindow[];
  evenings: StoredParentsEvening[];
}

export interface CalendarRepo {
  latestImport(): StoredImport | null;
  /** Sorted by date. */
  rows(): CalendarRow[];
  /** Replaces the stored calendar, report windows and parents' evenings wholesale. */
  replaceCalendar(input: CalendarImport): void;
  /** Sorted by id. */
  windows(): StoredReportWindow[];
  /** Sorted by id. */
  evenings(): StoredParentsEvening[];
  /** Stores a corrected date. False when there is no such row. */
  setWindowDate(
    id: string,
    field: "dataDeadline" | "hodReview" | "sentHome",
    date: string,
  ): boolean;
  setEveningDate(id: string, date: string): boolean;
}

export interface TimetableRepo {
  /** Sorted by validFrom, then id. */
  versions(): TimetableVersion[];
  /** Sorted by id. */
  groups(): Group[];
  saveVersion(version: TimetableVersion): void;
  seed(versions: TimetableVersion[], groups: Group[]): void;
}

export interface SettingsRepo {
  /** Sorted by first day. Empty before the first run. */
  terms(): Term[];
  saveTerms(terms: Term[]): void;
  getFlag(key: string): boolean;
  setFlag(key: string): void;
}

/** A disruption as stored: which cancellation it came from, and when. */
export type StoredDisruption = Disruption & {
  batchId: string;
  createdAt: string;
};

export interface DisruptionRepo {
  /** Sorted by first day, then id. */
  list(): StoredDisruption[];
  add(rows: StoredDisruption[]): void;
  /** Removes every row of one cancellation. Returns how many rows went. */
  removeBatch(batchId: string): number;
}

/** Her corrections to the calendar. A new import never touches them. */
export interface CorrectionRepo {
  /** Sorted by date. */
  labels(): LabelCorrection[];
  /** Replaces any correction already on that date. */
  setLabel(correction: LabelCorrection, createdAt: string): void;
  /** False when there was none. */
  removeLabel(date: string): boolean;
  /** Sorted by date. */
  resolutions(): FindingResolution[];
  /** Replaces any resolution already on that date. */
  setResolution(resolution: FindingResolution, createdAt: string): void;
  /** False when there was none. */
  removeResolution(date: string): boolean;
}

/** Her confirmations of calendar events. A new import never touches them. */
export interface EventRepo {
  /** Sorted by id. */
  list(): EventClassification[];
  /** Replaces any confirmation with the same id. */
  upsert(classification: EventClassification, createdAt: string): void;
  /** False when there was none. */
  remove(id: string): boolean;
}

/** The official exams. Seeded once; after that they are hers to edit. */
export interface ExamRepo {
  /** Sorted by date, then code. */
  list(): ExternalExam[];
  /** Replaces any exam with the same id. A code already used by another exam throws. */
  upsert(exam: ExternalExam): void;
  /** False when there was none. */
  remove(id: string): boolean;
}

/** Her sticky notes on Today. */
export interface TodoRepo {
  /** Oldest first (created time, then id). */
  list(): TodoNote[];
  insert(note: TodoNote): void;
  /** Changes only the fields given. Null when there is no such note. */
  update(
    id: string,
    patch: { text?: string | undefined; done?: boolean | undefined },
  ): TodoNote | null;
  /** False when there was none. */
  remove(id: string): boolean;
}

/** A chapter's content folder she chose (M5b, Task B.6): the topic folder, root-relative. */
export interface ContentFolderLink {
  courseId: CourseId;
  chapterId: string;
  folderPath: string;
  linkedAt: string;
}

/**
 * Her links from a chapter to content folders: one or more per chapter (Task
 * B.6b: two folders can carry the same chapter number). Never read by a model,
 * never exported.
 */
export interface ContentFolderLinkRepo {
  /** The course's links, sorted by chapter id, then folder path. */
  list(courseId: CourseId): ContentFolderLink[];
  /** The chapter's only link from now on: replaces every link it had. */
  set(
    courseId: CourseId,
    chapterId: string,
    folderPath: string,
    linkedAt: string,
  ): void;
  /** One more folder for the chapter, keeping its others; the same folder again is still one link. */
  add(
    courseId: CourseId,
    chapterId: string,
    folderPath: string,
    linkedAt: string,
  ): void;
  /** Removes every link of the chapter; false when it had none. */
  remove(courseId: CourseId, chapterId: string): boolean;
}

/** One group's answer for one of her assessments (M6, Task 6.4): sat or not, and the day she said it. */
export interface StoredSitting {
  courseId: CourseId;
  itemId: string;
  groupId: GroupId;
  sat: boolean;
  recordedOn: IsoDate;
}

/**
 * Whether each group sat each of her assessments (`assessment_sittings`): a
 * fact, as the lesson log is. The sequencer never reads it. Never read by a
 * model, never exported.
 */
export interface SittingRepo {
  /** The course's sittings (every course's when none is named), sorted by course, item, then group. */
  list(courseId?: CourseId): StoredSitting[];
  /** Her answer for the group; replaces the one it had. */
  set(
    courseId: CourseId,
    itemId: string,
    groupId: GroupId,
    sat: boolean,
    recordedOn: IsoDate,
  ): void;
}

/** Homework she set after a lesson, to check in a later one (M5b). Never read by a model, never exported. */
export interface HomeworkRepo {
  /** Oldest first (created time, then id). */
  list(): Homework[];
  get(id: string): Homework | null;
  insert(homework: Homework): void;
  /** Stores when she checked it, or null for "Not checked yet". Null when there is no such homework. */
  setChecked(id: string, checkedAt: string | null): Homework | null;
  /** False when there was none. */
  remove(id: string): boolean;
}

/** One AI job. `failure` is a sentence for her, never an error code. */
export interface AiRun {
  id: string;
  skillId: SkillId;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  startedAt: string;
  durationMs: number | null;
  provider: string | null;
  model: string | null;
  failure: string | null;
  /** A sentence about a run that finished well but left something out. Never a failure. */
  note: string | null;
  itemIds: string[];
}

/** One thing an AI run suggested. It waits for her review. */
export interface AiItem {
  id: string;
  runId: string;
  kind: string;
  target: string;
  courseId: CourseId | null;
  data: unknown;
  review: ReviewState;
  reviewedAt: string | null;
  sources: Source[];
}

export interface AiRepo {
  insertRun(run: Omit<AiRun, "itemIds">): void;
  getRun(id: string): AiRun | null;
  /** Newest first (started time, then insertion order). */
  listRuns(): AiRun[];
  updateRun(
    id: string,
    patch: Partial<
      Pick<
        AiRun,
        "status" | "durationMs" | "provider" | "model" | "failure" | "note"
      >
    >,
  ): void;
  insertItem(item: AiItem): void;
  getItem(id: string): AiItem | null;
  /** In the order stored; every item, or only those in one review state. */
  listItems(filter?: { review?: ReviewState }): AiItem[];
  /**
   * Moves a suggested item to `review`, replacing its data when `data` is given.
   * Returns the item as it was, or null when it is not suggested any more (or does not exist).
   * Only one of two racing calls can win.
   */
  claimReview(
    id: string,
    review: Exclude<ReviewState, "suggested">,
    reviewedAt: string,
    data?: unknown,
  ): AiItem | null;
  /** Puts an item back as it was before `claimReview`. */
  restoreItem(item: AiItem): void;
  /** Marks every queued or running run as failed. Returns how many. */
  failUnfinished(failure: string): number;
}

/** Her courses. Seeded once, like the groups; she changes the revision weeks. */
export interface CourseRepo {
  /** Sorted by id. */
  list(): Course[];
  get(id: CourseId): Course | null;
  /** Adds the courses that are not stored yet; never changes one that is. */
  seed(courses: readonly Course[]): void;
  /** False when there is no such course. */
  setRevisionWeeks(id: CourseId, weeks: number): boolean;
  /** Sets or clears (null) the day the course ends. False when there is no such course. */
  setEndsOn(id: CourseId, endsOn: string | null): boolean;
}

/** Her assessment rule for a course, the choice for each report, and the drafts she skipped. */
export interface AssessmentRuleRepo {
  /** Null when the course has no rule row. */
  get(courseId: CourseId): AssessmentRule | null;
  /** Stores the rule and replaces its choices, together. */
  save(rule: AssessmentRule): void;
  /** Sorted by key. */
  skips(courseId: CourseId): ReportKey[];
  /** Skipping twice is one row; un-skipping what was not skipped does nothing. `on` is the day she said so. */
  setSkip(
    courseId: CourseId,
    key: ReportKey,
    skipped: boolean,
    on: string,
  ): void;
}

/** One stored "Needs more time" list: her draft (edits, or a list she built) or the locked list a plan uses. */
export interface StoredExtraTimeList {
  courseId: CourseId;
  state: "draft" | "locked";
  /** The AI draft (`ai_items`) the rows were edited from; null for a list she built herself, and for a locked one. */
  itemId: string | null;
  rows: ExtraTimeRow[];
  savedAt: string;
}

/** The "Needs more time" settings and lists of a course. At most one draft and one locked list each. */
export interface ExtraTimeRepo {
  /** Null when the course has no settings row. */
  settings(courseId: CourseId): ExtraTimeSettings | null;
  saveSettings(settings: ExtraTimeSettings): void;
  list(
    courseId: CourseId,
    state: "draft" | "locked",
  ): StoredExtraTimeList | null;
  /** Replaces the list of that state. */
  saveList(list: StoredExtraTimeList): void;
  /** Does nothing when there is none. */
  dropList(courseId: CourseId, state: "draft" | "locked"): void;
}

/** A course's scheme of work: its items and the groups' own lesson counts. */
export interface SchemeRepo {
  /** Sorted by order, then id. */
  items(courseId: CourseId): SowItem[];
  /** Sorted by group, then item. */
  overrides(courseId: CourseId): GroupOverride[];
  /** Replaces both, together. */
  replace(
    courseId: CourseId,
    items: readonly SowItem[],
    overrides: readonly GroupOverride[],
  ): void;
  /** Her lessons per unit, by unit id; a unit with no total is absent. */
  unitTotals(courseId: CourseId): Record<string, number>;
  /** Replaces the course's unit totals whole. Each is a whole number from 1 to 999 (the table refuses anything else). */
  saveUnitTotals(
    courseId: CourseId,
    totals: Readonly<Record<string, number>>,
  ): void;
  /** When her HL prerequisite map was locked, or null when it is not. */
  hlMapLockedAt(courseId: CourseId): string | null;
  /** Locks the map at `at` (keeps the first time when it is locked already). */
  lockHlMap(courseId: CourseId, at: string): void;
  /** Does nothing when it is not locked. */
  unlockHlMap(courseId: CourseId): void;
}

/** Her decisions about one course's plan. Each list is sorted by its key. */
export interface Decisions {
  pins: Pin[];
  merges: Merge[];
  flexEdits: FlexEdit[];
  coverChoices: CoverChoice[];
  homework: HomeworkMode[];
  holds: PaceHold[];
}
export interface DecisionRepo {
  forCourse(courseId: CourseId): Decisions;
  /** Replaces every decision of one kind for the course. */
  replace<K extends keyof Decisions>(
    courseId: CourseId,
    kind: K,
    rows: Decisions[K],
  ): void;
}

/** A log entry before it is stored: the repository gives it its `seq`. */
export type NewLogEntry = Omit<LessonLogEntry, "seq">;

/** Facts: where each group is, and what happened in her lessons. */
export interface FactRepo {
  /** Sorted by group. */
  positions(courseId: CourseId): Position[];
  /** Replaces the positions of the course's groups. */
  setPositions(courseId: CourseId, positions: readonly Position[]): void;
  /** Every entry for these groups, in the order recorded, each with its `seq` (the row id). */
  log(groupIds: readonly string[]): LessonLogEntry[];
  /** Appends in the order given; the repository assigns each entry its `seq`. */
  append(entries: readonly NewLogEntry[]): void;
  /**
   * Deletes the entries for these lessons and slots whose note is exactly
   * `note` (the planner's own entries, M3); her answers are never matched.
   * Returns how many rows went.
   */
  removeNoted(
    lessons: readonly { groupId: string; lessonId: string; slotKey: string }[],
    note: string,
  ): number;
}

/** An attached file as stored: the row, not the bytes. The bytes are `data/materials/<storedName>`. */
export interface StoredMaterial {
  id: string;
  groupId: string;
  lessonId: string;
  /** Her file name, as text only. */
  name: string;
  /** `<uuid>.<ext>`, the only name used on disk. */
  storedName: string;
  contentType: string;
  size: number;
  createdAt: string;
}

/** A content lesson's note and files. A row exists while there is a note or a file. */
export interface StoredLessonNote {
  groupId: string;
  lessonId: string;
  /** Plain text, possibly empty when only files are attached. */
  text: string;
  /** The lesson's name when she last wrote to it. */
  title: string;
  updatedAt: string;
  materials: StoredMaterial[];
}

/** Her plan for each content lesson, and the files attached to it. Never read by a model. */
export interface LessonNoteRepo {
  get(groupId: string, lessonId: string): StoredLessonNote | null;
  /** Every lesson that has a note or a file, by group then lesson id. */
  list(): StoredLessonNote[];
  /** Stores the text. An empty text with no files removes the row. */
  saveText(
    groupId: string,
    lessonId: string,
    text: string,
    title: string,
    now: string,
  ): void;
  /** Stores the row for a file, creating the lesson's row first if there is none. */
  addMaterial(material: StoredMaterial, title: string): void;
  material(id: string): StoredMaterial | null;
  /** The stored file name of every attached file, for the start-up check of the folder. */
  storedNames(): string[];
  /** Removes the row and returns it; the lesson's row goes too when nothing is left in it. */
  removeMaterial(id: string): StoredMaterial | null;
}

/** Accepted plans: one per course (the plan id is the course id), as immutable revisions. */
/**
 * What the change that made a revision replaced in its course's decisions, for
 * undo (M4 fixes, F.4): for each kind it replaced, the rows before and the rows
 * it stored, as `DecisionRepo.forCourse` lists them. Empty when it replaced none.
 */
export type RevisionDecisions = {
  [K in keyof Decisions]?: { before: Decisions[K]; after: Decisions[K] };
};

export interface PlanRepo {
  head(planId: string): PlanRevision | null;
  get(revisionId: string): PlanRevision | null;
  /** Every plan with a head, by plan id. */
  heads(): PlanRevision[];
  /** Stores a new revision, with the decisions its change replaced, and makes it the head, together. */
  insertHead(
    revision: PlanRevision,
    courseId: CourseId,
    decisions: RevisionDecisions,
  ): void;
  /** What the revision's change replaced; null for no such revision, or one stored before migration 0016. */
  decisionsOf(revisionId: string): RevisionDecisions | null;
  /**
   * Moves the head to a revision already stored, and stores which revision a
   * redo may put back: the one she just undid (undo passes it), or null (redo
   * passes null, and a head move that is not an undo leaves nothing to redo).
   */
  setHead(planId: string, revisionId: string, redoId: string | null): void;
  /** A revision without its snapshot (its label and parent), or null for no such revision. */
  brief(revisionId: string): RevisionBrief | null;
  /**
   * The revision she undid last, without its snapshot, which redo puts back
   * (M6b, Task R.4): stored by undo, cleared by redo and by any new head.
   * Null when there is none, and for anything undone before migration 0023.
   */
  redoOffer(planId: string): RevisionBrief | null;
}

/** A revision's id, plan, parent, label and time, without its snapshot. */
export type RevisionBrief = Omit<PlanRevision, "snapshot">;

/**
 * Curriculum packs, as JSON files in `data/packs/` (`<courseId>.draft.json` and
 * `<courseId>.json`). The database keeps only the hash of the pack she locked.
 * Reading a locked pack compares the `hash` field written in its file with that
 * stored hash; it does not recompute the hash from the file's content (the lock
 * route does, with `lockPack`). A file that is not a pack is a 422, never guessed at.
 */
/**
 * What the model said beside a draft pack: why each chapter links to a spec point, what it was
 * unsure of, and which run made it. `pnpm pack:draft` writes it as `<courseId>.draft-review.json`.
 */
export interface PackDraftNotes {
  linkReasons: { chapterNumber: string; specPointId: string; reason: string }[];
  unsure: { about: string; note: string }[];
  meta: {
    provider: string;
    model: string;
    skillId: string;
    startedAt: string;
    sources: { url: string; title: string | null; opened: boolean }[];
  } | null;
  /** Ids of the units she has marked as checked. Locking needs every in-scope unit here. */
  checkedUnits: string[];
}

export interface PackStore {
  draft(courseId: CourseId): CurriculumPack | null;
  /** The notes saved beside the draft, or null when there are none. A file that is not notes is a 422. */
  draftReview(courseId: CourseId): PackDraftNotes | null;
  /** Writes the notes beside the draft (the browser-test seed; `pnpm pack:draft` writes its own file). */
  saveDraftReview(courseId: CourseId, notes: PackDraftNotes): void;
  /** Replaces the checked unit ids in the notes file, making the file (with empty notes) if there is none. */
  saveCheckedUnits(courseId: CourseId, unitIds: string[]): void;
  /** The locked pack, or null when there is none or the `hash` field in its file differs from the stored hash. */
  locked(courseId: CourseId): CurriculumPack | null;
  saveDraft(pack: CurriculumPack): void;
  /** Writes the file and the hash. The pack must be locked (`lockPack`). */
  saveLocked(pack: CurriculumPack): void;
  /** Removes every pack file (the browser-test reset). */
  clear(): void;
}

export interface Repos {
  calendar: CalendarRepo;
  timetable: TimetableRepo;
  settings: SettingsRepo;
  disruptions: DisruptionRepo;
  corrections: CorrectionRepo;
  events: EventRepo;
  exams: ExamRepo;
  todos: TodoRepo;
  homework: HomeworkRepo;
  sittings: SittingRepo;
  contentFolderLinks: ContentFolderLinkRepo;
  lessonNotes: LessonNoteRepo;
  ai: AiRepo;
  courses: CourseRepo;
  scheme: SchemeRepo;
  rules: AssessmentRuleRepo;
  extraTime: ExtraTimeRepo;
  decisions: DecisionRepo;
  facts: FactRepo;
  plans: PlanRepo;
  /** Everything inside `fn` is stored together or not at all. */
  transaction<T>(fn: () => T): T;
}
