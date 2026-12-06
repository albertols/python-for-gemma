// The browser steps of features/m6b-assessment-card.feature (M6b, Task R.2).
// World "m6-igcse" (its "Given" is in assessments.steps.ts); today is Friday
// 20 November 2026. 11D's 20 mark test is on Monday 30 November.
import { expect, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Then, When } from "../support/fixtures.ts";

const card = (page: Page): Locator =>
  page
    .locator('td[data-group="11D"][data-date="2026-11-30"]')
    .filter({ hasText: "20 mark" });
const drawer = (page: Page): Locator =>
  page.getByRole("dialog", { name: /20 mark/ });

When("I open the menu of 11D's 20 mark test card", async ({ page }) => {
  await expect(card(page)).toHaveCount(1);
  await card(page)
    .getByRole("button", { name: /^Lesson menu/ })
    .click();
});

Then(
  'the menu offers "Open the lesson" and no "Move to…"',
  async ({ page }) => {
    const menu = card(page).locator("[data-lesson-menu]");
    await expect(
      menu.getByRole("button", { name: "Open the lesson" }),
    ).toBeVisible();
    await expect(menu.getByRole("button", { name: "Move to…" })).toHaveCount(0);
  },
);

When('I choose "Open the lesson" in the 11D card\'s menu', async ({ page }) => {
  await card(page)
    .getByRole("button", { name: "Open the lesson", exact: true })
    .click();
  await expect(drawer(page)).toBeVisible();
});

Then(
  "the drawer shows the 20 mark test with its date, the department date, marks and minutes with extra time",
  async ({ page }) => {
    const d = drawer(page);
    await expect(d).toContainText("Monday 30 November");
    await expect(d).toContainText("department date: Friday 27 November");
    await expect(d).toContainText(/20 marks?/);
    await expect(d).toContainText(/\d+ minutes, \d+ with extra time/);
  },
);

Then(
  "it says the date is set in the scheme of work, with a link to its row",
  async ({ page }) => {
    const d = drawer(page);
    await expect(d).toContainText("Its date is set in the scheme of work.");
    await expect(
      d.getByRole("link", { name: /Open in the scheme/ }),
    ).toHaveAttribute("href", /^\/scheme\/igcse-business#item-/);
    await expect(d.getByRole("button", { name: "Move to…" })).toHaveCount(0);
  },
);

Then(
  "the assessment drawer has no serious accessibility violations in either theme",
  async ({ page }) => {
    await expectNoSeriousViolations(page);
    await drawer(page).getByRole("button", { name: "Close" }).click();
    const toLight = page.getByRole("button", { name: "Switch to light theme" });
    const other = (await toLight.count()) > 0 ? "light" : "dark";
    await page
      .getByRole("button", { name: `Switch to ${other} theme` })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", other);
    await card(page)
      .getByRole("button", { name: /^Lesson menu/ })
      .click();
    await card(page)
      .getByRole("button", { name: "Open the lesson", exact: true })
      .click();
    await expect(drawer(page)).toBeVisible();
    await expectNoSeriousViolations(page);
  },
);
