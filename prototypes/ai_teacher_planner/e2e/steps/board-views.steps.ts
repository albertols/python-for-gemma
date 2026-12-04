import { expect, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * The group names on the board's lesson cells. The cells come after the plan
 * and the slots have loaded, which can be later than the filter buttons, so a
 * caller waits for them (expect.poll) instead of reading once.
 */
const lessonNames = (page: Page) => async () =>
  page
    .locator('td[data-kind="lesson"]')
    .evaluateAll((cells) =>
      cells.map((c) => (c.getAttribute("aria-label") ?? "").split(", ")[0]),
    );

/** Waits until the board shows lessons, and all of them are this group's. */
const expectOnlyGroup = (page: Page, group: string) =>
  expect
    .poll(async () => {
      const names = await lessonNames(page)();
      return names.length > 0 && names.every((n) => n === group);
    })
    .toBe(true);

When("I show only {int} {int} on the board", async ({ page }, a, b) => {
  await page.getByRole("button", { name: `${a} ${b}`, exact: true }).click();
  await expect(
    page.getByRole("button", { name: `${a} ${b}`, exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

Then("every lesson on the board is {int} {int}", async ({ page }, a, b) => {
  await expectOnlyGroup(page, `${a} ${b}`);
});

Then("the address keeps the filter after a reload", async ({ page }) => {
  await expect(page).toHaveURL(/groups=13/);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "13 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await expectOnlyGroup(page, "13 1");
});

When("I switch the board to Week", async ({ page }) => {
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(page).toHaveURL(/view=week/);
});

Then(
  "I see one week, and {string} moves by seven days",
  async ({ page }, next: string) => {
    const regions = page.getByRole("region", { name: /^Week \d/ });
    await expect(regions).toHaveCount(1);
    await expect(page.getByRole("table")).toHaveCount(1);
    await expect(regions).toContainText("Monday 16 November 2026");
    await expect(page.getByRole("columnheader")).toHaveCount(6);
    await page.getByRole("button", { name: next, exact: true }).click();
    await expect(page).toHaveURL(/w1=2026-11-23/);
    await expect(page.getByRole("region", { name: /^Week \d/ })).toContainText(
      "Monday 23 November 2026",
    );
    await expect(page.getByRole("table")).toHaveCount(1);
  },
);

When("I open the board on {int} {word} {int}", async ({ page }, d, m, y) => {
  const month = String(MONTHS.indexOf(m) + 1).padStart(2, "0");
  await page.goto(`/board?w1=${y}-${month}-${String(d).padStart(2, "0")}`);
  await expect(page.getByRole("table").first()).toBeVisible();
});

Then("that day says {string}", async ({ page }, text: string) => {
  // Only the last day of the term carries it in this fortnight.
  const marked = page.getByRole("columnheader").filter({ hasText: text });
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText("22 Dec");
});

Given(
  "the planner says today is Tuesday 22 December 2026, the last day before the holiday",
  async ({ page }) => {
    await page.route("**/api/today", (route) =>
      route.fulfill({
        json: {
          date: "2026-12-22",
          kind: "pupil",
          weekLabel: "W2",
          lessons: [],
          reminders: [],
          nextTeachingDay: "2027-01-08",
        },
      }),
    );
  },
);

When("I open Today", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "22 December 2026",
  );
});

Then("Today says {string}", async ({ page }, text: string) => {
  await expect(page.getByText(text, { exact: true })).toBeVisible();
});

Then(
  "the {word} button is pressed and the {word} button is not",
  async ({ page }, on: string, off: string) => {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await expect(button(on)).toHaveAttribute("aria-pressed", "true");
    await expect(button(off)).toHaveAttribute("aria-pressed", "false");
    // Pressed must also be visible: a ring around the chosen button only.
    await expect(button(off)).toHaveCSS("box-shadow", "none");
    await expect(button(on)).not.toHaveCSS("box-shadow", "none");
  },
);
