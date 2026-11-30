import {
  type CourseId,
  type CurriculumPack,
  type IsoDate,
  type ParityReport,
  parity,
  type SowItem,
  type TimetableVersion,
  versionOn,
} from "@planner/domain";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";
import { freshOnHead, upToDateWith } from "./propose-plan.ts";

/** What the parity screen reads for one course. */
export interface ParityView {
  /** The head revision the plan was sequenced on; null when there is no plan. */
  revisionId: string | null;
  /**
   * False when the head is not the plan a re-plan would give today (or there
   * is no plan): the reports then count lessons she has not yet re-planned,
   * and the screen says "This counts the lessons you have not yet re-planned".
   */
  upToDate: boolean;
  /** One per pace set of two or more groups. */
  reports: ParityReport[];
}

/** Said for a scheme item that links no chapter of the locked pack. */
export const NO_UNIT = "Not in a unit";

/** The unit code of the first pack chapter an item links to, else `NO_UNIT`. */
function unitsOf(
  pack: CurriculumPack,
  items: readonly SowItem[],
): (itemId: string) => string {
  const unitOfChapter = new Map(pack.chapters.map((c) => [c.id, c.unitId]));
  const codeOf = new Map(pack.units.map((u) => [u.id, u.code]));
  const refs = new Map(items.map((i) => [i.id, i.packRefs]));
  return (itemId) => {
    for (const ref of refs.get(itemId) ?? []) {
      const unitId = unitOfChapter.get(ref);
      const code = unitId === undefined ? undefined : codeOf.get(unitId);
      if (code !== undefined) return code;
    }
    return NO_UNIT;
  };
}

/** An empty timetable, for a data folder with no version at all: jitter 0. */
const NO_TIMETABLE = (today: IsoDate): TimetableVersion => ({
  id: "none",
  validFrom: today,
  entries: [],
  duties: [],
});

/**
 * Parity for a course's plan (spec 10.7, Task 3.4), computed on the plan
 * sequenced from today's inputs on top of the head (pre-flight finding 13),
 * with the timetable version in force today. Stores nothing.
 */
export function parityFor(
  repos: Repos,
  packs: PackStore,
  courseId: CourseId,
  today: IsoDate,
): ParityView {
  courseOrThrow(repos, courseId);
  const head = repos.plans.head(courseId);
  const pack = packs.locked(courseId);
  if (!head || pack === null)
    return { revisionId: head?.id ?? null, upToDate: false, reports: [] };
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const fresh = freshOnHead(inputs, head.snapshot);
  const versions = repos.timetable.versions();
  const timetable =
    versionOn(versions, today) ?? versions[0] ?? NO_TIMETABLE(today);
  return {
    revisionId: head.id,
    upToDate: upToDateWith(inputs, head.snapshot, fresh),
    reports: parity({
      snapshot: fresh,
      inputs,
      timetable,
      unitOf: unitsOf(pack, inputs.items),
    }),
  };
}
