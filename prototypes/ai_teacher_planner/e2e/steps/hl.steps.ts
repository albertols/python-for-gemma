// The browser steps of features/m4-hl-helper.feature and of
// features/10-hl-prerequisites.feature (spec section 17, scenario 10): the HL
// helper at /hl/{courseId} on the "m4-ib" seed. Today is fixed at Friday
// 20 November 2026.
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { TEST } from "../support/plan.ts";

const IB = "ib-business";
const IB_TITLE = "IB Business Management";
const MON_30_P1 = "Monday 30 November, period 1";

async function resetTo(
  request: APIRequestContext,
  state: "m4-ib" | "m4-hl-map",
): Promise<void> {
  const res = await request.post("/api/test/reset", {
    headers: TEST,
    data: { state },
  });
  expect(res.ok()).toBe(true);
}

const region = (page: Page, name: string): Locator =>
  page.getByRole("region", { name, exact: true });
/** One IB H lesson of the next fortnight. */
const lesson = (page: Page, when: string): Locator =>
  region(page, "Next fortnight").getByRole("listitem", {
    name: when,
    exact: true,
  });
const menu = (page: Page, when: string): Locator =>
  lesson(page, when).getByRole("combobox", {
    name: `Teach instead on ${when}`,
  });

async function openHelperByAddress(page: Page) {
  await page.goto(`/hl/${IB}`);
  await expect(
    page.getByRole("heading", { level: 1, name: `HL helper: ${IB_TITLE}` }),
  ).toBeVisible();
  await expect(region(page, "Runway")).toBeVisible();
}

/** Record and apply the preview open on the screen, and wait for the planner to say it is stored. */
async function applyPreview(page: Page) {
  await page.getByRole("button", { name: "Record and apply" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    /The plan is updated\.|No plan needed to change\./,
  );
  await expect(
    page.getByRole("button", { name: "Record and apply" }),
  ).toHaveCount(0);
}

// ---- features/m4-hl-helper.feature ----

Given("the IB course has an accepted plan", async ({ request }) => {
  await resetTo(request, "m4-ib");
});

Given(
  "the IB course has an accepted plan and Paper 3 preparation is taken out of the scheme",
  async ({ request }) => {
    await resetTo(request, "m4-ib");
    const scheme = (await (await request.get(`/api/scheme/${IB}`)).json()) as {
      items: { id: string }[];
      overrides: unknown[];
    };
    const saved = await request.put(`/api/scheme/${IB}`, {
      data: {
        items: scheme.items.filter((i) => i.id !== "p3"),
        overrides: scheme.overrides,
      },
    });
    expect(saved.ok()).toBe(true);
  },
);

Given("the IB course has a scheme but no plan", async ({ request }) => {
  await resetTo(request, "m4-hl-map");
});

When("I open the HL helper", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "HL helper", exact: true })
    .click();
  await page
    .getByRole("link", { name: `Open the HL helper for ${IB_TITLE}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/hl/${IB}$`));
  await expect(region(page, "Runway")).toBeVisible();
});

Then("I see the runway for the next fortnight in words", async ({ page }) => {
  const runway = region(page, "Runway");
  await expect(runway).toContainText(
    "Next fortnight: 4 IB H lessons, 6 lessons ready.",
  );
  await expect(runway.locator('svg[data-icon="enough"]')).toHaveCount(1);
});

Then("I see what is teachable now with a reason for each", async ({ page }) => {
  const now = region(page, "Teachable now");
  await expect(now).toContainText(
    "In IB H's next lesson, Monday 23 November, period 1, best first.",
  );
  const rows = now.getByRole("listitem").filter({ hasText: "left" });
  // her HL order: h2, Paper 3 preparation, Exam skills (h1 needs k2)
  await expect(rows).toHaveCount(3);
  for (const [n, start] of [
    "h2 · 2 lessons left",
    "Paper 3 preparation · 4 lessons left",
    "Exam skills · 2 lessons left",
  ].entries()) {
    const row = rows.nth(n);
    await expect(row).toContainText(start);
    await expect(row.getByRole("listitem")).toHaveText(["No prerequisites"]);
  }
  await expect(
    now.getByRole("button", { name: "Finish Exam skills by…" }),
  ).toBeVisible();
});

Then(
  "I see that h1 unlocks on Monday 14 December 2026 after k2 finishes",
  async ({ page }) => {
    const later = region(page, "Unlocks later");
    await expect(later.getByRole("listitem").first()).toContainText(
      "h1: Unlocks Monday 14 December, after IB S finishes k2 on 9 December",
    );
    await expect(region(page, "Blocked")).toContainText("Nothing is blocked.");
  },
);

Then(
  "I see the next fortnight's IB H lessons with what else could go there",
  async ({ page }) => {
    const lessons = region(page, "Next fortnight").getByRole("listitem");
    await expect(lessons).toHaveCount(4);
    await expect(lessons.locator(":scope > p:first-child")).toHaveText([
      "Monday 30 November, period 1: Paper 3 preparation 1 of 4",
      "Monday 30 November, period 2: Paper 3 preparation 2 of 4",
      "Monday 7 December, period 1: Paper 3 preparation 3 of 4",
      "Monday 7 December, period 2: Paper 3 preparation 4 of 4",
    ]);
    const options = menu(page, MON_30_P1).locator("option");
    await expect(options).toHaveText([
      "Choose a topic…",
      "Exam skills (2 lessons left): No prerequisites",
      "h1: Needs k2, which IB S finishes on 9 December",
    ]);
    await expect(menu(page, MON_30_P1).locator("optgroup")).toHaveCount(2);
    await expect(region(page, "Paper 3 mock")).toContainText(
      "There is no HL assessment in the scheme yet",
    );
    await expect(region(page, "Flags")).toContainText(
      "No lesson is planned before what it needs.",
    );
  },
);

When(
  "I choose another teachable topic for an IB H lesson",
  async ({ page }) => {
    await menu(page, MON_30_P1).selectOption({
      label: "Exam skills (2 lessons left): No prerequisites",
    });
  },
);

Then("I see a preview of the change before it is applied", async ({ page }) => {
  const row = lesson(page, MON_30_P1);
  const changes = row.getByRole("region", {
    name: `Changes to ${IB_TITLE}`,
  });
  await expect(changes).toBeVisible();
  // measured on the seed: h3 comes forward to 30 Nov, Paper 3 preparation and h1 move on a lesson
  await expect(changes).toContainText("Exam skills 1 of 2");
  await expect(changes).toContainText("Monday 30 November, period 1");
  await expect(changes).toContainText("No conflicts.");
  await expect(
    row.getByRole("button", { name: "Record and apply" }),
  ).toBeVisible();
  await expect(
    row.getByRole("button", { name: "Record, decide later" }),
  ).toHaveCount(0);
  // nothing is stored yet
  await expect(row.locator(":scope > p:first-child")).toHaveText(
    "Monday 30 November, period 1: Paper 3 preparation 1 of 4",
  );
});

When("I apply the preview", async ({ page }) => {
  await applyPreview(page);
});

Then(
  "the IB H lesson on Monday 30 November is Exam skills",
  async ({ page }) => {
    await expect(
      lesson(page, MON_30_P1).locator(":scope > p:first-child"),
    ).toHaveText("Monday 30 November, period 1: Exam skills 1 of 2");
    await expect(
      lesson(page, "Monday 30 November, period 2").locator(
        ":scope > p:first-child",
      ),
    ).toHaveText("Monday 30 November, period 2: Paper 3 preparation 1 of 4");
  },
);

When("I ask to finish h1 by Friday 11 December 2026", async ({ page }) => {
  const later = region(page, "Unlocks later");
  await later.getByRole("button", { name: "Finish h1 by…" }).click();
  await later.getByLabel("Finish h1 by").fill("2026-12-11");
});

Then("the preview says h1 is planned after that date", async ({ page }) => {
  const later = region(page, "Unlocks later");
  const changes = later.getByRole("region", {
    name: `Changes to ${IB_TITLE}`,
  });
  await expect(changes).toContainText(
    "IB H: h1 2 of 2 should be taught by 11 December 2026 but is planned for 14 December 2026.",
  );
  await expect(
    later.getByRole("button", { name: "Record and apply" }),
  ).toBeVisible();
});

Then("h1 shows it is to finish by Friday 11 December", async ({ page }) => {
  await expect(region(page, "Unlocks later")).toContainText(
    "To finish by Friday 11 December.",
  );
});

Then(
  "the runway says only 2 lessons are ready for 4 slots",
  async ({ page }) => {
    const runway = region(page, "Runway");
    await expect(runway).toContainText(
      "Next fortnight: 4 IB H lessons. Only 2 lessons are ready for 4 slots.",
    );
    await expect(runway.locator('svg[data-icon="short"]')).toHaveCount(1);
    // the plan was not re-planned after the scheme changed: the helper says it reads today's plan
    await expect(
      page.getByText(
        "This reads today's plan, which includes changes you have not yet re-planned.",
      ),
    ).toBeVisible();
  },
);

Then(
  "the IB H lessons on Monday 7 December say nothing is ready to teach",
  async ({ page }) => {
    for (const period of [1, 2]) {
      const row = lesson(page, `Monday 7 December, period ${period}`);
      await expect(row.locator(":scope > p:first-child")).toHaveText(
        `Monday 7 December, period ${period}: Spare lesson`,
      );
      await expect(row).toContainText(
        "Nothing is ready to teach in this lesson yet.",
      );
      await expect(row).toContainText(
        "A lesson this group has before the next checkpoint that the other groups do not. Use it for exam practice, support activities or independent study.",
      );
    }
    // h3 fills 30 November
    await expect(
      lesson(page, MON_30_P1).locator(":scope > p:first-child"),
    ).toHaveText("Monday 30 November, period 1: Exam skills 1 of 2");
  },
);

Then(
  "the page has no serious accessibility violations in either theme",
  async ({ page }) => {
    await expectNoSeriousViolations(page);
    const toLight = page.getByRole("button", { name: "Switch to light theme" });
    const other = (await toLight.count()) > 0 ? "light" : "dark";
    await page
      .getByRole("button", { name: `Switch to ${other} theme` })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", other);
    await expectNoSeriousViolations(page);
  },
);

When("I open the HL helper list", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "HL helper", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "HL helper" }),
  ).toBeVisible();
});

Then("the IB course says it has no plan yet", async ({ page }) => {
  const row = page.getByRole("listitem").filter({ hasText: IB_TITLE });
  await expect(row).toContainText("No plan yet.");
  // only courses with an HL group are listed
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
});

Then("the IB course has a link to its HL helper", async ({ page }) => {
  await expect(
    page.getByRole("link", { name: `Open the HL helper for ${IB_TITLE}` }),
  ).toBeVisible();
});

When(
  "I open the HL helper for the IB course from its address",
  async ({ page }) => {
    await page.goto(`/hl/${IB}`);
  },
);

Then("I am told to make a plan first", async ({ page }) => {
  await expect(
    page.getByRole("heading", { name: "There is no plan yet" }),
  ).toBeVisible();
  await expect(region(page, "Runway")).toHaveCount(0);
});

When("I open parity for the IB course", async ({ page }) => {
  await page.goto(`/parity/${IB}`);
});

Then("I am told IB S and IB H are different tracks", async ({ page }) => {
  await expect(
    page.getByText(
      "IB S and IB H are different tracks, so there is nothing to compare.",
    ),
  ).toBeVisible();
});

// ---- features/10-hl-prerequisites.feature ----

Given(
  "the HL-only topic h1 needs the core topic k2, which IB S finishes on 9 December",
  async ({ page, request }) => {
    await resetTo(request, "m4-ib");
    await openHelperByAddress(page);
    await expect(region(page, "Unlocks later")).toContainText(
      "after IB S finishes k2 on 9 December",
    );
  },
);

When(
  "I place h1 in the IB H lesson on Monday 30 November",
  async ({ page }) => {
    await menu(page, MON_30_P1).selectOption({
      label: "h1: Needs k2, which IB S finishes on 9 December",
    });
    // the preview flags it before anything is stored
    await expect(
      lesson(page, MON_30_P1).getByRole("region", {
        name: `Changes to ${IB_TITLE}`,
      }),
    ).toContainText(
      'IB H: h1 1 of 2 needs "k2" first, which finishes on 9 December 2026.',
    );
    await applyPreview(page);
    await expect(
      lesson(page, MON_30_P1).locator(":scope > p:first-child"),
    ).toHaveText("Monday 30 November, period 1: h1 1 of 2");
  },
);

Then(
  "h1 is flagged as needing k2, which finishes on 9 December",
  async ({ page }) => {
    await expect(region(page, "Flags").getByRole("listitem")).toHaveCount(1);
    await expect(region(page, "Flags")).toContainText(
      "h1 1 of 2 on Monday 30 November, period 1 needs k2 first, which IB S finishes on 9 December.",
    );
  },
);

Then("I am shown what is teachable instead", async ({ page }) => {
  await expect(region(page, "Flags")).toContainText(
    "Ready to teach there instead: Paper 3 preparation, Exam skills.",
  );
  await expectNoSeriousViolations(page);
  // the flagged lesson in the light theme too
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expectNoSeriousViolations(page);
});
