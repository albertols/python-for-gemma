import { type HlPrerequisitesOutput, hlPrerequisites } from "@planner/ai";
import {
  type CourseId,
  type Provenance,
  type ReviewState,
  type SowItem,
  TEACHER,
  validateScheme,
} from "@planner/domain";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import {
  type AiItem,
  type AiRun,
  type ItemHandler,
  type JobContext,
  registerItemHandler,
  startJob,
} from "./ai-jobs.ts";
import { courseOrThrow, groupsOf } from "./plan-inputs.ts";
import { provenanceOf } from "./review-item.ts";

const SKILL = hlPrerequisites.id;

/** The AI item of one HL topic's suggested prerequisites. */
export const HL_MAP_KIND = "hl-prerequisites";

export const MAP_LOCKED =
  "The HL prerequisite map is locked. Unlock it first to change what a topic needs.";
const NO_HL_TOPICS =
  "There are no HL topics in this scheme yet, so there is nothing to map. Mark the HL-only topics in the scheme of work first.";
const NOT_SAVED = "The prerequisites were not saved.";

/** What an `hl-prerequisites` item holds: the HL topic, what Claude says it needs first, and why. */
export interface HlMapItemData {
  hlItemId: string;
  title: string;
  prerequisiteItemIds: string[];
  reason: string;
}

/** A topic as the map shows it and the model is sent it: id, syllabus code ("" when none), title. */
export interface MapTopic {
  id: string;
  code: string;
  title: string;
}

/** The newest suggestion for one HL topic, whatever she did with it. */
export interface HlMapSuggestion {
  /** The AI item, for the review route. */
  id: string;
  review: ReviewState;
  prerequisiteItemIds: string[];
  reason: string | null;
  provenance: Provenance;
}

export interface HlMapTopic extends MapTopic {
  prerequisites: string[];
  /** Who set the prerequisites; null when they are hers or the import's. */
  prerequisitesProvenance: Provenance | null;
  suggestion: HlMapSuggestion | null;
  /**
   * Whether she has answered for this topic: she set its prerequisites (an empty list too), or
   * she accepted or edited Claude's suggestion, and no newer suggestion waits. A topic added
   * after the map, or one whose suggestion she rejected, is not reviewed yet.
   */
  reviewed: boolean;
}

/** GET /api/hl-map/{courseId}. */
export interface HlMapView {
  courseId: CourseId;
  /** The course's HL groups, by id; empty for a course without one. */
  hlGroups: string[];
  /** When she locked the map; null when it is not locked. */
  lockedAt: string | null;
  /** The HL topics in her order. */
  topics: HlMapTopic[];
  /** What a prerequisite may name: the core topics, in her order. */
  coreItems: MapTopic[];
  /**
   * What still waits for her before the lock: each topic on the map not reviewed yet (this
   * includes a topic with a suggestion waiting), plus every waiting suggestion for a topic no
   * longer on the map (she reviews that one in the AI activity). The lock needs 0.
   */
  waiting: number;
}

// ---- which topics ----

const isTopic = (i: SowItem) => i.kind !== "assessment";
const hlTopicsOf = (items: readonly SowItem[]) =>
  items.filter((i) => i.track === "hl" && isTopic(i));
/** The same rule as validateScheme: a prerequisite is a core topic that is not an assessment. */
const coreTopicsOf = (items: readonly SowItem[]) =>
  items.filter((i) => i.track === "core" && isTopic(i));

/** A topic's syllabus code: the number of the first locked-pack chapter it links to, else "". */
function codes(packs: PackStore, courseId: CourseId): (i: SowItem) => string {
  const numbers = new Map(
    (packs.locked(courseId)?.chapters ?? []).map((c) => [c.id, c.number]),
  );
  return (i) =>
    i.packRefs.map((r) => numbers.get(r)).find((n) => n !== undefined) ?? "";
}

const topicOf =
  (code: (i: SowItem) => string) =>
  (i: SowItem): MapTopic => ({ id: i.id, code: code(i), title: i.title });

/** The newest map suggestion of the course for each topic (items are listed in the order stored). */
function newestSuggestions(
  repos: Repos,
  courseId: CourseId,
): Map<string, AiItem> {
  const newest = new Map<string, AiItem>();
  for (const item of repos.ai.listItems())
    if (item.kind === HL_MAP_KIND && item.courseId === courseId)
      newest.set(item.target, item);
  return newest;
}

/** The course's map suggestions still waiting for her, whatever topic they are for. */
function pendingOf(repos: Repos, courseId: CourseId): AiItem[] {
  return repos.ai
    .listItems({ review: "suggested" })
    .filter((i) => i.kind === HL_MAP_KIND && i.courseId === courseId);
}

/** Reviewed: hers (any list, even empty) or an accepted or edited suggestion, with none newer waiting. */
function isReviewed(item: SowItem, newest: AiItem | undefined): boolean {
  if (newest?.review === "suggested") return false;
  const p = item.prerequisitesProvenance;
  if (p?.origin === "teacher") return true;
  return (
    p?.origin === "ai" &&
    (p.ai?.review === "accepted" || p.ai?.review === "edited")
  );
}

const isData = (d: unknown): d is Partial<HlMapItemData> =>
  typeof d === "object" && d !== null;

/** The HL topics not reviewed yet, and how many waiting suggestions are for a topic off the map. */
function whatWaits(repos: Repos, courseId: CourseId) {
  const newest = newestSuggestions(repos, courseId);
  const hl = hlTopicsOf(repos.scheme.items(courseId));
  const onMap = new Set(hl.map((i) => i.id));
  return {
    topics: hl.filter((i) => !isReviewed(i, newest.get(i.id))),
    offMap: pendingOf(repos, courseId).filter((i) => !onMap.has(i.target))
      .length,
  };
}

// ---- the view ----

export function hlMapView(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
): HlMapView {
  courseOrThrow(repos, courseId);
  const items = repos.scheme.items(courseId);
  const code = codes(packs, courseId);
  const newest = newestSuggestions(repos, courseId);
  const topics = hlTopicsOf(items).map((i): HlMapTopic => {
    const item = newest.get(i.id);
    const d = item && isData(item.data) ? item.data : {};
    return {
      ...topicOf(code)(i),
      prerequisites: i.prerequisites,
      prerequisitesProvenance: i.prerequisitesProvenance ?? null,
      reviewed: isReviewed(i, item),
      suggestion: item
        ? {
            id: item.id,
            review: item.review,
            prerequisiteItemIds: Array.isArray(d.prerequisiteItemIds)
              ? d.prerequisiteItemIds.filter((p) => typeof p === "string")
              : [],
            reason: typeof d.reason === "string" ? d.reason : null,
            provenance: provenanceOf({ repos }, item),
          }
        : null,
    };
  });
  return {
    courseId,
    hlGroups: groupsOf(repos, courseId)
      .filter((g) => g.track === "hl")
      .map((g) => g.id),
    lockedAt: repos.scheme.hlMapLockedAt(courseId),
    topics,
    coreItems: coreTopicsOf(items).map(topicOf(code)),
    waiting:
      topics.filter((t) => !t.reviewed).length +
      whatWaits(repos, courseId).offMap,
  };
}

// ---- the lock ----

function refuseWhileLocked(repos: Repos, courseId: CourseId): void {
  if (repos.scheme.hlMapLockedAt(courseId) !== null)
    throw new ApiError(409, "map-locked", MAP_LOCKED);
}

/**
 * Locks the map. Refused (409) while a topic is not reviewed or a suggestion waits for her
 * review; the message names the topics. Locking twice keeps the first time.
 */
export function lockHlMap(repos: Repos, courseId: CourseId, now: Date): void {
  courseOrThrow(repos, courseId);
  const { topics, offMap } = whatWaits(repos, courseId);
  const waiting = topics.length + offMap;
  if (waiting > 0) {
    const names = topics.map((t) => t.title);
    throw new ApiError(
      409,
      "unreviewed",
      `Review every topic before you lock the map: ${waiting === 1 ? "1 is" : `${waiting} are`} waiting${names.length > 0 ? ` (${names.join(", ")})` : ""}.`,
    );
  }
  repos.scheme.lockHlMap(courseId, now.toISOString());
}

/** Unlocks the map: it can be edited again. The screen asks her to confirm first. */
export function unlockHlMap(repos: Repos, courseId: CourseId): void {
  courseOrThrow(repos, courseId);
  repos.scheme.unlockHlMap(courseId);
}

// ---- changing prerequisites ----

const setKey = (ids: readonly string[]) => [...ids].sort().join("\u0000");

/** The ids of items whose prerequisites differ between two versions of a scheme (an item missing has none). */
export function prerequisitesChanged(
  before: readonly SowItem[],
  after: readonly SowItem[],
): string[] {
  const was = new Map(before.map((i) => [i.id, setKey(i.prerequisites)]));
  const now = new Map(after.map((i) => [i.id, setKey(i.prerequisites)]));
  return [...new Set([...was.keys(), ...now.keys()])].filter(
    (id) => (was.get(id) ?? "") !== (now.get(id) ?? ""),
  );
}

function withPrerequisites(
  item: SowItem,
  prerequisites: string[],
  provenance: Provenance | undefined,
): SowItem {
  const { prerequisitesProvenance: _dropped, ...rest } = item;
  return provenance === undefined
    ? { ...rest, prerequisites }
    : { ...rest, prerequisites, prerequisitesProvenance: provenance };
}

/**
 * Who set each item's prerequisites, decided on the server for a scheme save: an item whose
 * prerequisites did not change keeps what is stored; one whose prerequisites changed (or a new
 * item) carries none, which means hers or the import's. The browser never sets it.
 */
export function carryPrerequisitesProvenance(
  before: readonly SowItem[],
  after: readonly SowItem[],
): SowItem[] {
  const stored = new Map(before.map((i) => [i.id, i]));
  return after.map((i) => {
    const was = stored.get(i.id);
    const keep =
      was !== undefined && setKey(was.prerequisites) === setKey(i.prerequisites)
        ? was.prerequisitesProvenance
        : undefined;
    if (keep === i.prerequisitesProvenance) return i;
    return withPrerequisites(i, i.prerequisites, keep);
  });
}

/** Refused (409) when the map is locked and the save changes any prerequisite. Called by saveScheme. */
export function refusePrerequisiteChangeWhileLocked(
  repos: Repos,
  courseId: CourseId,
  items: readonly SowItem[],
): void {
  if (prerequisitesChanged(repos.scheme.items(courseId), items).length > 0)
    refuseWhileLocked(repos, courseId);
}

/**
 * Stores one topic's new prerequisites with their provenance. The scheme's own rules decide
 * (validateScheme): a prerequisite that is not a core topic, or a loop, is refused (422) with
 * its sentence, and nothing is stored. Only problems this change makes are reported.
 */
function storePrerequisites(
  repos: Repos,
  courseId: CourseId,
  itemId: string,
  prerequisites: readonly string[],
  provenance: Provenance,
  also: () => void = () => {},
): void {
  const items = repos.scheme.items(courseId);
  const ids = [...new Set(prerequisites)];
  const next = items.map((i) =>
    i.id === itemId ? withPrerequisites(i, ids, provenance) : i,
  );
  const known = new Set(validateScheme(items));
  const issues = validateScheme(next).filter((s) => !known.has(s));
  if (issues.length > 0)
    throw new ApiError(422, "invalid-map", NOT_SAVED, issues);
  repos.transaction(() => {
    repos.scheme.replace(courseId, next, repos.scheme.overrides(courseId));
    also();
  });
}

/** Her own edit of one HL topic's prerequisites (PUT /api/hl-map/{courseId}/{itemId}). */
export function saveHlPrerequisites(
  repos: Repos,
  courseId: CourseId,
  itemId: string,
  prerequisites: readonly string[],
): void {
  courseOrThrow(repos, courseId);
  refuseWhileLocked(repos, courseId);
  const item = repos.scheme.items(courseId).find((i) => i.id === itemId);
  if (!item)
    throw new ApiError(
      404,
      "not-found",
      `There is no topic "${itemId}" in this scheme.`,
    );
  if (item.track !== "hl" || !isTopic(item))
    throw new ApiError(
      422,
      "not-hl",
      `"${item.title}" is not an HL topic, so it has no place on the map.`,
    );
  storePrerequisites(repos, courseId, itemId, prerequisites, TEACHER);
}

// ---- asking Claude ----

/** The course's HL topics, or a refusal: no such course (404), a locked map (409), no HL topic (422). */
function requireMappable(repos: Repos, courseId: CourseId): SowItem[] {
  courseOrThrow(repos, courseId);
  refuseWhileLocked(repos, courseId);
  const items = repos.scheme.items(courseId);
  if (hlTopicsOf(items).length === 0)
    throw new ApiError(422, "no-hl-topics", NO_HL_TOPICS);
  return items;
}

/** The checks the propose route makes before it asks whether the AI can run. */
export function checkMappable(repos: Repos, courseId: CourseId): void {
  requireMappable(repos, courseId);
}

/**
 * Asks Claude which core topics each HL topic needs first. The model is sent each topic's id,
 * syllabus code and title, nothing else: no counts, dates, notes, groups or course. The course
 * id rides in the input for `toItems`; the skill's input schema drops it before the model sees
 * anything. Nothing in the scheme changes until she reviews a suggestion.
 */
export function proposeHlMap(
  ctx: JobContext,
  packs: PackStore,
  courseId: CourseId,
): AiRun {
  const items = requireMappable(ctx.repos, courseId);
  const topic = topicOf(codes(packs, courseId));
  return startJob(ctx, {
    skillId: SKILL,
    input: {
      courseId,
      hlItems: hlTopicsOf(items).map(topic),
      coreItems: coreTopicsOf(items).map(topic),
    },
    text: null,
    attachments: [],
  });
}

interface SentInput {
  courseId?: unknown;
  hlItems?: MapTopic[];
  coreItems?: MapTopic[];
}

/**
 * The links worth her review and what was left out: a link for a topic she was not sent as HL
 * or one already linked (the first stays), and each prerequisite that is not a core topic she
 * was sent. A prerequisite named twice is kept once.
 */
function sift(output: unknown, input: unknown) {
  const { links } = output as HlPrerequisitesOutput;
  const sent = (input ?? {}) as SentInput;
  const hl = new Map((sent.hlItems ?? []).map((t) => [t.id, t]));
  const core = new Set((sent.coreItems ?? []).map((t) => t.id));
  const seen = new Set<string>();
  const kept: HlMapItemData[] = [];
  const left = { links: 0, names: 0 };
  for (const link of links) {
    const topic = hl.get(link.hlItemId);
    if (!topic || seen.has(link.hlItemId)) {
      left.links++;
      continue;
    }
    seen.add(link.hlItemId);
    const ids: string[] = [];
    for (const p of link.prerequisiteItemIds)
      if (!core.has(p)) left.names++;
      else if (!ids.includes(p)) ids.push(p);
    kept.push({
      hlItemId: link.hlItemId,
      title: topic.title,
      prerequisiteItemIds: ids,
      reason: link.reason,
    });
  }
  const missing = [...hl.keys()].filter((id) => !seen.has(id)).length;
  return { kept, left, missing };
}

const counted = (n: number, one: string, many: string): string | null =>
  n === 0 ? null : n === 1 ? one : many.replace("{n}", String(n));

const reviewed = z.object({
  prerequisiteItemIds: z.array(z.string().min(1)),
});

/** One item per HL topic; accepting or editing one writes that topic's prerequisites with AI provenance. */
export const hlMapHandler: ItemHandler = {
  kind: HL_MAP_KIND,
  resource: "scheme-of-work",
  toItems(output, input) {
    const { courseId } = (input ?? {}) as SentInput;
    if (typeof courseId !== "string")
      throw new Error("The map does not say which course it is for");
    return sift(output, input).kept.map((data) => ({
      target: data.hlItemId,
      courseId: courseId as CourseId,
      data,
    }));
  },
  /**
   * A new map replaces the course's older suggestions still waiting: they are set aside as
   * rejected, in the transaction that stores the new ones, and the new run's note counts them.
   */
  onStored(repos, run, made) {
    const courses = new Set(
      made.flatMap((m) => (m.courseId === null ? [] : [m.courseId])),
    );
    let setAside = 0;
    for (const courseId of courses)
      for (const old of pendingOf(repos, courseId))
        if (
          old.runId !== run.id &&
          repos.ai.claimReview(old.id, "rejected", run.at, undefined)
        )
          setAside++;
    return counted(
      setAside,
      "1 older suggestion was set aside: this map replaced it.",
      "{n} older suggestions were set aside: this map replaced them.",
    );
  },
  report(output, input) {
    const { left, missing } = sift(output, input);
    const sentences = [
      counted(
        left.names,
        "1 prerequisite was left out: it is not a core topic of this scheme.",
        "{n} prerequisites were left out: they are not core topics of this scheme.",
      ),
      counted(
        left.links,
        "1 suggestion was left out: it was not for an HL topic of this scheme, or repeated one.",
        "{n} suggestions were left out: they were not for an HL topic of this scheme, or repeated one.",
      ),
      counted(
        missing,
        "1 HL topic got no suggestion.",
        "{n} HL topics got no suggestion.",
      ),
    ].filter((s) => s !== null);
    return sentences.length === 0 ? null : sentences.join(" ");
  },
  /**
   * Writes the topic's prerequisites: Claude's list when accepted, hers when edited, with the
   * run's provenance and her review state. The topic comes from the item as the run stored it
   * (an edit cannot move the suggestion to another topic). Refused while the map is locked, and
   * by the scheme's rules (a loop is named). Her other waiting suggestions for the topic are
   * set aside as rejected: this one decided it.
   */
  async apply(item, ctx, original) {
    if (item.courseId === null)
      throw new ApiError(
        422,
        "no-course",
        "This suggestion does not say which course it is for, so it cannot be applied.",
      );
    const courseId = item.courseId;
    const { repos } = ctx;
    refuseWhileLocked(repos, courseId);
    const data = reviewed.safeParse(item.data);
    if (!data.success)
      throw new ApiError(422, "invalid-map", NOT_SAVED, [
        "Each prerequisite is the id of a core topic.",
      ]);
    const target = original.target;
    if (!repos.scheme.items(courseId).some((i) => i.id === target))
      throw new ApiError(
        422,
        "no-such-item",
        "This topic is not in the scheme any more, so its prerequisites cannot be set.",
      );
    const at = ctx.now().toISOString();
    storePrerequisites(
      repos,
      courseId,
      target,
      data.data.prerequisiteItemIds,
      provenanceOf(ctx, item),
      () => {
        for (const other of repos.ai.listItems({ review: "suggested" }))
          if (
            other.kind === HL_MAP_KIND &&
            other.courseId === courseId &&
            other.target === target &&
            other.id !== item.id
          )
            repos.ai.claimReview(other.id, "rejected", at, undefined);
      },
    );
  },
};

/** Makes this the handler for reviews of the map's suggestions. Called where the app is built. */
export function registerHlMapHandler(): void {
  registerItemHandler(SKILL, hlMapHandler);
}
