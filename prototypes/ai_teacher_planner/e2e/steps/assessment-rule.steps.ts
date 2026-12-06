// The browser steps of features/m2b-rule-screens.feature and features/m2b-assessment-rule.feature (her-year is engine only).
import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import {
  COURSE,
  PINNED_TODAY,
  proposalDialog,
  resetTo,
  TEST,
} from "../support/plan.ts";

const card = (page: Page) =>
  page.getByRole("region", { name: "Assessment rule", exact: true });
const drafted = (page: Page) =>
  page.getByRole("region", { name: "Drafted from your rule", exact: true });

Given(
  "the course has an accepted plan and Year 13 report deadlines",
  async ({ request }) => {
    await resetTo(request, "m2b-reports");
  },
);

/** The seed's head holds no drafts: a proposal brings them in, and she accepts it. */
async function acceptAProposal(request: APIRequestContext): Promise<void> {
  const proposal = await request.post(`/api/plans/${COURSE}/proposals`);
  expect(proposal.ok()).toBe(true);
  const { baseRevisionId, candidateKey } = (await proposal.json()) as {
    baseRevisionId: string | null;
    candidateKey: string;
  };
  const accepted = await request.post(`/api/plans/${COURSE}/accept`, {
    data: { baseRevisionId, candidateKey },
  });
  expect(accepted.ok()).toBe(true);
}

Given(
  "the course has an accepted plan and Year 13 report deadlines and I accepted the drafts",
  async ({ request }) => {
    await resetTo(request, "m2b-reports");
    await acceptAProposal(request);
    expect(PINNED_TODAY).toBe("2026-11-20");
  },
);

When("I open the scheme of work", async ({ page }) => {
  await page.goto(`/scheme/${COURSE}`);
  await expect(
    page.getByRole("heading", { level: 1, name: /Scheme of work/ }),
  ).toBeVisible();
  await expect(card(page)).toBeVisible();
});

Then(
  "the {string} card lists {string}, {string}, {string} and {string} in that order",
  async (
    { page },
    _card: string,
    a: string,
    b: string,
    c: string,
    d: string,
  ) => {
    await expect(
      card(page).getByRole("list", { name: "Reports" }).getByRole("heading"),
    ).toHaveText([a, b, c, d]);
  },
);

Then(
  "{string} is set to {string}",
  async ({ page }, report: string, choice: string) => {
    await expect(
      card(page)
        .getByRole("group", { name: `What ${report} needs` })
        .getByRole("radio", { name: choice }),
    ).toBeChecked();
  },
);

/** The drafts of one report: its lines, or nothing when it has no heading. */
const draftBox = (page: Page, title: string) =>
  drafted(page).locator("div", {
    has: page.getByRole("heading", { name: title, exact: true }),
  });

Then(
  "{string} lists {string} for 13 1, 13 3 and 13 5",
  async ({ page }, _name: string, title: string) => {
    const lines = draftBox(page, title).last().getByRole("listitem");
    await expect(lines).toHaveCount(3);
    for (const [n, group] of ["13 1", "13 3", "13 5"].entries())
      await expect(lines.nth(n)).toContainText(new RegExp(`^${group} · `));
    await expect(lines.first()).toContainText(
      "Friday 5 March, period 6 · 30 minutes, whole lesson · Covers",
    );
    await expect(lines.first()).toContainText("before Report 4 (12 Mar)");
  },
);

Then(
  "the page has no serious accessibility violations in the light theme",
  async ({ page }) => {
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expectNoSeriousViolations(page);
  },
);

When(
  "I change the latest days before to {int} and save the rule",
  async ({ page }, days: number) => {
    await card(page).getByLabel("Latest, days before").fill(String(days));
    await card(page).getByRole("button", { name: "Save the rule" }).click();
  },
);

Then("the rule is saved and the plan is out of date", async ({ page }) => {
  await expect(card(page).getByRole("status")).toHaveText("The rule is saved.");
  await expect(
    page.getByRole("region", { name: "The plan is out of date" }),
  ).toBeVisible();
});

When(
  "I press {string} for Report {int}",
  async ({ page }, button: string, n: number) => {
    const name = new RegExp(`^${button} for Report ${n}:`);
    // the button is in the drafts, or (Draft it again) in the card's row
    const where = button === "Draft it again" ? card(page) : drafted(page);
    await where.getByRole("button", { name }).click();
  },
);

Then(
  "{string} lists nothing for Report {int} and the plan is out of date",
  async ({ page }, _name: string, n: number) => {
    await expect(
      drafted(page).getByRole("heading", {
        name: `Assessment for Report ${n}`,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "The plan is out of date" }),
    ).toBeVisible();
  },
);

Then(
  "the scheme lists {string} as my assessment, and {string} lists nothing for Report {int}",
  async ({ page, request }, title: string, _name: string, n: number) => {
    await expect(
      drafted(page).getByRole("heading", {
        name: `Assessment for Report ${n}`,
      }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("table", { name: "Scheme of work" })
        .getByRole("row", { name: new RegExp(`^${title}\\b`) }),
    ).toBeVisible();
    const res = await request.get(`/api/scheme/${COURSE}`, { headers: TEST });
    const { items } = (await res.json()) as {
      items: {
        title: string;
        provenance: { origin: string };
        assessment: { forReport?: string } | null;
      }[];
    };
    const mine = items.find((i) => i.title === title);
    expect(mine?.provenance.origin).toBe("teacher");
    expect(mine?.assessment?.forReport).toBe("13/A level/Report 4: Long");
  },
);

Given(
  "Year 13 report deadlines, and only 13 1 has a position",
  async ({ request }) => {
    await resetTo(request, "m2b-reports");
    const all = (await (
      await request.get(`/api/positions/${COURSE}`)
    ).json()) as { groupId: string }[];
    expect(all.length).toBe(3);
    const res = await request.put(`/api/positions/${COURSE}`, {
      data: { positions: all.filter((p) => p.groupId === "13 1") },
    });
    expect(res.status()).toBe(200);
  },
);

Then(
  "the {string} card says {string} and names 13 3 and 13 5, and {string} says {string}",
  async (
    { page },
    _card: string,
    said: string,
    _drafts: string,
    line: string,
  ) => {
    await expect(card(page)).toContainText(said);
    await expect(card(page)).toContainText("Say where 13 3 and 13 5 are");
    await expect(card(page)).not.toContainText("13 1 and");
    // the rows stay, but no status line or draft claims anything
    await expect(
      card(page).getByRole("list", { name: "Reports" }).getByRole("heading"),
    ).toHaveCount(4);
    await expect(card(page)).not.toContainText("Drafted for");
    await expect(drafted(page)).toContainText(line);
    await expect(drafted(page).getByRole("listitem")).toHaveCount(0);
  },
);

Then(
  "the proposal lists {string} for {int} {int}",
  async ({ page }, line: string, a: number, b: number) => {
    const group = proposalDialog(page).getByRole("region", {
      name: `Changes for ${a} ${b}`,
    });
    await expect(
      group.getByRole("listitem").filter({ hasText: line }),
    ).toHaveCount(1);
  },
);

/** The cell a draft is in: Friday 5 March 2027, period 6, is 13 1's. */
const cellOf = (page: Page, date: string, period: number) =>
  page.locator(`td[data-date="${date}"][data-period="${period}"]`);

Then(
  "the board on {int} March {int} shows {int} {int}'s {string} with {string}",
  async (
    { page },
    day: number,
    year: number,
    g: number,
    h: number,
    title: string,
    label: string,
  ) => {
    // the fortnight that holds the day: the Monday of its week
    const date = `${year}-03-${String(day).padStart(2, "0")}`;
    await expect(proposalDialog(page)).toBeHidden();
    await page.goto(`/board?w1=${year}-03-01`);
    const draft = cellOf(page, date, 6);
    await expect(draft).toHaveAttribute(
      "aria-label",
      new RegExp(`^${g} ${h},`),
    );
    await expect(draft).toContainText(title);
    await expect(draft).toContainText(label);
  },
);

When("I open {string} on it", async ({ page }, name: string) => {
  await cellOf(page, "2027-03-05", 6)
    .getByRole("button", { name, exact: true })
    .click();
});

Then("the open panel on it says {string}", async ({ page }, text: string) => {
  // the cell's hidden description already holds the reason, so look at the panel itself
  const cell = cellOf(page, "2027-03-05", 6);
  await expect(
    cell.getByRole("button", { name: "Why is this here?", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  const panel = cell.getByRole("dialog", { name: "Why is this here?" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(text);
});

Then(
  "an unrenamed spare lesson before the revision block shows {string} and its button still reads {string}",
  async ({ page }, shows: string, button: string) => {
    await page.goto("/board?w1=2026-11-16");
    // 13 3's spare lesson on 26 Nov is before its revision block
    const spare = cellOf(page, "2026-11-26", 4);
    await expect(
      spare.getByRole("button", { name: button, exact: true }),
    ).toBeVisible();
    await expect(spare).toContainText(shows);
    await expect(spare).toHaveAccessibleDescription(
      `${button}, ${shows}, planned`,
    );
  },
);

// ---- features/m2b-assessment-rule.feature ----

Given(
  "my Year 13 reports and rule, and no assessment of mine between 23 February and 12 March",
  async ({ request }) => {
    await resetTo(request, "m2b-reports");
    await acceptAProposal(request);
  },
);

When("the planner plans", async ({ page }) => {
  await page.goto(`/scheme/${COURSE}`);
  await expect(card(page)).toBeVisible();
});

Then(
  "13 1, 13 3 and 13 5 each get {string} in their latest lesson 7 to 14 days before 12 March",
  async ({ page }, title: string) => {
    const lines = draftBox(page, title).last().getByRole("listitem");
    await expect(lines).toHaveCount(3);
    for (const [n, group] of ["13 1", "13 3", "13 5"].entries()) {
      await expect(lines.nth(n)).toContainText(new RegExp(`^${group} · `));
      const text = (await lines.nth(n).textContent()) ?? "";
      const days = Number(
        /(\d+) days? before Report 4 \(12 Mar\)/.exec(text)?.[1],
      );
      expect(days).toBeGreaterThanOrEqual(7);
      expect(days).toBeLessThanOrEqual(14);
    }
  },
);

Then("13 3's says {string}", async ({ page }, said: string) => {
  await expect(
    drafted(page)
      .getByRole("listitem")
      .filter({ hasText: /^13 3 · / }),
  ).toContainText(said);
});

When(
  "I choose {string} for Report {int}",
  async ({ page }, button: string, n: number) => {
    await page.goto(`/scheme/${COURSE}`);
    await drafted(page)
      .getByRole("button", { name: new RegExp(`^${button} for Report ${n}:`) })
      .click();
  },
);

/** Accept a new proposal, then read the fortnight of 1 March on the board. */
async function boardAfterPlanning(
  page: Page,
  request: APIRequestContext,
): Promise<void> {
  await acceptAProposal(request);
  await page.goto("/board?w1=2027-03-01");
  await expect(page.getByRole("table").first()).toBeVisible();
}

Then(
  "nothing is drafted for Report {int} in any group",
  async ({ page, request }, n: number) => {
    await expect(
      drafted(page).getByRole("heading", {
        name: `Assessment for Report ${n}`,
      }),
    ).toHaveCount(0);
    await boardAfterPlanning(page, request);
    const cells = page.locator('td[data-kind="lesson"]');
    await expect(
      cells.filter({ hasText: `Assessment for Report ${n}` }),
    ).toHaveCount(0);
  },
);

When("I make the Report {int} draft mine", async ({ page }, n: number) => {
  await page.goto(`/scheme/${COURSE}`);
  await drafted(page)
    .getByRole("button", { name: new RegExp(`^Make it mine for Report ${n}:`) })
    .click();
  await expect(
    page
      .getByRole("table", { name: "Scheme of work" })
      .getByRole("row", { name: /^Assessment for Report 4\b/ }),
  ).toBeVisible();
});

Then(
  "my assessment for Report {int} is in the same three lessons and nothing is drafted beside it",
  async ({ page, request }, n: number) => {
    const title = `Assessment for Report ${n}`;
    await expect(
      drafted(page).getByRole("heading", { name: title }),
    ).toHaveCount(0);
    await boardAfterPlanning(page, request);
    const mine = page
      .locator('td[data-kind="lesson"]')
      .filter({ hasText: title });
    await expect(mine).toHaveCount(3);
    await expect(
      page.locator('td[data-kind="lesson"]').filter({
        hasText: "Assessment (from your rule)",
      }),
    ).toHaveCount(0);
  },
);

When(
  "I delete {string} on the scheme and save",
  async ({ page }, title: string) => {
    await page
      .getByRole("button", { name: `Delete ${title}`, exact: true })
      .click();
    await page.getByRole("button", { name: "Save scheme" }).click();
    await expect(
      page.getByRole("button", { name: "Save scheme" }),
    ).toBeDisabled();
  },
);

Then(
  "{string} is gone from the scheme, and {string} lists it for 13 1, 13 3 and 13 5",
  async ({ page }, title: string, _name: string) => {
    await expect(
      page
        .getByRole("table", { name: "Scheme of work" })
        .getByRole("row", { name: new RegExp(`^${title}\\b`) }),
    ).toHaveCount(0);
    const lines = draftBox(page, title).last().getByRole("listitem");
    await expect(lines).toHaveCount(3);
    for (const [n, group] of ["13 1", "13 3", "13 5"].entries())
      await expect(lines.nth(n)).toContainText(new RegExp(`^${group} · `));
  },
);
