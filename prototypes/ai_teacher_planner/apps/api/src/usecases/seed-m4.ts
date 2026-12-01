import { type SowItem, TEACHER } from "@planner/domain";
import { syntheticPack } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import type { PackStore, Repos } from "../repos/ports.ts";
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
