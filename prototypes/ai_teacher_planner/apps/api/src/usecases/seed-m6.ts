import { syntheticPack, syntheticScheme } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import type { PackStore, Repos } from "../repos/ports.ts";
import { acceptPlan } from "./accept-plan.ts";
import { savePositions } from "./positions.ts";
import { proposePlan } from "./propose-plan.ts";
import { saveScheme } from "./scheme.ts";

/** The IGCSE course of the seed: 11D alone. */
export const IGCSE_COURSE = "igcse-business";

/** 11D's position and first plan are as on the browser tests' today. */
const IGCSE_PLANNED_ON = "2026-11-20";

/**
 * The IGCSE course 11D is measured on against the department's dates (M6
 * Task 6.2, pre-flight finding 14): the synthetic pack locked for
 * `igcse-business`, the synthetic scheme (its two dated assessments, a 20-mark
 * test on 27 Nov and a 12-mark question on 11 Dec 2026, stand for the
 * department's dates), 11D at ch1#1 on 20 Nov 2026, and a first plan accepted
 * as computed that day. The browser state "m6-igcse" is m2-planned plus this.
 * Synthetic: Gemma has not given 11D's real dates yet.
 */
export async function seedIgcse(
  repos: Repos,
  packs: PackStore,
  now: () => Date,
): Promise<void> {
  const pack = { ...syntheticPack(), courseId: IGCSE_COURSE };
  packs.saveDraft(pack);
  packs.saveLocked(await lockPack(pack, now()));
  saveScheme(repos, packs, IGCSE_COURSE, syntheticScheme(IGCSE_COURSE), []);
  savePositions(repos, IGCSE_COURSE, [
    {
      groupId: "11D",
      nextLessonId: "ch1#1",
      doneItemIds: [],
      asOf: IGCSE_PLANNED_ON,
    },
  ]);
  const proposal = proposePlan(repos, packs, IGCSE_COURSE, IGCSE_PLANNED_ON);
  acceptPlan(
    repos,
    packs,
    IGCSE_COURSE,
    IGCSE_PLANNED_ON,
    { baseRevisionId: null, candidateKey: proposal.candidateKey },
    { id: "r:seed-igcse-first-plan", createdAt: now().toISOString() },
  );
}

/** The first plan "m2-planned" accepts, and the day the re-plan below is made, as the browser tests' today. */
const COVERAGE_COURSE = "ial-business-u4";
const COVERAGE_TODAY = "2026-11-20";
/** a-ch2 was sat on this day (the state dates it so before the first plan). */
const COVERAGE_SAT_ON = "2026-11-13";

/**
 * The world of spec scenario 11, as the browser tests meet it on 20 Nov 2026
 * (M6 Task 6.5): 13 1 has declared ch1 to ch4 done, so the unit has ended for
 * it; a-ch2 (dated 13 Nov) covers ch1 and ch2 and 13 1 sat it; nothing
 * assesses ch4. 13 3 and 13 5 stay where "m2-planned" put them. A new plan is
 * accepted on top of the first. The browser state "m6-coverage" is
 * "m6-assessment-past" plus this.
 */
export function seedCoverage(
  repos: Repos,
  packs: PackStore,
  now: () => Date,
): void {
  const positions = repos.facts.positions(COVERAGE_COURSE).map((p) =>
    p.groupId === "13 1"
      ? {
          ...p,
          nextLessonId: null,
          doneItemIds: ["ch1", "ch2", "ch3", "ch4"],
          asOf: COVERAGE_TODAY,
        }
      : p,
  );
  savePositions(repos, COVERAGE_COURSE, positions);
  repos.sittings.set(COVERAGE_COURSE, "a-ch2", "13 1", true, COVERAGE_SAT_ON);
  const proposal = proposePlan(repos, packs, COVERAGE_COURSE, COVERAGE_TODAY);
  acceptPlan(
    repos,
    packs,
    COVERAGE_COURSE,
    COVERAGE_TODAY,
    {
      baseRevisionId: repos.plans.head(COVERAGE_COURSE)?.id ?? null,
      candidateKey: proposal.candidateKey,
    },
    { id: "r:seed-coverage-plan", createdAt: now().toISOString() },
  );
}
