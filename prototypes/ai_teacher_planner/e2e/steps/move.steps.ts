// The browser steps of features/m5-move.feature (M5 Task 5.2, "Move to…" by
// keyboard) and features/09-pins-survive.feature (spec section 17, scenario 9).
// Today is Friday 20 November 2026; the horizon runs to Monday 23 November.
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { resetTo } from "../support/plan.ts";

/** 13 1's Prices 1 of 2 (Monday 30 November, period 5) and Prices 2 of 2 (Wednesday 2 December, period 2). */
const PRICES_1 = "ch4#1";
const PRICES_2 = "ch4#2";
const FORTNIGHT = "/board?w1=2026-11-30";
/** The first spare lesson after the closure day: Friday 4 December, period 6. */
const FRIDAY_4_DEC = "Friday 4 December, period 6: Spare lesson";

const dialog = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Move to…" });
const lessonCell = (page: Page, lessonId: string): Locator =>
  page.locator(`td[data-group="13 1"][data-lessons~="${lessonId}"]`);
const titleStop = (page: Page, lessonId: string): Locator =>
  lessonCell(page, lessonId).locator("[data-title-stop]");
const listbox = (page: Page): Locator =>
  dialog(page).getByRole("listbox", { name: "Where this lesson can go" });

/** The lesson ids of 13 1 and the slot each is in, as the plan has them. */
async function slotsOf(
  request: APIRequestContext,
): Promise<Record<string, { slotKey: string; pinned: boolean }>> {
  const res = await request.get(
    "/api/placements?from=2026-11-16&to=2026-12-31",
  );
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as {
    placements: {
      groupId: string;
      lessonId: string;
      slotKey: string;
      pinned: boolean;
    }[];
  };
  return Object.fromEntries(
    body.placements
      .filter((p) => p.groupId === "13 1")
      .map((p) => [p.lessonId, { slotKey: p.slotKey, pinned: p.pinned }]),
  );
}

/** What each scenario remembers: where the lesson started, and the slot she chose. */
const memory = new WeakMap<
  Page,
  { before: Record<string, { slotKey: string }>; chosen?: string }
>();

async function openBoard(page: Page, request: APIRequestContext) {
  await resetTo(request, "m2-planned");
  memory.set(page, { before: await slotsOf(request) });
  await page.goto(FORTNIGHT);
  await expect(page.getByRole("table").first()).toBeVisible();
}

/** The focus goes to the card's title, then M opens the dialog from there. */
async function pressMOn(page: Page, lessonId: string) {
  const stop = titleStop(page, lessonId);
  await stop.focus();
  await page.keyboard.press("m");
  await expect(dialog(page)).toBeVisible();
  await expect(listbox(page)).toBeFocused();
}

/** Arrow down through the list until the option read as `words` (its start) is the active one, then Enter. */
async function chooseWithArrows(page: Page, words: string) {
  const box = listbox(page);
  const labelOfActive = async () =>
    (await page
      .locator(`#${await activeId(box)}`)
      .getAttribute("aria-label")) ?? "";
  for (let i = 0; i < 200 && !(await labelOfActive()).startsWith(words); i++)
    await page.keyboard.press("ArrowDown");
  const label = await labelOfActive();
  expect(label.startsWith(words)).toBe(true);
  await page.keyboard.press("Enter");
  return label;
}
async function activeId(box: Locator): Promise<string> {
  const id = await box.getAttribute("aria-activedescendant");
  expect(id).toBeTruthy();
  return CSS_ESCAPE(id ?? "");
}
/** `useId` ids hold colons, which a selector must escape. */
const CSS_ESCAPE = (id: string) => id.replace(/([^\w-])/g, "\\$1");

/**
 * "Record and apply" by the keyboard, then the dialog closes once the planner
 * has stored the move. The button stays disabled until the preview can name
 * its lessons (the scheme may answer after the diff): a disabled button takes
 * no focus, so Enter would land on the heading and store nothing. Wait for it.
 */
async function recordAndApply(page: Page) {
  const apply = dialog(page).getByRole("button", { name: "Record and apply" });
  await expect(apply).toBeEnabled();
  await apply.focus();
  await expect(apply).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
}

// ---- features/m5-move.feature ----

When("I focus a 13 1 lesson and press M", async ({ page, request }) => {
  await openBoard(page, request);
  await pressMOn(page, PRICES_1);
});

When("I focus 13 1's Prices 2 of 2 and press M", async ({ page, request }) => {
  await openBoard(page, request);
  await pressMOn(page, PRICES_2);
});

When(
  "I choose a later lesson slot with the arrow keys and Enter",
  async ({ page }) => {
    const label = await chooseWithArrows(page, FRIDAY_4_DEC);
    const state = memory.get(page);
    if (state) state.chosen = label;
  },
);

When(
  "I choose Wednesday 25 November, period 2, with the arrow keys and Enter",
  async ({ page }) => {
    await chooseWithArrows(page, "Wednesday 25 November, period 2:");
  },
);

When(
  "I choose Monday 14 December, period 5, with the arrow keys and Enter",
  async ({ page }) => {
    await chooseWithArrows(page, "Monday 14 December, period 5:");
  },
);

Then("the board shows the fortnight holding 14 December", async ({ page }) => {
  await expect(page).toHaveURL(/w1=2026-12-14/);
  await expect(lessonCell(page, PRICES_1)).toHaveAttribute(
    "data-date",
    "2026-12-14",
  );
});

Then("focus is on that lesson in its new place", async ({ page }) => {
  await expect(titleStop(page, PRICES_1)).toBeFocused();
});

Then("I see a preview of what else moves", async ({ page }) => {
  const d = dialog(page);
  await expect(
    d.getByRole("heading", { name: /to Friday 4 December, period 6$/ }),
  ).toBeFocused();
  await expect(d.getByRole("region", { name: "Lessons hit" })).toBeVisible();
  await expect(
    d.getByRole("region", { name: /^Changes to / }).first(),
  ).toBeVisible();
  await expect(
    d.getByRole("button", { name: "Record and apply" }),
  ).toBeEnabled();
});

Then("the dialog has no serious accessibility violations", async ({ page }) => {
  await expectNoSeriousViolations(page);
});

Then("there is no way to decide later", async ({ page }) => {
  const d = dialog(page);
  await expect(
    d.getByRole("button", { name: "Record, decide later" }),
  ).toHaveCount(0);
  await expect(d.getByRole("button", { name: "Cancel" })).toBeVisible();
});

When("I apply the move", async ({ page }) => {
  await recordAndApply(page);
});

Then(
  "the lesson is in the slot I chose and shows {string}",
  async ({ page, request }, words: string) => {
    const now = await slotsOf(request);
    expect(now[PRICES_1]).toEqual({
      slotKey: "13 1|2026-12-04|6",
      pinned: true,
    });
    const cell = lessonCell(page, PRICES_1);
    await expect(cell).toHaveAttribute("data-date", "2026-12-04");
    await expect(cell).toContainText(words);
    await expect(cell).toHaveAccessibleDescription(/pinned by you/);
  },
);

Then("focus is on that lesson", async ({ page }) => {
  await expect(titleStop(page, PRICES_1)).toBeFocused();
});

Then(
  "the preview names the lessons that come earlier in the scheme but are now taught after it",
  async ({ page }) => {
    await expect(
      dialog(page)
        .getByRole("status")
        .filter({ hasText: "will be taught before" }),
    ).toHaveText(
      "Prices 2 of 2 will be taught before Markets, lesson 4; Prices, lesson 1, which come earlier in your scheme.",
    );
  },
);

When("I focus 13 5's Markets 3 of 4 and press M", async ({ page, request }) => {
  await resetTo(request, "m2-planned");
  await page.goto("/board?w1=2026-11-23&groups=13+5");
  const stop = page.getByRole("button", { name: /^Open Markets · 3 of 4/ });
  await expect(stop).toBeVisible();
  await stop.focus();
  await page.keyboard.press("m");
  await expect(dialog(page)).toBeVisible();
  await expect(listbox(page)).toBeFocused();
});

When(
  "I choose Monday 30 November, period 6, with the arrow keys and Enter",
  async ({ page }) => {
    await chooseWithArrows(page, "Monday 30 November, period 6:");
  },
);

Then(
  "the preview says Markets 3 of 4 will be taught after Markets, lesson 4",
  async ({ page }) => {
    await expect(
      dialog(page)
        .getByRole("status")
        .filter({ hasText: "will be taught after" }),
    ).toHaveText(
      "Markets 3 of 4 will be taught after Markets, lesson 4, which comes later in your scheme.",
    );
  },
);

Then("I can still apply it", async ({ page }) => {
  await expect(
    dialog(page).getByRole("button", { name: "Record and apply" }),
  ).toBeEnabled();
});

When('I open "Move to…" for a 13 1 lesson', async ({ page, request }) => {
  await openBoard(page, request);
  await pressMOn(page, PRICES_1);
});

Then(
  "the assessment's slot is listed as not allowed, with the reason",
  async ({ page }) => {
    const option = listbox(page).getByRole("option", {
      name: "Friday 27 November, period 6: not allowed. An assessment is in this lesson",
    });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toContainText(
      "Not allowed: An assessment is in this lesson",
    );
  },
);

Then("pressing Enter on it chooses nothing", async ({ page }) => {
  await chooseWithArrows(page, "Friday 27 November, period 6: not allowed.");
  // still the list: no preview came up
  await expect(listbox(page)).toBeVisible();
  await expect(
    dialog(page).getByRole("button", { name: "Record and apply" }),
  ).toHaveCount(0);
});

Then(
  "the slots of today and the next teaching day are listed as not allowed, with the reason",
  async ({ page }) => {
    const reason =
      'This is today or the next teaching day, so it stays as planned. Use "A lesson was lost" if it cannot happen.';
    for (const when of [
      "Friday 20 November, period 6",
      "Monday 23 November, period 5",
    ])
      await expect(
        listbox(page).getByRole("option", {
          name: `${when}: not allowed. ${reason}`,
        }),
      ).toHaveAttribute("aria-disabled", "true");
  },
);

/** The lesson menu's button in a cell. */
const menuIn = (cell: Locator): Locator =>
  cell.getByRole("button", { name: "Lesson menu" });

When(
  "I open the menu of a lesson from last week",
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    await page.goto("/board?w1=2026-11-16");
    const cell = page.locator(
      'td[data-group="13 1"][data-date="2026-11-18"][data-period="2"]',
    );
    await expect(cell).toContainText("assumed taught");
    await menuIn(cell).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", {
        name: /^Lesson menu, 13 1, Wednesday 18 November/,
      }),
    ).toBeVisible();
  },
);

Then('"Move to…" is unavailable and says why', async ({ page }) => {
  const panel = page.getByRole("dialog", { name: /^Lesson menu, 13 1/ });
  const item = panel.getByRole("button", { name: "Move to…" });
  await expect(item).toHaveAttribute("aria-disabled", "true");
  await expect(item).toHaveAccessibleDescription(
    "This lesson is in the past. Use the check-in to correct what happened.",
  );
  await expect(
    panel.getByRole("button", { name: "A lesson was lost…" }),
  ).not.toHaveAttribute("aria-disabled");
  // choosing it does nothing
  await item.click({ force: true });
  await expect(dialog(page)).toHaveCount(0);
});

Then("pressing M on it says why in the dialog", async ({ page }) => {
  await page.keyboard.press("Escape");
  const cell = page.locator(
    'td[data-group="13 1"][data-date="2026-11-18"][data-period="2"]',
  );
  await expect(menuIn(cell)).toBeFocused();
  await page.keyboard.press("m");
  await expect(dialog(page)).toContainText(
    "This lesson is in the past. Use the check-in to correct what happened.",
  );
  await expect(dialog(page).getByRole("listbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(menuIn(cell)).toBeFocused();
});

When("I cancel the move", async ({ page }) => {
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toHaveCount(0);
});

Then(
  "nothing has moved and the focus is back on the lesson",
  async ({ page, request }) => {
    expect(await slotsOf(request)).toEqual(
      Object.fromEntries(
        Object.entries(memory.get(page)?.before ?? {}).map(([k, v]) => [
          k,
          { ...v, pinned: false },
        ]),
      ),
    );
    await expect(titleStop(page, PRICES_1)).toBeFocused();
  },
);

// ---- features/m5-move.feature, Task 5.3: pointer drag ----

/** The card's wrapper: what the pointer picks up. */
const cardOf = (page: Page, lessonId: string): Locator =>
  lessonCell(page, lessonId).locator("[data-drag-card]");
/** The lesson cell of a group's slot (a lesson kind of cell), by date and period. */
const slotOf = (page: Page, group: string, date: string, period: number) =>
  page.locator(
    `td[data-group="${group}"][data-date="${date}"][data-period="${period}"]`,
  );

/** Where the pointer goes on a card or a slot: across the middle, 12 px below its top. It never scrolls. */
async function pointOn(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + 12 };
}

/**
 * A pointer near the edge of the window scrolls the page during a drag (the
 * library's auto-scroll), so the slot moves from under a pointer that has
 * stopped and the library no longer sees it over that slot. A drag here runs
 * with the window taller than the page (room for the "Can go here" lines too),
 * so nothing can scroll in the middle of it.
 */
async function fitWindowToPage(page: Page) {
  const height = await page.evaluate(
    () => document.documentElement.scrollHeight + 200,
  );
  const size = page.viewportSize();
  if (size && height > size.height)
    await page.setViewportSize({ width: size.width, height });
}

/** Press on a lesson's card and move off it in steps, so the library sees a drag. */
async function pickUp(page: Page, lessonId: string) {
  await fitWindowToPage(page);
  const card = cardOf(page, lessonId);
  await expect(card).toBeInViewport({ ratio: 1 });
  const from = await pointOn(card);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 4 });
  await page.mouse.move(from.x + 30, from.y + 30, { steps: 4 });
  await expect(page.locator("body")).toHaveAttribute("data-dragging", "true");
}

/** Carry the lesson picked up over `target`, which the window already shows whole. */
async function carryTo(page: Page, target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  const to = await pointOn(target);
  await page.mouse.move(to.x, to.y, { steps: 12 });
}

When("I drag a 13 1 lesson to a later 13 1 slot", async ({ page, request }) => {
  await openBoard(page, request);
  await pickUp(page, PRICES_1);
  const target = slotOf(page, "13 1", "2026-12-04", 6);
  await carryTo(page, target);
  await expect(target).toContainText("Can go here");
  await expect(target).toHaveAttribute("data-can-drop", "true");
  await page.mouse.up();
});

Then(
  "I see the preview and nothing has changed yet",
  async ({ page, request }) => {
    const d = dialog(page);
    await expect(
      d.getByRole("heading", { name: /to Friday 4 December, period 6$/ }),
    ).toBeVisible();
    await expect(
      d.getByRole("button", { name: "Record and apply" }),
    ).toBeEnabled();
    await expect(
      d.getByRole("button", { name: "Record, decide later" }),
    ).toHaveCount(0);
    const now = await slotsOf(request);
    for (const [id, slot] of Object.entries(memory.get(page)?.before ?? {}))
      expect(now[id], id).toEqual({ ...slot, pinned: false });
  },
);

When("I cancel", async ({ page }) => {
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toHaveCount(0);
});

Then("the lesson is where it was", async ({ page, request }) => {
  const now = await slotsOf(request);
  for (const [id, slot] of Object.entries(memory.get(page)?.before ?? {}))
    expect(now[id], id).toEqual({ ...slot, pinned: false });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(lessonCell(page, PRICES_1)).toHaveAttribute(
    "data-date",
    "2026-11-30",
  );
  await expect(titleStop(page, PRICES_1)).toBeFocused();
});

/** A 13 3 slot in the fortnight that holds a lesson. */
const SOME_13_3 = (page: Page) =>
  page.locator('td[data-group="13 3"][data-kind="lesson"]').first();

When("I drag a 13 1 lesson over a 13 3 slot", async ({ page, request }) => {
  await openBoard(page, request);
  await pickUp(page, PRICES_1);
  await carryTo(page, SOME_13_3(page));
});

Then("the slot does not accept it", async ({ page, request }) => {
  const other = SOME_13_3(page);
  await expect(other).toHaveAttribute("data-can-drop", "false");
  await expect(other).not.toContainText("Can go here");
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const now = await slotsOf(request);
  for (const [id, slot] of Object.entries(memory.get(page)?.before ?? {}))
    expect(now[id], id).toEqual({ ...slot, pinned: false });
});

/** The slot "I moved a lesson to a chosen slot" pinned (Friday 4 December, period 6): another lesson cannot take it. */
const PINNED_SLOT = (page: Page) => slotOf(page, "13 1", "2026-12-04", 6);
const PINNED_WHY = /Unpin it first/;

When(
  "I pick up another 13 1 lesson and hold it over that slot",
  async ({ page, request }) => {
    memory.set(page, { before: await slotsOf(request) });
    await pickUp(page, PRICES_2);
    await carryTo(page, PINNED_SLOT(page));
    await expect(PINNED_SLOT(page)).toHaveAttribute("data-can-drop", "false");
  },
);

Then(
  'slots that can take it say "Can go here" and are outlined',
  async ({ page }) => {
    const ok = page
      .locator('td[data-group="13 1"][data-can-drop="true"]')
      .first();
    await expect(ok).toContainText("Can go here");
    const outline = await ok.evaluate(
      (el) => getComputedStyle(el).outlineStyle,
    );
    expect(outline).not.toBe("none");
  },
);

Then(
  "the slot under the pointer says why it cannot take it",
  async ({ page }) => {
    await expect(PINNED_SLOT(page)).toContainText(PINNED_WHY);
    await expect(PINNED_SLOT(page)).not.toContainText("Can go here");
  },
);

Then(
  "the drag state has no serious accessibility violations in both themes",
  async ({ page }) => {
    await expectNoSeriousViolations(page);
    // a theme switch needs a click, which would drop the lesson: let go, switch, pick up again
    await page.mouse.move(2, 2, { steps: 6 });
    await page.mouse.up();
    const toLight = page.getByRole("button", { name: "Switch to light theme" });
    const other = (await toLight.count()) > 0 ? "light" : "dark";
    await page
      .getByRole("button", { name: `Switch to ${other} theme` })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", other);
    await pickUp(page, PRICES_2);
    await carryTo(page, PINNED_SLOT(page));
    await expect(PINNED_SLOT(page)).toContainText(PINNED_WHY);
    await expectNoSeriousViolations(page);
  },
);

Then("no lesson has moved", async ({ page, request }) => {
  expect(await slotsOf(request)).toEqual(memory.get(page)?.before);
});

When("I let go outside the board", async ({ page }) => {
  await page.mouse.move(2, 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

When("I try to drag a lesson from last week", async ({ page, request }) => {
  await resetTo(request, "m2-planned");
  await page.goto("/board?w1=2026-11-16");
  const cell = page.locator(
    'td[data-group="13 1"][data-date="2026-11-18"][data-period="2"]',
  );
  await expect(cell).toContainText("assumed taught");
  const card = cell.locator("[data-drag-card]");
  await card.scrollIntoViewIfNeeded();
  const from = await pointOn(card);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 8 });
  await page.mouse.up();
});

Then("nothing is picked up and the card says why", async ({ page }) => {
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-dragging",
    "true",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const cell = page.locator(
    'td[data-group="13 1"][data-date="2026-11-18"][data-period="2"]',
  );
  await expect(cell.locator("[data-drag-card]")).toHaveAttribute(
    "title",
    "This lesson is in the past. Use the check-in to correct what happened.",
  );
});

// ---- features/09-pins-survive.feature (spec section 17, scenario 9) ----

Given("I moved a lesson to a chosen slot", async ({ page, request }) => {
  await openBoard(page, request);
  await pressMOn(page, PRICES_1);
  await chooseWithArrows(page, FRIDAY_4_DEC);
  await recordAndApply(page);
  await expect(titleStop(page, PRICES_1)).toBeFocused();
  expect((await slotsOf(request))[PRICES_1]?.slotKey).toBe("13 1|2026-12-04|6");
});

When("a later closure triggers a reflow", async ({ page }) => {
  // 13 1's lesson on Wednesday 2 December is lost: the lessons after it flow on
  const cell = page.locator(
    'td[data-group="13 1"][data-date="2026-12-02"][data-period="2"]',
  );
  await menuIn(cell).focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: /^Lesson menu, 13 1/ });
  await menu.getByRole("button", { name: "A lesson was lost…" }).click();
  const lost = page.getByRole("dialog", { name: "A lesson was lost" });
  await expect(lost).toBeVisible();
  await lost.getByLabel("Reason").fill("Trip");
  await expect(lost.getByRole("region", { name: "Lessons hit" })).toBeVisible();
  const apply = lost.getByRole("button", { name: "Record and apply" });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
});

Then("that lesson stays where I put it", async ({ page, request }) => {
  const now = await slotsOf(request);
  expect(now[PRICES_1]).toEqual({ slotKey: "13 1|2026-12-04|6", pinned: true });
  // the closure did take effect: Wednesday 2 December is cancelled for 13 1
  const cancelled = page.locator(
    'td[data-group="13 1"][data-date="2026-12-02"][data-status="cancelled"]',
  );
  await expect(cancelled).toHaveCount(1);
  await expect(lessonCell(page, PRICES_1)).toHaveAttribute(
    "data-date",
    "2026-12-04",
  );
});
