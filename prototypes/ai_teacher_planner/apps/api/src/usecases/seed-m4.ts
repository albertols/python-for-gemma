import { syntheticPack } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import type { PackStore } from "../repos/ports.ts";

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
