// The browser steps of features/m6-coverage.feature and of
// features/11-coverage.feature (spec section 17, scenario 11): the coverage
// screen at /coverage/{courseId}, for one group at a time. Today is fixed at
// Friday 20 November 2026; "m6-coverage" is the world described in the feature.
import { expect, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, resetTo } from "../support/plan.ts";

const point = (page: Page, code: string): Locator =>
  page.getByRole("listitem").filter({ hasText: new RegExp(`^${code}\\b`) });
const points = (page: Page): Locator => page.locator("li[data-spec-point]");
const summary = (page: Page): Locator =>
  page.getByRole("region", { name: "Summary" });

/** The choice is kept in the address, so it settles a moment after the click. */
async function choose(page: Page, name: string) {
  const radio = page.getByRole("radio", { name, exact: true });
  await radio.click();
  await expect(radio).toBeChecked();
}

async function openFor(page: Page, groupId: string) {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Coverage", exact: true })
    .click();
  await page
    .getByRole("link", { name: /^Open coverage for IAL Business/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/coverage/${COURSE}`));
  await choose(page, groupId);
  await expect(summary(page)).toBeVisible();
}

// ---- features/m6-coverage.feature ----

Given(
  "13 1 has finished the unit and sat the 20 mark test",
  async ({ request }) => {
    await resetTo(request, "m6-coverage");
  },
);

When(
  /^I open coverage for the Year 13 course and choose (13 \d)$/,
  async ({ page }, groupId: string) => {
    await openFor(page, groupId);
  },
);

When(
  "I open coverage for the Year 13 course from its address",
  async ({ page }) => {
    await page.goto(`/coverage/${COURSE}?group=13%201`);
  },
);

When(/^I choose (13 \d)$/, async ({ page }, groupId: string) => {
  await choose(page, groupId);
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: new RegExp(`for ${groupId}$`),
    }),
  ).toBeVisible();
});

Then(
  "each specification point shows a state in words and its evidence",
  async ({ page }) => {
    const all = points(page);
    await expect(all).toHaveCount(8);
    // measured on m6-coverage for 13 3: nine lessons delivered, the plan's own past
    const expected: [string, string, string | null][] = [
      ["1.1", "Taught", "assumed from the plan"],
      ["1.2", "Taught", "assumed from the plan"],
      ["1.3", "Partly taught", "assumed from the plan"],
      ["1.4", "Not started", "none yet"],
      ["1.5", "Not in your scheme", null],
      ["1.6", "HL only", null],
      ["2.7", "Taught in another year", null],
      ["2.8", "Taught in another year", null],
    ];
    for (const [code, state, evidence] of expected) {
      // units out of scope are collapsed: open them to read their points
      const row = page.locator(`li[data-spec-point][data-code="${code}"]`);
      await row.evaluate((el) => {
        const d = el.closest("details");
        if (d) d.open = true;
      });
      await expect(row.getByText(state, { exact: true })).toBeVisible();
      if (evidence !== null)
        await expect(row).toContainText(`Evidence: ${evidence}`);
      else await expect(row).not.toContainText("Evidence:");
    }
  },
);

Then("the summary says {string}", async ({ page }, words: string) => {
  await expect(summary(page)).toContainText(words);
});

Then(
  "point {word} is assessed at chapter level by {string} and I confirmed it",
  async ({ page }, code: string, title: string) => {
    await expect(point(page, code)).toContainText(
      `Assessed at chapter level by ${title} (you confirmed it)`,
    );
  },
);

Then(
  "point {word} is assessed at chapter level by {string}, assumed",
  async ({ page }, code: string, title: string) => {
    await expect(point(page, code)).toContainText(
      `Assessed at chapter level by ${title} (assumed: its lesson has passed)`,
    );
    await expect(point(page, code)).not.toContainText("you confirmed it");
  },
);

Then(
  "in the light theme the page has no serious accessibility violations",
  async ({ page }) => {
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    // the page shows 13 1: its flagged point and the confirmed assessment are on it
    await expect(page.getByText("Taught, never assessed")).toBeVisible();
    await expectNoSeriousViolations(page);
  },
);

When("I filter to gaps only", async ({ page }) => {
  await choose(page, "Gaps only");
});

Then(
  "I see only points that are not started, partly taught or not in my scheme",
  async ({ page }) => {
    // measured on m6-coverage for 13 3
    await expect(points(page)).toHaveCount(3);
    const states = await points(page).evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-state")),
    );
    expect(states.sort()).toEqual(["not-in-scheme", "not-started", "partial"]);
    await expect(point(page, "1.1")).toHaveCount(0);
    await expect(point(page, "1.2")).toHaveCount(0);
  },
);

Then(
  "the unit {string} is collapsed and says {string}",
  async ({ page }, unit: string, words: string) => {
    const details = page.locator("details").filter({ hasText: unit });
    await expect(details).toHaveCount(1);
    await expect(details).not.toHaveAttribute("open", /.*/);
    await expect(details.locator("summary")).toContainText(words);
    await expect(points(page).filter({ hasText: /^2\.7/ })).toBeHidden();
  },
);

Then("I can open it with the keyboard to read its points", async ({ page }) => {
  const summaryEl = page.locator("details > summary").first();
  await summaryEl.focus();
  await page.keyboard.press("Enter");
  await expect(point(page, "2.7")).toBeVisible();
  await expect(point(page, "2.7")).toContainText("Taught in another year");
});

Given("the course's pack is not locked", async ({ request }) => {
  await resetTo(request, "m2-draft-pack");
});

Then(
  "coverage says the pack must be reviewed and locked first",
  async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Review and lock the pack first" }),
    ).toBeVisible();
    await expect(
      page.getByText("Review and lock the pack for this course first."),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Open the pack review" }),
    ).toHaveAttribute("href", `/setup/courses/${COURSE}/pack`);
    await expect(points(page)).toHaveCount(0);
  },
);

// ---- features/11-coverage.feature (spec section 17, scenario 11) ----

Given("a unit has ended for 13 1", async ({ page, request }) => {
  await resetTo(request, "m6-coverage");
  await page.goto(`/coverage/${COURSE}?group=13%201`);
  await expect(summary(page)).toContainText("Taught 4");
});

Given("one of its spec points has no sat assessment", async ({ page }) => {
  // ch4's point: nothing assesses ch4
  await expect(point(page, "1.4")).toContainText("Taught");
  await expect(point(page, "1.4")).not.toContainText(
    "Assessed at chapter level",
  );
});

Then("that point shows {string}", async ({ page }, words: string) => {
  await expect(point(page, "1.4")).toContainText(new RegExp(words, "i"));
});

Then(
  "a point of the same unit that a sat assessment covers is not flagged",
  async ({ page }) => {
    await expect(point(page, "1.1")).toContainText("you confirmed it");
    await expect(point(page, "1.1")).not.toContainText(/never assessed/i);
    // the only flagged point of the page
    await expect(page.getByText("Taught, never assessed")).toHaveCount(1);
  },
);
