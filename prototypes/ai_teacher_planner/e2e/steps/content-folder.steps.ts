// The browser steps of features/m5b-content-folder.feature (M5b Task B.6): her
// topic PowerPoints. The synthetic resources folder (support/server.ts) holds
// "Y13 Content / 30 Prices" with "Prices slides.pptx", "Revision ideas" (no
// number) and "Mock Exams" (denied). Today is Friday 20 November 2026.
import { expect, type Locator, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, resetTo } from "../support/plan.ts";

const card = (page: Page): Locator =>
  page.getByRole("region", { name: "Content folders" });
const course = (page: Page, title: string): Locator =>
  card(page).getByRole("region", { name: title });
const PRICES_CELL = (page: Page): Locator =>
  page.locator('td[data-group="13 1"]').filter({
    has: page.getByRole("button", { name: "Open Prices · 1 of 2" }),
  });
const drawer = (page: Page): Locator =>
  page.getByRole("dialog", { name: /^Prices · 1 of 2/ });

async function openLinks(page: Page, title: string) {
  const details = course(page, title).locator("details");
  if ((await details.getAttribute("open")) !== null) return;
  const summary = course(page, title).getByText(
    "Link a content folder to a chapter",
  );
  await summary.click();
  await expect(course(page, title).locator("details")).toHaveAttribute(
    "open",
    "",
  );
}

Given("the synthetic plan with her content folder", async ({ request }) => {
  await resetTo(request, "m2-planned");
});

Given(
  "the synthetic plan with her content folder, and {string} linked to chapter {word}",
  async ({ request }, label: string, chapterId: string) => {
    await resetTo(request, "m2-planned");
    const view = await (
      await request.get(`/api/content-folder/courses/${COURSE}`)
    ).json();
    const folder = view.folders.find(
      (f: { label: string }) => f.label === label,
    );
    expect(folder).toBeTruthy();
    const res = await request.put(
      `/api/content-folder/courses/${COURSE}/links`,
      { data: { chapterId, folderId: folder.id } },
    );
    expect(res.ok()).toBe(true);
  },
);

When(
  "I link {string} to {string} for {string}",
  async ({ page }, label: string, chapter: string, title: string) => {
    await openLinks(page, title);
    await course(page, title)
      .getByLabel(chapter, { exact: true })
      .selectOption({ label });
  },
);

When(
  "I open {string} for {string}",
  async ({ page }, _summary: string, title: string) => {
    await openLinks(page, title);
  },
);

Then("Setup says {string}", async ({ page }, words: string) => {
  await expect(card(page).getByRole("status")).toHaveText(words);
});

Then(
  "the content folders of {string} say {string}",
  async ({ page }, title: string, words: string) => {
    await expect(course(page, title).getByText(words)).toBeVisible();
  },
);

Then(
  "the open card of {string} lists {string} from your content folder",
  async ({ page }, words: string, name: string) => {
    const glance = PRICES_CELL(page).locator("[data-lesson-glance]");
    expect(words).toBe("Prices · 1 of 2");
    await expect(glance).toContainText("From your content folder");
    await expect(
      glance
        .getByRole("list", { name: "From your content folder" })
        .getByRole("link", { name }),
    ).toHaveAttribute("href", /^\/api\/content-folder\/files\/[0-9a-f]{24}$/);
  },
);

Then(
  "the drawer lists {string} from your content folder, apart from the files she attached",
  async ({ page }, name: string) => {
    const d = drawer(page);
    await expect(d.getByText("Nothing attached yet.")).toBeVisible();
    const list = d.getByRole("list", { name: "From your content folder" });
    await expect(list.getByRole("link", { name })).toBeVisible();
    // her own files carry Remove; a content-folder file never does
    await expect(d.getByRole("button", { name: `Remove ${name}` })).toHaveCount(
      0,
    );
  },
);

Then(
  "choosing {string} downloads it as a PowerPoint",
  async ({ page }, name: string) => {
    const link = drawer(page)
      .getByRole("list", { name: "From your content folder" })
      .getByRole("link", { name });
    const href = await link.getAttribute("href");
    const res = await page.request.get(href ?? "");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe(
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );
    expect(res.headers()["content-disposition"]).toMatch(/^attachment;/);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      link.click(),
    ]);
    expect(download.suggestedFilename()).toBe(name);
  },
);

Then(
  "the content folders offered for {string} are {string}",
  async ({ page }, title: string, labels: string) => {
    await openLinks(page, title);
    const select = course(page, title).getByRole("combobox").first();
    const options = await select.locator("option").allTextContents();
    expect(options.slice(1)).toEqual(labels.split("; "));
    const text = (await card(page).textContent()) ?? "";
    for (const never of [
      "Revision ideas",
      "Mock",
      "student1",
      "2025",
      "handout",
    ])
      expect(text, never).not.toContain(never);
  },
);

Then("no card lists a file from a subfolder of PP", async ({ page }) => {
  const lists = page.getByRole("list", { name: "From your content folder" });
  await expect(lists.first()).toBeVisible();
  await expect(lists.first()).toContainText("Prices slides.pptx");
  await expect(page.getByText("student1 pitch.pptx")).toHaveCount(0);
  expect(await page.content()).not.toContain("student1");
});

Then(
  "{string} shows the suggested folder {string} and nothing is linked yet",
  async ({ page, request }, chapter: string, label: string) => {
    const row = card(page)
      .getByRole("listitem")
      .filter({ has: page.getByLabel(chapter, { exact: true }) });
    await expect(row).toContainText(`Suggested: ${label}`);
    await expect(row.getByLabel(chapter, { exact: true })).toHaveValue("");
    const view = await (
      await request.get(`/api/content-folder/courses/${COURSE}`)
    ).json();
    expect(
      view.chapters.filter((c: { matchedBy: string | null }) => c.matchedBy),
    ).toEqual([]);
  },
);

When(
  "I accept the suggested folder for {string}",
  async ({ page }, chapter: string) => {
    await card(page)
      .getByRole("button", {
        name: `Accept the suggested folder for ${chapter}`,
      })
      .click();
  },
);

When(
  "I choose {string} for {string}",
  async ({ page }, name: string, title: string) => {
    await course(page, title)
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .click();
  },
);

const chapterRow = (page: Page, chapter: string): Locator =>
  card(page)
    .getByRole("listitem")
    .filter({ has: page.getByLabel(chapter, { exact: true }) });

/** The chapter's "Suggested: …" lines, in order. */
const suggestions = (page: Page, chapter: string): Locator =>
  chapterRow(page, chapter)
    .locator("p")
    .filter({ hasText: /^Suggested:/ });

Then(
  "{string} shows the suggested folders {string}",
  async ({ page }, chapter: string, labels: string) => {
    const lines = suggestions(page, chapter);
    const expected = labels.split("; ");
    await expect(lines).toHaveCount(expected.length);
    for (const [i, label] of expected.entries())
      await expect(lines.nth(i)).toContainText(`Suggested: ${label}`);
  },
);

When(
  "I accept the suggested folder {string} for {string}",
  async ({ page }, label: string, chapter: string) => {
    await card(page)
      .getByRole("button", { name: `Accept ${label} for ${chapter}` })
      .click();
  },
);

Then(
  "{string} shows {string} and no suggested folder",
  async ({ page }, chapter: string, option: string) => {
    const row = chapterRow(page, chapter);
    await expect(
      row.getByLabel(chapter, { exact: true }).locator("option:checked"),
    ).toHaveText(option);
    await expect(suggestions(page, chapter)).toHaveCount(0);
  },
);
