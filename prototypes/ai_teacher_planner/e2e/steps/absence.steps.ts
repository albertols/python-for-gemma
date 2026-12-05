// The browser steps of features/07-absence.feature (spec section 17, scenario 7)
// and features/m3-lost-lesson.feature: "a lesson was lost", recorded from the
// "Lessons were cancelled" dialog on Today with a plan accepted.
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import {
  boardCells,
  planStatus,
  resetTo,
  SEED_HEAD,
  YEAR_13,
} from "../support/plan.ts";

const NUMBERS: Record<string, number> = { five: 5, six: 6 };
const COVER_WORK = "Class did the planned lesson as cover work";
const CHOICES = [COVER_WORK, "Swap in another lesson", "Lesson lost"];
/** 13 1's one lesson in the absence: Wednesday 25 November, period 2. */
const LESSON_13_1 = /^13 1, .*Wednesday 25 November, period 2$/;

const dialog = (page: Page): Locator =>
  page.getByRole("dialog", { name: "A lesson was lost" });
const coverDialog = (page: Page): Locator =>
  page.getByRole("dialog", { name: "What each class did" });
/** Whichever of the two dialogs is open. */
const openDialog = (page: Page): Locator =>
  page.getByRole("dialog").filter({ visible: true });

/** Every lesson of the plans as they stand: who, which lesson, where. */
async function placements(request: APIRequestContext): Promise<string[]> {
  const res = await request.get(
    "/api/placements?from=2026-11-16&to=2026-12-18",
  );
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as {
    placements: { groupId: string; lessonId: string; slotKey: string }[];
  };
  return body.placements
    .map((p) => `${p.groupId} ${p.lessonId} ${p.slotKey}`)
    .sort();
}

/** What the plans and the board looked like before the dialog was opened. */
const before = new WeakMap<Page, { placements: string[]; board: string[] }>();

/** From the accepted plan, Today's "Lessons were cancelled" opens the dialog. */
async function openOnPlan(
  page: Page,
  request: APIRequestContext,
  opts: { keyboard?: boolean } = {},
) {
  await resetTo(request, "m2-planned");
  await page.goto("/board?w1=2026-11-26");
  before.set(page, {
    placements: await placements(request),
    board: await boardCells(page),
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Friday 20 November 2026",
  );
  const button = page.getByRole("button", { name: "Lessons were cancelled" });
  if (opts.keyboard) {
    await button.focus();
    await page.keyboard.press("Enter");
  } else await button.click();
  await expect(dialog(page)).toBeVisible();
}

async function setDates(page: Page, from: string, to: string) {
  await dialog(page).getByLabel("From").fill(from);
  await dialog(page).getByLabel("To").fill(to);
}

/** Year 13's lessons on Thursday 26 November, cancelled for a reason, previewed. */
async function previewClosure(page: Page, reason: string) {
  const d = dialog(page);
  await d.getByLabel("A year").check();
  await d.getByLabel("Year", { exact: true }).selectOption("13");
  await setDates(page, "2026-11-26", "2026-11-26");
  await d.getByLabel("Reason").fill(reason);
  await expect(d.getByRole("region", { name: "Lessons hit" })).toBeVisible();
}

/** The cover choices of one lesson: its own group of radio buttons. */
const choicesOf = (scope: Locator, name: RegExp): Locator =>
  scope.getByRole("group", { name });

/** An absence from Tuesday 24 to Thursday 26 November, previewed with every lesson kept as cover work. */
async function previewAbsence(page: Page) {
  const d = dialog(page);
  await d.getByLabel("I was absent").check();
  await setDates(page, "2026-11-24", "2026-11-26");
  await expect(
    d.getByRole("region", { name: "What each class did" }).getByRole("group"),
  ).toHaveCount(5);
  await expect(d.getByRole("region", { name: "Lessons hit" })).toBeVisible();
}

/** She marks 13 1's lesson "Lesson lost", so two groups had cover, and waits for the preview to follow. */
async function lose13_1(page: Page) {
  const d = dialog(page);
  await choicesOf(d, LESSON_13_1).getByLabel("Lesson lost").check();
  await expect(
    d.getByRole("region", { name: "Teacher-led lessons lost" }),
  ).not.toContainText("13 1");
  await expect(
    d.getByRole("button", { name: "Record and apply" }),
  ).toBeEnabled();
}

async function choose(page: Page, name: string) {
  const open = openDialog(page);
  const button = open.getByRole("button", { name, exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
}

/** The lesson cells of the board marked "Needs a decision". */
async function stranded(page: Page, w1: string): Promise<Locator> {
  await page.goto(`/board?w1=${w1}`);
  await expect(page.getByRole("table").first()).toBeVisible();
  return page
    .locator('td[data-kind="lesson"]')
    .filter({ hasText: "Needs a decision" });
}

// ---- features/m3-lost-lesson.feature ----

When(
  "I record that Year 13 lessons were cancelled on 26 November 2026 for {string}",
  async ({ page, request }, reason: string) => {
    await openOnPlan(page, request);
    await previewClosure(page, reason);
  },
);

Then("I see which lessons are hit, listed first", async ({ page }) => {
  const d = dialog(page);
  // the lessons hit, with their topics, come before everything else the change does
  const hit = d.getByRole("region", { name: "Lessons hit" });
  await expect(hit.getByRole("listitem")).toHaveText([
    "13 3, Thursday 26 November, period 3: Markets",
    "13 5, Thursday 26 November, period 6: Markets",
  ]);
  const regions = await d
    .getByRole("region", { name: "What it would change" })
    .getByRole("region")
    .evaluateAll((all) => all.map((r) => r.getAttribute("aria-label")));
  expect(regions[0]).toBe("Lessons hit");
  // and the plan's diff lists them first too
  await expect(
    d
      .getByRole("region", { name: "Lessons that lost their slot" })
      .getByRole("listitem"),
  ).toHaveCount(2);
  for (const name of ["Record and apply", "Record, decide later", "Cancel"])
    await expect(d.getByRole("button", { name, exact: true })).toBeVisible();
});

Then("the board has not changed yet", async ({ page, request }) => {
  // a second tab looks at the board while the preview is still open
  const other = await page.context().newPage();
  await other.goto("/board?w1=2026-11-26");
  expect(await boardCells(other)).toEqual(before.get(page)?.board);
  await other.close();
  expect(await (await request.get("/api/disruptions")).json()).toEqual([]);
  expect((await planStatus(request)).head?.id).toBe(SEED_HEAD);
  await expect(dialog(page)).toBeVisible();
});

When("I choose {string}", async ({ page }, name: string) => {
  await choose(page, name);
});

Then(
  "the cancelled lessons show {string} on the board",
  async ({ page, request }, reason: string) => {
    await expect(page.getByRole("status").first()).toContainText(
      "The plan is updated",
    );
    const status = await planStatus(request);
    expect(status.head?.id).not.toBe(SEED_HEAD);
    expect(status.upToDate).toBe(true);
    await page.goto("/board?w1=2026-11-26");
    await expect(page.getByRole("table").first()).toBeVisible();
    // 13 3's periods 3 and 4 are a double: one cell
    for (const [group, period] of [
      ["13 3", 3],
      ["13 5", 6],
    ] as const) {
      const cell = page
        .locator(
          `td[data-kind="lesson"][data-date="2026-11-26"][data-period="${period}"]`,
        )
        .filter({ hasText: group });
      await expect(cell).toHaveAttribute("data-status", "cancelled");
      await expect(cell).toContainText(reason);
    }
    // the plan moved its lessons off the cancelled slots: nothing waits
    await expect(page.getByText("Needs a decision")).toHaveCount(0);
  },
);

When(
  'I record an absence from 24 to 26 November 2026 and choose "Record, decide later"',
  async ({ page, request }) => {
    await openOnPlan(page, request);
    await previewAbsence(page);
    await choose(page, "Record, decide later");
  },
);

Given(
  "I recorded an absence from 24 to 26 November 2026 and decided later",
  async ({ page, request }) => {
    await openOnPlan(page, request);
    await previewAbsence(page);
    await choose(page, "Record, decide later");
  },
);

Then(
  "{word} Year 13 lessons are marked {string}",
  async ({ page }, count: string, words: string) => {
    const n = NUMBERS[count];
    const cells = await stranded(page, "2026-11-24");
    await expect(cells).toHaveCount(n ?? -1);
    for (const label of await cells.evaluateAll((all) =>
      all.map((c) => c.getAttribute("aria-label") ?? ""),
    ))
      expect(YEAR_13.some((g) => label.startsWith(`${g}, `))).toBe(true);
    await expect(
      page.getByRole("region", { name: "The plan is out of date" }),
    ).toContainText(`${n} lessons are marked ${words}.`);
  },
);

Then("no other lesson has moved", async ({ page, request }) => {
  expect(await placements(request)).toEqual(before.get(page)?.placements);
  expect((await planStatus(request)).head?.id).toBe(SEED_HEAD);
});

When('I preview a closure and choose "Cancel"', async ({ page, request }) => {
  await openOnPlan(page, request);
  await previewClosure(page, "Trip");
  await choose(page, "Cancel");
  // the focus goes back to the button that opened the dialog
  await expect(
    page.getByRole("button", { name: "Lessons were cancelled" }),
  ).toBeFocused();
});

Then(
  "the board shows no cancelled lesson on 26 November 2026",
  async ({ page, request }) => {
    expect(await (await request.get("/api/disruptions")).json()).toEqual([]);
    await page.goto("/board?w1=2026-11-26");
    await expect(page.getByRole("table").first()).toBeVisible();
    const day = page.locator('td[data-kind="lesson"][data-date="2026-11-26"]');
    expect(await day.count()).toBeGreaterThan(0);
    await expect(
      page.locator('td[data-date="2026-11-26"][data-status="cancelled"]'),
    ).toHaveCount(0);
  },
);

When("I open the choices from the banner on the board", async ({ page }) => {
  await page.goto("/board?w1=2026-11-24");
  await page
    .getByRole("region", { name: "The plan is out of date" })
    .getByRole("button", { name: "Choose what each class did" })
    .click();
  await expect(coverDialog(page)).toBeVisible();
});

Then("I see the five lessons with their cover choices", async ({ page }) => {
  const groups = coverDialog(page)
    .getByRole("region", { name: "What each class did" })
    .getByRole("group");
  await expect(groups).toHaveCount(5);
  for (const group of await groups.all())
    for (const label of CHOICES)
      await expect(group.getByLabel(label)).toBeVisible();
  await expect(
    coverDialog(page).getByRole("region", { name: "Lessons hit" }),
  ).toBeVisible();
  await expect(
    coverDialog(page).getByRole("button", { name: "Record and apply" }),
  ).toBeEnabled();
});

When(
  "I keep every lesson as cover work and choose {string}",
  async ({ page }, button: string) => {
    const d = coverDialog(page);
    await expect(
      d.getByRole("radio", { name: COVER_WORK, checked: true }),
    ).toHaveCount(5);
    // keeping the default is a plan change of its own: each lesson stays, as cover work
    const plan = d.getByRole("region", { name: /^Changes to / });
    await expect(plan).toBeVisible();
    await expect(plan.getByText(/now taught as cover work$/)).toHaveCount(5);
    await choose(page, button);
  },
);

When(
  "I open the menu of 13 3's lesson on Thursday 26 November on the board and choose {string}",
  async ({ page, request }, action: string) => {
    await resetTo(request, "m2-planned");
    await page.goto("/board?w1=2026-11-26");
    const cell = page
      .locator(
        'td[data-kind="lesson"][data-date="2026-11-26"][data-period="3"]',
      )
      .filter({ hasText: "13 3" });
    await cell.getByRole("button", { name: "Lesson menu" }).click();
    await page
      .getByRole("dialog", { name: /^Lesson menu, 13 3, Thursday 26 November/ })
      .getByRole("button", { name: action })
      .click();
    await expect(dialog(page)).toBeVisible();
  },
);

Then(
  "the dialog is filled in for 13 3, period 3, on 26 November 2026",
  async ({ page }) => {
    const d = dialog(page);
    await expect(d.getByLabel("Lessons were cancelled")).toBeChecked();
    await expect(d.getByLabel("Chosen groups")).toBeChecked();
    await expect(d.getByLabel("13 3", { exact: true })).toBeChecked();
    await expect(d.getByLabel("13 1", { exact: true })).not.toBeChecked();
    await expect(d.getByLabel("From", { exact: true })).toHaveValue(
      "2026-11-26",
    );
    await expect(d.getByLabel("To", { exact: true })).toHaveValue("2026-11-26");
    await expect(d.getByLabel("Chosen periods")).toBeChecked();
    await expect(d.getByLabel("Period 3")).toBeChecked();
    // period 4 holds a spare lesson, a card of its own: only this lesson's period
    await expect(d.getByLabel("Period 4")).not.toBeChecked();
    await expect(d.getByLabel("Period 5")).not.toBeChecked();
    await expect(
      d.getByRole("region", { name: "Lessons hit" }).getByRole("listitem"),
    ).toHaveText(["13 3, Thursday 26 November, period 3: Markets"]);
  },
);

Then("no lesson is marked {string}", async ({ page }, words: string) => {
  await expect(page.getByRole("status").first()).toContainText(
    "The plan is updated",
  );
  await expect(page.getByText(words)).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "The plan is out of date" }),
  ).toHaveCount(0);
});

When(
  "I open the dialog with the keyboard and enter an absence from 24 to 26 November 2026",
  async ({ page, request }) => {
    await openOnPlan(page, request, { keyboard: true });
    // "What happened" is the first group: the arrow key moves to "I was absent"
    const cancelled = dialog(page).getByLabel("Lessons were cancelled");
    await expect(cancelled).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(dialog(page).getByLabel("I was absent")).toBeChecked();
    await setDates(page, "2026-11-24", "2026-11-26");
    const lost = choicesOf(dialog(page), LESSON_13_1).getByLabel("Lesson lost");
    await lost.focus();
    await page.keyboard.press("Space");
    await expect(lost).toBeChecked();
    await expect(
      dialog(page).getByRole("region", { name: "Teacher-led lessons lost" }),
    ).not.toContainText("13 1");
    await expect(
      dialog(page).getByRole("button", { name: "Record and apply" }),
    ).toBeEnabled();
  },
);

// ---- features/07-absence.feature ----

Given(
  "I was absent Tuesday to Thursday and two groups had cover",
  async ({ request }) => {
    await resetTo(request, "m2-planned");
  },
);

When("I enter the absence", async ({ page, request }) => {
  await openOnPlan(page, request);
  await previewAbsence(page);
  await lose13_1(page);
});

Then("I see a preview with the three cover choices", async ({ page }) => {
  const groups = dialog(page)
    .getByRole("region", { name: "What each class did" })
    .getByRole("group");
  await expect(groups).toHaveCount(5);
  for (const group of await groups.all())
    for (const label of CHOICES)
      await expect(group.getByLabel(label)).toBeVisible();
  // cover work is the default; 13 1's lesson is the one she marked lost
  await expect(
    choicesOf(dialog(page), LESSON_13_1).getByLabel("Lesson lost"),
  ).toBeChecked();
  await expect(
    dialog(page).getByRole("radio", { name: COVER_WORK, checked: true }),
  ).toHaveCount(4);
  await expectNoSeriousViolations(page);
});

Then("which topics are affected", async ({ page }) => {
  await expect(
    dialog(page)
      .getByRole("region", { name: "Lessons hit" })
      .getByRole("listitem"),
  ).toHaveText([
    "13 5, Tuesday 24 November, period 2: Markets",
    "13 3, Tuesday 24 November, period 5: Markets",
    "13 1, Wednesday 25 November, period 2: Markets",
    "13 3, Thursday 26 November, period 3: Markets",
    "13 5, Thursday 26 November, period 6: Markets",
  ]);
});

Then("how many teacher-led lessons each group loses", async ({ page }) => {
  // measured on m2-planned: with 13 1's lesson lost, the pace line holds 13 3
  // and 13 5 back too, so each keeps one lesson as cover work, not two
  await expect(
    dialog(page)
      .getByRole("region", { name: "Teacher-led lessons lost" })
      .getByRole("listitem"),
  ).toHaveText(["13 3: 1", "13 5: 1"]);
});

Then("options to realign", async ({ page }) => {
  const d = dialog(page);
  await expect(
    d
      .getByRole("region", { name: "Lessons that lost their slot" })
      .getByRole("listitem")
      .first(),
  ).toHaveText(
    "13 1, Markets 4 of 4: marked lost while you were away. Wednesday 25 November, period 2 → Monday 30 November, period 5",
  );
  await expect(
    d.getByRole("button", { name: "Record and apply" }),
  ).toBeEnabled();
  await expect(
    d.getByRole("button", { name: "Record, decide later" }),
  ).toBeEnabled();
});

When("I record the absence and decide later", async ({ page, request }) => {
  await openOnPlan(page, request);
  await previewAbsence(page);
  await lose13_1(page);
  await choose(page, "Record, decide later");
});

Then("the affected lessons are marked stranded", async ({ page }) => {
  // her choice for 13 1 is stored, but no plan was accepted: all five wait
  await expect(await stranded(page, "2026-11-24")).toHaveCount(5);
  await expectNoSeriousViolations(page);
});

Then("nothing else moves", async ({ page, request }) => {
  expect(await placements(request)).toEqual(before.get(page)?.placements);
  expect((await planStatus(request)).head?.id).toBe(SEED_HEAD);
});

/** The lesson menu's button in 13 3's cell on Thursday 26 November, period 3. */
const menuOf13_3 = (page: Page): Locator =>
  page
    .locator('td[data-kind="lesson"][data-date="2026-11-26"][data-period="3"]')
    .filter({ hasText: "13 3" })
    .getByRole("button", { name: "Lesson menu" });

When(
  "I open 13 3's lesson menu on Thursday 26 November with the keyboard and choose {string}",
  async ({ page, request }, action: string) => {
    if (!page.url().includes("/board")) {
      await resetTo(request, "m2-planned");
      await page.goto("/board?w1=2026-11-26");
    }
    const menu = menuOf13_3(page);
    await menu.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", {
      name: /^Lesson menu, 13 3, Thursday 26 November/,
    });
    await expect(panel).toBeFocused();
    // the menu lists "Open the lesson" and "Move to…" first, then the plan changes of Task 5.4, then the action asked for
    const wanted = panel.getByRole("button", { name: action });
    for (
      let tabs = 0;
      tabs < 8 && !(await wanted.evaluate((b) => b === document.activeElement));
      tabs++
    )
      await page.keyboard.press("Tab");
    await expect(wanted).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog(page)).toBeVisible();
  },
);

When(
  "I choose {string} once the preview is there",
  async ({ page }, name: string) => {
    const d = dialog(page);
    await expect(d.getByRole("region", { name: "Lessons hit" })).toBeVisible();
    // a disabled button takes no focus, so Enter would store nothing: wait for it
    const button = d.getByRole("button", { name, exact: true });
    await expect(button).toBeEnabled();
    await button.focus();
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", { name: "A lesson was lost" }),
    ).toHaveCount(0);
  },
);

Then("the focus is back on 13 3's lesson menu", async ({ page }) => {
  await expect(menuOf13_3(page)).toBeFocused();
  expect(await (await page.request.get("/api/disruptions")).json()).toEqual([]);
});
