import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

export const TEST = { "x-planner-test": "1" };
export const COURSE = "ial-business-u4";
export const YEAR_13 = ["13 1", "13 3", "13 5"];
/** Today for the browser tests: PLANNER_FIXED_TODAY in support/server.ts. */
export const PINNED_TODAY = "2026-11-20";
/** The first plan "m2-planned" accepts. */
export const SEED_HEAD = "r:seed-first-plan";

export async function resetTo(
  request: APIRequestContext,
  state:
    | "m2-no-positions"
    | "m2-planned"
    | "m2b-reports"
    | "m2c-extra-time"
    | "m2c-list-locked"
    | "m3-short"
    | "m6-igcse"
    | "m6-assessment-past"
    | "m6-coverage"
    | "m2-draft-pack",
): Promise<void> {
  const res = await request.post("/api/test/reset", {
    headers: TEST,
    data: { state },
  });
  expect(res.ok()).toBe(true);
}

/** The accepted plan's head, whether undo can go back, and whether it is up to date. */
export async function planStatus(request: APIRequestContext): Promise<{
  head: { id: string; label: string } | null;
  canUndo: boolean;
  upToDate: boolean;
}> {
  const res = await request.get(`/api/plans/${COURSE}`);
  expect(res.ok()).toBe(true);
  return res.json();
}

/** Lessons cancelled for one group on one day, as "Lessons were cancelled" stores them. */
export async function cancelDay(
  request: APIRequestContext,
  groupId: string,
  date: string,
): Promise<void> {
  const res = await request.post("/api/disruptions", {
    data: {
      scope: "groups",
      groupIds: [groupId],
      from: date,
      to: date,
      periods: null,
      reason: "Trip",
    },
  });
  expect(res.ok()).toBe(true);
}

export const proposalDialog = (page: Page): Locator =>
  page.getByRole("dialog", { name: /^Proposal:/ });

/**
 * Every lesson cell of the board on screen, as a reader meets it: its name,
 * its status and the lesson it describes.
 */
export async function boardCells(page: Page): Promise<string[]> {
  await expect(page.getByRole("table").first()).toBeVisible();
  return page.locator('td[data-kind="lesson"]').evaluateAll((cells) =>
    cells.map((c) => {
      const ids = (c.getAttribute("aria-describedby") ?? "").split(" ");
      const description = ids
        .map((id) => (id ? document.getElementById(id)?.textContent : ""))
        .join(" ");
      return `${c.getAttribute("aria-label")} | ${c.getAttribute("data-status")} | ${description}`;
    }),
  );
}

/** The board's "Undo last change to {course}" (M6b: the course is in its text). */
export const undoLastChange = (page: Page): Locator =>
  page.getByRole("button", { name: /^Undo last change to / });

/** Presses the board's undo and says "Undo" in the dialog that asks first (M6b, Task R.1). */
export async function undoAndConfirm(page: Page): Promise<void> {
  await undoLastChange(page).click();
  const dialog = page.getByRole("dialog", { name: /^Undo "/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(dialog).toBeHidden();
}
