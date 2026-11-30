import {
  buildSlots,
  type Disruption,
  type DisruptionInput,
  disruptionsOf,
  type IsoDate,
  type Period,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { Repos, StoredDisruption } from "../repos/ports.ts";
import { loadPlanning } from "./planning.ts";

export type { DisruptionInput } from "@planner/domain";

export const NO_LESSONS = "No lessons fall in these dates";
export const MAX_REASON = 200;

export interface Hit {
  groupId: string;
  date: IsoDate;
  period: Period;
}

/** The rows a cancellation or absence would store, without ids that belong to a stored batch. Refuses what makes no sense. */
function candidates(
  repos: Repos,
  input: DisruptionInput,
  ids: () => string,
): Disruption[] {
  if (input.to < input.from)
    throw new ApiError(
      422,
      "range-backwards",
      "The last day is before the first day.",
    );
  if (input.periods !== null && input.periods.length === 0)
    throw new ApiError(
      422,
      "no-periods",
      "Choose at least one period, or All day.",
    );
  if (input.effect === "cover" && input.scope !== "teacher")
    throw new ApiError(
      422,
      "cover-needs-teacher",
      "Cover is for your own absence: choose “I was absent”.",
    );
  if (input.scope === "year" && input.yearGroup === undefined)
    throw new ApiError(422, "no-year", "Choose a year.");
  if (input.scope === "groups") {
    const chosen = [...new Set(input.groupIds ?? [])];
    if (chosen.length === 0)
      throw new ApiError(422, "no-groups", "Choose at least one group.");
    const known = new Set(repos.timetable.groups().map((g) => g.id));
    const unknown = chosen.filter((g) => !known.has(g));
    if (unknown.length > 0)
      throw new ApiError(
        422,
        "unknown-group",
        `There is no group ${unknown.join(", ")}.`,
      );
  }
  return disruptionsOf(input, ids);
}

/** The lessons these rows would cancel or put under cover, by the engine's own rule, so a preview and a save always agree. */
function lessonsHit(repos: Repos, rows: Disruption[]): Hit[] {
  const { days, timetables, groups } = loadPlanning(repos);
  return buildSlots({ days, timetables, groups, disruptions: rows })
    .filter((s) => s.status !== "open")
    .map((s) => ({ groupId: s.groupId, date: s.date, period: s.period }));
}

/** Stores nothing. The reason is not checked yet: she may still be typing it. */
export function previewDisruption(repos: Repos, input: DisruptionInput): Hit[] {
  return lessonsHit(
    repos,
    candidates(repos, input, () => "preview"),
  );
}

/**
 * The rows one entry stores, one batch. A save also checks the reason (1 to
 * 200 characters) and that at least one lesson falls in the dates; a preview
 * does not, as she may still be typing. Stores nothing: `createDisruption`
 * and a change's apply store them.
 */
export function disruptionBatch(
  repos: Repos,
  input: DisruptionInput,
  now: Date,
  check: "save" | "preview" = "save",
): StoredDisruption[] {
  const reason = input.reason;
  if (check === "save" && reason.trim() === "")
    throw new ApiError(
      422,
      "reason-empty",
      input.effect === "cover"
        ? "Say why you were away."
        : "Say why the lessons were cancelled.",
    );
  if (check === "save" && [...reason].length > MAX_REASON)
    throw new ApiError(
      422,
      "reason-too-long",
      `The reason can be at most ${MAX_REASON} characters.`,
    );
  const batchId = crypto.randomUUID();
  const createdAt = now.toISOString();
  const batch = candidates(repos, input, () => `t:${crypto.randomUUID()}`).map(
    (d): StoredDisruption => ({ ...d, batchId, createdAt }),
  );
  if (check === "save" && lessonsHit(repos, batch).length === 0)
    throw new ApiError(422, "no-lessons", NO_LESSONS);
  return batch;
}

/** Saves at once, with no preview: with a plan, the plan goes out of date and its lessons are stranded until she decides. */
export function createDisruption(
  repos: Repos,
  input: DisruptionInput,
  now: Date,
): StoredDisruption[] {
  const rows = disruptionBatch(repos, input, now);
  repos.disruptions.add(rows);
  return rows;
}

/** Every row of one stored batch, or a 404 she can read. */
export function storedBatch(repos: Repos, batchId: string): StoredDisruption[] {
  const rows = repos.disruptions.list().filter((d) => d.batchId === batchId);
  if (rows.length === 0)
    throw new ApiError(
      404,
      "no-such-batch",
      "There is no such cancellation to remove.",
    );
  return rows;
}

/** Removes one batch at once, with no preview. */
export function removeDisruption(repos: Repos, batchId: string): number {
  const removed = repos.disruptions.removeBatch(batchId);
  if (removed === 0)
    throw new ApiError(
      404,
      "no-such-batch",
      "There is no such cancellation to remove.",
    );
  return removed;
}
