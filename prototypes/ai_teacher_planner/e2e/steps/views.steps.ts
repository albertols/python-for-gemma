// The browser steps of features/m5-views.feature (M5 Task 5.5): the day, week,
// month and unit views, and the radio group that switches between them.
// Today is Friday 20 November 2026.
import { expect, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { resetTo, YEAR_13 } from "../support/plan.ts";

const radio = (page: Page, name: string): Locator =>
  page.getByRole("radio", { name, exact: true });
const labelOf = (view: string) => view.charAt(0).toUpperCase() + view.slice(1);

async function openAddress(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole("radiogroup", { name: "View" })).toBeVisible();
}

Given("the board is open with the accepted plan", async ({ page, request }) => {
  await resetTo(request, "m2-planned");
  await openAddress(page, "/board");
  await expect(page.getByRole("table").first()).toBeVisible();
});

When(
  "I open the address {string}",
  async ({ page, request }, address: string) => {
    await resetTo(request, "m2-planned");
    await openAddress(page, address);
  },
);

When(
  "I switch the board to the {word} view",
  async ({ page }, view: string) => {
    // the radio itself is visually hidden: its label is what is clicked
    await page
      .locator("label")
      .filter({ has: radio(page, labelOf(view)) })
      .click();
    await expect(radio(page, labelOf(view))).toBeChecked();
  },
);

Then("the address shows view {word}", async ({ page }, view: string) => {
  await expect(page).toHaveURL(new RegExp(`[?&]view=${view}(&|$)`));
  await expect(radio(page, labelOf(view))).toBeChecked();
  // the view has drawn what it shows, not a loading message
  const shown = {
    day: page.getByRole("heading", { level: 2, name: /^\w+day \d/ }),
    week: page.getByRole("heading", { level: 2, name: /Week/ }),
    month: page.getByRole("heading", { level: 2, name: /^\w+ \d{4}$/ }),
    unit: page.getByRole("heading", {
      level: 2,
      name: /when each group covers/,
    }),
  }[view];
  if (!shown) throw new Error(`No such view: ${view}`);
  await expect(shown).toBeVisible();
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
});

Then(
  "the page has no serious accessibility violations in the other theme",
  async ({ page }) => {
    const toLight = page.getByRole("button", { name: "Switch to light theme" });
    const other = (await toLight.count()) > 0 ? "light" : "dark";
    const back = other === "light" ? "dark" : "light";
    await page
      .getByRole("button", { name: `Switch to ${other} theme` })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", other);
    await expectNoSeriousViolations(page);
    await page.getByRole("button", { name: `Switch to ${back} theme` }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", back);
  },
);

Then("the Fortnight view is chosen", async ({ page }) => {
  await expect(radio(page, "Fortnight")).toBeChecked();
  expect(new URL(page.url()).searchParams.has("view")).toBe(false);
});

Then(
  "the board shows two weeks, from Monday {int} {word} and Monday {int} {word}",
  async ({ page }, d1: number, m1: string, d2: number, m2: string) => {
    const regions = page.getByRole("region", { name: /^Week \d/ });
    await expect(regions).toHaveCount(2);
    await expect(regions.nth(0)).toContainText(`Monday ${d1} ${m1} 2026`);
    await expect(regions.nth(1)).toContainText(`Monday ${d2} ${m2} 2026`);
  },
);

When(
  "I open the unit view for the Year 13 course",
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    await openAddress(page, "/board?view=unit&course=ial-business-u4");
    await expect(page.getByRole("table")).toBeVisible();
  },
);

Then(
  "each chapter shows a date range for 13 1, 13 3 and 13 5",
  async ({ page }) => {
    const table = page.getByRole("table");
    for (const group of YEAR_13)
      await expect(
        table.getByRole("columnheader", { name: group, exact: true }),
      ).toBeVisible();
    const rows = table.locator("tbody tr");
    expect(await rows.count()).toBeGreaterThan(3);
    for (const row of await rows.all()) {
      const name = await row.getByRole("rowheader").textContent();
      for (const group of YEAR_13) {
        const cell = row.locator(`td[data-group="${group}"]`);
        // "30 Nov to 2 Dec", or one date for a one-lesson chapter, or "Declared" before she began
        await expect(cell, `${name}, ${group}`).toHaveText(
          /\d{1,2} [A-Z][a-z]{2,3}( to \d{1,2} [A-Z][a-z]{2,3})?|Declared/,
        );
        await expect(cell, `${name}, ${group}`).toContainText(
          /\d+ of \d+ taught/,
        );
      }
    }
  },
);

Then("I can change view with the arrow keys", async ({ page }) => {
  await radio(page, "Fortnight").focus();
  const order = ["Day", "Week", "Month", "Unit"];
  for (const next of order) {
    await page.keyboard.press("ArrowRight");
    await expect(radio(page, next)).toBeChecked();
    await expect(radio(page, next)).toBeFocused();
    await expect(page).toHaveURL(
      new RegExp(`[?&]view=${next.toLowerCase()}(&|$)`),
    );
  }
  // round to the start, which has no view in the address
  await page.keyboard.press("ArrowRight");
  await expect(radio(page, "Fortnight")).toBeChecked();
  await expect(radio(page, "Fortnight")).toBeFocused();
  expect(new URL(page.url()).searchParams.has("view")).toBe(false);
  await page.keyboard.press("ArrowLeft");
  await expect(radio(page, "Unit")).toBeChecked();
  // one stop for Tab: leaving the group does not walk through the other views
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => document.activeElement?.getAttribute("name")),
  ).not.toBe("board-view");
});

// ---- the filter ----

Then("the month shows lessons of 13 1 only", async ({ page }) => {
  const cells = page.locator("td[data-kind='pupil'] li");
  await expect(cells.first()).toBeVisible();
  const names = await cells.evaluateAll((els) =>
    els.map((e) => e.getAttribute("aria-label") ?? ""),
  );
  expect(names.length).toBeGreaterThan(0);
  expect(names.every((n) => n.startsWith("13 1,"))).toBe(true);
});

Then(
  "the address keeps {string} and {string}",
  async ({ page }, a: string, b: string) => {
    const search = new URL(page.url()).search;
    expect(search).toContain(a);
    expect(search).toContain(b);
  },
);

// ---- the month ----

const dayCell = (page: Page, date: string) =>
  page.locator(`td[data-date="${date}"]`);

Then(
  "22 December is marked {string} and has lessons",
  async ({ page }, label: string) => {
    const cell = dayCell(page, "2026-12-22");
    await expect(cell).toContainText(label);
    expect(await cell.locator("li").count()).toBeGreaterThan(0);
  },
);

Then(
  "23 December is greyed, with no week label and no lessons",
  async ({ page }) => {
    const cell = dayCell(page, "2026-12-23");
    await expect(cell).not.toHaveAttribute("data-kind", "pupil");
    await expect(cell).not.toContainText(/\bW[12]\b/);
    await expect(cell.locator("li")).toHaveCount(0);
    // greyed is not the only sign: the cell says why
    await expect(cell.locator("p")).toHaveCount(1);
  },
);

Then("a day of the month opens that day", async ({ page }) => {
  await page.getByRole("link", { name: "Open Tuesday 22 December" }).click();
  await expect(page).toHaveURL(/view=day/);
  await expect(page).toHaveURL(/w1=2026-12-22/);
  await expect(
    page.getByRole("heading", { level: 2, name: "Tuesday 22 December 2026" }),
  ).toBeVisible();
});

// ---- the day ----

Then("the day shown is {string}", async ({ page }, text: string) => {
  await expect(
    page.getByRole("heading", { level: 2, name: text }),
  ).toBeVisible();
});

When("I press the {string} button", async ({ page }, name: string) => {
  await page.getByRole("button", { name, exact: true }).click();
});

Then("the address shows w1 {word}", async ({ page }, date: string) => {
  await expect(page).toHaveURL(new RegExp(`w1=${date}`));
});

When("I focus the first lesson and press M", async ({ page }) => {
  const stop = page.locator("td[data-lessons] [data-title-stop]").first();
  await expect(stop).toBeVisible();
  await stop.focus();
  await page.keyboard.press("m");
});

Then("the {string} dialog opens", async ({ page }, name: string) => {
  await expect(page.getByRole("dialog", { name })).toBeVisible();
  await page.keyboard.press("Escape");
});

// ---- a phone ----

When("the screen is {int} pixels wide", async ({ page }, width: number) => {
  await page.setViewportSize({ width, height: 844 });
});

Then("the month scrolls inside its own frame", async ({ page }) => {
  const frame = page.getByRole("region", { name: /scrolls sideways/ });
  await expect(frame).toBeVisible();
  const [scroll, client] = await frame.evaluate((el) => [
    el.scrollWidth,
    el.clientWidth,
  ]);
  expect(scroll).toBeGreaterThan(client);
  await frame.focus();
  await expect(frame).toBeFocused();
});

Then(
  "a chapter that ended before today shows all its lessons as taught, as the board does",
  async ({ page, request }) => {
    // today is 20 November: Demand ended on 30 October for 13 1, and the board draws it as assumed
    const row = page.locator('tr[data-item="ch1"]');
    await expect(row.locator('td[data-group="13 1"]')).toContainText(
      /^(.*)(\d+) of \2 taught/,
    );
    await expect(row.locator('td[data-group="13 1"]')).not.toContainText(
      "0 of",
    );
    const res = await request.get(
      "/api/placements?from=2026-10-26&to=2026-10-30",
    );
    const body = (await res.json()) as {
      placements: { groupId: string; itemId: string | null; state: string }[];
    };
    const mine = body.placements.filter(
      (p) => p.groupId === "13 1" && p.itemId === "ch1",
    );
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((p) => p.state === "assumed")).toBe(true);
  },
);

// ---- pop-ups stay inside the window (Task 5.8a) ----

/** The one open pop-up panel (a Disclosure's non-modal dialog). */
const panelOf = (page: Page): Locator =>
  page.locator("td[data-lessons] [role=dialog]");

When("I open the menu of the first lesson", async ({ page }) => {
  const menu = page
    .locator("td[data-lessons] [data-lesson-menu] button")
    .first();
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(panelOf(page)).toBeVisible();
});

When(
  "I open the details of 13 3's spare lesson on Thursday 26 November",
  async ({ page }) => {
    await page
      .locator('td[data-date="2026-11-26"][data-period="4"]')
      .getByRole("button", { name: "Spare lesson" })
      .click();
    await expect(panelOf(page)).toBeVisible();
  },
);

Then("the open panel is inside the window", async ({ page }) => {
  const box = await panelOf(page).boundingBox();
  const view = page.viewportSize();
  if (!box || !view) throw new Error("no panel or no window");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
});

Then("the open panel is next to its card", async ({ page }) => {
  const panel = await panelOf(page).boundingBox();
  const card = await page
    .locator('td[data-date="2026-11-26"][data-period="4"]')
    .boundingBox();
  if (!panel || !card) throw new Error("no panel or no card");
  // it overlaps the card's columns and starts within a short step of the card
  expect(panel.x).toBeLessThan(card.x + card.width);
  expect(panel.x + panel.width).toBeGreaterThan(card.x);
  expect(Math.abs(panel.y - (card.y + card.height))).toBeLessThan(200);
});

Then(
  "the open panel has no serious accessibility violations in both themes",
  async ({ page }) => {
    // a click on the theme button would close the panel, so the theme is set on the page itself
    const was = await page.locator("html").getAttribute("data-theme");
    for (const theme of ["light", "dark"]) {
      await page.evaluate(
        (t) => document.documentElement.setAttribute("data-theme", t),
        theme,
      );
      await expect(panelOf(page)).toBeVisible();
      await expectNoSeriousViolations(page);
    }
    await page.evaluate(
      (t) =>
        t
          ? document.documentElement.setAttribute("data-theme", t)
          : document.documentElement.removeAttribute("data-theme"),
      was,
    );
  },
);

Then("focus is back on the menu button", async ({ page }) => {
  await expect(
    page.locator("td[data-lessons] [data-lesson-menu] button").first(),
  ).toBeFocused();
});

Then("focus is back on the {string} button", async ({ page }, name: string) => {
  await expect(
    page
      .locator('td[data-date="2026-11-26"][data-period="4"]')
      .getByRole("button", { name }),
  ).toBeFocused();
});
