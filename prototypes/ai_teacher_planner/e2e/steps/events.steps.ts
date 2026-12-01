import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { openReimport, reimportPanel } from "../support/calendar.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, planStatus, resetTo, YEAR_13 } from "../support/plan.ts";
import { openSetup } from "../support/setup.ts";

const MOCK_FIRST = "2027-01-11";
const MOCK_LAST = "2027-01-15";

const rowOf = (page: Page, text: string, year?: number) =>
  page
    .locator("li[data-event]")
    .filter({ has: page.getByText(text, { exact: true }) })
    .filter(year === undefined ? {} : { hasText: `Year ${year},` })
    .first();

async function openEvents(page: Page) {
  await openSetup(page, "lessons-off");
  await expect(
    page.getByRole("heading", {
      name: "Calendar events that may affect your lessons",
    }),
  ).toBeVisible();
  await expect(page.locator("li[data-event]").first()).toBeVisible();
}

const MOCK_WEEK = ["11", "12", "13", "14", "15"].map((d) => `2027-01-${d}`);
const lessonCells = (page: Page, group: RegExp) =>
  page
    .locator(
      MOCK_WEEK.map((d) => `td[data-kind="lesson"][data-date="${d}"]`).join(
        ",",
      ),
    )
    .filter({ hasText: group });

async function board(page: Page, monday: string) {
  await page.goto(`/board?w1=${monday}`);
  await expect(page.getByRole("table").first()).toBeVisible();
}

When("I open the calendar events in Setup", async ({ page }) =>
  openEvents(page),
);

When("I open the details for {string}", async ({ page }, text: string) => {
  await openEvents(page);
  const row = rowOf(page, text);
  await row.getByRole("button", { name: "Cancels my lessons" }).click();
  await expect(
    row.getByRole("group", { name: "Which of your groups" }),
  ).toBeVisible();
});

async function confirmMocks(page: Page) {
  await openEvents(page);
  const row = rowOf(page, "Mock exams", 13);
  await row.getByRole("button", { name: "Cancels my lessons" }).click();
  await expect(row.getByTestId("event-lesson-count")).toContainText(
    "lessons would be cancelled",
  );
  await row.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(row.getByRole("status")).toContainText("Saved");
  await expect(row).toContainText("Cancels Year 13");
}

When(
  "I confirm that {string} cancels my Year 13 lessons",
  async ({ page }, text: string) => {
    expect(text).toBe("Mock exams");
    await confirmMocks(page);
  },
);
Given(
  "I have confirmed that {string} cancels my Year 13 lessons",
  async ({ page }, text: string) => {
    expect(text).toBe("Mock exams");
    await confirmMocks(page);
  },
);

When(
  "I confirm {string} for 13 1, 13 3 and 13 5 lasting until 29 June 2027",
  async ({ page }, text: string) => {
    await openEvents(page);
    const row = rowOf(page, text);
    await row.getByRole("button", { name: "Cancels my lessons" }).click();
    for (const other of ["11D", "IB H", "IB S"])
      await row.getByRole("checkbox", { name: other }).uncheck();
    await row.getByLabel("Lasts until").fill("2027-06-29");
    await expect(row.getByTestId("event-lesson-count")).toContainText(
      "lessons would be cancelled",
    );
    await row.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(row.getByRole("status")).toContainText("Saved");
  },
);

When("I undo the mock week confirmation", async ({ page }) => {
  await openEvents(page);
  const row = rowOf(page, "Mock exams", 13);
  await row.getByRole("button", { name: /^Undo Mock exams/ }).click();
  await expect(row.getByRole("status")).toContainText("Undone");
});

Then(
  /^the Year 13 lessons on 11 January 2027 show "([^"]*)"( again)?$/,
  async ({ page }, text: string, _again?: string) => {
    await board(page, MOCK_FIRST);
    const cells = page
      .locator(`td[data-kind="lesson"][data-date="${MOCK_FIRST}"]`)
      .filter({ hasText: /^13 / });
    expect(await cells.count()).toBeGreaterThan(0);
    for (const cell of await cells.all()) {
      await expect(cell).toContainText(text);
      await expect(cell).toHaveAttribute("aria-label", new RegExp(text));
      await expect(cell).not.toHaveAttribute("aria-label", /cancelled/);
      // A lesson that is only possibly disrupted keeps its full colour.
      await expect(cell).toHaveAttribute("data-status", "open");
    }
  },
);

Then(
  "the slot audit counts no cancelled lessons that week",
  async ({ request }) => {
    const audit = (await (await request.get("/api/audit")).json()) as {
      lost: { date: string }[];
    };
    expect(
      audit.lost.filter((s) => s.date >= MOCK_FIRST && s.date <= MOCK_LAST),
    ).toEqual([]);
  },
);

Then(
  "the Year 13 lessons that week show as cancelled with the reason {string}",
  async ({ page }, reason: string) => {
    await board(page, MOCK_FIRST);
    const cells = lessonCells(page, /^13 /);
    expect(await cells.count()).toBeGreaterThan(0);
    for (const cell of await cells.all()) {
      await expect(cell).toHaveAttribute(
        "aria-label",
        new RegExp(`, cancelled: ${reason}`),
      );
      await expect(cell).not.toContainText("Possible disruption");
      // Cancelled cells are marked, and say so in words on the page.
      await expect(cell).toHaveAttribute("data-status", "cancelled");
      await expect(cell).toContainText("Cancelled");
    }
  },
);

Then("IB S lessons that week are unchanged", async ({ page }) => {
  const cells = lessonCells(page, /^IB S/);
  expect(await cells.count()).toBeGreaterThan(0);
  for (const cell of await cells.all()) {
    await expect(cell).not.toHaveAttribute("aria-label", /cancelled/);
    await expect(cell).toHaveAttribute("data-status", "open");
  }
});

Then(
  "the slot audit shows no Year 13 lessons after 7 May 2027",
  async ({ page, request }) => {
    const audit = (await (await request.get("/api/audit")).json()) as {
      lost: { groupId: string; date: string }[];
    };
    const slots = (await (
      await request.get("/api/slots?from=2027-05-08&to=2027-06-30")
    ).json()) as {
      groupId: string;
      status: string;
      reasons: { text: string }[];
    }[];
    const y13 = slots.filter((s) => s.groupId.startsWith("13 "));
    expect(y13.length).toBeGreaterThan(0);
    expect(y13.every((s) => s.status === "cancelled")).toBe(true);
    // The reason is the event's words, shown once.
    expect(
      y13.every(
        (s) =>
          s.reasons.length === 1 && s.reasons[0]?.text === "Study leave starts",
      ),
    ).toBe(true);
    expect(
      audit.lost.filter(
        (s) => s.groupId.startsWith("13 ") && s.date > "2027-05-07",
      ).length,
    ).toBe(y13.length);
    // The same on the screen: the last teaching block has no open Year 13 lessons.
    await page.goto("/audit");
    const table = page.getByRole("table", { name: /lessons per group/i });
    await expect(table).toBeVisible();
    const headers = await table.locator("thead th").allTextContents();
    const last = table.locator("tbody tr").last();
    for (const g of ["13 1", "13 3", "13 5"]) {
      const column = headers.indexOf(g) - 1;
      await expect(last.locator("td").nth(column)).toContainText(
        /\(\d+ lost\)/,
      );
    }
  },
);

When("I open the board at the mock week", async ({ page }) =>
  board(page, MOCK_FIRST),
);

// ---- M3: confirming with a plan, Claude's suggestions, and re-import (scenario 16) ----

/** The IAL course's title, as the plan's preview names it. */
async function ialTitle(request: APIRequestContext): Promise<string> {
  const courses = (await (await request.get("/api/courses")).json()) as {
    id: string;
    title: string;
  }[];
  const ial = courses.find((c) => c.id === COURSE);
  expect(ial).toBeDefined();
  return ial?.title ?? "";
}

/** The plan sections of a change preview: one per plan it changes. */
const planSections = (scope: ReturnType<Page["locator"]>) =>
  scope.getByRole("region", { name: /^Changes to / });

When(
  "I confirm that {string} cancels my Year 13 lessons, with a plan",
  async ({ page }, text: string) => {
    expect(text).toBe("Mock exams");
    await openEvents(page);
    const row = rowOf(page, "Mock exams", 13);
    await row.getByRole("button", { name: "Cancels my lessons" }).click();
    await expect(row.getByTestId("event-lesson-count")).toContainText(
      "lessons would be cancelled",
    );
    await row.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(
      row.getByRole("heading", { name: "What it would change" }),
    ).toBeVisible();
  },
);

Then(
  "I see a preview for the IAL plan only, which says each group has 3 fewer spare lessons",
  async ({ page, request }) => {
    const row = rowOf(page, "Mock exams", 13);
    const sections = planSections(row);
    await expect(sections).toHaveCount(1);
    await expect(sections.first()).toHaveAccessibleName(
      `Changes to ${await ialTitle(request)}`,
    );
    // the mock week holds only spare lessons in this plan: no lesson is hit
    await expect(
      row.getByText("No lesson in your plans is hit."),
    ).toBeVisible();
    const table = sections.first().getByRole("table");
    const groups = (await table.locator("thead th").allTextContents()).map(
      (t) => t.trim(),
    );
    expect(groups).toEqual(YEAR_13);
    const spare = table
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: "Spare lessons" }) });
    const cells = (await spare.locator("td").allTextContents()).map((t) =>
      t.trim(),
    );
    expect(cells).toHaveLength(3);
    for (const cell of cells) {
      const m = /^(\d+) → (\d+)$/.exec(cell);
      expect(m, cell).not.toBeNull();
      expect(Number(m?.[1]) - Number(m?.[2]), cell).toBe(3);
    }
    await expect(
      row.getByRole("button", { name: "Record, decide later" }),
    ).toBeVisible();
  },
);

Then(
  "the Year 13 lessons in the mock week are not cancelled yet",
  async ({ request }) => {
    const slots = (await (
      await request.get(`/api/slots?from=${MOCK_FIRST}&to=${MOCK_LAST}`)
    ).json()) as { groupId: string; status: string }[];
    const y13 = slots.filter((s) => YEAR_13.includes(s.groupId));
    expect(y13.length).toBeGreaterThan(0);
    expect(y13.every((s) => s.status === "open")).toBe(true);
  },
);

When("I choose {string} in the preview", async ({ page }, name: string) => {
  const row = rowOf(page, "Mock exams", 13);
  await row.getByRole("button", { name, exact: true }).click();
  await expect(row.getByRole("status")).toContainText(
    'Saved: "Mock exams". The plan is updated.',
  );
  await expect(row).toContainText("Cancels Year 13");
});

async function askClaude(page: Page) {
  await openEvents(page);
  const ask = page.getByRole("button", {
    name: "Ask Claude about the ones marked not sure",
  });
  await ask.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Claude's suggestions are on" }),
  ).toBeVisible();
}

When("I ask Claude about the events marked not sure", async ({ page }) =>
  askClaude(page),
);
Given("I asked Claude about the events marked not sure", async ({ page }) =>
  askClaude(page),
);

Then(
  "{string} shows a suggestion with the AI badge and a reason",
  async ({ page }, text: string) => {
    const row = rowOf(page, text, 12);
    const suggestion = row.locator("[data-ai-suggestion]");
    await expect(suggestion).toBeVisible();
    await expect(
      suggestion.getByRole("img", { name: "AI suggestion, not reviewed" }),
    ).toBeVisible();
    await expect(suggestion).toContainText("Claude suggests: Not sure");
    await expect(suggestion).toContainText(
      "The wording does not say whether pupils miss lessons for the trip.",
    );
    await expect(
      suggestion.getByRole("button", { name: "Where this came from" }),
    ).toBeVisible();
  },
);

Then("it is still listed as unconfirmed", async ({ page, request }) => {
  const row = rowOf(page, "Geography trip", 12);
  await expect(row).toContainText("Not confirmed yet: it cancels nothing.");
  await expect(
    page
      .getByRole("region", { name: "Not sure" })
      .locator("li[data-event]")
      .filter({ has: page.getByText("Geography trip", { exact: true }) }),
  ).toHaveCount(1);
  await expect(
    row.getByRole("button", { name: "Geography trip: cancels my lessons" }),
  ).toBeVisible();
  const events = (await (await request.get("/api/events")).json()) as {
    wordingKey: string;
    yearGroup: number | null;
    classifications: unknown[];
  }[];
  expect(
    events.find((e) => e.wordingKey === "geography trip" && e.yearGroup === 12)
      ?.classifications,
  ).toEqual([]);
});

// Scenario 16 in the browser. The import button reads the resources folder's
// workbook (support/server.ts), which differs from the seed's calendar in its
// report dates only, so the setup imports it once by the direct route first.
let headsBefore: string | null = null;

async function importedAndPlanned(request: APIRequestContext) {
  await resetTo(request, "m2-planned");
  const res = await request.post("/api/calendar/import");
  expect(res.ok()).toBe(true);
  const status = await planStatus(request);
  expect(status.upToDate).toBe(true);
  headsBefore = status.head?.id ?? null;
}

Given(
  "the calendar is imported and every plan is accepted",
  async ({ request }) => importedAndPlanned(request),
);

Given(
  "the calendar is imported, every plan is accepted and I confirmed the Year 13 mock week",
  async ({ request }) => {
    await importedAndPlanned(request);
    const events = (await (await request.get("/api/events")).json()) as {
      wordingKey: string;
      yearGroup: number | null;
      dates: string[];
    }[];
    const mocks = events.find(
      (e) => e.wordingKey === "mock exams" && e.yearGroup === 13,
    );
    const change = {
      kind: "classify-events",
      classifications: [
        {
          id: "mocks-13",
          wordingKey: "mock exams",
          yearGroup: 13,
          onlyDates: mocks?.dates ?? [],
          decision: "cancels",
          groupIds: null,
          periods: null,
          until: null,
        },
      ],
    };
    const preview = await request.post("/api/changes/preview", {
      data: change,
    });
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
    headsBefore = (await planStatus(request)).head?.id ?? null;
  },
);

When("I import the same calendar again", async ({ page }) => {
  await openReimport(page);
});

Then("there are no changes and no proposals", async ({ page }) => {
  const panel = reimportPanel(page);
  await expect(panel.getByRole("status")).toHaveText(
    "Nothing changed: this is the same file as your last import.",
  );
  await expect(panel.getByText("What it would change")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Record and apply" }),
  ).toHaveCount(0);
  await expectNoSeriousViolations(page);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Import the school calendar" }),
  ).toBeFocused();
});

Then("the head revision of every plan is the same", async ({ request }) => {
  const status = await planStatus(request);
  expect(status.head?.id).toBe(headsBefore);
  expect(status.upToDate).toBe(true);
});

When(
  "the school adds a closure on 10 December 2026 and I import the calendar again",
  async ({ page, calendarFile }) => {
    calendarFile.put("closure-2026-12-10");
    await openReimport(page);
  },
);

Then(
  "the change is that 10 December 2026 lost its week label",
  async ({ page }) => {
    const days = reimportPanel(page).getByRole("region", {
      name: "Days that changed",
    });
    await expect(days.getByRole("listitem")).toHaveText([
      "Thursday 10 December 2026: was Week 2, now has no week label",
    ]);
    await expect(
      reimportPanel(page).getByRole("region", { name: "New event wordings" }),
    ).toContainText("No new wording.");
  },
);

Then(
  "the preview has a proposal for each plan with lessons that day",
  async ({ page, request }) => {
    const sections = planSections(reimportPanel(page));
    await expect(sections).toHaveCount(1);
    await expect(sections.first()).toHaveAccessibleName(
      `Changes to ${await ialTitle(request)}`,
    );
    // nothing is stored yet
    const days = (await (
      await request.get("/api/calendar/days?from=2026-12-10&to=2026-12-10")
    ).json()) as { weekLabel: string | null }[];
    expect(days[0]?.weekLabel).toBe("W2");
    await expectNoSeriousViolations(page);
  },
);

Then(
  "the Year 13 mock week is still confirmed and still cancels",
  async ({ page, request }) => {
    const panel = reimportPanel(page);
    await panel.getByRole("button", { name: "Record and apply" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Calendar imported" }),
    ).toHaveText("Calendar imported. The plan is updated.");
    expect((await planStatus(request)).head?.id).not.toBe(headsBefore);
    expect(await slotsCount(request, "2026-12-10")).toBe(0);
    // the import is in Calendar; the events are in their own section
    await openSetup(page, "lessons-off");
    await expect(rowOf(page, "Mock exams", 13)).toContainText(
      "Cancels Year 13",
    );
    await expectNoSeriousViolations(page);
    await board(page, MOCK_FIRST);
    const cells = lessonCells(page, /^13 /);
    expect(await cells.count()).toBeGreaterThan(0);
    for (const cell of await cells.all())
      await expect(cell).toHaveAttribute("data-status", "cancelled");
  },
);

async function slotsCount(
  request: APIRequestContext,
  date: string,
): Promise<number> {
  const slots = (await (
    await request.get(`/api/slots?from=${date}&to=${date}`)
  ).json()) as unknown[];
  return slots.length;
}
