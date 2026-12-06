import { syntheticPack, syntheticScheme } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import type { PackStore, Repos } from "../repos/ports.ts";
import { acceptPlan } from "./accept-plan.ts";
import { savePositions } from "./positions.ts";
import { proposePlan } from "./propose-plan.ts";
import { saveScheme } from "./scheme.ts";

/** The browser-test states past M1b. "m1b" has no M2 data at all. */
export const SEED_STATES = [
  "m1b",
  "m2-draft-pack",
  "m2-no-positions",
  "m2-planned",
  "m2b-reports",
  "m2c-extra-time",
  "m2c-list-locked",
  "m3-short",
  "m4-ib-pack",
  "m4-hl-map",
  "m4-ib",
  "m6-igcse",
  "m6-assessment-past",
  "m6-coverage",
] as const;
export type SeedState = (typeof SEED_STATES)[number];

const COURSE = "ial-business-u4";
/** The first plan is made as if on this day, so that by 20 Nov three weeks wait in the check-in. */
const PLANNED_ON = "2026-10-26";
const GROUPS = ["13 1", "13 3", "13 5"];
/** "m3-short" re-plans as on the browser tests' today. */
const SHORT_ON = "2026-11-20";
/** "m6-assessment-past" and "m6-coverage" date a-ch2 on this day, a week before the browser tests' today. */
const PAST_TEST_ON = "2026-11-13";

/**
 * Fills the synthetic M2 data for the IAL course, through the same use cases
 * the routes call, up to `state` (default: everything):
 * - "m2-draft-pack": a draft of the synthetic pack in which spec point 1.5 is linked to no chapter;
 * - "m2-no-positions": the synthetic pack locked and the synthetic scheme, no positions;
 * - "m2-planned": also every Year 13 group at ch1#1 on 26 Oct 2026, and a first
 *   plan accepted as computed on that day;
 * - "m2c-extra-time": the same as "m2-planned". First run has stored her extra-time settings
 *   (on, buffer 2) and there is no list: a list exists only once she has drafted and locked one.
 * - "m2c-list-locked": the same here. The caller (`resetToSeed`) then has the fake draft the list
 *   (Markets and Prices) and locks it as it came.
 * - "m2b-reports": the same. The caller (`resetToSeed`) then imports the calendar with her Year 13
 *   reports, so the head was accepted before they existed and holds no drafts (the first proposal brings them).
 * - "m3-short": "m2-planned", then ch3 (Markets) has 8 lessons instead of 4 and a second plan is
 *   accepted as computed on 20 Nov 2026. Before the ch3 assessment only 13 1 keeps a spare lesson,
 *   so one lost 13 3 lesson there (3 Dec, period 3) leaves 13 3 one short (ch3#8); one lost on
 *   26 Nov, period 3 (before the ch2 test, where 13 3 has a spare lesson) leaves nobody short.
 * - "m4-ib-pack": the same as "m2-planned". The caller (`resetToSeed`) then locks the synthetic
 *   pack for the IB course (`lockIbPack`), with no IB scheme yet.
 * - "m4-hl-map": the same as "m2-planned". The caller then locks the IB pack and saves the IB
 *   scheme the prerequisite map is reviewed on (`seedHlMap`).
 * - "m4-ib": the same as "m2-planned". The caller then seeds the IB course the HL helper is
 *   tried on (`seedIb`): pack, scheme with h3, positions and an accepted first plan.
 * - "m6-igcse": the same as "m2-planned". The caller then seeds the IGCSE course 11D is
 *   measured on against the department's dates (`seedIgcse`): pack, scheme, 11D at ch1#1
 *   and a first plan accepted on 20 Nov 2026.
 * - "m6-assessment-past": "m2-planned", except that a-ch2 is dated 13 Nov 2026 before the
 *   first plan is made, so on 20 Nov every Year 13 group's a-ch2 has passed (13 Nov for
 *   13 1 and 13 5, 17 Nov for 13 3) and the check-in asks whether it was sat (M6, Task 6.4).
 * - "m6-coverage": the same as "m6-assessment-past". The caller then declares ch1 to ch4 done
 *   for 13 1 and stores that 13 1 sat a-ch2 on 13 Nov (`seedCoverage`, M6 Task 6.5).
 * The database must hold the seed (firstRun) and the synthetic calendar already.
 */
export async function seedM2(
  repos: Repos,
  packs: PackStore,
  now: () => Date,
  state: Exclude<SeedState, "m1b"> = "m2-planned",
): Promise<void> {
  const pack = { ...syntheticPack(), courseId: COURSE };
  if (state === "m2-draft-pack") {
    packs.saveDraft({
      ...pack,
      chapters: pack.chapters.map((c) =>
        c.id === "ch5" ? { ...c, specPointIds: [] } : c,
      ),
    });
    // An invented review block, as `pnpm pack:draft` would save it: a reason for a link, and a doubt.
    packs.saveDraftReview(COURSE, {
      linkReasons: [
        {
          chapterNumber: "1",
          specPointId: "sp1",
          reason: "The chapter opens with the demand curve this point names.",
        },
      ],
      unsure: [
        {
          about: "Invented point 5",
          note: "No chapter seemed to cover this point. It may sit in a later chapter.",
        },
      ],
      meta: {
        provider: "fake",
        model: "fake",
        skillId: "planner-build-curriculum-pack",
        startedAt: "2026-11-24T09:00:00.000Z",
        sources: [],
      },
      checkedUnits: [],
    });
    return;
  }
  packs.saveDraft(pack);
  packs.saveLocked(await lockPack(pack, now()));
  const scheme = syntheticScheme(COURSE);
  saveScheme(
    repos,
    packs,
    COURSE,
    state === "m6-assessment-past" || state === "m6-coverage"
      ? scheme.map((i) =>
          i.id === "a-ch2" && i.assessment
            ? { ...i, assessment: { ...i.assessment, date: PAST_TEST_ON } }
            : i,
        )
      : scheme,
    [],
  );
  if (state === "m2-no-positions") return;
  savePositions(
    repos,
    COURSE,
    GROUPS.map((groupId) => ({
      groupId,
      nextLessonId: "ch1#1",
      doneItemIds: [],
      asOf: PLANNED_ON,
    })),
  );
  const proposal = proposePlan(repos, packs, COURSE, PLANNED_ON);
  acceptPlan(
    repos,
    packs,
    COURSE,
    PLANNED_ON,
    { baseRevisionId: null, candidateKey: proposal.candidateKey },
    { id: "r:seed-first-plan", createdAt: now().toISOString() },
  );
  if (state === "m3-short") longerMarkets(repos, packs, now);
}

/** "m3-short": ch3 gets 8 lessons, and the plan that gives is accepted on top of the first. */
function longerMarkets(repos: Repos, packs: PackStore, now: () => Date): void {
  saveScheme(
    repos,
    packs,
    COURSE,
    repos.scheme
      .items(COURSE)
      .map((i) => (i.id === "ch3" ? { ...i, lessons: 8 } : i)),
    repos.scheme.overrides(COURSE),
  );
  const proposal = proposePlan(repos, packs, COURSE, SHORT_ON);
  acceptPlan(
    repos,
    packs,
    COURSE,
    SHORT_ON,
    {
      baseRevisionId: repos.plans.head(COURSE)?.id ?? null,
      candidateKey: proposal.candidateKey,
    },
    { id: "r:seed-short-plan", createdAt: now().toISOString() },
  );
}
