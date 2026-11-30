import type {
  ExtraReason,
  ExtraReasonKind,
  ExtraTimeRow,
  ExtraTimeSettings,
  Source,
  SpreadSummary,
} from "@planner/domain";

/** A row of the list with the words the screen needs (what the API sends; see usecases/extra-time.ts). */
export interface ExtraTimeRowView extends ExtraTimeRow {
  title: string;
  /** "C28" when the item links one pack chapter, else its title. */
  label: string;
}

/** What `GET /api/courses/{courseId}/extra-time` sends. */
export interface ExtraTimeView {
  settings: ExtraTimeSettings;
  switchable: boolean;
  locked: { rows: ExtraTimeRowView[]; lockedAt: string } | null;
  draft: {
    itemId: string | null;
    runId: string | null;
    rows: ExtraTimeRowView[];
    edited: boolean;
    note: string | null;
  } | null;
  spread: SpreadSummary | null;
}

export const REASON_LABEL: Record<ExtraReasonKind, string> = {
  "applies-models": "Applies models",
  "often-examined": "Often examined",
  "broad-content": "Broad content",
};

export const PRIORITY_LABEL: Record<1 | 2 | 3, string> = {
  1: "1 (most time)",
  2: "2",
  3: "3 (some time)",
};

export const NOT_IAL =
  "In this version extra time is spread for IAL courses only.";
export const PACK_NOT_LOCKED =
  "Lock the pack first: the list is built on its chapters.";
export const NO_LIST_YET =
  "No list yet. Draft one with Claude, or add chapters yourself.";
export const NO_POSITIONS = "Say where each group is to see the spread.";

/**
 * The totals count her own lessons. An extra takes a spare lesson, so one that runs
 * late is counted in the proposal's overflow but never in a group's "do not fit".
 */
export const EXTRA_NOT_IN_TOTALS =
  "Extra lessons come out of your spare lessons, so the totals above do not count them. If an extra lesson would run late, the proposal tells you; it is not shown above as 'do not fit'.";

const lessons = (n: number) =>
  n === 1 ? "1 extra lesson" : `${n} extra lessons`;

/** "C3 · Markets · priority 1 · up to 2 extra lessons" (an item with no chapter shows its title once). */
export function rowLine(r: ExtraTimeRowView): string {
  const name = r.label === r.title ? r.title : `${r.label} · ${r.title}`;
  return `${name} · priority ${r.priority} · up to ${lessons(r.cap)}`;
}

/** "Applies models: applies an invented pricing model to a case". */
export function reasonLine(r: ExtraReason): string {
  return `${REASON_LABEL[r.kind]}: ${r.text}`;
}

/** What a source's link says: its title (else its host), and a mark when the page was not opened. */
export function sourceLabel(s: Source): string {
  let name = s.title;
  if (name === null || name.trim() === "") {
    try {
      name = new URL(s.url).host;
    } catch {
      name = s.url;
    }
  }
  return s.opened ? name : `${name} (source not checked)`;
}

/** The line under the totals: where the extras went, and what stays as her buffer. */
export function spreadLine(
  spread: SpreadSummary | null,
  labels: ReadonlyMap<string, string>,
  on: boolean,
): string {
  if (!on) return "Extra time is switched off.";
  if (spread === null) return NO_POSITIONS;
  const kept = `Kept as buffer: ${spread.buffer} per group.`;
  if (spread.given.length === 0)
    return `No spare lessons are used for extra time. ${kept}`;
  const total = spread.given.reduce((n, g) => n + g.extras, 0);
  const parts = spread.given.map(
    (g) => `${labels.get(g.itemId) ?? g.itemId} +${g.extras}`,
  );
  return `Spare lessons used for extra time: ${total} (${parts.join(", ")}). ${kept}`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Locked on Mon 30 Nov 2026", on the school's calendar day. */
export function lockedOnText(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = DAYS.find((d) => d === get("weekday")) ?? get("weekday");
  return `Locked on ${weekday} ${get("day")} ${get("month")} ${get("year")}`;
}

interface ItemLike {
  id: string;
  title: string;
  kind: string;
  track: string;
  packRefs: readonly string[];
}

/** "C2 · Supply" for an item that links one pack chapter, else its title. */
function itemLabel(i: ItemLike, chapters: ReadonlyMap<string, string>): string {
  const only = i.packRefs.length === 1 ? i.packRefs[0] : undefined;
  const number = only === undefined ? undefined : chapters.get(only);
  return number === undefined ? i.title : `C${number} · ${i.title}`;
}

/** The short name of each item in the spread line: "C28" for a chapter, else its title. */
export function lineLabels(
  items: readonly ItemLike[],
  chapters: ReadonlyMap<string, string>,
): Map<string, string> {
  return new Map(
    items.map((i) => {
      const only = i.packRefs.length === 1 ? i.packRefs[0] : undefined;
      const number = only === undefined ? undefined : chapters.get(only);
      return [i.id, number === undefined ? i.title : `C${number}`];
    }),
  );
}

/** The teaching items of the core track that are not on the list yet, in scheme order, as "C2 · Supply". */
export function unlistedItems(
  items: readonly ItemLike[],
  listed: readonly string[],
  chapters: ReadonlyMap<string, string>,
): { id: string; label: string }[] {
  return items
    .filter(
      (i) =>
        i.kind === "teaching" && i.track === "core" && !listed.includes(i.id),
    )
    .map((i) => ({ id: i.id, label: itemLabel(i, chapters) }));
}
