import { ibWorld, withDisruptions } from "@planner/fixtures";
import fc from "fast-check";
import { expect, test } from "vitest";
import { type HlStatus, hlStatus } from "./hl.ts";
import type { PlanInputs } from "./plan.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

// Spec section 10.14: delaying core content never makes an HL item eligible
// earlier. Worlds: ibWorld with the core lesson counts and the HL items'
// prerequisites varied; one to three IB S lessons from today to February are cancelled,
// and the statuses are read on the same date before and after.
const base = ibWorld();
const CORE_SLOTS = base.slots
  .filter(
    (s) =>
      s.groupId === "IB S" &&
      s.status === "open" &&
      s.date >= base.today &&
      s.date <= "2027-02-26",
  )
  .map((s) => s.key)
  .sort();
const HL_DATES = [
  ...new Set(
    base.slots
      .filter(
        (s) =>
          s.groupId === "IB H" &&
          s.date >= base.today &&
          s.date <= "2027-02-26",
      )
      .map((s) => s.date),
  ),
].sort();
const CORE = ["k1", "k2", "k3"];

const cancel = (key: string): Disruption => {
  const [groupId = "", date = "", period = "0"] = key.split("|");
  return {
    id: `c:${key}`,
    scope: { kind: "group", groupId },
    from: date,
    to: date,
    periods: [Number(period) as 1],
    effect: "cancelled",
    reason: "Cancelled",
    source: "teacher",
  };
};

const cases = fc.record({
  // up to 45 lessons each, so that a core item sometimes overflows the year
  counts: fc.tuple(
    fc.integer({ min: 1, max: 45 }),
    fc.integer({ min: 1, max: 45 }),
    fc.integer({ min: 1, max: 45 }),
  ),
  needs: fc.tuple(fc.subarray(CORE), fc.subarray(CORE), fc.subarray(CORE)),
  cancelled: fc.uniqueArray(fc.constantFrom(...CORE_SLOTS), {
    minLength: 1,
    maxLength: 3,
  }),
  on: fc.constantFrom(...HL_DATES),
});

const worldOf = (
  counts: readonly number[],
  needs: readonly string[][],
): PlanInputs => {
  const w = ibWorld();
  const hl = ["h1", "h2", "p3"];
  w.items = w.items.map((i) => {
    const c = CORE.indexOf(i.id);
    if (c >= 0) return { ...i, lessons: counts[c] ?? i.lessons };
    const h = hl.indexOf(i.id);
    return h >= 0 ? { ...i, prerequisites: [...(needs[h] ?? [])] } : i;
  });
  return w;
};

const statuses = (w: PlanInputs, on: string): Map<string, HlStatus> =>
  new Map(
    hlStatus({
      on,
      items: w.items,
      snapshot: sequence(w),
      slots: w.slots,
      coreGroupId: "IB S",
      hlGroupId: "IB H",
    }).map((s) => [s.itemId, s]),
  );

test("cancelling core-group lessons never makes an HL item unlock earlier, and never makes it teachable", () => {
  fc.assert(
    fc.property(cases, ({ counts, needs, cancelled, on }) => {
      const w = worldOf(counts, needs);
      const before = statuses(w, on);
      const after = statuses(withDisruptions(w, cancelled.map(cancel)), on);
      for (const [itemId, was] of before) {
        const now = after.get(itemId);
        expect(now).toBeDefined();
        if (!now) continue;
        if (was.status === "unlocks" || was.status === "blocked")
          expect(now.status).not.toBe("teachable");
        if (was.status === "blocked") expect(now.status).toBe("blocked");
        if (was.unlocksOn !== null && now.unlocksOn !== null)
          expect(now.unlocksOn >= was.unlocksOn).toBe(true);
      }
    }),
    { numRuns: 40 },
  );
});
