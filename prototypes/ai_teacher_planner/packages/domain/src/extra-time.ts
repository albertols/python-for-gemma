// M2c: spare lessons spread onto the topics that need more time. Types only in
// Task 2c.1; the list's rules, the budget and the priority order arrive in Task 2c.2.
import type { Checkpoint } from "./plan.ts";
import type { Provenance, Source } from "./provenance.ts";
import type { CourseId, GroupId } from "./timetable.ts";

export type ExtraReasonKind =
  | "applies-models"
  | "often-examined"
  | "broad-content";

export interface ExtraReason {
  kind: ExtraReasonKind;
  /** A short paraphrase, at most 200 characters. */
  text: string;
  /** Only an `often-examined` reason has sources (at least one https one). */
  sources: Source[];
}

/** One row of the "Needs more time" list: a teaching item of the core track. */
export interface ExtraTimeRow {
  itemId: string;
  /** 1 is most time; 2 and 3 are some time. */
  priority: 1 | 2 | 3;
  /** At most this many extra lessons for the item. */
  cap: 1 | 2;
  reasons: ExtraReason[];
  /** Her words. */
  note: string | null;
  provenance: Provenance;
}

export interface ExtraTimeSettings {
  courseId: CourseId;
  enabled: boolean;
  /** Spare lessons each group keeps, 0 to 20. */
  buffer: number;
}

export const EXTRA_TIME_DEFAULTS: Pick<
  ExtraTimeSettings,
  "enabled" | "buffer"
> = { enabled: true, buffer: 2 };

/** What the sequencer spreads: the locked list and her buffer. */
export interface SpreadInputs {
  rows: ExtraTimeRow[];
  buffer: number;
}

/** The deadline an extra lesson would have made late. */
export interface LateGuard {
  kind: Checkpoint["kind"] | "report" | "buffer";
  label: string;
}

/** Extra lessons of one item held back because they would make a group newly late. */
export interface HeldBack {
  itemId: string;
  count: number;
  guard: LateGuard;
  groupIds: GroupId[];
}

/** Extra lessons one item was given; `kept` when the item had started and keeps the head's count. */
export interface ExtraGiven {
  itemId: string;
  extras: number;
  kept: boolean;
  reason: string;
}

/** What the spread did, for the proposal, the board and the scheme line. */
export interface SpreadSummary {
  buffer: number;
  budget: number;
  /** In scheme order. */
  given: ExtraGiven[];
  heldBack: HeldBack[];
  belowBuffer: { groupId: GroupId; spares: number }[];
}
