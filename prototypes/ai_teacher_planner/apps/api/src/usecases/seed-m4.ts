import { type SowItem, TEACHER } from "@planner/domain";
import { ibWorld, syntheticPack } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import type { PackStore, Repos } from "../repos/ports.ts";
import { acceptPlan } from "./accept-plan.ts";
import { savePositions } from "./positions.ts";
import { proposePlan } from "./propose-plan.ts";
import { saveScheme } from "./scheme.ts";

/** The IB course of the seed: groups IB S (core) and IB H (hl). */
export const IB_COURSE = "ib-business";

/**
 * The synthetic pack, locked for the IB course: unit u1 ("Markets") in scope, with
 * chapters ch1 to ch5 for everyone and ch6 HL only (its one point is HL only); u2 is
 * out of scope. No scheme is stored: she builds it from the pack. The browser state
 * "m4-ib-pack" is m2-planned plus this; the M4 IB seed builds on it.
 */
export async function lockIbPack(
  packs: PackStore,
  now: () => Date,
): Promise<void> {
  const pack = { ...syntheticPack(), courseId: IB_COURSE };
  packs.saveDraft(pack);
  packs.saveLocked(await lockPack(pack, now()));
}

const topic = (
  id: string,
  order: number,
  title: string,
  lessons: number,
  more: Partial<SowItem> = {},
): SowItem => ({
  id,
  courseId: IB_COURSE,
  order,
  kind: "teaching",
  title,
  lessons,
  track: "core",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: null,
  provenance: TEACHER,
  ...more,
});

/**
 * The IB scheme the prerequisite map is reviewed on (Task 4.5), with ibWorld's ids so the fake
 * map (h1 needs k2; h2 and p3 nothing) fits it: core k1, k2, k3 linked to chapters 1 to 3; HL h1
 * linked to the HL-only chapter 6, h2 "Invented HL extension" and p3 "Paper 3 preparation" with
 * no chapter. Nothing needs anything first yet. The pack is locked first, as the scheme needs.
 * The browser state "m4-hl-map" is m2-planned plus this.
 */
export async function seedHlMap(
  repos: Repos,
  packs: PackStore,
  now: () => Date,
): Promise<void> {
  await lockIbPack(packs, now);
  saveScheme(
    repos,
    packs,
    IB_COURSE,
    [
      topic("k1", 1, "Invented chapter 1", 3, { packRefs: ["ch1"] }),
      topic("k2", 2, "Invented chapter 2", 4, { packRefs: ["ch2"] }),
      topic("k3", 3, "Invented chapter 3", 3, { packRefs: ["ch3"] }),
      topic("h1", 4, "Invented chapter 6", 2, {
        track: "hl",
        packRefs: ["ch6"],
      }),
      topic("h2", 5, "Invented HL extension", 2, { track: "hl" }),
      topic("p3", 6, "Paper 3 preparation", 4, {
        track: "hl",
        kind: "revision",
      }),
    ],
    [],
  );
}

/** The IB seed's positions and first plan are as on the browser tests' today. */
const IB_PLANNED_ON = "2026-11-20";

/**
 * The IB course the HL helper is tried on (Task 4.6, pre-flight finding 14): the IB pack
 * locked, ibWorld's scheme (core k1, k2, k3; HL h1 needing k2, h2, and p3 "Paper 3
 * preparation") plus h3 "Exam skills" (2 lessons, needing nothing, last in her HL order),
 * IB S at k1#1 and IB H at h1#1 on 20 Nov 2026, and a first plan accepted as computed that
 * day. Measured on it: h3 on 21 Dec; teachable on 30 Nov, period 1: p3 and h3; the
 * runway: "Next fortnight: 4 IB H lessons, 6 lessons ready". The browser state "m4-ib" is
 * m2-planned plus this, and `pnpm seed:synthetic` adds it after the IAL seed.
 */
export async function seedIb(
  repos: Repos,
  packs: PackStore,
  now: () => Date,
): Promise<void> {
  await lockIbPack(packs, now);
  const items = ibWorld().items;
  saveScheme(
    repos,
    packs,
    IB_COURSE,
    [
      ...items,
      topic("h3", items.length + 1, "Exam skills", 2, { track: "hl" }),
    ],
    [],
  );
  savePositions(repos, IB_COURSE, [
    {
      groupId: "IB S",
      nextLessonId: "k1#1",
      doneItemIds: [],
      asOf: IB_PLANNED_ON,
    },
    {
      groupId: "IB H",
      nextLessonId: "h1#1",
      doneItemIds: [],
      asOf: IB_PLANNED_ON,
    },
  ]);
  const proposal = proposePlan(repos, packs, IB_COURSE, IB_PLANNED_ON);
  acceptPlan(
    repos,
    packs,
    IB_COURSE,
    IB_PLANNED_ON,
    { baseRevisionId: null, candidateKey: proposal.candidateKey },
    { id: "r:seed-ib-first-plan", createdAt: now().toISOString() },
  );
}
