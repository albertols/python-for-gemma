import type { CurriculumPack, PlanInputs } from "@planner/domain";
import { paceWorld } from "./pace-world.ts";
import { syntheticPack } from "./synthetic-pack.ts";
import { syntheticScheme } from "./synthetic-scheme.ts";

/** The plan inputs of `coverageWorld`, with the pack its scheme links to. */
export interface CoverageWorld extends PlanInputs {
  pack: CurriculumPack;
}

/**
 * The world coverage is measured in (M6, Task 6.3): paceWorld's year and its
 * three Year 13 groups, each at ch1#1 on 9 Nov 2026, teaching the synthetic
 * scheme (ch1 3, ch2 4, a-ch2 on 27 Nov covering ch1 and ch2, ch3 4, a-ch3 on
 * 11 Dec covering ch3, ch4 2; nothing assesses ch4) against the synthetic pack.
 *
 * In the pack, unit u1 is in scope: ch1 links sp1 and sp2, ch2 and ch3 both
 * link sp3, ch4 links sp4, ch5 (not in the scheme) links sp5, and ch6 (HL
 * only, not in the scheme) links sp6, the HL-only point. Unit u2 is out of
 * scope: sp7 and sp8. Planned from 9 Nov, ch3 is taught for 13 1 and 3 of 4
 * for 13 3 on 8 Dec, and ch4 ends for every group by 16 Dec.
 * A new object each call, so a test may change it.
 */
export function coverageWorld(): CoverageWorld {
  const world = paceWorld();
  return {
    ...world,
    items: syntheticScheme(world.courseId),
    positions: world.positions.map((p) => ({ ...p, nextLessonId: "ch1#1" })),
    pack: { ...syntheticPack(), courseId: world.courseId },
  };
}
