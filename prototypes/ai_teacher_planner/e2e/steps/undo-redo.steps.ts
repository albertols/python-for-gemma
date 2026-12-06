// The browser steps of features/m6b-undo-redo.feature (M6b, Task R.1).
import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, PINNED_TODAY, resetTo, SEED_HEAD } from "../support/plan.ts";

const IGCSE = "igcse-business";
const REPLAN = `Re-plan on ${PINNED_TODAY}`;

/** Each course's title, as the board shows it. */
let titles: Record<string, string> = {};
/** The IAL re-plan's revision, and the IGCSE plan before the step changed it. */
let ialReplan = "";
let igcseFirstLabel = "";

type Status = {
  head: { id: string; label: string } | null;
  canUndo: boolean;
  parent: { id: string; label: string } | null;
  redo: { id: string; label: string } | null;
};
async function statusOf(
  request: APIRequestContext,
  courseId: string,
): Promise<Status> {
  const res = await request.get(`/api/plans/${courseId}`);
  expect(res.ok()).toBe(true);
  return res.json();
}

/** A re-plan proposed and accepted through the API: the head gets a parent, so undo can go back. */
async function replan(request: APIRequestContext, courseId: string) {
  const p = await request.post(`/api/plans/${courseId}/proposals`);
  expect(p.ok()).toBe(true);
  const { baseRevisionId, candidateKey } = (await p.json()) as {
    baseRevisionId: string | null;
    candidateKey: string;
  };
  const a = await request.post(`/api/plans/${courseId}/accept`, {
    data: { baseRevisionId, candidateKey },
  });
  expect(a.ok()).toBe(true);
}

const undoButton = (page: Page, courseId: string) =>
  page.getByRole("button", {
    name: `Undo last change to ${titles[courseId]}`,
    exact: true,
  });
const redoButton = (page: Page, courseId: string) =>
  page.getByRole("button", {
    name: `Redo "${REPLAN}" for ${titles[courseId]}`,
  });
const undoDialog = (page: Page) =>
  page.getByRole("dialog", { name: `Undo "${REPLAN}" for ${titles[COURSE]}?` });

Given("both courses have a re-plan I can undo", async ({ page, request }) => {
  await resetTo(request, "m6-igcse");
  const courses = (await (await request.get("/api/courses")).json()) as {
    id: string;
    title: string;
  }[];
  titles = Object.fromEntries(courses.map((c) => [c.id, c.title]));
  igcseFirstLabel = (await statusOf(request, IGCSE)).head?.label ?? "";
  await replan(request, COURSE);
  await replan(request, IGCSE);
  const ial = await statusOf(request, COURSE);
  expect(ial.head?.label).toBe(REPLAN);
  expect(ial.parent?.id).toBe(SEED_HEAD);
  ialReplan = ial.head?.id ?? "";
  expect((await statusOf(request, IGCSE)).canUndo).toBe(true);
  await page.goto("/board");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Board");
});

Then(
  "each course's undo button says which course it is for",
  async ({ page }) => {
    // the course is in the button's own text, not only for a screen reader
    await expect(undoButton(page, COURSE)).toHaveText(
      `Undo last change to ${titles[COURSE]}`,
    );
    await expect(undoButton(page, IGCSE)).toHaveText(
      `Undo last change to ${titles[IGCSE]}`,
    );
    expect(titles[COURSE]).not.toBe(titles[IGCSE]);
  },
);

When("I press undo for the IAL course", async ({ page }) => {
  await undoButton(page, COURSE).click();
});

Then(
  "a dialog asks what undo takes back, for which course, and what the plan goes back to",
  async ({ page, request }) => {
    const dialog = undoDialog(page);
    await expect(dialog).toBeVisible();
    const parent = (await statusOf(request, COURSE)).parent?.label;
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(
      `Undo "${REPLAN}" for ${titles[COURSE]}?`,
    );
    await expect(dialog.getByRole("paragraph")).toHaveText(
      `The plan goes back to "${parent}".`,
    );
    await expect(dialog.getByRole("button", { name: "Undo" })).toBeVisible();
    // an accidental press lands on Keep it
    await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
  },
);

Then(
  "the undo dialog has no serious accessibility violations in either theme",
  async ({ page }) => {
    await expectNoSeriousViolations(page);
    // the theme switch is behind the open dialog: keep the plan, switch, ask again
    await undoDialog(page).getByRole("button", { name: "Keep it" }).click();
    const toLight = page.getByRole("button", { name: "Switch to light theme" });
    const other = (await toLight.count()) > 0 ? "light" : "dark";
    await page
      .getByRole("button", { name: `Switch to ${other} theme` })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", other);
    await undoButton(page, COURSE).click();
    await expect(undoDialog(page)).toBeVisible();
    await expectNoSeriousViolations(page);
  },
);

When("I press Escape in the undo dialog", async ({ page }) => {
  // the keyboard path: Escape is Keep it (Keep it is clicked in the axe step)
  await expect(undoDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
});

Then(
  "nothing was undone and the focus is back on the IAL undo button",
  async ({ page, request }) => {
    await expect(undoDialog(page)).toBeHidden();
    await expect(undoButton(page, COURSE)).toBeFocused();
    expect((await statusOf(request, COURSE)).head?.id).toBe(ialReplan);
    await expect(redoButton(page, COURSE)).toHaveCount(0);
  },
);

When('I press undo for the IAL course and choose "Undo"', async ({ page }) => {
  await undoButton(page, COURSE).click();
  await undoDialog(page).getByRole("button", { name: "Undo" }).click();
});

Then(
  "the board says what was undone, and a Redo for the IAL course shows beside the IGCSE undo",
  async ({ page, request }) => {
    const line = page.getByRole("status").filter({ hasText: "Undid" });
    await expect(line).toHaveText(
      `Undid: ${REPLAN}. It stays in the plan's history; cancelled lessons and what you logged are kept.`,
    );
    await expect(line).toBeFocused();
    expect(await redoButton(page, COURSE).count()).toBe(1);
    const ial = await statusOf(request, COURSE);
    expect(ial.head?.id).toBe(SEED_HEAD);
    expect(ial.redo).toEqual({ id: ialReplan, label: REPLAN });
    // the first IAL plan has nothing left to undo; IGCSE still has its own
    await expect(undoButton(page, COURSE)).toHaveCount(0);
    await expect(redoButton(page, COURSE)).toBeVisible();
    await expect(undoButton(page, IGCSE)).toBeVisible();
    await expect(redoButton(page, IGCSE)).toHaveCount(0);
    expect((await statusOf(request, IGCSE)).parent?.label).toBe(
      igcseFirstLabel,
    );
  },
);

When("I press Redo for the IAL course", async ({ page }) => {
  await redoButton(page, COURSE).click();
});

Then(
  "the IAL plan is back on its re-plan and its Redo is gone",
  async ({ page, request }) => {
    const line = page.getByRole("status").filter({ hasText: "Redid" });
    await expect(line).toHaveText(
      `Redid: ${REPLAN}, so the plan is back as it was before you undid it.`,
    );
    await expect(line).toBeFocused();
    // the buttons never lag behind the line (no waiting here): a stale Redo could be pressed twice
    expect(await redoButton(page, COURSE).count()).toBe(0);
    expect(await undoButton(page, COURSE).count()).toBe(1);
    const ial = await statusOf(request, COURSE);
    expect(ial.head?.id).toBe(ialReplan);
    expect(ial.redo).toBeNull();
    await expect(redoButton(page, COURSE)).toHaveCount(0);
    await expect(undoButton(page, COURSE)).toBeVisible();
  },
);
