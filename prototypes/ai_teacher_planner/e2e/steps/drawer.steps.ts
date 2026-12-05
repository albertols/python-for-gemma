// The browser steps of features/m5-drawer.feature (M5 Task 5.6): the lesson
// drawer and "Why is this here?". Today is Friday 20 November 2026; the
// horizon runs to Monday 23 November. Seed "m2-planned".
import { expect, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Then, When } from "../support/fixtures.ts";
import { resetTo } from "../support/plan.ts";

/** 13 1's Prices 1 of 2, Monday 30 November, period 5: its title button's name holds the words it shows. */
const PRICES_1 = "Open Prices · 1 of 2";
/** 13 3's spare lesson on Thursday 26 November, period 4, before the assessment on 27 November (13 3 sits it on 1 December). */
const SPARE_CELL =
  'td[data-group="13 3"][data-date="2026-11-26"][data-period="4"]';

const drawer = (page: Page): Locator =>
  page.getByRole("dialog", { name: /^Prices · 1 of 2|^Spare lesson/ });
const why = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Why is this here?" });
const titleOf = (page: Page): Locator =>
  page
    .locator('td[data-group="13 1"][data-date="2026-11-30"][data-period="5"]')
    .getByRole("button", { name: PRICES_1 });

/** Presses a button by the keyboard: focus, check, Enter. */
async function press(page: Page, button: Locator) {
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
}

/** Switches to the other theme (outside any open dialog). */
async function switchTheme(page: Page) {
  const toLight = page.getByRole("button", { name: "Switch to light theme" });
  const other = (await toLight.count()) > 0 ? "light" : "dark";
  await page.getByRole("button", { name: `Switch to ${other} theme` }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", other);
}

/**
 * Enter on Prices 1 of 2's title opens the card in place (M5b B.3); "More…" in
 * it opens the drawer. A card left open by the last visit is not toggled shut.
 */
async function openDrawerFromTitle(page: Page, byKeyboard: boolean) {
  const title = titleOf(page);
  if ((await title.getAttribute("aria-expanded")) !== "true") {
    if (byKeyboard) await press(page, title);
    else await title.click();
  }
  await expect(title).toHaveAttribute("aria-expanded", "true");
  const more = page
    .locator('td[data-group="13 1"][data-date="2026-11-30"][data-period="5"]')
    .getByRole("button", { name: /^More/ });
  if (byKeyboard) await press(page, more);
  else await more.click();
}

/** Enter on Prices 1 of 2's title, then Enter on "More…", opens its drawer, with the focus inside it. */
async function openPricesByKeyboard(page: Page) {
  await openDrawerFromTitle(page, true);
  await expect(drawer(page)).toBeVisible();
  await expect(
    drawer(page).getByRole("heading", { name: "Prices · 1 of 2" }),
  ).toBeVisible();
  expect(
    await drawer(page).evaluate((d) => d.contains(document.activeElement)),
  ).toBe(true);
}

// ---- Why is this here ----

When(
  'I open a spare lesson and choose "Why is this here?"',
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    await page.goto("/board?w1=2026-11-26");
    const cell = page.locator(SPARE_CELL);
    await expect(cell).toHaveAttribute("data-lessons", /^flex:13 3:/);
    // a spare lesson's card has its own button for its words: the drawer opens from its menu
    await press(page, cell.getByRole("button", { name: "Lesson menu" }));
    const menu = page.getByRole("dialog", { name: /^Lesson menu, 13 3/ });
    await expect(menu).toBeVisible();
    await press(page, menu.getByRole("button", { name: "Open the lesson" }));
    await expect(drawer(page)).toBeVisible();
    await press(
      page,
      drawer(page).getByRole("button", { name: "Why is this here?" }),
    );
    await expect(why(page)).toBeVisible();
    await expectNoSeriousViolations(page);
  },
);

Then(
  "I see how many lessons this group has before the assessment and how many the tightest group has",
  async ({ page }) => {
    await expect(why(page)).toContainText(
      "A lesson this group has before the next checkpoint that the other groups do not.",
    );
    await expect(why(page)).toContainText(
      "13 3 has 9 lessons before the assessment on 27 November; the group with the fewest has 8.",
    );
    await expect(why(page)).toContainText("(from the school calendar)");
  },
);

// ---- The drawer shows the specification points ----

When("I open a teaching lesson", async ({ page, request }) => {
  await resetTo(request, "m2-planned");
  await page.goto("/board?w1=2026-11-30");
  await openDrawerFromTitle(page, false);
  await expect(drawer(page)).toBeVisible();
});

Then("I see its specification points with their codes", async ({ page }) => {
  const points = drawer(page).getByRole("region", {
    name: "Specification points",
  });
  await expect(points).toContainText("1.4");
  await expect(points).toContainText("Invented point 4");
  // the rest of the drawer: where, the reason, its history, the menu's actions, her plan
  await expect(drawer(page)).toContainText("Monday 30 November 2026");
  await expect(drawer(page)).toContainText("Planned");
  await expect(
    drawer(page).getByRole("region", { name: "History" }),
  ).toContainText("Nothing is recorded for this lesson yet.");
  const actions = drawer(page).getByRole("region", { name: "Actions" });
  for (const label of [
    "Move to…",
    "Merge with the next lesson",
    "Add homework for after this lesson",
    "Replace this lesson with homework",
    "A lesson was lost…",
  ])
    await expect(actions.getByRole("button", { name: label })).toBeVisible();
  await expect(drawer(page).getByLabel("Plan for this lesson")).toBeVisible();
});

// ---- The drawer is usable by keyboard and accessible ----

When(
  "I open a lesson with Enter and close it with Escape",
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    await page.goto("/board?w1=2026-11-30");
    for (const _theme of ["first", "other"]) {
      await openPricesByKeyboard(page);
      await expectNoSeriousViolations(page);
      await press(
        page,
        drawer(page).getByRole("button", { name: "Why is this here?" }),
      );
      await expect(why(page)).toBeVisible();
      await expect(why(page)).toContainText(
        "Everything due before the next assessment fits for every group",
      );
      await expectNoSeriousViolations(page);
      // Escape closes the popover first, then the drawer
      await page.keyboard.press("Escape");
      await expect(why(page)).toHaveCount(0);
      await expect(drawer(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(drawer(page)).toHaveCount(0);
      await expect(titleOf(page)).toBeFocused();
      if (_theme === "first") await switchTheme(page);
    }
    // an action in the drawer is the menu's: Move to… opens, and Escape comes back to the lesson
    await openPricesByKeyboard(page);
    await press(page, drawer(page).getByRole("button", { name: "Move to…" }));
    await expect(drawer(page)).toHaveCount(0);
    const move = page.getByRole("dialog", { name: "Move to…" });
    await expect(move).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(move).toHaveCount(0);
    // and once more by Escape alone, for the Then
    await expect(titleOf(page)).toBeFocused();
    await openPricesByKeyboard(page);
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);
  },
);

Then("focus is back on the lesson", async ({ page }) => {
  await expect(titleOf(page)).toBeFocused();
});
