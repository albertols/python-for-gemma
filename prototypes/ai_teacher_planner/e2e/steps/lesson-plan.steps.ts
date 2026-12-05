// The browser steps of features/m5b-lesson-plan.feature (M5b Task B.3): a
// lesson's plan and files opened in place on the board, listed first in the
// drawer, and shown on every card of the Day view. The files are small
// synthetic PDFs made here; today is Friday 20 November 2026.
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";
import { resetTo } from "../support/plan.ts";

const SMALL_PDF = Buffer.from("%PDF-1.4\n%synthetic test file\n");
const PRICES = "ch4#1";
const PRICES_2 = "ch4#2";
const PLAN = "Starter: the price quiz.\nThen the case study in pairs.";
const FILE_NAMES = ["Pricing starter.pdf", "Case study.pdf"];

const query = (lessonId: string) =>
  `groupId=${encodeURIComponent("13 1")}&lessonId=${encodeURIComponent(lessonId)}`;

async function writePlan(
  request: APIRequestContext,
  lessonId: string,
  text: string,
) {
  const res = await request.put(`/api/lesson-notes?${query(lessonId)}`, {
    data: { text },
  });
  expect(res.ok()).toBe(true);
}

async function attachFile(
  request: APIRequestContext,
  lessonId: string,
  name: string,
) {
  const res = await request.post(
    `/api/lesson-notes/materials?${query(lessonId)}`,
    {
      headers: { "x-planner-upload": "1" },
      multipart: {
        file: { name, mimeType: "application/pdf", buffer: SMALL_PDF },
      },
    },
  );
  expect(res.ok()).toBe(true);
}

/** 13 1's cell with this lesson's title button; the other groups teach the same lessons. */
const cellOf = (page: Page, words: string): Locator =>
  page
    .locator('td[data-group="13 1"]')
    .filter({ has: page.getByRole("button", { name: `Open ${words}` }) });
const titleOf = (page: Page, words: string): Locator =>
  cellOf(page, words).getByRole("button", {
    name: `Open ${words}`,
    exact: true,
  });
const glanceOf = (page: Page, words: string): Locator =>
  cellOf(page, words).locator("[data-lesson-glance]");
const drawer = (page: Page): Locator =>
  page.getByRole("dialog", { name: /^Prices · 1 of 2/ });

Given(
  "13 1's Prices 1 of 2 has a plan and 2 files, and Prices 2 of 2 has a plan",
  async ({ request }) => {
    await resetTo(request, "m2-planned");
    await writePlan(request, PRICES, PLAN);
    for (const name of FILE_NAMES) await attachFile(request, PRICES, name);
    await writePlan(request, PRICES_2, "Review the market structures.");
  },
);

Given(
  "13 1's Prices 1 of 2 has a long plan and {int} files",
  async ({ request }, count: number) => {
    await resetTo(request, "m2-planned");
    const lines = Array.from(
      { length: 14 },
      (_, n) => `Step ${n + 1}: a long line of the plan that goes on and on`,
    );
    await writePlan(request, PRICES, lines.join("\n"));
    for (let n = 1; n <= count; n++)
      await attachFile(
        request,
        PRICES,
        `Worksheet number ${n} for the unit.pdf`,
      );
  },
);

When("I look at the address {string}", async ({ page }, address: string) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/lesson-notes"))
      requests.push(new URL(r.url()).pathname);
  });
  (page as Page & { noteRequests?: string[] }).noteRequests = requests;
  await page.goto(address);
});

When("I click the title of {string}", async ({ page }, words: string) => {
  await titleOf(page, words).click();
});

When(
  "I open {string} with Enter and choose {string} with Enter",
  async ({ page }, words: string, choice: string) => {
    const title = titleOf(page, words);
    await title.focus();
    await expect(title).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(title).toHaveAttribute("aria-expanded", "true");
    const more = cellOf(page, words).getByRole("button", {
      name: new RegExp(`^${choice}`),
    });
    await more.focus();
    await expect(more).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toBeVisible();
  },
);

When(
  "I open the drawer of {string} from its menu",
  async ({ page }, words: string) => {
    const menu = cellOf(page, words).getByRole("button", {
      name: "Lesson menu",
    });
    await menu.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: /^Lesson menu, 13 1/ });
    await expect(panel).toBeVisible();
    const open = panel.getByRole("button", { name: "Open the lesson" });
    await open.focus();
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toBeVisible();
  },
);

When(
  "I choose {string} on {string}",
  async ({ page }, name: string, words: string) => {
    await glanceOf(page, words).getByRole("button", { name }).click();
    await expect(
      glanceOf(page, words).getByRole("button", { name: /^Show less/ }),
    ).toHaveAttribute("aria-expanded", "true");
  },
);

Then(
  "{string} is open and shows its plan and its {int} files",
  async ({ page }, words: string, count: number) => {
    await expect(titleOf(page, words)).toHaveAttribute("aria-expanded", "true");
    const glance = glanceOf(page, words);
    await expect(glance).toContainText("Starter: the price quiz.");
    await expect(glance.getByRole("link")).toHaveCount(count);
    for (const name of FILE_NAMES)
      await expect(glance.getByRole("link", { name })).toHaveAttribute(
        "href",
        /^\/api\/materials\//,
      );
  },
);

Then(
  "{string} is open and {string} is closed",
  async ({ page }, open: string, closed: string) => {
    await expect(titleOf(page, open)).toHaveAttribute("aria-expanded", "true");
    await expect(glanceOf(page, open)).toBeVisible();
    await expect(titleOf(page, closed)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(glanceOf(page, closed)).toHaveCount(0);
    await expect(page.locator("[data-lesson-glance]")).toHaveCount(1);
  },
);

Then("{string} is closed", async ({ page }, words: string) => {
  await expect(titleOf(page, words)).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("[data-lesson-glance]")).toHaveCount(0);
});

Then("focus is on the title of {string}", async ({ page }, words: string) => {
  await expect(titleOf(page, words)).toBeFocused();
});

Then(
  "the drawer lists the plan and Materials, then {string}, then Actions",
  async ({ page }, why: string) => {
    const d = drawer(page);
    const top = async (l: Locator) => (await l.boundingBox())?.y ?? Number.NaN;
    const plan = await top(d.getByLabel("Plan for this lesson"));
    const files = await top(d.getByRole("heading", { name: "Materials" }));
    const reason = await top(d.getByRole("button", { name: why }));
    const actions = await top(d.getByRole("heading", { name: "Actions" }));
    expect(plan).toBeLessThan(files);
    expect(files).toBeLessThan(reason);
    expect(reason).toBeLessThan(actions);
  },
);

Then(
  "{string} shows its plan and its {int} files without being opened",
  async ({ page }, words: string, count: number) => {
    const glance = glanceOf(page, words);
    await expect(glance).toContainText("Starter: the price quiz.");
    await expect(glance.getByRole("link")).toHaveCount(count);
    // not opened: the title is not an expander here
    await expect(titleOf(page, words)).not.toHaveAttribute("aria-expanded");
  },
);

Then(
  "the lesson cards ask for the notes once, not once for each card",
  async ({ page }) => {
    const all = (page as Page & { noteRequests?: string[] }).noteRequests ?? [];
    expect(all.filter((p) => p === "/api/lesson-notes/all")).toHaveLength(1);
    expect(all.filter((p) => p === "/api/lesson-notes")).toHaveLength(0);
  },
);

Then(
  "{string} shows only the first lines of its plan and the first files",
  async ({ page }, words: string) => {
    const glance = glanceOf(page, words);
    await expect(glance).toContainText("Step 1:");
    await expect(glance).not.toContainText("Step 14:");
    await expect(glance.getByRole("link")).toHaveCount(3);
    await expect(
      glance.getByRole("button", { name: /^Show all/ }),
    ).toHaveAttribute("aria-expanded", "false");
  },
);

Then(
  "{string} shows all of its plan and all {int} files",
  async ({ page }, words: string, count: number) => {
    const glance = glanceOf(page, words);
    await expect(glance).toContainText("Step 14:");
    await expect(glance.getByRole("link")).toHaveCount(count);
    await expect(
      glance.getByRole("button", { name: /^Show less/ }),
    ).toBeVisible();
  },
);
