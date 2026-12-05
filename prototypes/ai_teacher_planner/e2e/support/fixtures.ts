import { test as base, createBdd } from "playwright-bdd";
import { putCalendar } from "./calendar.ts";
import type { CalendarVersion } from "./paths.ts";

/**
 * Every scenario starts from the seed: the test-only reset runs before each one.
 * `calendarFile` swaps in another calendar version for one scenario and puts the
 * usual one back afterwards, so the next scenario finds the file it expects.
 */
export const test = base.extend<{
  fromSeed: undefined;
  calendarFile: { put: (version: CalendarVersion) => void };
}>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright needs the destructured first argument
  calendarFile: async ({}, use) => {
    let swapped = false;
    await use({
      put: (version) => {
        swapped = true;
        putCalendar(version);
      },
    });
    if (swapped) putCalendar("as-seeded");
  },
  fromSeed: [
    async ({ request }, use) => {
      const res = await request.post("/api/test/reset", {
        headers: { "x-planner-test": "1" },
      });
      if (!res.ok())
        throw new Error(`POST /api/test/reset gave ${res.status()}`);
      await use(undefined);
    },
    { auto: true },
  ],
});

export const { Given, When, Then } = createBdd(test);
