// The browser steps of features/m5-card-actions.feature (M5 Task 5.4): merge,
// a spare lesson's purpose, and the pinned lessons panel. Today is Friday 20
// November 2026; the horizon runs to Monday 23 November.
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, resetTo } from "../support/plan.ts";

/** 13 1's Markets 4 of 4 (Wednesday 25 November, period 2) and Prices 1 of 2 (Monday 30 November, period 5). */
const MARKETS_4 = "ch3#4";
const PRICES_1 = "ch4#1";
const PRICES_2 = "ch4#2";
/** Where Prices 1 of 2 is pinned in the panel's scenarios: Monday 7 December, period 5 (a spare lesson's slot). */
const PINNED_SLOT = "13 1|2026-12-07|5";

const cellAt = (page: Page, date: string, period: number): Locator =>
  page.locator(
    `td[data-group="13 1"][data-date="${date}"][data-period="${period}"]`,
  );
const lessonCell = (page: Page, lessonId: string): Locator =>
  page.locator(`td[data-group="13 1"][data-lessons~="${lessonId}"]`);

/** 13 1's lessons and the slot each is in, as the plan has them. */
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

/** Opens a cell's lesson menu with the keyboard and chooses one of its actions. */
async function chooseFromMenu(page: Page, cell: Locator, action: string) {
  const menu = cell.getByRole("button", { name: "Lesson menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: /^Lesson menu, 13 1/ });
  await expect(panel).toBeVisible();
  const item = panel.getByRole("button", { name: action });
  await expect(item).not.toHaveAttribute("aria-disabled");
  await item.focus();
  await page.keyboard.press("Enter");
}

/** Switches to the other theme (outside any open dialog) and says which. */
async function switchTheme(page: Page): Promise<string> {
  const toLight = page.getByRole("button", { name: "Switch to light theme" });
  const other = (await toLight.count()) > 0 ? "light" : "dark";
  await page.getByRole("button", { name: `Switch to ${other} theme` }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", other);
  return other;
}

/**
 * Axe on the open dialog in this theme, then in the other: Escape closes it
 * (the theme button is outside the modal), `reopen` opens it again.
 */
async function axeInBothThemes(
  page: Page,
  dialog: Locator,
  reopen: () => Promise<void>,
) {
  await expectNoSeriousViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await switchTheme(page);
  await reopen();
  await expect(dialog).toBeVisible();
  await expectNoSeriousViolations(page);
}

/** "Record and apply" by the keyboard; the dialog closes once the planner has stored it. */
async function recordAndApply(page: Page, dialog: Locator) {
  const apply = dialog.getByRole("button", { name: "Record and apply" });
  await expect(apply).toBeEnabled();
  await expect(
    dialog.getByRole("button", { name: "Record, decide later" }),
  ).toHaveCount(0);
  await apply.focus();
  await expect(apply).toBeFocused();
  await page.keyboard.press("Enter");
}

// ---- Merge two lessons ----

const mergeDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Merge with the next lesson" });

When(
  "I merge a 13 1 lesson with the next one and apply the preview",
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    await page.goto("/board?w1=2026-11-25");
    const open = async () => {
      await chooseFromMenu(
        page,
        lessonCell(page, MARKETS_4),
        "Merge with the next lesson",
      );
      await expect(
        mergeDialog(page).getByRole("heading", {
          name: "Merge Markets 4 of 4 with Prices 1 of 2",
        }),
      ).toBeFocused();
      await expect(
        mergeDialog(page).getByRole("region", { name: /^Changes to / }),
      ).toBeVisible();
    };
    await open();
    await axeInBothThemes(page, mergeDialog(page), open);
    await recordAndApply(page, mergeDialog(page));
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
  },
);

Then(
  "both lessons are shown in one cell and the lessons after them are one slot earlier",
  async ({ page, request }) => {
    const cell = cellAt(page, "2026-11-25", 2);
    await expect(cell).toHaveAttribute("data-lessons", "ch3#4 ch4#1");
    await expect(cell).toHaveAccessibleDescription(/^Markets and Prices/);
    const now = await slotsOf(request);
    expect(now[PRICES_1]?.slotKey).toBe("13 1|2026-11-25|2");
    // Prices 2 of 2 takes the slot Prices 1 of 2 had
    expect(now[PRICES_2]?.slotKey).toBe("13 1|2026-11-30|5");
  },
);

Then("focus is on the merged lesson", async ({ page }) => {
  await expect(
    cellAt(page, "2026-11-25", 2).locator("[data-title-stop]"),
  ).toBeFocused();
});

// ---- Give a spare lesson a purpose ----

const spareDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Rename or set a purpose" });
const SPARE_CELL = (page: Page) => cellAt(page, "2026-12-04", 6);

When(
  "I set a spare lesson's purpose to {string}",
  async ({ page, request }, purpose: string) => {
    await resetTo(request, "m2-planned");
    await page.goto("/board?w1=2026-11-30");
    const open = async () => {
      await chooseFromMenu(page, SPARE_CELL(page), "Rename or set a purpose");
      await expect(spareDialog(page)).toBeVisible();
    };
    await open();
    const d = spareDialog(page);
    const title = d.getByRole("textbox", { name: "Title" });
    await expect(title).toHaveAccessibleDescription(
      "No student names. At most 60 characters.",
    );
    await expect(title).toHaveAttribute("maxlength", "60");
    // the four purposes, and none
    await expect(d.getByRole("radio")).toHaveCount(5);
    await axeInBothThemes(page, d, open);
    await d.getByRole("radio", { name: purpose }).check();
    await d.getByRole("button", { name: "Preview" }).click();
    await expect(
      d.getByRole("heading", { name: `Spare lesson: ${purpose}` }),
    ).toBeFocused();
    await expect(
      d.getByRole("status").filter({ hasText: "No lesson moves." }),
    ).toBeVisible();
    await recordAndApply(page, d);
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });
  },
);

Then(
  "its card shows {string} on its face and keeps its {string} button",
  async ({ page, request }, purpose: string, button: string) => {
    const cell = SPARE_CELL(page);
    await expect(cell).toContainText(purpose);
    await expect(cell.getByRole("button", { name: button })).toBeVisible();
    await expect(cell).toHaveAttribute(
      "data-lessons",
      "flex:13 1|2026-12-04|6",
    );
    // nothing else moved: her words reserved the slot the spare lesson was already on
    const now = await slotsOf(request);
    expect(now[PRICES_1]?.slotKey).toBe("13 1|2026-11-30|5");
    expect(now[PRICES_2]?.slotKey).toBe("13 1|2026-12-02|2");
    // the focus is back on the spare lesson's card
    await expect(
      cell.getByRole("button", { name: "Lesson menu" }),
    ).toBeFocused();
  },
);

// ---- The pinned lessons panel ----

/** Previews and applies a change through the API, accepting what the preview proposes. */
async function changeByApi(request: APIRequestContext, change: unknown) {
  const preview = await request.post("/api/changes/preview", { data: change });
  expect(preview.ok()).toBe(true);
  const body = (await preview.json()) as {
    proposals: {
      planId: string;
      baseRevisionId: string | null;
      candidateKey: string;
    }[];
  };
  const apply = await request.post("/api/changes/apply", {
    data: {
      change,
      mode: "apply",
      accept: body.proposals.map((p) => ({
        planId: p.planId,
        baseRevisionId: p.baseRevisionId,
        candidateKey: p.candidateKey,
      })),
    },
  });
  expect(apply.ok()).toBe(true);
}

/** Prices 1 of 2 moved to Monday 7 December, period 5, as "Move to…" stores it. */
async function pinPrices1(request: APIRequestContext) {
  await resetTo(request, "m2-planned");
  await changeByApi(request, {
    kind: "decisions",
    courseId: COURSE,
    pins: [
      {
        id: `move:13 1:${PRICES_1}`,
        groupId: "13 1",
        lessonId: PRICES_1,
        kind: "slot",
        slotKey: PINNED_SLOT,
      },
    ],
    removePinIds: [],
  });
  expect((await slotsOf(request))[PRICES_1]).toEqual({
    slotKey: PINNED_SLOT,
    pinned: true,
  });
}

const panel = (page: Page) =>
  page.getByRole("dialog", { name: "Pinned lessons" });
/** The board's "Pinned lessons" button, by the keyboard. */
async function openPanel(page: Page) {
  const button = page.getByRole("button", { name: "Pinned lessons" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  await expect(
    panel(page).getByRole("heading", { name: "IAL Business Unit 4" }),
  ).toBeVisible();
}

Given("a pinned lesson", async ({ page, request }) => {
  await pinPrices1(request);
  await page.goto("/board?w1=2026-11-30");
  await expect(lessonCell(page, PRICES_1)).toHaveAttribute(
    "data-date",
    "2026-12-07",
  );
});

When(
  "I unpin it from the pinned lessons panel and apply the preview",
  async ({ page }) => {
    await openPanel(page);
    await axeInBothThemes(page, panel(page), () => openPanel(page));
    const pins = panel(page).getByRole("region", { name: "Pinned lessons" });
    const row = pins
      .getByRole("listitem")
      .filter({ hasText: "13 1: Prices 1 of 2, Monday 7 December, period 5" });
    await expect(row).toHaveCount(1);
    const unpin = row.getByRole("button", { name: "Unpin" });
    await unpin.focus();
    await page.keyboard.press("Enter");
    await expect(
      panel(page).getByRole("heading", { name: "Unpin: 13 1, Prices 1 of 2" }),
    ).toBeFocused();
    await expectNoSeriousViolations(page);
    await recordAndApply(page, panel(page));
    await expect(
      panel(page)
        .getByRole("status")
        .filter({ hasText: "Done: Unpin: 13 1, Prices 1 of 2." }),
    ).toBeFocused({ timeout: 10_000 });
    await expect(
      panel(page).getByRole("region", { name: "Pinned lessons" }),
    ).toContainText("No lesson is pinned.");
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Pinned lessons" }),
    ).toBeFocused();
  },
);

Then("the lesson is back in scheme order", async ({ page, request }) => {
  const now = await slotsOf(request);
  expect(now[PRICES_1]).toEqual({
    slotKey: "13 1|2026-11-30|5",
    pinned: false,
  });
  expect(now[PRICES_2]?.slotKey).toBe("13 1|2026-12-02|2");
  await expect(lessonCell(page, PRICES_1)).toHaveAttribute(
    "data-date",
    "2026-11-30",
  );
  const pins = await request.get(`/api/plans/${COURSE}/pins`);
  expect(((await pins.json()) as { pins: unknown[] }).pins).toEqual([]);
});

Given(
  "a pinned lesson whose slot was then cancelled",
  async ({ page, request }) => {
    await pinPrices1(request);
    // "Lessons were cancelled" for 13 1 on Monday 7 December: a fact, not yet re-planned
    const res = await request.post("/api/disruptions", {
      data: {
        scope: "groups",
        groupIds: ["13 1"],
        from: "2026-12-07",
        to: "2026-12-07",
        periods: null,
        reason: "Trip",
      },
    });
    expect(res.ok()).toBe(true);
    await page.goto("/board?w1=2026-11-30");
    await expect(cellAt(page, "2026-12-07", 5)).toHaveAttribute(
      "data-status",
      "cancelled",
    );
  },
);

Then(
  "the panel lists it first with {string}",
  async ({ page }, action: string) => {
    await openPanel(page);
    const course = panel(page).getByRole("region", {
      name: "IAL Business Unit 4",
    });
    const sections = course.getByRole("region");
    await expect(sections.first()).toHaveAccessibleName("Cannot be honoured");
    const row = sections.first().getByRole("listitem");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(
      "13 1: Prices 1 of 2, Monday 7 December, period 5. 13 1: Prices 1 of 2 is pinned to Monday 7 December, period 5, which has no lesson now.",
    );
    await expect(row.getByRole("button", { name: action })).toBeVisible();
    await expect(
      panel(page).getByRole("region", { name: "Pinned lessons" }),
    ).toContainText("No other lesson is pinned.");
    await axeInBothThemes(page, panel(page), () => openPanel(page));
  },
);
