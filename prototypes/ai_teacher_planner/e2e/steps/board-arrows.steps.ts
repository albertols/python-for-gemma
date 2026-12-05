// The browser steps of features/m5b-arrows.feature (M5b Task B.2): the arrows
// either side of the date heading, Alt with the arrow keys, a day opened by
// double-click or Enter, and the selected day the date lookup leaves.
import { expect, type Page } from "@playwright/test";
import { Then, When } from "../support/fixtures.ts";

const nav = (page: Page) => page.locator("[data-board-nav]");

When("I press Alt and the right arrow", async ({ page }) => {
  await page.keyboard.press("Alt+ArrowRight");
});

When("I press Alt and the left arrow", async ({ page }) => {
  await page.keyboard.press("Alt+ArrowLeft");
});

Then(
  "the {string} and {string} arrows sit either side of the date heading",
  async ({ page }, previous: string, next: string) => {
    const a = await nav(page)
      .getByRole("button", { name: previous, exact: true })
      .boundingBox();
    const heading = await nav(page)
      .locator("[data-board-nav-label]")
      .boundingBox();
    const b = await nav(page)
      .getByRole("button", { name: next, exact: true })
      .boundingBox();
    if (!a || !heading || !b)
      throw new Error("an arrow or the heading is missing");
    expect(a.x + a.width).toBeLessThanOrEqual(heading.x + 1);
    expect(b.x).toBeGreaterThanOrEqual(heading.x + heading.width - 1);
  },
);

Then(
  "the {string} button is the one way back",
  async ({ page }, name: string) => {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      1,
    );
  },
);

Then(
  "the {string} arrow is stopped and says {string}",
  async ({ page }, name: string, words: string) => {
    const arrow = nav(page).getByRole("button", { name, exact: true });
    await expect(arrow).toBeDisabled();
    // the reason is on the page, not only in a tooltip
    await expect(
      nav(page).getByText(new RegExp(`^${words} \\d+ \\w+$`)),
    ).toBeVisible();
  },
);

When(
  "I double-click the heading of {word} {int} {word}",
  async ({ page }, weekday: string, day: number, month: string) => {
    await page
      .getByRole("button", {
        name: `Open ${weekday} ${day} ${month}`,
        exact: true,
      })
      .dblclick();
  },
);

When(
  "I double-click an empty cell on {int} November",
  async ({ page }, day: number) => {
    const cell = page
      .locator(`td[data-date="2026-11-${day}"]:not([data-lessons])`)
      .first();
    await cell.dblclick({ position: { x: 3, y: 3 } });
  },
);

When(
  "I focus the heading {string} and press Enter",
  async ({ page }, name: string) => {
    const heading = page.getByRole("button", { name, exact: true });
    await heading.focus();
    await page.keyboard.press("Enter");
  },
);

Then("the address shows day {word}", async ({ page }, date: string) => {
  await expect(page).toHaveURL(new RegExp(`[?&]day=${date}(&|$)`));
});

When(
  "I go to the date {word} in the date lookup",
  async ({ page }, date: string) => {
    await page.getByLabel("Go to the day with this date").fill(date);
  },
);

Then(
  "{int} November is marked {string} and no other day is",
  async ({ page }, day: number, words: string) => {
    const marked = page.locator("th[data-selected]");
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText(words);
    await expect(marked).toContainText(`${day} Nov`);
  },
);

Then(
  "{int} November is marked {string} in the month",
  async ({ page }, day: number, words: string) => {
    const marked = page.locator("td[data-selected]");
    await expect(marked).toHaveCount(1);
    await expect(marked).toHaveAttribute("data-date", `2026-11-${day}`);
    await expect(marked).toContainText(words);
  },
);

Then("no day is marked {string}", async ({ page }, words: string) => {
  await expect(page.getByText(words, { exact: true })).toHaveCount(0);
});

When("I reload the board", async ({ page }) => {
  await page.reload();
  await expect(page.getByRole("radiogroup", { name: "View" })).toBeVisible();
});

Then("the date heading says {string}", async ({ page }, words: string) => {
  await expect(nav(page).locator("[data-board-nav-label]")).toHaveText(words);
});
