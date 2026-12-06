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
