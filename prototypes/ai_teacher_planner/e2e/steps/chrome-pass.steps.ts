// The browser steps of features/m5b-chrome-pass.feature (M5b Task B.6a).
import { expect, type Page } from "@playwright/test";
import { Then, When } from "../support/fixtures.ts";

/** What the page had selected at the instant of the double-click, before the day opened. */
const watchSelection = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { selectedAtDblclick?: string };
    w.selectedAtDblclick = "not clicked";
    document.addEventListener(
      "dblclick",
      () => {
        w.selectedAtDblclick = window.getSelection()?.toString() ?? "";
      },
      { capture: true, once: true },
    );
  });

When("I double-click the Wednesday column", async ({ page }) => {
  await watchSelection(page);
  // the edge of a lesson's cell, beside its card: the browser would pick a word there
  const cell = page.locator('td[data-date="2026-11-25"][data-lessons]').first();
  await cell.dblclick({ position: { x: 2, y: 2 } });
});

When(
  "I click the title of 13 5's {string} on Tuesday 24 November",
  async ({ page }, words: string) => {
    await page
      .locator('td[data-group="13 5"][data-date="2026-11-24"]')
      .getByRole("button", { name: `Open ${words}`, exact: true })
      .click();
  },
);

Then("no text on the page is selected", async ({ page }) => {
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { selectedAtDblclick?: string })
          .selectedAtDblclick,
    ),
  ).toBe("");
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  expect(
    await page.evaluate(() => window.getSelection()?.isCollapsed ?? true),
  ).toBe(true);
});

Then(
  "its opened plan text is at least {int} pixels high",
  async ({ page }, px: number) => {
    const glance = page
      .locator(
        'td[data-group="13 5"][data-date="2026-11-24"] [data-lesson-glance] [data-glance]',
      )
      .first();
    await expect(glance).toBeVisible();
    const size = await glance.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).fontSize),
    );
    expect(size).toBeGreaterThanOrEqual(px);
  },
);

When("I double-click the words of its opened plan", async ({ page }) => {
  await watchSelection(page);
  await page
    .locator(
      'td[data-group="13 5"][data-date="2026-11-24"] [data-lesson-glance] [data-glance]',
    )
    .first()
    .dblclick({ position: { x: 10, y: 6 } });
});
