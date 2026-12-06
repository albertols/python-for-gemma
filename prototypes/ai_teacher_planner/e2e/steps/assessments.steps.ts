// The browser steps of features/m6-assessments.feature: the assessments screen
// at /assessments. Today is fixed at Friday 20 November 2026; the world is
// "m6-coverage" (its "Given" is in coverage.steps.ts).
import { expect, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { resetTo } from "../support/plan.ts";

const SIX = ["13 1", "13 3", "13 5", "IB H", "IB S", "11D"];

const week = (page: Page, monday: string): Locator =>
  page.locator(`tr[data-week="${monday}"]`);
const cellOf = async (page: Page, monday: string, group: string) => {
  const heads = await page.getByRole("columnheader").allInnerTexts();
  const col = heads.findIndex((h) => h.trim().startsWith(group));
  expect(col, `a column for ${group}`).toBeGreaterThan(0);
  return week(page, monday)
    .locator("td")
    .nth(col - 1);
};
const entry = (cell: Locator, title: string): Locator =>
  cell.locator("li[data-entry]").filter({ hasText: title });

When("I open the assessments screen", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Assessments", exact: true })
    .click();
  await expect(page).toHaveURL(/\/assessments$/);
  await expect(
    page.getByRole("table", { name: "Assessments by week" }),
  ).toBeVisible();
});

Then(
  "I see a column for each of my six groups and the weeks from this term, empty runs in one line",
  async ({ page }) => {
    const heads = (
      await page
        .getByRole("table", { name: "Assessments by week" })
        .getByRole("columnheader")
        .allInnerTexts()
    ).map((h) => h.trim());
    for (const g of SIX)
      expect(
        heads.some((h) => h.startsWith(g)),
        g,
      ).toBe(true);
    // the plan-less groups say so
    await expect(page.getByText("No plan yet", { exact: true })).toHaveCount(3);
    // by default: this term on, with runs of empty weeks said in one line
    await expect(week(page, "2026-11-16")).toContainText("This week");
    await expect(page.locator("tr[data-week-gap]").first()).toContainText(
      "No assessments",
    );
    expect(await page.locator("tr[data-week]").count()).toBeLessThan(38);
  },
);

When("I show the whole year", async ({ page }) => {
  const toggle = page.getByRole("button", { name: "Show the whole year" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Show from this term" }),
  ).toHaveAttribute("aria-pressed", "true");
});

Then("I see a row for every week of the year", async ({ page }) => {
  // every Monday from the first term to the last: September to July is 40 weeks or more
  expect(await page.locator("tr[data-week]").count()).toBeGreaterThan(38);
  await expect(page.locator("tr[data-week-gap]")).toHaveCount(0);
  await expect(week(page, "2026-11-16")).toContainText("This week");
});

Then(
  "each Year 13 group shows its 12 mark question in its own week",
  async ({ page }) => {
    for (const [group, monday, day] of [
      ["13 1", "2026-12-07", "Friday 11 December"],
      ["13 5", "2026-12-07", "Friday 11 December"],
      ["13 3", "2026-12-14", "Tuesday 15 December"],
    ] as const) {
      const e = entry(await cellOf(page, monday, group), "12 mark");
      await expect(e, `${group} in the week of ${monday}`).toHaveCount(1);
      await expect(e).toContainText(day);
      await expect(e).toContainText("part of a lesson");
    }
    // and not in anyone else's week
    await expect(
      entry(await cellOf(page, "2026-12-14", "13 1"), "12 mark"),
    ).toHaveCount(0);
  },
);

Then(
  "13 3 shows the 20 mark test on its own day with the department's date beside it",
  async ({ page }) => {
    const e = entry(await cellOf(page, "2026-11-16", "13 3"), "20 mark");
    await expect(e).toContainText(
      "Tuesday 17 November (department date: Friday 13 November)",
    );
    // 13 1 sat it on the department's day: one date only
    const own = entry(await cellOf(page, "2026-11-09", "13 1"), "20 mark");
    await expect(own).toContainText("Friday 13 November");
    await expect(own).not.toContainText("department date");
  },
);

Then("each assessment says its length with extra time", async ({ page }) => {
  const e = entry(await cellOf(page, "2026-11-09", "13 1"), "20 mark");
  await expect(e).toContainText("30 minutes, 37 with extra time");
});

Then("I see the warning {string}", async ({ page }, words: string) => {
  await expect(
    page
      .getByRole("region", { name: "Warnings" })
      .getByRole("listitem")
      .filter({ hasText: words }),
  ).toHaveCount(1);
});

Then("the warning links to the scheme", async ({ page }) => {
  const link = page
    .getByRole("region", { name: "Warnings" })
    .getByRole("link", { name: /13 1 has no assessments in term 2/ });
  await expect(link).toHaveAttribute("href", "/scheme/ial-business-u4");
});

Then(
  "no warning says an assessment that has its lesson has none",
  async ({ page }) => {
    // a-ch2 is on each group's lesson behind her (M6 gate fix)
    await expect(
      page
        .getByRole("region", { name: "Warnings" })
        .getByText(/the plan has no lesson for it/),
    ).toHaveCount(0);
    await expect(page.getByText(/with no lesson in the plan/)).toHaveCount(0);
  },
);

Then(
  "the screen says the groups of a course with no plan have no warnings",
  async ({ page }) => {
    await expect(
      page
        .getByRole("region", { name: "Warnings" })
        .getByText(/no plan yet, so their groups have no warnings/),
    ).toBeVisible();
  },
);

Then("I see the Year 11 long report's three dates", async ({ page }) => {
  const panel = page.getByRole("region", {
    name: "Reports and parents' evenings",
  });
  const report = panel
    .getByRole("listitem")
    .filter({ hasText: "Year 11: Report 2: Long" });
  await expect(report).toContainText("30 November 2026");
  await expect(report).toContainText("4 December 2026");
  await expect(report).toContainText("11 December 2026");
  await expect(report).toContainText("In the next 14 days");
});

Then(
  "I see the Year 13 parents' evening on 26 November 2026 before the dates further away",
  async ({ page }) => {
    const items = page
      .getByRole("region", { name: "Reports and parents' evenings" })
      .getByRole("list")
      .last()
      .getByRole("listitem");
    await expect(items.first()).toContainText(
      "Year 13: Parent Meeting, 26 November 2026",
    );
    await expect(items.first()).toContainText("In the next 14 days");
  },
);

Then(
  "the week of 31 May shows the official exam for each Year 13 group",
  async ({ page }) => {
    for (const g of ["13 1", "13 3", "13 5"]) {
      const cell = await cellOf(page, "2027-05-31", g);
      await expect(cell.locator("[data-exam-week]")).toContainText(
        "Official exam: IAL Business Unit 4: Global Business (WBS14 01)",
      );
    }
    await expect(
      (await cellOf(page, "2027-05-31", "11D")).locator("[data-exam-week]"),
    ).toHaveCount(0);
  },
);

const twenty = async (page: Page, group: string) =>
  entry(
    await cellOf(page, group === "13 3" ? "2026-11-16" : "2026-11-09", group),
    "20 mark",
  );

Then(
  "{word} {word}'s 20 mark test is assumed sat",
  async ({ page }, y: string, g: string) => {
    const e = await twenty(page, `${y} ${g}`);
    await expect(e).toContainText("Assumed sat");
    await expect(e.getByRole("checkbox")).not.toBeChecked();
  },
);

When(
  "I tick Sat for {word} {word}'s 20 mark test with the keyboard",
  async ({ page }, y: string, g: string) => {
    const box = (await twenty(page, `${y} ${g}`)).getByRole("checkbox");
    await box.focus();
    await expect(box).toBeFocused();
    await page.keyboard.press("Space");
  },
);

Then(
  "{word} {word}'s 20 mark test is sat and I am told it was saved",
  async ({ page }, y: string, g: string) => {
    const e = await twenty(page, `${y} ${g}`);
    await expect(e.getByRole("checkbox")).toBeChecked();
    await expect(e).toContainText("Sat");
    await expect(e).not.toContainText("Assumed sat");
    await expect(page.getByRole("status")).toContainText(
      `Saved: ${y} ${g} sat 20 mark.`,
    );
  },
);

Then(
  "an assessment that has not happened yet has no Sat box",
  async ({ page }) => {
    const e = entry(await cellOf(page, "2026-12-07", "13 1"), "12 mark");
    await expect(e).toContainText("Coming up");
    await expect(e.getByRole("checkbox")).toHaveCount(0);
  },
);

Then(
  "the answer is still there when I open the screen again",
  async ({ page }) => {
    await page.reload();
    await expect(
      page.getByRole("table", { name: "Assessments by week" }),
    ).toBeVisible();
    const e = await twenty(page, "13 5");
    await expect(e.getByRole("checkbox")).toBeChecked();
    await expect(e).toContainText("Sat");
  },
);

Then(
  "the assessments page has no serious accessibility violations in the light theme",
  async ({ page }) => {
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expectNoSeriousViolations(page);
  },
);

When("I follow the link to coverage", async ({ page }) => {
  await page
    .getByRole("main")
    .getByRole("link", { name: "Coverage", exact: true })
    .click();
});

Then("I am on the coverage courses page", async ({ page }) => {
  await expect(page).toHaveURL(/\/coverage$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Coverage" }),
  ).toBeVisible();
});

// ---- the second planned course (m6-igcse) ----

Given(
  "11D has an accepted plan beside the Year 13 course",
  async ({ request }) => {
    await resetTo(request, "m6-igcse");
  },
);

Then(
  "the 11D column names its course, has its colour and is not marked {string}",
  async ({ page }, words: string) => {
    const head = page
      .getByRole("table", { name: "Assessments by week" })
      .getByRole("columnheader")
      .filter({ hasText: /^11D/ });
    await expect(head).toContainText("International GCSE Business");
    await expect(head).not.toContainText(words);
    // the group's colour is on its name
    await expect(head.locator("span[style*='background']").first()).toHaveText(
      "11D",
    );
    // only the IB course is without a plan
    await expect(page.getByText(words, { exact: true })).toHaveCount(2);
  },
);

Then(
  "11D shows each department assessment on its own lesson day, with the department's date beside it",
  async ({ page }) => {
    const first = entry(await cellOf(page, "2026-11-30", "11D"), "20 mark");
    await expect(first).toHaveCount(1);
    await expect(first).toContainText(
      "Monday 30 November (department date: Friday 27 November)",
    );
    const second = entry(await cellOf(page, "2026-12-14", "11D"), "12 mark");
    await expect(second).toHaveCount(1);
    await expect(second).toContainText(
      "Monday 14 December (department date: Friday 11 December)",
    );
  },
);

Then(
  "that warning links to the scheme of the IGCSE course",
  async ({ page }) => {
    await expect(
      page
        .getByRole("region", { name: "Warnings" })
        .getByRole("link", { name: /11D has no assessments in term 2/ }),
    ).toHaveAttribute("href", "/scheme/igcse-business");
  },
);
