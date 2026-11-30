// The browser steps of features/m2c-extra-time-screens.feature (the card and the line under the totals).
import { expect, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, proposalDialog, resetTo } from "../support/plan.ts";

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
    // she sees what she chose at once, not after the save has come back
    await expect(select).toHaveValue(String(priority), { timeout: 700 });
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

When("the saving of the draft is slow", async ({ page }) => {
  await page.route("**/extra-time/draft", async (route) => {
    if (route.request().method() === "PUT")
      await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
});

When(
  "I change the extra lessons of {string} to {int} with the keyboard while it saves",
  async ({ page }, title: string, lessons: number) => {
    const select = card(page).getByLabel(`Extra lessons for ${title}`, {
      exact: true,
    });
    await select.focus();
    await page.keyboard.type(String(lessons));
    // what she chose stays on screen while the first save is still running
    await expect(select).toHaveValue(String(lessons), { timeout: 700 });
  },
);

Then(
  "{string} shows priority {int} and {int} extra lesson, and the card says {string}",
  async (
    { page },
    title: string,
    priority: number,
    lessons: number,
    words: string,
  ) => {
    await expect(
      card(page).getByRole("status").filter({ hasText: words }),
    ).toBeVisible();
    await expect(
      card(page).getByLabel(`Priority for ${title}`, { exact: true }),
    ).toHaveValue(String(priority));
    await expect(
      card(page).getByLabel(`Extra lessons for ${title}`, { exact: true }),
    ).toHaveValue(String(lessons));
  },
);

Then(
  "the stored draft has {string} at priority {int} and {int} extra lesson",
  async ({ request }, title: string, priority: number, lessons: number) => {
    const res = await request.get(`/api/courses/${COURSE}/extra-time`);
    const view = (await res.json()) as {
      draft: {
        rows: { title: string; priority: number; cap: number }[];
      } | null;
    };
    const row = view.draft?.rows.find((r) => r.title === title);
    expect([row?.priority, row?.cap]).toEqual([priority, lessons]);
  },
);

// ---- the proposal and the board (Task 2c.8) ----

/** 13 1's extra lesson of Prices: the second week of the fortnight from Monday 30 Nov; Friday 4 December, period 6. */
const EXTRA_DATE = "2026-12-04";
const extraCell = (page: Page) =>
  page.locator(`td[data-date="${EXTRA_DATE}"][data-period="6"]`);

Then(
  "the proposal lists {string} for 13 1, 13 3 and 13 5",
  async ({ page }, line: string) => {
    const dialog = proposalDialog(page);
    await expect(dialog).toBeVisible();
    for (const group of ["13 1", "13 3", "13 5"]) {
      const mine = dialog.getByRole("region", { name: `Changes for ${group}` });
      await expect(
        mine.getByRole("listitem").filter({ hasText: line }),
      ).toHaveCount(1);
      await expect(
        mine.getByRole("listitem").filter({ hasText: line }),
      ).toContainText("set in most invented past papers");
    }
  },
);

Then("the proposal holds nothing back", async ({ page }) => {
  const dialog = proposalDialog(page);
  await expect(dialog).not.toContainText("held back");
  await expect(
    dialog.getByRole("heading", { name: "Extra lessons" }),
  ).toHaveCount(0);
});

Then(
  "the board shows 13 1's {string} with {string}",
  async ({ page }, title: string, label: string) => {
    await expect(proposalDialog(page)).toBeHidden();
    // the fortnight that holds Friday 4 December
    await page.goto("/board?w1=2026-11-30");
    const cell = extraCell(page);
    await expect(cell).toHaveAttribute("aria-label", /^13 1,/);
    await expect(cell).toContainText(title);
    await expect(cell).toContainText(label);
    await expect(cell).toHaveAccessibleDescription(
      "Prices, 3 of 3 · extra, Extra lesson: set in most invented past papers; covers four invented points, planned",
    );
  },
);

When("I open {string} on the extra lesson", async ({ page }, name: string) => {
  await extraCell(page).getByRole("button", { name, exact: true }).click();
});

Then(
  "the extra lesson's panel says {string}",
  async ({ page }, text: string) => {
    const cell = extraCell(page);
    await expect(
      cell.getByRole("button", { name: "Why is this here?", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    // the cell's hidden description already holds the reason, so look at the panel itself
    const panel = cell.getByRole("dialog", { name: "Why is this here?" });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(text);
  },
);
