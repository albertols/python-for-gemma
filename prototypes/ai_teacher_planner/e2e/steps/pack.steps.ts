import { expect, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";

const TEST = { "x-planner-test": "1" };
const COURSE = "ial-business-u4";

const units = (page: Page) => page.getByRole("treeitem", { level: 1 });
const points = (page: Page) => page.getByRole("treeitem", { level: 2 });
/** Points shown when the pack opens: the in-scope unit's 6; the out-of-scope unit starts closed. */
const SHOWN_POINTS = 6;
const point = (page: Page, code: string) =>
  points(page).filter({
    hasText: new RegExp(`^${code.replace(".", "\\.")}(?!\\d)`),
  });

Given(
  "a draft pack with one spec point linked to no chapter",
  async ({ request, page }) => {
    const reset = await request.post("/api/test/reset", {
      headers: TEST,
      data: { state: "m2-draft-pack" },
    });
    expect(reset.ok()).toBe(true);
    await page.goto(`/setup/courses/${COURSE}/pack`);
    await expect(
      page.getByRole("heading", { level: 1, name: /Curriculum pack/ }),
    ).toBeVisible();
    await expect(points(page)).toHaveCount(SHOWN_POINTS);
  },
);

const lockButton = (page: Page) =>
  page.getByRole("button", { name: "Lock", exact: true });

Then(
  '"Lock" is disabled and says one point is not linked',
  async ({ page }) => {
    await expect(lockButton(page)).toBeDisabled();
    await expect(
      page.getByRole("region", { name: "Before the pack can be locked" }),
    ).toContainText("1 point is not linked to a chapter: 1.5.");
  },
);

When(
  "I link that point to a chapter and mark every unit as checked",
  async ({ page }) => {
    const p = point(page, "1.5");
    await p
      .getByLabel("Chapter to link to 1.5")
      .selectOption({ label: "Chapter 5: Invented chapter 5" });
    await p.getByRole("button", { name: "Link chapter to 1.5" }).click();
    await expect(
      p.getByRole("list", { name: "Chapters linked to 1.5" }),
    ).toContainText("Invented chapter 5");
    for (const unit of await units(page).all()) {
      const box = unit.getByRole("checkbox", { name: "Checked" });
      if ((await box.count()) > 0 && !(await box.isChecked()))
        await box.click();
      if ((await box.count()) > 0) await expect(box).toBeChecked();
    }
  },
);

When("I lock the pack", async ({ page }) => {
  await expect(lockButton(page)).toBeEnabled();
  await lockButton(page).click();
});

Then(
  "the pack is shown as locked and cannot be edited",
  async ({ page, request }) => {
    await expect(page.getByText(/^Locked on \d{1,2} \w+ 2026/)).toBeVisible();
    await expect(lockButton(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit title/ })).toHaveCount(
      0,
    );
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(points(page)).toHaveCount(SHOWN_POINTS);
    const courses = (await (await request.get("/api/courses")).json()) as {
      id: string;
      pack: string;
    }[];
    expect(courses.find((c) => c.id === COURSE)?.pack).toBe("locked");
  },
);

Then("each spec point shows a page reference", async ({ page }) => {
  for (const p of await points(page).all())
    await expect(p.getByText(/^Page \d+$/).first()).toBeVisible();
});

Then(
  "the link from chapter 1 to point 1.1 shows the reason {string} with the AI badge",
  async ({ page }, reason: string) => {
    const link = point(page, "1.1")
      .getByRole("list", { name: "Chapters linked to 1.1" })
      .getByRole("listitem")
      .filter({ hasText: "Chapter 1:" });
    await expect(link).toContainText(reason);
    await expect(
      link.getByRole("img", { name: "AI suggestion, not reviewed" }),
    ).toBeVisible();
  },
);

Then(
  "the AI's doubt {string} is shown with the AI badge",
  async ({ page }, note: string) => {
    const doubt = page
      .getByRole("region", { name: "Where the AI was unsure" })
      .getByRole("listitem")
      .filter({ hasText: note });
    await expect(doubt).toHaveCount(1);
    await expect(
      doubt.getByRole("img", { name: "AI suggestion, not reviewed" }),
    ).toBeVisible();
  },
);

Then("the draft says it is not yet reviewed", async ({ page }) => {
  await expect(page.getByRole("status")).toContainText(
    "Drafted by AI and not yet reviewed. Locking it is your review.",
  );
});

Then("no AI badge is left on the pack", async ({ page }) => {
  await expect(page.getByText(/^Locked on/)).toBeVisible();
  await expect(page.getByRole("img", { name: /^AI suggestion/ })).toHaveCount(
    0,
  );
});

When(
  "I correct the title of point {word} to {string}",
  async ({ page }, code: string, title: string) => {
    const p = point(page, code);
    await p.getByRole("button", { name: `Edit title of ${code}` }).click();
    await p.getByLabel(`Title of ${code}`).fill(title);
    await p.getByRole("button", { name: "Save title" }).click();
  },
);

Then(
  "point {word} is called {string}",
  async ({ page }, code: string, title: string) => {
    await expect(point(page, code)).toContainText(title);
  },
);

When(
  "I mark the unit {string} as out of scope",
  async ({ page }, title: string) => {
    const unit = units(page).filter({ hasText: title }).first();
    const box = unit.getByRole("checkbox", { name: "In scope" });
    // the box follows what the planner saved, so it changes a moment after the click
    await box.click();
    await expect(box).not.toBeChecked();
  },
);

Then('"Lock" is not held back by an unlinked point', async ({ page }) => {
  await expect(
    page.getByRole("region", { name: "Before the pack can be locked" }),
  ).not.toContainText("not linked");
  await expect(lockButton(page)).toBeEnabled();
});

Then("I can open and close a unit with the keyboard", async ({ page }) => {
  // the out-of-scope unit starts closed, the in-scope one open
  await expect(units(page).nth(1)).toHaveAttribute("aria-expanded", "false");
  const unit = units(page).first();
  await unit.focus();
  await expect(unit).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(unit).toHaveAttribute("aria-expanded", "false");
  await expect(points(page)).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(unit).toHaveAttribute("aria-expanded", "true");
  await expect(points(page)).toHaveCount(SHOWN_POINTS);
  await page.keyboard.press("Enter");
  await expect(unit).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(unit).toHaveAttribute("aria-expanded", "true");
  // Down moves to the first point of the open unit
  await page.keyboard.press("ArrowDown");
  await expect(points(page).first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(unit).toBeFocused();
});

When("I tick the unit {string} as checked", async ({ page }, title: string) => {
  const unit = units(page).filter({ hasText: title }).first();
  await unit.getByRole("checkbox", { name: "Checked" }).click();
  await expect(unit.getByRole("checkbox", { name: "Checked" })).toBeChecked();
});

When("I reload the page", async ({ page }) => {
  await page.reload();
  await expect(points(page)).toHaveCount(SHOWN_POINTS);
});

Then(
  "the unit {string} is still ticked as checked",
  async ({ page }, title: string) => {
    const unit = units(page).filter({ hasText: title }).first();
    await expect(unit.getByRole("checkbox", { name: "Checked" })).toBeChecked();
  },
);

const lockAgain = (page: Page) =>
  page.getByRole("button", { name: "Lock again", exact: true });

Given("a locked pack", async ({ request, page }) => {
  const reset = await request.post("/api/test/reset", {
    headers: TEST,
    data: { state: "m2-no-positions" },
  });
  expect(reset.ok()).toBe(true);
  await page.goto(`/setup/courses/${COURSE}/pack`);
  await expect(page.getByText(/^Locked on/)).toBeVisible();
  await expect(points(page)).toHaveCount(SHOWN_POINTS);
});

When("I correct this pack", async ({ page }) => {
  await page.getByRole("button", { name: "Correct this pack" }).click();
  await expect(lockAgain(page)).toBeVisible();
});

When(
  "I file chapter {int} under unit {string}",
  async ({ page }, chapter: number, unit: string) => {
    await point(page, "1.1")
      .getByLabel(`Unit of chapter ${chapter} (shown under 1.1)`)
      .selectOption({ label: unit });
    await expect(
      point(page, "1.1").getByLabel(
        `Unit of chapter ${chapter} (shown under 1.1)`,
      ),
    ).toHaveValue(unit === "U1" ? "u1" : "u2");
  },
);

Then(
  '"Lock again" is disabled and says chapter ch1 is filed under the wrong unit',
  async ({ page }) => {
    await expect(lockAgain(page)).toBeDisabled();
    await expect(
      page.getByRole("region", { name: "Before the pack can be locked" }),
    ).toContainText("Chapter ch1 is filed under unit U2");
  },
);

Then("the page says {string}", async ({ page }, text: string) => {
  await expect(page.getByText(text)).toBeVisible();
});

When("I lock the pack again", async ({ page }) => {
  await expect(lockAgain(page)).toBeEnabled();
  await lockAgain(page).click();
});

When("I stop correcting", async ({ page }) => {
  await page.getByRole("button", { name: "Stop correcting" }).click();
});
