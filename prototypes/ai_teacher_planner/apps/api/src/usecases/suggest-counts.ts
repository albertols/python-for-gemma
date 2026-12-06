import type { SuggestLessonCountsOutput } from "@planner/ai";
import type { CourseId, SowItem } from "@planner/domain";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { PackStore } from "../repos/ports.ts";
import {
  type AiRun,
  type ItemHandler,
  type JobContext,
  OutputRefused,
  registerItemHandler,
  startJob,
} from "./ai-jobs.ts";
import { courseOrThrow, groupsOf, requireLockedPack } from "./plan-inputs.ts";
import { provenanceOf } from "./review-item.ts";
import { splitIsValid, totalKey } from "./split-unit-totals.ts";

const SKILL = "planner-suggest-lesson-counts" as const;

/** A chapter has 1 to 99 lessons. */
export const MIN_LESSONS = 1;
export const MAX_LESSONS = 99;

/**
 * Asks the model how many lessons each chapter of the course needs. Only titles, counts and
 * unit ids are sent: no dates, group names, notes, assessments or file names. Nothing in the
 * scheme changes until she reviews a suggestion. The course id and the unit names travel in
 * the input for the items and the failure sentence; the skill's own input schema drops them
 * before the model sees anything.
 *
 * A topic's `unitId` is the key its lessons count under: its pack unit for a core topic, the
 * unit's HL total ("u1:hl") for an HL topic, so each track keeps its own total.
 * "differences" sends every teaching item, with each total as the sum of her counts.
 * "split" sends the teaching items linked to a unit, with the totals she typed for them
 * (a count of 0, "not set", is sent as null); it is refused (422) when one of those totals
 * is missing.
 */
export function suggestCounts(
  ctx: JobContext,
  packs: PackStore,
  courseId: CourseId,
  mode: "differences" | "split" = "differences",
): AiRun {
  const course = courseOrThrow(ctx.repos, courseId);
  requireLockedPack(packs, courseId);
  const pack = packs.locked(courseId);
  const unitOfChapter = new Map(
    (pack?.chapters ?? []).map((c) => [c.id, c.unitId]),
  );
  // each unit's HL-only topics have their own total, named after the HL groups
  const hlGroups = groupsOf(ctx.repos, courseId)
    .filter((g) => g.track === "hl")
    .map((g) => g.id);
  const hlName = hlGroups.length > 0 ? hlGroups.join(" and ") : "HL";
  const unitNames = Object.fromEntries(
    (pack?.units ?? []).flatMap((u) => [
      [u.id, u.title],
      [totalKey(u.id, "hl"), `${u.title}, ${hlName} only`],
    ]),
  );
  const unitOf = (i: SowItem) => {
    const unitId = i.packRefs.map((r) => unitOfChapter.get(r)).find(Boolean);
    return unitId === undefined ? null : totalKey(unitId, i.track);
  };
  const teaching = ctx.repos.scheme
    .items(courseId)
    .filter((i) => i.kind === "teaching");
  const sent = mode === "split" ? teaching.filter((i) => unitOf(i)) : teaching;
  let unitTotals: { unitId: string; lessons: number }[];
  if (mode === "split") {
    const stored = ctx.repos.scheme.unitTotals(courseId);
    const units = [...new Set(sent.map((i) => unitOf(i) as string))];
    const missing = units.filter((u) => !Object.hasOwn(stored, u));
    if (missing.length > 0)
      throw new ApiError(
        422,
        "unit-totals-needed",
        `Type the lessons for each unit before splitting them: ${missing.map((u) => `"${unitNames[u] ?? u}"`).join(", ")}.`,
      );
    unitTotals = units.map((unitId) => ({
      unitId,
      lessons: stored[unitId] as number,
    }));
  } else {
    const totals = new Map<string, number>();
    for (const i of teaching) {
      const unitId = unitOf(i) ?? "none";
      totals.set(unitId, (totals.get(unitId) ?? 0) + i.lessons);
    }
    unitTotals = [...totals].map(([unitId, lessons]) => ({ unitId, lessons }));
  }
  return startJob(ctx, {
    skillId: SKILL,
    input: {
      courseId,
      courseTitle: course.title,
      mode,
      unitNames,
      items: sent.map((i) => ({
        id: i.id,
        title: i.title,
        lessons: mode === "split" && i.lessons === 0 ? null : i.lessons,
        unitId: unitOf(i),
      })),
      unitTotals,
    },
    text: null,
    attachments: [],
  });
}

interface SentInput {
  courseId?: unknown;
  mode?: unknown;
  unitNames?: Record<string, string>;
  items?: {
    id: string;
    title: string;
    lessons: number | null;
    unitId?: string | null;
  }[];
  unitTotals?: { unitId: string; lessons: number }[];
}

/** In split mode, the first reason the split cannot be used, as the run's failure sentence; null when it can. */
function splitRefusal(output: unknown, input: unknown): string | null {
  const sent = (input ?? {}) as SentInput;
  if (sent.mode !== "split") return null;
  const { suggestions } = output as SuggestLessonCountsOutput;
  const items = sent.items ?? [];
  const unitOf = new Map(items.map((i) => [i.id, i.unitId ?? "none"]));
  const [problem] = splitIsValid(
    suggestions,
    items,
    Object.fromEntries(
      (sent.unitTotals ?? []).map((t) => [t.unitId, t.lessons]),
    ),
    (itemId) => unitOf.get(itemId) ?? "none",
    (unitId) => `"${sent.unitNames?.[unitId] ?? unitId}"`,
  );
  return problem === undefined ? null : `${problem} Nothing was saved.`;
}

/** The suggestions worth a review (the item exists, her number differs, first mention only), and how many were left out. */
function sift(output: unknown, input: unknown) {
  const { suggestions } = output as SuggestLessonCountsOutput;
  const sent = (input ?? {}) as SentInput;
  const seen = new Set<string>();
  const kept: {
    s: (typeof suggestions)[number];
    title: string;
    from: number;
  }[] = [];
  let dropped = 0;
  for (const s of suggestions) {
    const was = sent.items?.find((i) => i.id === s.itemId);
    if (!was || seen.has(s.itemId)) {
      dropped++;
      continue;
    }
    seen.add(s.itemId);
    // in split mode a count she has not set is sent as null: it is 0 in her scheme
    const from = was.lessons ?? 0;
    if (from !== s.lessons) kept.push({ s, title: was.title, from });
  }
  return { kept, dropped };
}

const countData = z.object({
  to: z.number().int().min(MIN_LESSONS).max(MAX_LESSONS),
});

/** Lesson counts: each suggestion that differs from her number is an item; accepting one writes the count. */
export const lessonCountHandler: ItemHandler = {
  kind: "lesson-count",
  resource: "scheme-of-work",
  toItems(output, input) {
    const refused = splitRefusal(output, input);
    if (refused !== null) throw new OutputRefused(refused);
    const given = (input ?? {}) as SentInput;
    const courseId =
      typeof given.courseId === "string" ? (given.courseId as CourseId) : null;
    return sift(output, input).kept.map(({ s, title, from }) => ({
      target: s.itemId,
      courseId,
      data: {
        itemId: s.itemId,
        title,
        from,
        to: s.lessons,
        reason: s.reason,
        tricky: s.tricky,
      },
    }));
  },
  report(output, input) {
    const { dropped } = sift(output, input);
    if (dropped === 0) return null;
    return dropped === 1
      ? "1 suggestion was left out: it did not match a chapter of this scheme."
      : `${dropped} suggestions were left out: they did not match a chapter of this scheme.`;
  },
  async apply(item, ctx, original) {
    if (item.courseId === null)
      throw new ApiError(
        422,
        "no-course",
        "This suggestion does not say which course it is for, so it cannot be applied.",
      );
    const count = countData.safeParse(item.data);
    if (!count.success)
      throw new ApiError(
        422,
        "invalid-count",
        `A lesson count is a whole number from ${MIN_LESSONS} to ${MAX_LESSONS}.`,
      );
    const { repos } = ctx;
    const items = repos.scheme.items(item.courseId);
    const target = items.find((i) => i.id === item.target);
    if (!target || target.kind === "assessment")
      throw new ApiError(
        422,
        "no-such-item",
        "This chapter is not in the scheme any more, so its count cannot be changed.",
      );
    // a suggestion made against another number must never overwrite her newer one
    // from the stored suggestion: an edit's body can say anything
    const was = (original.data as { from?: unknown } | null)?.from;
    if (was !== target.lessons)
      throw new ApiError(
        409,
        "stale-count",
        "The scheme changed since this suggestion. Ask again.",
      );
    const provenance = provenanceOf(ctx, item);
    repos.scheme.replace(
      item.courseId,
      items.map((i) =>
        i.id === target.id ? { ...i, lessons: count.data.to, provenance } : i,
      ),
      repos.scheme.overrides(item.courseId),
    );
  },
};

/** Makes this the handler for reviews of lesson-count suggestions. Called once where the app is built. */
export function registerLessonCountHandler(): void {
  registerItemHandler(SKILL, lessonCountHandler);
}
