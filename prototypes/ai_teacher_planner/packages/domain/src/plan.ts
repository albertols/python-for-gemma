// Types only, as in the plan index contract. Task 2.2 adds `sequence` beside them.
import type { DraftingInputs, ReportKey } from "./assessment-rule.ts";
import type { TeachingBlock } from "./calendar.ts";
import type { IsoDate } from "./dates.ts";
import type { ExternalExam } from "./exams.ts";
import type { SpreadInputs, SpreadSummary } from "./extra-time.ts";
import type { LessonId } from "./lessons.ts";
import type { GroupOverride, SowItem } from "./scheme.ts";
import type { Slot, SlotKey } from "./slots.ts";
import type { CourseId, Group, GroupId } from "./timetable.ts";

export type Pin =
  | {
      id: string;
      groupId: GroupId;
      lessonId: LessonId;
      kind: "slot";
      slotKey: SlotKey;
    }
  | {
      id: string;
      groupId: GroupId;
      lessonId: LessonId;
      kind: "not-after";
      date: IsoDate;
    };
export interface Merge {
  id: string;
  groupId: GroupId;
  first: LessonId;
  second: LessonId;
}
export interface Position {
  groupId: GroupId;
  nextLessonId: LessonId | null;
  doneItemIds: string[];
  asOf: IsoDate;
}
/** A note on a lesson-log answer: at most this many characters. */
export const LOG_NOTE_LIMIT = 200;
export interface LessonLogEntry {
  /**
   * The order the entry was written in (the lesson_log row id): it only grows.
   * For one placement the entry with the highest `seq` wins; `recordedOn` plays
   * no part in that choice.
   */
  seq: number;
  groupId: GroupId;
  lessonId: LessonId;
  slotKey: SlotKey | null;
  outcome: "taught" | "cover" | "skipped" | "half" | "homework";
  recordedOn: IsoDate;
  note: string | null;
}
/**
 * Her choice for a lesson on a cover slot (M3). `keep` (or no choice): the
 * lesson planned there is taught under cover. `lost`: the slot is not usable
 * and the lesson moves on. `swap`: `swapLessonId` is taught there under cover
 * instead, and the lesson planned there moves on. A choice on a slot that is
 * not a cover slot is ignored.
 */
export interface CoverChoice {
  slotKey: SlotKey;
  choice: "keep" | "swap" | "lost";
  swapLessonId: LessonId | null;
}
/** A lesson she sets as homework (M3): it takes no slot and counts as delivered. */
export interface HomeworkMode {
  groupId: GroupId;
  lessonId: LessonId;
}
/**
 * Her pace hold (M3): at `checkpointId`, every lesson from
 * `firstDeferredLessonId` on, in the course's own order, is not due and is not
 * brought forward into that checkpoint's window, for any group.
 */
export interface PaceHold {
  id: string;
  checkpointId: string;
  firstDeferredLessonId: LessonId;
}
/**
 * Her edit of a spare lesson: a title or a purpose. It is keyed by the slot
 * (M2c), so an edited spare keeps its slot when the plan moves round it: the
 * sequencer reserves the slot and places `editedSpareId(slotKey)` on it.
 */
export interface FlexEdit {
  slotKey: SlotKey;
  title: string | null;
  purpose: SparePurpose | null;
}
/** What she can say a spare lesson is for (M2c), in the order the editor offers them. */
export const SPARE_PURPOSES = [
  "exam-practice",
  "support",
  "independent-study",
  "revision",
] as const;
export type SparePurpose = (typeof SPARE_PURPOSES)[number];
/** Her own title of a spare lesson: at most this many characters (M5 Task 5.4). */
export const SPARE_TITLE_LIMIT = 60;
/** The stable id of the spare lesson on a slot she edited. */
export const editedSpareId = (slotKey: SlotKey): LessonId => `flex:${slotKey}`;
export type PlacementState =
  | "planned"
  | "assumed"
  | "taught"
  | "cover"
  | "homework"
  | "skipped"
  | "half"
  | "declared";
export interface Placement {
  groupId: GroupId;
  lessonId: LessonId;
  slotKey: SlotKey | null;
  state: PlacementState;
  pinned: boolean;
  mergedInto: LessonId | null;
  viaCover: boolean;
  /**
   * Set by the engine on the spare lessons of a group's revision block, and
   * only there: they are shown as "Revision and exam practice". Absent on
   * every other placement, including the spare lessons before the block that
   * share its checkpoint id. Her own edit of a spare lesson (`FlexEdit`) is
   * kept apart and wins where it says something.
   */
  purpose?: "revision";
}
export interface AssessmentPlacement {
  groupId: GroupId;
  itemId: string;
  slotKey: SlotKey;
  slotUse: "whole" | "in-lesson";
}
/** A draft's state, as a lesson's: taught is "Sat as planned", skipped is "Not sat". */
export type DraftState = "planned" | "assumed" | "taught" | "skipped";
/**
 * An assessment drafted from her rule for one report and one group (M2b), in
 * that group's own lesson. Engine output: it lives only in plan snapshots.
 */
export interface DraftPlacement {
  /** `draft:${courseId}:${reportKey}`: the same for every group. */
  draftId: string;
  reportKey: ReportKey;
  reportName: string;
  deadline: IsoDate;
  groupId: GroupId;
  slotKey: SlotKey;
  slotUse: "whole" | "in-lesson";
  marks: number;
  durationMinutes: number | null;
  /** Teaching item ids; filled by the sequencer (Task 2b.3). */
  covers: string[];
  /** deadline - maxDaysBefore to deadline - minDaysBefore, both ends included. */
  window: { from: IsoDate; to: IsoDate };
  /** The window had no free lesson, so it is in the latest one before it, inside the report's period. */
  fallback: boolean;
  state: DraftState;
}
export interface Checkpoint {
  id: string;
  kind: "assessment" | "block-end" | "revision" | "exam";
  date: IsoDate;
  label: string;
  itemId: string | null;
  perGroupDate?: Record<GroupId, IsoDate>;
}
/**
 * Lessons a group could not fit before a checkpoint. Before the final content
 * checkpoint (revision, else the first official exam, else the last checkpoint)
 * this means "short there": the lessons are first in line after it and are
 * usually placed later, so one lesson can be listed at several checkpoints. A
 * lesson is never placed when it has no placement in the snapshot, which means
 * it was not placed by the final content checkpoint. Count distinct lessons.
 */
export interface Overflow {
  /** Null when the plan has no checkpoint at all (no teaching block ends on or after today). */
  checkpointId: string | null;
  groupId: GroupId;
  lessonIds: LessonId[];
}
export type Conflict =
  | {
      kind: "assessment-no-slot";
      groupId: GroupId;
      itemId: string;
      /** The assessment's own date. An undated assessment that finds no slot is dated today (the day of the plan). */
      date: IsoDate;
    }
  | {
      /** Her position names a lesson that is not in the group's scheme; nothing is planned for the group. */
      kind: "position-unknown";
      groupId: GroupId;
      lessonId: LessonId;
    }
  | {
      /** A pin names a lesson that is not in the group's scheme. `slotKey` is null for a not-after pin. */
      kind: "pin-lesson-unknown";
      pinId: string;
      groupId: GroupId;
      lessonId: LessonId;
      slotKey: SlotKey | null;
    }
  | {
      /**
       * A slot pin would move a lesson that is inside the freeze horizon (today
       * and the next teaching day). It stays where it is. Message: "This lesson
       * is in the next two teaching days, so it stays where it is." `slotKey` is the slot the pin asked for.
       */
      kind: "pin-frozen";
      pinId: string;
      groupId: GroupId;
      lessonId: LessonId;
      slotKey: SlotKey;
    }
  | {
      /**
       * A dated assessment inside the freeze horizon was given a date that points
       * to another slot. It stays on its frozen slot. Message: "This assessment is
       * in the next two teaching days, so it stays where it is." `date` is the new
       * date, `slotKey` the slot it stays on.
       */
      kind: "anchor-frozen";
      groupId: GroupId;
      itemId: string;
      date: IsoDate;
      slotKey: SlotKey;
    }
  | {
      kind: "pin-slot-unavailable";
      pinId: string;
      groupId: GroupId;
      lessonId: LessonId;
      slotKey: SlotKey;
    }
  | {
      /**
       * M3: her swap names a lesson that is not in the group's scheme, is
       * already taught, or is frozen in another slot (or the cover slot is
       * taken). The cover slot falls back to keep: the lesson planned there
       * stays, taught under cover. `slotKey` is the cover slot.
       */
      kind: "swap-unavailable";
      groupId: GroupId;
      lessonId: LessonId;
      slotKey: SlotKey;
    }
  | {
      /**
       * M3: her homework names a lesson that is not in the group's scheme
       * (`unknown`), or one in today or the next teaching day (`frozen`), which
       * stays where it is. Homework on a lesson already behind her is moot and
       * not reported.
       */
      kind: "homework-unavailable";
      groupId: GroupId;
      lessonId: LessonId;
      reason: "unknown" | "frozen";
    }
  | {
      /** M3: her pace hold starts from a lesson no group of the course has: nothing is held back. */
      kind: "hold-lesson-unknown";
      holdId: string;
      lessonId: LessonId;
    }
  | {
      kind: "not-after-missed";
      pinId: string;
      groupId: GroupId;
      lessonId: LessonId;
      date: IsoDate;
      plannedDate: IsoDate | null;
    }
  | {
      kind: "hl-prerequisite";
      groupId: GroupId;
      lessonId: LessonId;
      prerequisiteItemId: string;
      finishesOn: IsoDate | null;
    }
  | {
      /**
       * Her rule wants an assessment for the report, but the group has no free
       * lesson in the report's period. `itemId` is the draft id, or her item
       * linked to the report.
       */
      kind: "draft-no-lesson";
      groupId: GroupId;
      reportKey: ReportKey;
      itemId: string;
    }
  | {
      /** Her undated item is linked to a report the calendar no longer has: it is not placed. */
      kind: "report-gone";
      groupId: GroupId;
      itemId: string;
      reportKey: ReportKey;
    };
export interface PlanSnapshot {
  courseId: CourseId;
  today: IsoDate;
  placements: Placement[];
  assessments: AssessmentPlacement[];
  checkpoints: Checkpoint[];
  overflow: Overflow[];
  /**
   * Buffer lessons dropped to make room, with the checkpoint whose window they
   * made room in. Once that checkpoint is before today the lesson is used up:
   * later plans carry the entry as it is and never plan the lesson again.
   */
  absorbed: { groupId: GroupId; lessonId: LessonId; checkpointId: string }[];
  conflicts: Conflict[];
  /**
   * Assessments drafted from her rule (M2b): history first by group, then the
   * frozen and new ones, sorted by group, slot and id. Absent in revisions
   * stored before M2b; `sequence` always sets it. Read it with `draftsOf`.
   */
  drafts?: DraftPlacement[];
  /**
   * What the spread of extra lessons did (M2c). Absent in revisions stored
   * before M2c; `sequence` always sets it (null: no extras). Read it with `spreadOf`.
   */
  spread?: SpreadSummary | null;
  /**
   * Which report each of her planned assessments counts for (Task 4.2b fix
   * round), and what it was matched on. Absent before then, and with drafting
   * and the spread both off (with only the spread on it holds just the input
   * key); a re-plan without one matches afresh once.
   */
  reportMatch?: ReportMatch;
}
/**
 * The report match a plan carries, so a re-plan keeps it until something real
 * changes. `extras` is the matching basis: the extra lessons of the pass
 * without drafts that this match was made on (item id to count); a re-plan
 * starts from it. `periods` is the report periods it used, as text.
 */
export interface ReportMatch {
  extras: Record<string, number>;
  periods: string;
  /**
   * A key of every input that can really change the plan (`realInputsKey`):
   * while a re-plan's key is the same, it keeps these entries as they are.
   */
  inputs: string;
  entries: ReportMatchEntry[];
}
/**
 * One of her planned assessments for one group: `spec` is the assessment as
 * matched (date, slot use, link, status) as text, `slotKey` where the plan
 * places it (null: not placed), and `reportKey` the report it counts for, or
 * null for none. A re-plan after a real change keeps the entry while the spec
 * is the same and the plan still places it on `slotKey`.
 */
export interface ReportMatchEntry {
  itemId: string;
  groupId: GroupId;
  spec: string;
  slotKey: SlotKey | null;
  reportKey: string | null;
}
/** The plan's drafts; a snapshot stored before M2b has none. */
export function draftsOf(s: PlanSnapshot): DraftPlacement[] {
  return s.drafts ?? [];
}
/** The plan's spread summary; a snapshot stored before M2c has none. */
export function spreadOf(s: PlanSnapshot): SpreadSummary | null {
  return s.spread ?? null;
}
export interface PlanInputs {
  courseId: CourseId;
  today: IsoDate;
  groups: Group[];
  slots: Slot[];
  blocks: TeachingBlock[];
  items: SowItem[];
  overrides: GroupOverride[];
  positions: Position[];
  /** Any order: the engine sorts by `seq`. */
  log: LessonLogEntry[];
  pins: Pin[];
  merges: Merge[];
  coverChoices: CoverChoice[];
  homework: HomeworkMode[];
  holds: PaceHold[];
  flexEdits: FlexEdit[];
  previous: PlanSnapshot | null;
  exams: ExternalExam[];
  revisionWeeks: number;
  /** Her assessment rule, report choices and skips; null drafts nothing. */
  drafting: DraftingInputs | null;
  /** The locked "Needs more time" list and her buffer (M2c); null gives no extras. */
  spread: SpreadInputs | null;
}
