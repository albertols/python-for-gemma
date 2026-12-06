import {
  type CourseId,
  type ExtraReason,
  type ExtraTimeRow,
  type ExtraTimeSettings,
  type IsoDate,
  listIssues,
  MAX_BUFFER,
  type SpreadSummary,
  sequence,
  spreadOf,
  TEACHER,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { AiItem, PackStore, Repos } from "../repos/ports.ts";
import type { Principal } from "../routes/require-access.ts";
import { todayOf } from "../today.ts";
import type { JobContext } from "./ai-jobs.ts";
import {
  courseOrThrow,
  extraSettingsOf,
  groupsOf,
  loadPlanInputs,
} from "./plan-inputs.ts";
import { provenanceOf, reviewItem } from "./review-item.ts";

/** The AI item kind of Claude's draft of the list (skill `planner-rank-extra-time`, handler in rank-extra-time.ts). */
export const EXTRA_TIME_KIND = "extra-time-list";

export const MAX_NOTE_CHARACTERS = 200;

/** Why the spread, and Claude's draft of the list, are refused for any board but IAL. */
export const IAL_ONLY =
  "In this version extra time is spread for IAL courses only.";

/** A row of the list with the words the screen needs. */
export interface ExtraTimeRowView extends ExtraTimeRow {
  title: string;
  /** "C28" when the item links one pack chapter, else its title. */
  label: string;
}

export interface ExtraTimeView {
  settings: ExtraTimeSettings;
  /** Whether the spread can be switched on: for IAL courses only in this version. */
  switchable: boolean;
  locked: { rows: ExtraTimeRowView[]; lockedAt: string } | null;
  draft: {
    itemId: string | null;
    runId: string | null;
    rows: ExtraTimeRowView[];
    edited: boolean;
    note: string | null;
  } | null;
  /** What a plan made today on the head spreads; null until the course can be planned. */
  spread: SpreadSummary | null;
}

/** What she sends for one row: never provenance, never reasons. */
export interface DraftRowInput {
  itemId: string;
  priority: 1 | 2 | 3;
  cap: 1 | 2;
  note: string | null;
}

/**
 * What an `extra-time-list` item holds (`extraTimeHandler.toItems` makes it, and its
 * `apply` reads the reviewed copy): rows whose reasons point at pages by url, which
 * the item's own `sources` say were opened or not.
 */
export interface ExtraTimeItemData {
  rows: {
    itemId: string;
    priority: 1 | 2 | 3;
    cap: 1 | 2;
    note?: string | null;
    reasons: {
      kind: ExtraReason["kind"];
      text: string;
      sourceUrls: string[];
    }[];
  }[];
}

/** The rows of Claude's draft, as the list holds them: `ai` provenance, reasons with their sources. */
function aiRows(repos: Repos, item: AiItem): ExtraTimeRow[] {
  const data = item.data as ExtraTimeItemData;
  const provenance = provenanceOf({ repos }, item);
  const opened = new Map(item.sources.map((s) => [s.url, s]));
  return data.rows.map((r) => ({
    itemId: r.itemId,
    priority: r.priority,
    cap: r.cap,
    note: r.note ?? null,
    provenance,
    reasons: r.reasons.map((x) => ({
      kind: x.kind,
      text: x.text,
      sources: x.sourceUrls.map(
        (url) => opened.get(url) ?? { url, title: null, opened: false },
      ),
    })),
  }));
}

/** What goes to `reviewItem` when she edited the draft: the rows in the item's own shape. */
function itemData(rows: readonly ExtraTimeRow[]): ExtraTimeItemData {
  return {
    rows: rows.map((r) => ({
      itemId: r.itemId,
      priority: r.priority,
      cap: r.cap,
      note: r.note,
      reasons: r.reasons.map((x) => ({
        kind: x.kind,
        text: x.text,
        sourceUrls: x.sources.map((s) => s.url),
      })),
    })),
  };
}

/** The newest suggested draft Claude made for the course, or null. */
function newestSuggestion(repos: Repos, courseId: CourseId): AiItem | null {
  let best: { item: AiItem; at: string } | null = null;
  for (const item of repos.ai.listItems({ review: "suggested" })) {
    if (item.kind !== EXTRA_TIME_KIND || item.courseId !== courseId) continue;
    const at = repos.ai.getRun(item.runId)?.startedAt ?? "";
    if (best === null || at >= best.at) best = { item, at };
  }
  return best?.item ?? null;
}

interface Draft {
  item: AiItem | null;
  rows: ExtraTimeRow[];
  edited: boolean;
}

/**
 * The draft is the newest suggested item, with her edits when her draft row is
 * of that item. With no such item it is her own draft row alone, a list she built.
 */
function currentDraft(repos: Repos, courseId: CourseId): Draft | null {
  const item = newestSuggestion(repos, courseId);
  const stored = repos.extraTime.list(courseId, "draft");
  if (item === null)
    return stored !== null && stored.itemId === null
      ? { item: null, rows: stored.rows, edited: true }
      : null;
  if (stored !== null && stored.itemId === item.id)
    return { item, rows: stored.rows, edited: true };
  return { item, rows: aiRows(repos, item), edited: false };
}

/** Titles and labels of the scheme's items; the label is "C28" when an item links one chapter of the locked pack. */
function viewer(repos: Repos, packs: PackStore | null, courseId: CourseId) {
  const chapters = new Map(
    (packs?.locked(courseId)?.chapters ?? []).map((c) => [c.id, c.number]),
  );
  const items = new Map(repos.scheme.items(courseId).map((i) => [i.id, i]));
  return (rows: readonly ExtraTimeRow[]): ExtraTimeRowView[] =>
    rows.map((r) => {
      const item = items.get(r.itemId);
      const title = item?.title ?? r.itemId;
      const only = item?.packRefs.length === 1 ? item.packRefs[0] : undefined;
      const number = only === undefined ? undefined : chapters.get(only);
      return {
        ...r,
        title,
        label: number === undefined ? title : `C${number}`,
      };
    });
}

function draftView(
  repos: Repos,
  packs: PackStore | null,
  courseId: CourseId,
): ExtraTimeView["draft"] {
  const draft = currentDraft(repos, courseId);
  if (draft === null) return null;
  const run = draft.item ? repos.ai.getRun(draft.item.runId) : null;
  return {
    itemId: draft.item?.id ?? null,
    runId: run?.id ?? null,
    rows: viewer(repos, packs, courseId)(draft.rows),
    edited: draft.edited,
    note: run?.note ?? null,
  };
}

export function extraTimeView(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): ExtraTimeView {
  const course = courseOrThrow(repos, courseId);
  const locked = repos.extraTime.list(courseId, "locked");
  const placed = new Set(repos.facts.positions(courseId).map((p) => p.groupId));
  const canPlan =
    packs.locked(courseId) !== null &&
    groupsOf(repos, courseId).every((g) => placed.has(g.id));
  return {
    settings: extraSettingsOf(repos, course),
    switchable: course.board === "IAL",
    locked:
      locked === null
        ? null
        : {
            rows: viewer(repos, packs, courseId)(locked.rows),
            lockedAt: locked.savedAt,
          },
    draft: draftView(repos, packs, courseId),
    spread: canPlan
      ? spreadOf(sequence(loadPlanInputs(repos, packs, courseId, today)))
      : null,
  };
}

/** Stores her buffer and the on/off switch, or refuses with one sentence for each fault (422). */
export function saveExtraSettings(
  repos: Repos,
  courseId: CourseId,
  input: Omit<ExtraTimeSettings, "courseId">,
): ExtraTimeSettings {
  const course = courseOrThrow(repos, courseId);
  const issues: string[] = [];
  if (
    !Number.isInteger(input.buffer) ||
    input.buffer < 0 ||
    input.buffer > MAX_BUFFER
  )
    issues.push(`The buffer is 0 to ${MAX_BUFFER} spare lessons per group.`);
  if (input.enabled && course.board !== "IAL") issues.push(IAL_ONLY);
  if (issues.length > 0)
    throw new ApiError(
      422,
      "invalid-settings",
      "The settings were not saved.",
      issues,
    );
  const settings: ExtraTimeSettings = { ...input, courseId };
  repos.extraTime.saveSettings(settings);
  return settings;
}

/**
 * Stores her edits of the draft. The server builds the rows: a chapter that is in
 * Claude's draft keeps its reasons and its `ai` provenance, a chapter she added is
 * hers with no reasons, and she never sends either. 422 with one sentence per fault.
 * `packs` only makes the labels of the rows it returns.
 */
export function saveExtraDraft(
  repos: Repos,
  courseId: CourseId,
  rows: readonly DraftRowInput[],
  now: Date,
  packs: PackStore | null = null,
): ExtraTimeView["draft"] {
  courseOrThrow(repos, courseId);
  const item = newestSuggestion(repos, courseId);
  const theirs = new Map(
    (item === null ? [] : aiRows(repos, item)).map((r) => [r.itemId, r]),
  );
  const built: ExtraTimeRow[] = rows.map((r) => {
    const ai = theirs.get(r.itemId);
    const note = r.note?.trim() ?? "";
    return {
      itemId: r.itemId,
      priority: r.priority,
      cap: r.cap,
      reasons: ai?.reasons ?? [],
      note: note === "" ? null : note,
      provenance: ai?.provenance ?? TEACHER,
    };
  });
  const issues = listIssues(built, repos.scheme.items(courseId));
  if (built.some((r) => (r.note ?? "").length > MAX_NOTE_CHARACTERS))
    issues.push(`Her note is at most ${MAX_NOTE_CHARACTERS} characters.`);
  if (issues.length > 0)
    throw new ApiError(422, "invalid-list", "The list was not saved.", issues);
  repos.extraTime.saveList({
    courseId,
    state: "draft",
    itemId: item?.id ?? null,
    rows: built,
    savedAt: now.toISOString(),
  });
  return draftView(repos, packs, courseId);
}

/**
 * Locks the draft. With Claude's draft behind it, she reviews that item (accepted, or
 * edited with her rows) and its handler (`extraTimeHandler.apply`) writes the locked list,
 * rejects older drafts and drops the draft row. With no AI item, the locked list is written
 * here and the draft row goes here. 409 when there is no draft; 422 with the list's faults.
 */
export async function lockExtraTime(
  ctx: JobContext,
  principal: Principal,
  packs: PackStore,
  courseId: CourseId,
): Promise<ExtraTimeView> {
  const { repos } = ctx;
  courseOrThrow(repos, courseId);
  const draft = currentDraft(repos, courseId);
  if (draft === null)
    throw new ApiError(409, "no-draft", "There is no draft list to lock.");
  const issues = listIssues(draft.rows, repos.scheme.items(courseId));
  if (issues.length > 0)
    throw new ApiError(422, "invalid-list", "The list was not locked.", issues);
  if (draft.item !== null)
    await reviewItem(
      ctx,
      principal,
      draft.item.id,
      draft.edited
        ? { state: "edited", data: itemData(draft.rows) }
        : { state: "accepted" },
    );
  else
    repos.transaction(() => {
      repos.extraTime.saveList({
        courseId,
        state: "locked",
        itemId: null,
        rows: draft.rows,
        savedAt: ctx.now().toISOString(),
      });
      repos.extraTime.dropList(courseId, "draft");
    });
  return extraTimeView(repos, packs, courseId, todayOf(ctx.config, ctx.now()));
}
