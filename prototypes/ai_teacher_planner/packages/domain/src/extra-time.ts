// M2c: spare lessons spread onto the topics that need more time. The types, the
// list's limits and its rules. The budget and the priority order are in spread.ts.
import type { IsoDate } from "./dates.ts";
import type { Checkpoint } from "./plan.ts";
import type { Provenance, Source } from "./provenance.ts";
import type { SowItem } from "./scheme.ts";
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

/**
 * The deadline an extra lesson would have made late: a checkpoint (its own
 * kind, label and date), her report-linked item (`report`: its title, and its
 * slot's date) or her scheme's buffer lesson (`buffer`: the item's title, and
 * the date of the checkpoint it would be dropped for). The date is for the
 * block-end sentence (pre-flight finding 12).
 *
 * `itemId` is the scheme item behind it: her assessment (an `assessment`
 * checkpoint or a `report` guard) or her buffer lesson; null for a block end,
 * the revision block and an exam. A kept held-back note follows that item by
 * its id (Task 4.2b): `label` is its title when the plan was made, for
 * display only. A plan stored before the id was kept has none.
 */
export interface LateGuard {
  kind: Checkpoint["kind"] | "report" | "buffer";
  label: string;
  date: IsoDate;
  itemId?: string | null;
}

/** Extra lessons of one item held back because they would make a group newly late. */
export interface ExtraHeldBack {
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
  heldBack: ExtraHeldBack[];
  belowBuffer: { groupId: GroupId; spares: number }[];
}

/** The most spare lessons a group can keep as her buffer. */
export const MAX_BUFFER = 20;
/** The most rows the "Needs more time" list holds. */
export const MAX_LIST_ROWS = 15;
/** The longest a reason's text may be. */
export const MAX_REASON_CHARACTERS = 200;

/** Why an item has extra lessons: its reasons joined by "; ", else her note, else "your choice". */
export function extraReason(
  row: Pick<ExtraTimeRow, "reasons" | "note">,
): string {
  if (row.reasons.length > 0) return row.reasons.map((r) => r.text).join("; ");
  const note = row.note?.trim() ?? "";
  return note === "" ? "your choice" : note;
}

/** An "often examined" reason none of whose sources was opened: shown as "source not checked". */
export function sourceNotChecked(r: ExtraReason): boolean {
  return r.kind === "often-examined" && !r.sources.some((s) => s.opened);
}

/**
 * What is wrong with a list, one sentence per fault: rows in the order given,
 * each row's faults in a fixed order, then the list's size. Empty when the list
 * is fine. The list ranks teaching items of the core track of `items`, by id;
 * a row she added may have no reason, one Claude suggested may not.
 */
export function listIssues(
  rows: readonly ExtraTimeRow[],
  items: readonly SowItem[],
): string[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const issues: string[] = [];
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const row of rows) {
    const id = row.itemId;
    const item = byId.get(id);
    if (item === undefined)
      issues.push(`"${id}" is not a chapter of this scheme.`);
    else if (item.kind === "assessment")
      issues.push(`"${id}" is an assessment, not a chapter.`);
    else if (item.kind !== "teaching")
      issues.push(`"${id}" is a ${item.kind} item, not a chapter.`);
    else if (item.track !== "core")
      issues.push(
        `"${id}" is not on the core track: the list holds core chapters only.`,
      );
    if (seen.has(id) && !twice.has(id)) {
      issues.push(`"${id}" is listed twice.`);
      twice.add(id);
    }
    seen.add(id);
    if (![1, 2, 3].includes(row.priority))
      issues.push(`"${id}": the priority is 1, 2 or 3.`);
    if (![1, 2].includes(row.cap))
      issues.push(`"${id}": 1 or 2 extra lessons.`);
    if (row.reasons.some((r) => r.text.length > MAX_REASON_CHARACTERS))
      issues.push(
        `"${id}": a reason is at most ${MAX_REASON_CHARACTERS} characters.`,
      );
    if (row.provenance.origin === "ai" && row.reasons.length === 0)
      issues.push(`"${id}": a chapter Claude suggested needs a reason.`);
  }
  if (rows.length > MAX_LIST_ROWS)
    issues.push(`The list holds at most ${MAX_LIST_ROWS} chapters.`);
  return issues;
}
