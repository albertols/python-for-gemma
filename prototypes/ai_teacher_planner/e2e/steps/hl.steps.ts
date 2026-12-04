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
/** One lesson card of the next fortnight, named by its day and periods. */
const card = (page: Page, when: string): Locator =>
  region(page, "Next fortnight").getByRole("listitem", {
    name: when,
    exact: true,
  });
const MON_30 = "Monday 30 November, periods 1–2";
const MON_7 = "Monday 7 December, periods 1–2";
const changeButton = (page: Page, when: string): Locator =>
  card(page, when).getByRole("button", { name: `Change ${when}` });
/** The card shows this topic (a line of its own) and, when given, this progress. */
async function expectTopic(c: Locator, topic: string, progress?: string) {
  await expect(c.getByText(topic, { exact: true })).toHaveCount(1);
  if (progress !== undefined)
    await expect(c.getByText(progress, { exact: true })).toHaveCount(1);
}

async function openHelperByAddress(page: Page) {
  await page.goto(`/hl/${IB}`);
  await expect(
    page.getByRole("heading", { level: 1, name: `HL helper: ${IB_TITLE}` }),
  ).toBeVisible();
  await expect(region(page, "Next fortnight")).toBeVisible();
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
  await expect(region(page, "Next fortnight")).toBeVisible();
});

Then(
  "I see the runway for the next fortnight in one line",
  async ({ page }) => {
    const line = page
      .getByRole("main")
      .getByText("Next fortnight: 4 IB H lessons, 6 lessons ready.");
    await expect(line).toBeVisible();
    await expect(
      page.locator('[data-icon="enough"]'),
      "a tick beside the words",
    ).toHaveCount(1);
    // no separate Runway card, no Teachable now list
    await expect(region(page, "Runway")).toHaveCount(0);
    await expect(region(page, "Teachable now")).toHaveCount(0);
  },
);

Then(
  "I see the fortnight as lesson cards with a topic, its progress and a reason",
  async ({ page }) => {
    const cards = region(page, "Next fortnight").getByRole("listitem", {
      name: /^(Monday|Tuesday|Wednesday|Thursday|Friday) /,
    });
    // two doubles of Paper 3 preparation: one card each
    await expect(cards).toHaveCount(2);
    const first = card(page, MON_30);
    await expect(first).toContainText("Mon 30 Nov");
    await expect(first).toContainText("Periods 1–2");
    await expectTopic(first, "Paper 3 preparation", "1–2 of 4");
    await expect(first).toContainText("Needs nothing from IB S");
    await expect(changeButton(page, MON_30)).toBeVisible();
    const second = card(page, MON_7);
    await expectTopic(second, "Paper 3 preparation", "3–4 of 4");
    await expect(first).toContainText("Week 1");
    await expect(second).toContainText("Week 2");
  },
);

Then("I see the other topics that are ready now", async ({ page }) => {
  const now = region(page, "Next fortnight");
  await expect(now).toContainText("Also ready now:");
  await expect(
    now
      .getByRole("listitem")
      .filter({ hasText: "Exam skills · 2 lessons left" }),
  ).toHaveCount(1);
  await expect(
    now.getByRole("listitem").filter({ hasText: "h2 · 2 lessons left" }),
  ).toHaveCount(1);
});

Then(
  "Coming up lists h1 with the day it unlocks and what it waits for",
  async ({ page }) => {
    const later = region(page, "Coming up");
    await expect(
      later.getByRole("heading", { name: "December" }),
    ).toBeVisible();
    await expect(later).toContainText("14 Dec");
    const row = later.getByRole("listitem").filter({ hasText: "after IB S" });
    await expect(row.last()).toContainText(
      "h1 — after IB S finishes k2 (9 Dec)",
    );
    await expect(
      later.getByRole("button", { name: "Set a finish date for h1" }),
    ).toBeVisible();
  },
);

Then("I see one quiet line, not empty headings", async ({ page }) => {
  await expect(
    page.getByText("Nothing blocked, nothing planned before what it needs."),
  ).toBeVisible();
  for (const name of [
    "Blocked",
    "Paper 3 mock",
    "Flags",
    "Needs your attention",
  ])
    await expect(page.getByRole("heading", { name })).toHaveCount(0);
});

When(
  "I choose Exam skills in Change for the lesson on Monday 30 November",
  async ({ page }) => {
    await changeButton(page, MON_30).click();
    const choices = card(page, MON_30).getByRole("group", {
      name: `Teach on ${MON_30} instead`,
    });
    await expect(choices.getByRole("radio")).toHaveCount(1);
    await choices.getByRole("radio", { name: /Exam skills/ }).check();
    await card(page, MON_30)
      .getByRole("button", {
        name: "Use this on Monday 30 November, periods 1–2",
      })
      .click();
  },
);

Then("I see a preview of the change before it is applied", async ({ page }) => {
  const row = region(page, "Next fortnight")
    .getByRole("listitem")
    .filter({
      has: page.getByRole("region", { name: `Changes to ${IB_TITLE}` }),
    });
  const changes = row.getByRole("region", { name: `Changes to ${IB_TITLE}` });
  await expect(changes).toBeVisible();
  await expect(changes).toContainText("No conflicts.");
  await expect(
    row.getByRole("button", { name: "Record and apply" }),
  ).toBeVisible();
  await expect(
    row.getByRole("button", { name: "Record, decide later" }),
  ).toHaveCount(0);
});

When("I apply the preview", async ({ page }) => {
  await applyPreview(page);
});

Then(
  "the IB H double on Monday 30 November is Exam skills in both periods and says it is her choice",
  async ({ page }) => {
    // both periods of the double now hold Exam skills: still one card
    const first = card(page, MON_30);
    await expectTopic(first, "Exam skills", "1–2 of 2");
    await expect(first).toContainText("Your choice");
    await expect(
      region(page, "Next fortnight").getByRole("listitem", {
        name: /^Monday 30 November/,
      }),
    ).toHaveCount(1);
  },
);

When("I take back my choice for Monday 30 November", async ({ page }) => {
  await changeButton(page, MON_30).click();
  await card(page, MON_30)
    .getByRole("button", {
      name: `Back to the planned topic on ${MON_30}`,
    })
    .click();
});

Then(
  "the IB H lesson on Monday 30 November is Paper 3 preparation again, with no choice shown",
  async ({ page }) => {
    const first = card(page, MON_30);
    await expectTopic(first, "Paper 3 preparation", "1–2 of 4");
    await expect(
      region(page, "Next fortnight").getByText("Your choice"),
    ).toHaveCount(0);
  },
);

When("I ask to finish h1 by Friday 11 December 2026", async ({ page }) => {
  const later = region(page, "Coming up");
  await later.getByRole("button", { name: "Set a finish date for h1" }).click();
  await later.getByLabel("Finish h1 by").fill("2026-12-11");
});

Then("the preview says h1 is planned after that date", async ({ page }) => {
  const later = region(page, "Coming up");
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
  await expect(region(page, "Coming up")).toContainText(
    "To finish by Friday 11 December.",
  );
});

Then(
  "Tab reaches every Change and Set a finish date button with a visible focus",
  async ({ page }) => {
    const wanted = [
      "Change Monday 30 November, periods 1–2",
      "Change Monday 7 December, periods 1–2",
      "Set a finish date for h1",
    ];
    await page.locator("body").click({ position: { x: 0, y: 0 } });
    const reached = new Set<string>();
    for (let i = 0; i < 80 && reached.size < wanted.length; i++) {
      await page.keyboard.press("Tab");
      const here = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el.tagName !== "BUTTON")
          return null;
        const style = getComputedStyle(el);
        return {
          name: el.textContent ?? "",
          ring:
            style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0,
        };
      });
      if (here && wanted.includes(here.name)) {
        expect(here.ring, `${here.name} shows a focus ring`).toBe(true);
        reached.add(here.name);
      }
    }
    expect([...reached].sort()).toEqual([...wanted].sort());
  },
);

When("I open the HL helper on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHelperByAddress(page);
});

Then("the page does not scroll sideways", async ({ page }) => {
  const [scroll, width] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scroll).toBeLessThanOrEqual(width);
});

Then("the lesson cards are stacked in one column", async ({ page }) => {
  const a = await card(page, MON_30).boundingBox();
  const b = await card(page, MON_7).boundingBox();
  expect(a && b && Math.abs(a.x - b.x) < 2 && b.y > a.y + a.height - 2).toBe(
    true,
  );
});

Then(
  "the runway says only 2 lessons are ready for 4 slots",
  async ({ page }) => {
    await expect(
      page
        .getByRole("main")
        .getByText(
          "Next fortnight: 4 IB H lessons. Only 2 lessons are ready for 4 slots.",
        ),
    ).toBeVisible();
    await expect(page.locator('[data-icon="short"]')).toHaveCount(1);
    // the plan was not re-planned after the scheme changed: the helper says it reads today's plan
    await expect(
      page.getByText(
        "This reads today's plan, which includes changes you have not yet re-planned.",
      ),
    ).toBeVisible();
  },
);

Then(
  "the IB H lesson on Monday 7 December says nothing is ready to teach",
  async ({ page }) => {
    const row = card(page, MON_7);
    await expectTopic(row, "Spare lesson");
    await expect(row).toContainText(
      "Nothing is ready to teach in this lesson yet.",
    );
    await expect(row).toContainText(
      "A lesson this group has before the next checkpoint that the other groups do not. Use it for exam practice, support activities or independent study.",
    );
    // h3 fills 30 November
    await expectTopic(card(page, MON_30), "Exam skills");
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
  await expect(page.getByText(/^Next fortnight:/)).toHaveCount(0);
});

Then(
  "I am told to make a plan first, with a link to Scheme of work",
  async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "There is no plan yet" }),
    ).toBeVisible();
    await expect(page.getByText(/^Next fortnight:/)).toHaveCount(0);
    await expect(
      page.getByRole("main").getByRole("link", { name: "Scheme of work" }),
    ).toHaveAttribute("href", `/scheme/${IB}`);
  },
);

Given(
  "the IB course has a scheme and positions but no plan",
  async ({ request, page }) => {
    await resetTo(request, "m4-hl-map");
    await page.goto("/setup/groups");
    const card = page.getByRole("region", { name: "Where each group is" });
    const mine = card.getByRole("heading", { name: IB_TITLE }).locator("..");
    await mine.getByRole("button", { name: "Save positions" }).click();
    await expect(mine.getByRole("status")).toHaveText("Positions saved.");
  },
);

When("I follow the link to Scheme of work", async ({ page }) => {
  await page
    .getByRole("main")
    .getByRole("link", { name: "Scheme of work" })
    .click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: `Scheme of work: ${IB_TITLE}`,
    }),
  ).toBeVisible();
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
    await expect(region(page, "Coming up")).toContainText(
      "after IB S finishes k2 (9 Dec)",
    );
  },
);

When(
  "I place h1 in the IB H lesson on Monday 30 November",
  async ({ page, request }) => {
    // "Change" offers only what is ready to teach, so h1 (not ready) is placed through the changes API,
    // as the old menu's "Not ready yet" group did: preview it, accept the proposals she would see, apply.
    const change = {
      kind: "decisions",
      courseId: IB,
      pins: [
        {
          id: "hl-slot:IB H|2026-11-30|1",
          groupId: "IB H",
          lessonId: "h1#1",
          kind: "slot",
          slotKey: "IB H|2026-11-30|1",
        },
      ],
    };
    const preview = await request.post("/api/changes/preview", {
      data: change,
    });
    expect(preview.ok()).toBe(true);
    const shown = (await preview.json()) as {
      proposals: {
        planId: string;
        baseRevisionId: string | null;
        candidateKey: string;
        conflicts: unknown[];
      }[];
    };
    expect(shown.proposals[0]?.conflicts).toContainEqual({
      kind: "hl-prerequisite",
      groupId: "IB H",
      lessonId: "h1#1",
      prerequisiteItemId: "k2",
      finishesOn: "2026-12-09",
    });
    const applied = await request.post("/api/changes/apply", {
      data: {
        change,
        mode: "apply",
        accept: shown.proposals.map((p) => ({
          planId: p.planId,
          baseRevisionId: p.baseRevisionId,
          candidateKey: p.candidateKey,
        })),
      },
    });
    expect(applied.ok()).toBe(true);
    await page.reload();
    await expect(region(page, "Flags")).toBeVisible();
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

Then("the HL helper shows the next fortnight", async ({ page }) => {
  await expect(
    page.getByRole("heading", { name: "There is no plan yet" }),
  ).toHaveCount(0);
  const fortnight = page.getByRole("region", {
    name: "Next fortnight",
    exact: true,
  });
  await expect(fortnight).toBeVisible();
  await expect(fortnight.getByRole("listitem").first()).toBeVisible();
});
