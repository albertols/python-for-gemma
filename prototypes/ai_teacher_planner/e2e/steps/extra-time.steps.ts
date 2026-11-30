// The browser steps of features/m2c-extra-time-screens.feature (the card and the line under the totals).
import { expect, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";
import { resetTo } from "../support/plan.ts";

const card = (page: Page) =>
  page.getByRole("region", { name: "Needs more time", exact: true });
const totals = (page: Page) =>
  page.getByRole("region", { name: "Totals for each group", exact: true });
const draftRows = (page: Page) =>
  card(page).getByRole("list", { name: "Draft list" });
const lockedRows = (page: Page) =>
  card(page).getByRole("list", { name: "Locked list" });

Given(
  "the course has an accepted plan and no extra-time list",
  async ({ request }) => {
    await resetTo(request, "m2c-extra-time");
  },
);

Given(
  "the course has an accepted plan and a locked extra-time list",
  async ({ request }) => {
    await resetTo(request, "m2c-list-locked");
  },
);

When(
  "I press {string} on the {string} card",
  async ({ page }, button: string, _card: string) => {
    await card(page).getByRole("button", { name: button, exact: true }).click();
  },
);

Then(
  "the draft lists {string} and {string} with the AI badge",
  async ({ page }, first: string, second: string) => {
    const rows = draftRows(page).getByRole("listitem", { name: /^Draft row/ });
    await expect(rows).toHaveCount(2);
    for (const [n, text] of [first, second].entries()) {
      await expect(rows.nth(n)).toContainText(text);
      await expect(
        rows.nth(n).getByRole("img", { name: "AI suggestion, not reviewed" }),
      ).toBeVisible();
    }
  },
);

Then("{string} is a link", async ({ page }, name: string) => {
  const link = card(page).getByRole("link", { name, exact: true });
  await expect(link).toHaveAttribute("href", /^https:\/\//);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noreferrer");
});

Then(
  "the card shows the locked list and {string}",
  async ({ page }, line: string) => {
    await expect(card(page).getByText(/^Locked on /)).toBeVisible();
    await expect(lockedRows(page).getByRole("listitem")).not.toHaveCount(0);
    await expect(totals(page)).toContainText(line);
  },
);

Then("nothing is held back", async ({ page }) => {
  await expect(totals(page).getByText(/held back/)).toHaveCount(0);
  await expect(card(page).getByText(/held back/)).toHaveCount(0);
});

Then("the plan is out of date", async ({ page }) => {
  await expect(
    page.getByRole("region", { name: "The plan is out of date" }),
  ).toBeVisible();
});

When(
  "I add {string} with the note {string} and lock the list",
  async ({ page }, title: string, note: string) => {
    await card(page)
      .getByLabel("Add a chapter", { exact: true })
      .selectOption({ label: `C2 · ${title}` });
    await card(page).getByLabel("Your note", { exact: true }).fill(note);
    await card(page)
      .getByRole("button", { name: "Add to the list", exact: true })
      .click();
    await expect(
      draftRows(page).getByRole("listitem", { name: /^Draft row/ }),
    ).toHaveCount(1);
    await card(page)
      .getByRole("button", { name: "Lock the list", exact: true })
      .click();
    await expect(card(page).getByText(/^Locked on /)).toBeVisible();
  },
);

Then("{string} is listed as mine", async ({ page }, line: string) => {
  const row = lockedRows(page).getByRole("listitem").filter({ hasText: line });
  await expect(row).toContainText("Added by you");
  await expect(row).toContainText("my pick");
});

When("I clear {string} and save", async ({ page }, label: string) => {
  await card(page).getByRole("checkbox", { name: label }).uncheck();
  await card(page)
    .getByRole("button", { name: "Save extra-time settings", exact: true })
    .click();
  await expect(
    card(page).getByRole("status").filter({ hasText: "saved" }),
  ).toBeVisible();
});

Then("the line says {string}", async ({ page }, line: string) => {
  await expect(totals(page)).toContainText(line);
});

Then(
  "the new draft is shown above the locked list, which still reads {string}",
  async ({ page }, locked: string) => {
    const region = card(page);
    await expect(
      region.getByRole("heading", { name: "New draft" }),
    ).toBeVisible();
    await expect(region.getByText(new RegExp(`^${locked}`))).toBeVisible();
    const above = await region
      .getByRole("heading", { name: "New draft" })
      .evaluate((h, sel) => {
        const l = document.querySelector(sel);
        return l ? Boolean(h.compareDocumentPosition(l) & 4) : false;
      }, '[aria-label="Locked list"]');
    expect(above).toBe(true);
  },
);

When(
  "I change the priority of {string} to {int} with the keyboard",
  async ({ page }, title: string, priority: number) => {
    const select = card(page).getByLabel(`Priority for ${title}`, {
      exact: true,
    });
    await expect(select).toBeVisible();
    await select.focus();
    // type-ahead picks the option that starts with the digit, with no pop-up to open
    await page.keyboard.type(String(priority));
    await expect(select).toHaveValue(String(priority));
  },
);

Then(
  "the priority of {string} is still focused and the card says {string}",
  async ({ page }, title: string, words: string) => {
    await expect(
      card(page).getByRole("status").filter({ hasText: words }),
    ).toBeVisible();
    await expect(
      card(page).getByLabel(`Priority for ${title}`, { exact: true }),
    ).toBeFocused();
  },
);
