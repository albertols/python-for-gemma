import {
  assessedSentence,
  type CourseId,
  type CoverageState,
  comingSentence,
  coverage,
  coverageSentence,
  coverageSummary,
  draftsOf,
  draftTitle,
  type GroupId,
  type IsoDate,
  type PackUnit,
  type SpecCoverage,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { sittingsOf } from "./assessment-calendar.ts";
import { continuesAfter } from "./course-end.ts";
import { hasUnlockedChanges } from "./packs.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";
import { loadPlanning } from "./planning.ts";
import { headsToPlan } from "./preview-change.ts";

/** One spec point for one group, with words for each sat assessment. */
export interface CoverageRow
  extends Omit<SpecCoverage, "assessedBy" | "comingAssessment"> {
  assessedBy: {
    itemId: string;
    confirmed: boolean;
    title: string;
    /** "Assessed at chapter level by {title} (you confirmed it)" or "(assumed: its lesson has passed)". */
    text: string;
  }[];
  /** The first assessment still to come that would assess the point, with "Assessment coming: {title}, 17 December"; null when none. */
  comingAssessment: {
    itemId: string;
    date: IsoDate;
    title: string;
    text: string;
  } | null;
}

/** What the coverage screen reads for one course and one group (Task 6.5 shows it). */
export interface CoverageView {
  courseId: CourseId;
  groupId: GroupId;
  /** The head revision coverage reads, the one the board shows. */
  revisionId: string;
  pack: { version: string; lockedAt: string | null; unlockedChanges: boolean };
  /** "Your pack changes are not locked yet; coverage uses the locked pack." when the draft holds corrections; else null. */
  note: string | null;
  units: PackUnit[];
  rows: CoverageRow[];
  summary: Record<CoverageState, number> & { flagged: number };
  /** "Taught 12, partly 3, not started 9, not in your scheme 1". */
  sentence: string;
  /** The title of every item a row names: her scheme's items, and the drafts from her rule. */
  titles: Record<string, string>;
}

export const PACK_NOT_LOCKED =
  "Review and lock the pack for this course first.";
export const UNLOCKED_CHANGES =
  "Your pack changes are not locked yet; coverage uses the locked pack.";

/**
 * Coverage of the course's locked pack for one of its groups (spec 10.11), read
 * from the head the board shows and the lesson log, as the unit view reads it.
 * Her sittings (Task 6.4) decide first whether a group sat an assessment. 404: unknown course, a group
 * that is not the course's, or no plan. 409 `pack-not-locked`, with a link to
 * the pack review, while the pack is not locked: numbers on unreviewed links
 * would mislead.
 */
export async function coverageFor(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  groupId: GroupId,
  today: IsoDate,
): Promise<CoverageView> {
  const course = courseOrThrow(repos, courseId);
  const pack = packs.locked(courseId);
  if (!pack)
    throw new ApiError(
      409,
      "pack-not-locked",
      PACK_NOT_LOCKED,
      undefined,
      `setup/courses/${courseId}/pack`,
    );
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  if (!inputs.groups.some((g) => g.id === groupId))
    throw new ApiError(
      404,
      "not-found",
      `There is no group ${groupId} in this course.`,
    );
  const head = headsToPlan(repos, packs).find((h) => h.planId === courseId);
  if (!head)
    throw new ApiError(404, "not-found", "This course has no accepted plan.");
  const lastDay = loadPlanning(repos).days.reduce<string | null>(
    (last, d) => (last === null || d.date > last ? d.date : last),
    null,
  );
  const continues = continuesAfter(course.endsOn, lastDay);
  const sittings = sittingsOf(repos, courseId);
  const rows = coverage({
    pack,
    items: inputs.items,
    head: head.snapshot,
    log: repos.facts.log(inputs.groups.map((g) => g.id)),
    slots: inputs.slots,
    groups: inputs.groups,
    overrides: inputs.overrides,
    groupId,
    today,
    sittings,
    continuesAfter: continues,
    positions: inputs.positions,
  });
  const titles: Record<string, string> = {};
  for (const i of inputs.items) titles[i.id] = i.title;
  for (const d of draftsOf(head.snapshot))
    titles[d.draftId] = draftTitle(d.reportName);
  const summary = coverageSummary(rows);
  const unlockedChanges = await hasUnlockedChanges(packs, courseId);
  return {
    courseId,
    groupId,
    revisionId: head.id,
    pack: { version: pack.version, lockedAt: pack.lockedAt, unlockedChanges },
    note: unlockedChanges ? UNLOCKED_CHANGES : null,
    units: pack.units,
    rows: rows.map((r) => ({
      ...r,
      assessedBy: r.assessedBy.map((a) => {
        const title = titles[a.itemId] ?? a.itemId;
        return { ...a, title, text: assessedSentence(title, a.confirmed) };
      }),
      comingAssessment:
        r.comingAssessment === null
          ? null
          : {
              ...r.comingAssessment,
              title:
                titles[r.comingAssessment.itemId] ?? r.comingAssessment.itemId,
              text: comingSentence(
                titles[r.comingAssessment.itemId] ?? r.comingAssessment.itemId,
                r.comingAssessment.date,
              ),
            },
    })),
    summary,
    sentence: coverageSentence(
      summary,
      continues ? (course.endsOn ?? null) : null,
    ),
    titles,
  };
}
