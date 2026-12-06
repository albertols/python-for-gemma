import { expect, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";

const TEST = { "x-planner-test": "1" };
const IB = "ib-business";
/** The synthetic pack's chapters, as the IB scheme is built from it: ch1 to ch5 core, ch6 HL only. */
const TOPICS = [1, 2, 3, 4, 5, 6].map((n) => `Invented chapter ${n}`);

const table = (page: Page) =>
  page.getByRole("table", { name: "Scheme of work" });
const rowOf = (page: Page, title: string) =>
  table(page).getByRole("row", { name: title, exact: true });
const unitRow = (page: Page, unit: string) =>
  page
    .getByRole("table", { name: "Lessons per unit" })
    .getByRole("row", { name: unit, exact: true });

Given(
  "the planner holds the IB course with its pack locked and no scheme",
  async ({ request, page }) => {
    const reset = await request.post("/api/test/reset", {
      headers: TEST,
      data: { state: "m4-ib-pack" },
    });
    expect(reset.ok()).toBe(true);
    await page.goto(`/scheme/${IB}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Scheme of work: IB Business Management",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Lessons per unit" }),
    ).toBeVisible();
  },
);

When("I build the scheme from the pack and use it", async ({ page }) => {
  await page.getByRole("button", { name: "Build from the pack" }).click();
  const dialog = page.getByRole("dialog", { name: "Build from the pack" });
  await dialog.getByRole("button", { name: "Show preview" }).click();
  await expect(
    dialog
      .getByRole("list", { name: "What would change" })
      .getByRole("listitem"),
  ).toHaveCount(TOPICS.length);
  await dialog
    .getByRole("button", { name: "Use the scheme from the pack" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(rowOf(page, TOPICS[5] as string)).toBeVisible();
});

Then(
  "every topic of the IB scheme says its lessons are not set",
  async ({ page }) => {
    for (const title of TOPICS)
      await expect(rowOf(page, title)).toContainText("not set");
  },
);

Then(
  "{string} is taught in {string} and the others in {string}",
  async ({ page }, hlTitle: string, hl: string, core: string) => {
    for (const title of TOPICS) {
      const select = rowOf(page, title).getByRole("combobox", {
        name: `${title}: taught in`,
      });
      await expect(select.locator("option:checked")).toHaveText(
        title === hlTitle ? hl : core,
      );
    }
    // only the HL topic opens on a date and names what it needs first
    await expect(
      rowOf(page, hlTitle).getByLabel(`${hlTitle}: available from`),
    ).toBeVisible();
    await expect(rowOf(page, hlTitle)).toContainText("Needs nothing first.");
    await expect(
      rowOf(page, "Invented chapter 1").getByLabel(
        "Invented chapter 1: available from",
      ),
    ).toHaveCount(0);
  },
);

When(
  "I give {string} {int} lessons and {string} {int} lessons and save them",
  async ({ page }, core: string, coreN: number, hl: string, hlN: number) => {
    for (const [unit, n] of [
      [core, coreN],
      [hl, hlN],
    ] as const)
      await unitRow(page, unit)
        .getByRole("spinbutton", { name: `Lessons for ${unit}` })
        .fill(String(n));
    await page.getByRole("button", { name: "Save lessons per unit" }).click();
    await expect(unitRow(page, core)).toContainText(`0 of ${coreN} lessons`);
    await expect(unitRow(page, hl)).toContainText(`0 of ${hlN} lessons`);
  },
);

When("I ask to split the unit totals", async ({ page }) => {
  await page.getByRole("button", { name: "Split the unit totals" }).click();
  await expect(
    table(page).getByRole("row", { name: /^Suggestion for / }),
  ).toHaveCount(TOPICS.length);
});

When(
  "I accept all for {string}, then for {string}",
  async ({ page }, first: string, second: string) => {
    const suggestions = table(page).getByRole("row", {
      name: /^Suggestion for /,
    });
    // the core total's five topics, then the HL total's one
    for (const [unit, left] of [
      [first, 1],
      [second, 0],
    ] as const) {
      await unitRow(page, unit)
        .getByRole("button", { name: `Accept all for this unit (${unit})` })
        .click();
      await expect(suggestions).toHaveCount(left);
      await expect(unitRow(page, unit)).toContainText("None");
    }
  },
);

Then(
  "every topic of the IB scheme has a number of lessons",
  async ({ page }) => {
    for (const title of TOPICS) {
      await expect(rowOf(page, title)).not.toContainText("not set");
      await expect(
        page.getByRole("spinbutton", {
          name: `Lessons for ${title}`,
          exact: true,
        }),
      ).not.toHaveValue("0");
    }
  },
);

Then(
  "{string} shows {string} in lessons per unit",
  async ({ page }, unit: string, text: string) => {
    await expect(unitRow(page, unit)).toContainText(text);
  },
);

Then(
  "the totals read {string} and {string}",
  async ({ page }, core: string, hl: string) => {
    const totals = page.getByRole("region", { name: "Totals for each group" });
    await expect(totals).toContainText(core);
    await expect(totals).toContainText(hl);
  },
);

Then(
  "IB S has no weeks for {string}, and IB H none for {string}",
  async ({ page }, hlTitle: string, coreTitle: string) => {
    await expect(rowOf(page, hlTitle)).toContainText(
      "IB S: not taught in IB S's lessons",
    );
    await expect(rowOf(page, hlTitle)).not.toContainText("IB H: not taught");
    await expect(rowOf(page, coreTitle)).toContainText(
      "IB H: not taught in IB H's lessons",
    );
  },
);
