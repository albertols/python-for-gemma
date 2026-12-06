import {
  type CurriculumPack,
  type DeleteContext,
  deleteBlockers,
  fitFor,
  type GroupOverride,
  type ItemKind,
  type PlanInputs,
  type SowItem,
  schemeTotals,
  TEACHER,
} from "@planner/domain";

/**
 * Her scheme as she is editing it. Everything here returns a new list: the saved
 * scheme is never changed until she saves, and the totals are worked out from the
 * edited list with the engine's own `fitFor`, so they match what the plan will do.
 */

/** The engine's inputs with her unsaved items and group counts in place of the stored ones. */
export function withEdits(
  inputs: PlanInputs,
  items: readonly SowItem[],
  overrides: readonly GroupOverride[],
): PlanInputs {
  return { ...inputs, items: [...items], overrides: [...overrides] };
}

/** Lessons per fortnight for each group, counted from a timetable version. */
export function lessonsPerFortnight(timetable: {
  entries: readonly { groupId: string }[];
}): Record<string, number> {
  const per: Record<string, number> = {};
  for (const e of timetable.entries) per[e.groupId] = (per[e.groupId] ?? 0) + 1;
  return per;
}

export interface GroupTotals {
  groupId: string;
  /** The group's track: a core group's totals are the core items, an HL group's the HL items. */
  track: "core" | "hl";
  teaching: number;
  project: number;
  revision: number;
  buffer: number;
  /** Assessments that take a whole lesson. */
  assessments: number;
  lessonsPerFortnight: number;
  /** Lessons of the scheme still to teach, and the slots that can take them. */
  lessonsLeft: number;
  slotsLeft: number;
  over: number;
  fits: boolean;
}

/** One line of totals for each group of the course, each counting its own track's items. */
export function totalsPerGroup(
  inputs: PlanInputs,
  perFortnight: Readonly<Record<string, number>>,
): GroupTotals[] {
  return fitFor(inputs).map((fit) => {
    const track =
      inputs.groups.find((g) => g.id === fit.groupId)?.track ?? "core";
    const t = schemeTotals(inputs.items, inputs.overrides, fit.groupId, track);
    return {
      groupId: fit.groupId,
      track,
      teaching: t.teaching,
      project: t.project,
      revision: t.revision,
      buffer: t.buffer,
      assessments: t.assessmentSlots,
      lessonsPerFortnight: perFortnight[fit.groupId] ?? 0,
      lessonsLeft: fit.lessonsLeft,
      slotsLeft: fit.slotsLeft,
      over: fit.over,
      fits: fit.fits,
    };
  });
}

/** Changes some fields of one item. If something really changes, the item is hers from now on. */
export function editItem(
  items: readonly SowItem[],
  id: string,
  patch: Partial<
    Pick<
      SowItem,
      | "title"
      | "lessons"
      | "packRefs"
      | "note"
      | "assessment"
      | "track"
      | "availableFrom"
    >
  >,
): SowItem[] {
  return items.map((item) => {
    if (item.id !== id) return item;
    const next = { ...item, ...patch };
    return JSON.stringify(next) === JSON.stringify(item)
      ? item
      : { ...next, provenance: TEACHER };
  });
}

const renumbered = (items: readonly SowItem[]): SowItem[] =>
  items.map((item, n) =>
    item.order === n + 1 ? item : { ...item, order: n + 1 },
  );

/** Moves an item by `steps` places (negative is up), stopping at the ends, and renumbers the order. */
export function moveItem(
  items: readonly SowItem[],
  id: string,
  steps: number,
): SowItem[] {
  const from = items.findIndex((i) => i.id === id);
  if (from === -1) return [...items];
  const to = Math.min(items.length - 1, Math.max(0, from + steps));
  if (to === from) return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved) next.splice(to, 0, moved);
  return renumbered(next);
}

const NEW_TITLE: Record<ItemKind, string> = {
  teaching: "New chapter",
  project: "New project",
  revision: "Revision",
  buffer: "Buffer",
  assessment: "New assessment",
};

/** A new item of any kind at the end of the scheme. Its id is the kind and a number nothing uses yet. */
export function addItem(
  items: readonly SowItem[],
  courseId: string,
  kind: ItemKind,
): SowItem[] {
  const used = new Set(items.map((i) => i.id));
  let n = 1;
  while (used.has(`${kind}-${n}`)) n++;
  const item: SowItem = {
    id: `${kind}-${n}`,
    courseId,
    order: items.length + 1,
    kind,
    title: NEW_TITLE[kind],
    lessons: kind === "assessment" ? 0 : 1,
    track: "core",
    packRefs: [],
    prerequisites: [],
    availableFrom: null,
    note: null,
    assessment:
      kind === "assessment"
        ? {
            date: null,
            type: "Assessment",
            marks: null,
            durationMinutes: null,
            slotUse: "whole",
            status: "planned",
            covers: [],
          }
        : null,
    provenance: TEACHER,
  };
  return renumbered([...items, item]);
}

/** What she types to add a row: a revision or project takes lessons; an assessment, a date, marks and minutes. */
export type NewRow =
  | { kind: "revision" | "project"; title: string; lessons: number }
  | {
      kind: "assessment";
      title: string;
      date?: string | null;
      marks?: number | null;
      durationMinutes?: number | null;
    };

const ID_PREFIX = { revision: "revision", project: "project", assessment: "a" };

/** "Mock revision!" becomes "mock-revision", for a readable id. */
const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** `id`, or `id-2`, `id-3`... the first nothing in the scheme uses (as the importers make theirs). */
function unique(used: ReadonlySet<string>, id: string): string {
  let candidate = id;
  for (let n = 2; used.has(candidate); n++) candidate = `${id}-${n}`;
  return candidate;
}

/**
 * A row she adds right after another (last, when that row is not found). It is hers, so a
 * re-import keeps it. The id follows the importers' `revision-<title>` pattern and never
 * repeats one in the scheme.
 */
export function addRowAfter(
  items: readonly SowItem[],
  courseId: string,
  afterId: string,
  row: NewRow,
): SowItem[] {
  const title =
    row.title.trim() === "" ? KIND_TITLE[row.kind] : row.title.trim();
  const id = unique(
    new Set(items.map((i) => i.id)),
    `${ID_PREFIX[row.kind]}-${slugOf(title) || "row"}`,
  );
  const item: SowItem = {
    id,
    courseId,
    order: 0,
    kind: row.kind,
    title,
    lessons: row.kind === "assessment" ? 0 : row.lessons,
    track: "core",
    packRefs: [],
    prerequisites: [],
    availableFrom: null,
    note: null,
    assessment:
      row.kind === "assessment"
        ? {
            date: row.date ?? null,
            type: title,
            marks: row.marks ?? null,
            durationMinutes: row.durationMinutes ?? null,
            slotUse: "whole",
            status: "planned",
            covers: [],
          }
        : null,
    provenance: TEACHER,
    addedByHer: true,
  };
  const at = items.findIndex((i) => i.id === afterId);
  const next = [...items];
  next.splice(at === -1 ? next.length : at + 1, 0, item);
  return renumbered(next);
}

const KIND_TITLE = {
  revision: "Revision",
  project: "Project",
  assessment: "Assessment",
} as const;

export type Removal =
  | { ok: true; items: SowItem[]; overrides: GroupOverride[] }
  | { ok: false; blockedBy: string[] };

/**
 * Deletes an item and the group counts that named it, unless something depends on it: the
 * engine's `deleteBlockers`, the same rule the server enforces when she saves.
 */
export function removeItem(
  items: readonly SowItem[],
  overrides: readonly GroupOverride[],
  id: string,
  standing: DeleteContext,
): Removal {
  const gone = items.find((i) => i.id === id);
  if (!gone) return { ok: true, items: [...items], overrides: [...overrides] };
  const rest = items.filter((i) => i.id !== id);
  const blockedBy = deleteBlockers(rest, gone, standing);
  if (blockedBy.length > 0) return { ok: false, blockedBy };
  return {
    ok: true,
    items: renumbered(rest),
    overrides: overrides.filter((o) => o.itemId !== id),
  };
}

/** Sets one group's own count for an item, or with `null` puts the group back on the item's count. */
export function setOverride(
  overrides: readonly GroupOverride[],
  groupId: string,
  itemId: string,
  lessons: number | null,
): GroupOverride[] {
  const others = overrides.filter(
    (o) => !(o.groupId === groupId && o.itemId === itemId),
  );
  return lessons === null ? others : [...others, { groupId, itemId, lessons }];
}

/** The chapters an item is linked to, and the spec point codes those chapters cover. */
export function specRefsOf(
  item: SowItem,
  pack: CurriculumPack,
): { chapters: string[]; codes: string[] } {
  const chapters = pack.chapters.filter((c) => item.packRefs.includes(c.id));
  const points = new Set(chapters.flatMap((c) => c.specPointIds));
  return {
    chapters: chapters.map((c) => `Chapter ${c.number}: ${c.title}`),
    codes: pack.specPoints.filter((p) => points.has(p.id)).map((p) => p.code),
  };
}

/** A teaching item with no chapter of the pack. A project is not expected to have one. */
export function isUnlinked(item: SowItem): boolean {
  return item.kind === "teaching" && item.packRefs.length === 0;
}

export interface CountSuggestion {
  from: number | null;
  to: number;
  reason: string | null;
  tricky: boolean;
}

/** A lesson-count AI item as a difference from her number; null for any other item or malformed data. */
export function suggestionOf(item: {
  kind: string;
  data: unknown;
}): CountSuggestion | null {
  const d = item.data;
  if (item.kind !== "lesson-count" || typeof d !== "object" || d === null)
    return null;
  const { from, to, reason, tricky } = d as Record<string, unknown>;
  if (typeof to !== "number" || !Number.isInteger(to)) return null;
  return {
    from: typeof from === "number" ? from : null,
    to,
    reason: typeof reason === "string" ? reason : null,
    tricky: tricky === true,
  };
}

/** "4 → 5", "not set → 2" from a count of 0, or just the new number when her old one is not known. */
export function differenceText(from: number | null, to: number): string {
  if (from === null) return String(to);
  return `${from === 0 ? "not set" : from} → ${to}`;
}

/** The pack unit of an item: the unit of its first linked chapter, as the server counts it; null when it links none. */
export function unitOfItem(item: SowItem, pack: CurriculumPack): string | null {
  for (const ref of item.packRefs) {
    const unitId = pack.chapters.find((c) => c.id === ref)?.unitId;
    if (unitId) return unitId;
  }
  return null;
}

/**
 * The total a topic's lessons count under, as the server keys her unit totals: its unit
 * for a core topic, the unit's HL total ("u1:hl") for an HL topic; null when it links no unit.
 */
export function totalKeyOf(item: SowItem, pack: CurriculumPack): string | null {
  const unitId = unitOfItem(item, pack);
  if (unitId === null) return null;
  return item.track === "hl" ? `${unitId}:hl` : unitId;
}

/** The lessons her topics give each total (teaching items only): a unit's core topics, and its HL topics apart. */
export function unitLessons(
  items: readonly SowItem[],
  pack: CurriculumPack,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    if (item.kind !== "teaching") continue;
    const key = totalKeyOf(item, pack);
    if (key !== null) out[key] = (out[key] ?? 0) + item.lessons;
  }
  return out;
}

/**
 * The words for an item's track, naming the course's groups: "IB S and IB H (core)" and
 * "IB H only (HL)". Null for a course with no HL group, which has no choice to make.
 */
export function trackLabels(
  groups: readonly { id: string; track: "core" | "hl" }[],
): { core: string; hl: string } | null {
  const names = trackGroupNames(groups);
  return names
    ? { core: `${names.core} (core)`, hl: `${names.hl} only (HL)` }
    : null;
}

/**
 * Who is taught each track, by group name: the core topics "IB S and IB H" (the core groups
 * first), the HL topics "IB H". Null for a course with no HL group.
 */
export function trackGroupNames(
  groups: readonly { id: string; track: "core" | "hl" }[],
): { core: string; hl: string } | null {
  const byId = (a: { id: string }, b: { id: string }) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const core = groups.filter((g) => g.track === "core").sort(byId);
  const hl = groups.filter((g) => g.track === "hl").sort(byId);
  if (hl.length === 0) return null;
  const names = (list: readonly { id: string }[]) =>
    list.map((g) => g.id).join(" and ");
  return { core: names([...core, ...hl]), hl: names(hl) };
}

/** What the line under the buttons says about the last lesson-count run, or null for nothing. */
export function askedStatus(
  run: {
    status: string;
    failure: string | null;
    note: string | null;
    itemIds: readonly string[];
  } | null,
): { text: string; problem: boolean } | null {
  if (!run) return null;
  if (run.failure) return { text: run.failure, problem: true };
  if (run.status !== "done") return null;
  const parts = [
    run.itemIds.length === 0 ? "No suggestion differs from your numbers." : "",
    run.note ?? "",
  ].filter((p) => p !== "");
  return parts.length === 0 ? null : { text: parts.join(" "), problem: false };
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "May 2028" for 2028-05-31, read from the text so no time zone can move it. */
export function courseEndMonth(isoDate: string): string {
  const [year, month] = isoDate.split("-");
  return `${MONTH_NAMES[Number(month) - 1] ?? month} ${year}`;
}

/** What a group's lessons that do not fit this year come to when the course runs on: not a warning. */
export function continuesText(n: number, endsOn: string): string {
  return `${n === 1 ? "1 lesson continues" : `${n} lessons continue`} after this school year (the course ends ${courseEndMonth(endsOn)})`;
}

/** "Unit 1: Markets". A pack's code is often already "Unit 1", so the word is added only when it is missing. */
export function unitLabel(u: { code: string; title: string }): string {
  return `${/^unit\b/i.test(u.code) ? u.code : `Unit ${u.code}`}: ${u.title}`;
}
