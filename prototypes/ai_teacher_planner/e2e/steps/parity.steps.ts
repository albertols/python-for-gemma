// The browser steps of features/m3-parity.feature and of
// features/06-worked-example.feature (spec section 17, scenario 6): the parity
// screen at /parity/{courseId}, and catch-up options previewed before they are
// applied. Today is fixed at Friday 20 November 2026.
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, resetTo, YEAR_13 } from "../support/plan.ts";

/** The ch3 assessment, Friday 11 December 2026: 13 3 has no spare lesson before it in "m3-short". */
const CH3_TEST = "12 mark";
/** The ch2 test, Friday 27 November 2026: 13 3 has one spare lesson before it. */
const CH2_TEST = "20 mark";
const JITTER =
  "These groups are normally up to 1 lesson apart during a fortnight, because of the timetable";
const WITHIN_JITTER =
  "The groups are within the timetable's normal difference.";
/** The words a slack cell starts with. */
const IN_WORDS = /^(level|\d+ spare|\d+ short)/;

/** Which assessment a scenario is about, and the day 13 3 loses its lesson before it. */
const windowOf = new WeakMap<Page, { checkpoint: string; date: string }>();

const table = (page: Page): Locator =>
  page.getByRole("table", { name: "Slack before each checkpoint" });
const row = (page: Page, checkpoint: string): Locator =>
  table(page).getByRole("row", { name: new RegExp(`^${checkpoint}\\b`) });
/** One group's cell in a checkpoint's row: the columns follow the groups. */
const cell = (page: Page, checkpoint: string, groupId: string): Locator =>
  row(page, checkpoint).getByRole("cell").nth(YEAR_13.indexOf(groupId));
const optionsOf = (page: Page, groupId: string, checkpoint: string): Locator =>
  page.getByRole("region", {
    name: `Catch-up options for ${groupId} before ${checkpoint}`,
  });

async function openParity(page: Page) {
  await page.goto(`/parity/${COURSE}`);
  await expect(table(page)).toBeVisible();
}

/** 13 3's lesson on one day, period 3, cancelled for a closure, previewed and applied through the change routes. */
async function closeAndApply(request: APIRequestContext, date: string) {
  const change = {
    kind: "add-disruption",
    input: {
      scope: "groups",
      groupIds: ["13 3"],
      from: date,
      to: date,
      periods: [3],
      reason: "Closure",
    },
    coverChoices: [],
  };
  const preview = await request.post("/api/changes/preview", { data: change });
  expect(preview.ok()).toBe(true);
  const { proposals } = (await preview.json()) as {
    proposals: {
      planId: string;
      baseRevisionId: string | null;
      candidateKey: string;
    }[];
  };
  const applied = await request.post("/api/changes/apply", {
    data: {
      change,
      mode: "apply",
      accept: proposals.map(({ planId, baseRevisionId, candidateKey }) => ({
        planId,
        baseRevisionId,
        candidateKey,
      })),
    },
  });
  expect(applied.ok()).toBe(true);
}

// ---- features/m3-parity.feature ----

When("I open parity for the Year 13 course", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Parity", exact: true })
    .click();
  await page.getByRole("link", { name: /^Open parity/ }).click();
  await expect(page).toHaveURL(new RegExp(`/parity/${COURSE}$`));
  await expect(table(page)).toBeVisible();
});

When(
  "I open parity for the Year 13 course from its address",
  async ({ page }) => {
    await page.goto(`/parity/${COURSE}`);
  },
);

Then(
  "each checkpoint shows level, spare or short for 13 1, 13 3 and 13 5 in words",
  async ({ page }) => {
    await expect(table(page).getByRole("columnheader")).toHaveText([
      "Checkpoint",
      ...YEAR_13,
    ]);
    const rows = table(page).locator("tbody").getByRole("row");
    expect(await rows.count()).toBeGreaterThan(2);
    for (const r of await rows.all()) {
      const cells = r.getByRole("cell");
      await expect(cells).toHaveCount(3);
      for (const c of await cells.all()) await expect(c).toHaveText(IN_WORDS);
    }
    // measured on m2-planned: 13 3 has the one spare lesson before the ch2 test
    for (const [groupId, words] of [
      ["13 1", "level"],
      ["13 3", "1 spare"],
      ["13 5", "level"],
    ] as const)
      await expect(cell(page, CH2_TEST, groupId)).toHaveText(words);
    for (const [groupId, words] of [
      ["13 1", "3 spare"],
      ["13 3", "2 spare"],
      ["13 5", "2 spare"],
    ] as const)
      await expect(cell(page, CH3_TEST, groupId)).toHaveText(words);
    await expect(table(page).getByRole("button")).toHaveCount(0);
  },
);

Then(
  "I see where each group is today and how far apart the groups normally are",
  async ({ page }) => {
    const today = page.getByRole("region", {
      name: "Where each group is today",
    });
    for (const groupId of YEAR_13)
      await expect(
        today.getByRole("listitem").filter({ hasText: groupId }),
      ).toHaveCount(1);
    // measured on m2-planned: each group's next lesson on the plan made today
    await expect(today.getByRole("listitem")).toHaveText([
      "13 1: 8 lessons delivered; next is Markets 2 of 4, Friday 20 November, period 6",
      "13 3: 9 lessons delivered; next is Markets 3 of 4, Tuesday 24 November, period 5",
      "13 5: 9 lessons delivered; next is Markets 3 of 4, Tuesday 24 November, period 2",
    ]);
    // 13 3 is one lesson on: within the jitter, so the gap is not named (spec 10.7)
    await expect(today).toContainText(WITHIN_JITTER);
    await expect(today).not.toContainText("ahead of");
    await expect(today).toContainText(JITTER);
    await expect(
      page.getByRole("region", { name: "Teacher-led lessons missed" }),
    ).toContainText("No teacher-led lessons were missed.");
    await expect(
      page.getByText("This counts the lessons you have not yet re-planned"),
    ).toHaveCount(0);
  },
);

Given(
  "13 3 is one lesson short before an assessment",
  async ({ page, request }) => {
    await resetTo(request, "m3-short");
    await closeAndApply(request, "2026-12-03");
    await openParity(page);
    await expect(cell(page, CH3_TEST, "13 3")).toHaveText(/^1 short/);
  },
);

When(
  "I open the options and preview {string}",
  async ({ page }, title: string) => {
    await cell(page, CH3_TEST, "13 3")
      .getByRole("button", { name: `See options for 13 3 before ${CH3_TEST}` })
      .click();
    const options = optionsOf(page, "13 3", CH3_TEST);
    const option = options.getByRole("listitem").filter({
      has: page.getByRole("heading", { name: title }),
    });
    await expect(option).toContainText(
      "1 lesson short now, 0 with this option",
    );
    await option.getByRole("button", { name: `Preview: ${title}` }).click();
    await expect(
      options.getByRole("region", { name: /^Changes to / }),
    ).toBeVisible();
  },
);

Then("I see the change for 13 3 only", async ({ page }) => {
  const options = optionsOf(page, "13 3", CH3_TEST);
  const changes = options.getByRole("region", { name: /^Changes to / });
  await expect(changes).toHaveCount(1);
  // measured on m3-short: the two lessons merge, so 13 3's last Markets lesson comes before the assessment
  await expect(changes).toContainText(
    "Markets 8 of 8: Tuesday 15 December, period 5 → Thursday 10 December, period 4",
  );
  for (const other of ["13 1", "13 5"])
    await expect(changes).toContainText(`Nothing moves for ${other}.`);
  await expect(
    options.getByRole("region", { name: "Lessons hit" }),
  ).toContainText("No lesson in your plans is hit.");
  // choosing the option is the decision: record and apply, or cancel
  await expect(
    options.getByRole("button", { name: "Record and apply" }),
  ).toBeVisible();
  await expect(options.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(
    options.getByRole("button", { name: "Record, decide later" }),
  ).toHaveCount(0);
  // nothing is stored yet
  await expect(cell(page, CH3_TEST, "13 3")).toHaveText(/^1 short/);
});

When("I apply it", async ({ page }) => {
  await optionsOf(page, "13 3", CH3_TEST)
    .getByRole("button", { name: "Record and apply" })
    .click();
  await expect(page.getByRole("status").first()).toContainText(
    "The plan is updated.",
  );
});

Then("13 3 is level at that checkpoint", async ({ page }) => {
  await expect(cell(page, CH3_TEST, "13 3")).toHaveText("level");
  await expect(optionsOf(page, "13 3", CH3_TEST)).toHaveCount(0);
  await expect(table(page).getByRole("button")).toHaveCount(0);
});

Given(
  "13 3's lesson on Tuesday 24 November, period 5 was cancelled and I decided later",
  async ({ request }) => {
    await resetTo(request, "m2-planned");
    const res = await request.post("/api/disruptions", {
      data: {
        scope: "groups",
        groupIds: ["13 3"],
        from: "2026-11-24",
        to: "2026-11-24",
        periods: [5],
        reason: "Trip",
      },
    });
    expect(res.ok()).toBe(true);
  },
);

Then(
  "13 3's next lesson is the one the plan made today gives, not the cancelled one",
  async ({ page }) => {
    await expect(
      page.getByText("This counts the lessons you have not yet re-planned"),
    ).toBeVisible();
    const line = page
      .getByRole("region", { name: "Where each group is today" })
      .getByRole("listitem")
      .filter({ hasText: /^13 3:/ });
    await expect(line).toContainText("next is Markets 3 of 4");
    await expect(line).not.toContainText("Tuesday 24 November, period 5");
  },
);

Then("I am told there is no plan to compare yet", async ({ page }) => {
  await expect(
    page.getByRole("heading", { name: "There is no plan yet" }),
  ).toBeVisible();
  await expect(table(page)).toHaveCount(0);
});

// ---- features/m3-parity.feature, M6 Task 6.2: 11D against the department ----

const IGCSE = "igcse-business";

Given("11D alone follows the IGCSE plan", async ({ request }) => {
  await resetTo(request, "m6-igcse");
});

When("I open parity for the IGCSE course", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Parity", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Open parity for International GCSE Business" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/parity/${IGCSE}$`));
  await expect(table(page)).toBeVisible();
});

Then(
  "I read {string} and one column headed {string}",
  async ({ page }, sentence: string, groupId: string) => {
    await expect(page.getByText(sentence, { exact: true })).toBeVisible();
    await expect(table(page).getByRole("columnheader")).toHaveText([
      "Checkpoint",
      groupId,
    ]);
    const today = page.getByRole("region", {
      name: `Where ${groupId} is today`,
    });
    await expect(today.getByRole("listitem")).toHaveText([
      "11D: 0 lessons delivered; next is Demand 1 of 3, Tuesday 24 November, period 3",
    ]);
    // one group: no gap between groups and no jitter line
    await expect(today).not.toContainText("timetable");
  },
);

Then(
  "each of the department's assessments shows 11D's slack in words",
  async ({ page }) => {
    // the scheme's dated assessments only: no block ends, no revision
    const rows = table(page).locator("tbody").getByRole("row");
    await expect(rows).toHaveCount(2);
    // measured on m6-igcse: two lessons before the 20-mark test, four before the 12-mark question
    await expect(row(page, CH2_TEST).getByRole("cell")).toHaveText(/^5 short/);
    await expect(row(page, CH3_TEST).getByRole("cell")).toHaveText(/^7 short/);
  },
);

// ---- features/06-worked-example.feature ----

Given(
  "the three groups are planned to finish a topic before a dated assessment",
  async ({ page, request }) => {
    await resetTo(request, "m3-short");
    await openParity(page);
    for (const groupId of YEAR_13) {
      await expect(cell(page, CH2_TEST, groupId)).toHaveText(IN_WORDS);
      await expect(cell(page, CH3_TEST, groupId)).toHaveText(IN_WORDS);
    }
    // nobody is short anywhere yet
    await expect(table(page).getByRole("button")).toHaveCount(0);
  },
);

Given("13 3 has no spare lesson in that window", async ({ page }) => {
  windowOf.set(page, { checkpoint: CH3_TEST, date: "2026-12-03" });
  await expect(cell(page, CH3_TEST, "13 3")).toHaveText("level");
  await expect(cell(page, CH3_TEST, "13 1")).toHaveText("1 spare");
});

Given("13 3 has a spare lesson in that window", async ({ page }) => {
  windowOf.set(page, { checkpoint: CH2_TEST, date: "2026-11-26" });
  await expect(cell(page, CH2_TEST, "13 3")).toHaveText("1 spare");
});

When("13 3 loses a lesson to a closure", async ({ page }) => {
  const at = windowOf.get(page);
  if (!at) throw new Error("No assessment window was chosen");
  await page.goto("/");
  await page.getByRole("button", { name: "Lessons were cancelled" }).click();
  const d = page.getByRole("dialog", { name: "A lesson was lost" });
  await expect(d).toBeVisible();
  await d.getByLabel("Chosen groups").check();
  await d.getByLabel("13 3", { exact: true }).check();
  await d.getByLabel("From", { exact: true }).fill(at.date);
  await d.getByLabel("To", { exact: true }).fill(at.date);
  await d.getByLabel("Chosen periods").check();
  await d.getByLabel("Period 3").check();
  await d.getByLabel("Reason").fill("Closure");
  await expect(
    d.getByRole("region", { name: "Lessons hit" }).getByRole("listitem"),
  ).toHaveCount(1);
  const apply = d.getByRole("button", { name: "Record and apply" });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole("status").first()).toContainText(
    "The plan is updated",
  );
});

When("I open the parity tracker", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Parity", exact: true })
    .click();
  await page.getByRole("link", { name: /^Open parity/ }).click();
  await expect(table(page)).toBeVisible();
});

Then(
  "13 3 shows as one lesson short before that assessment",
  async ({ page }) => {
    await expect(cell(page, CH3_TEST, "13 3")).toHaveText(/^1 short/);
    for (const groupId of ["13 1", "13 5"])
      await expect(cell(page, CH3_TEST, groupId)).not.toHaveText(/short/);
    // the only short cell in the table
    await expect(table(page).getByRole("button")).toHaveCount(1);
  },
);

Then("I am offered at least one catch-up option", async ({ page }) => {
  await cell(page, CH3_TEST, "13 3")
    .getByRole("button", { name: `See options for 13 3 before ${CH3_TEST}` })
    .click();
  const options = optionsOf(page, "13 3", CH3_TEST);
  const previews = options.getByRole("button", { name: /^Preview: / });
  await expect(previews.first()).toBeVisible();
  expect(await previews.count()).toBeGreaterThan(0);
  await expectNoSeriousViolations(page);
});

Then(
  "the spare lesson is lost and nobody is short before that assessment",
  async ({ page }) => {
    await expect(cell(page, CH2_TEST, "13 3")).toHaveText("level");
    await expect(table(page).getByRole("button")).toHaveCount(0);
    await expectNoSeriousViolations(page);
  },
);
