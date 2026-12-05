import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { Given, Then, When } from "../support/fixtures.ts";
import { COURSE, resetTo } from "../support/plan.ts";

// features/13-ai-marked-reviewed.feature. The fake lesson-count job suggests
// Markets 4 to 5; Markets' lessons fall in the fortnight of 23 November.
const FORTNIGHT = "2026-11-23";
const WARNING =
  "1 AI suggestion was left out because you have not reviewed it.";

const suggestion = (page: Page) =>
  page.getByRole("row", { name: "Suggestion for Markets" });

async function openScheme(page: Page) {
  await page.goto(`/scheme/${COURSE}`);
  await expect(
    page.getByRole("heading", { level: 1, name: /Scheme of work/ }),
  ).toBeVisible();
}

Given(
  "a lesson drafted by AI that I have not reviewed",
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    await openScheme(page);
    await page.getByRole("button", { name: "Suggest lesson counts" }).click();
    await expect(suggestion(page)).toHaveCount(1);
  },
);

Then("it is marked as AI that I have not reviewed", async ({ page }) => {
  const row = suggestion(page);
  const mark = row.getByRole("img", { name: "AI suggestion, not reviewed" });
  await expect(mark).toBeVisible();
  await expect(mark.locator('svg[data-mark="sparkle"]')).toHaveCount(1);
  await expect(row.locator("td > div")).toHaveCSS("border-top-style", "dashed");
});

When("I accept the AI suggestion", async ({ page }) => {
  await suggestion(page).getByRole("button", { name: "Accept" }).click();
  // reviewed, the suggestion leaves the scheme and Markets carries the accepted mark
  await expect(suggestion(page)).toHaveCount(0);
  await expect(
    page
      .getByRole("table", { name: "Scheme of work" })
      .getByRole("img", { name: "AI suggestion, accepted" }),
  ).toBeVisible();
});

const exportPanel = (page: Page) =>
  page.getByRole("dialog", { name: "Export" });

When("I export the fortnight to Excel", async ({ page }) => {
  await page.goto(`/board?w1=${FORTNIGHT}`);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await exportPanel(page)
    .getByRole("button", { name: "Prepare the Excel file" })
    .click();
  await expect(
    exportPanel(page).getByRole("link", { name: /^Save / }),
  ).toBeVisible();
});

/** The warning is on screen beside the file's link, before anything is saved. */
Then("I am warned that 1 AI suggestion was left out", async ({ page }) => {
  await expect(exportPanel(page).getByRole("status").first()).toContainText(
    WARNING,
  );
});

Then("there is no warning", async ({ page }) => {
  await expect(
    exportPanel(page)
      .getByRole("status")
      .filter({ hasText: /^Ready\. / }),
  ).toBeVisible();
  await expect(exportPanel(page).getByText("Left out")).toHaveCount(0);
  await expect(
    exportPanel(page).getByText("left out because you have not reviewed"),
  ).toHaveCount(0);
});

async function week1Sheet(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    exportPanel(page)
      .getByRole("link", { name: /^Save / })
      .click(),
  ]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(await download.path());
  return { wb, ws: wb.getWorksheet("Week 1") as ExcelJS.Worksheet };
}

/** "Not in the workbook": the AI note names no item she has not reviewed. */
Then("the lesson is not in the workbook", async ({ page }) => {
  const { wb, ws } = await week1Sheet(page);
  expect(wb.description).toBe(WARNING);
  expect(ws.getCell("A9").value).toBeNull();
});

Then(
  "the workbook's last row names 1 AI item with its review date",
  async ({ page }) => {
    const { wb, ws } = await week1Sheet(page);
    expect(wb.description ?? "").toBe("");
    expect(String(ws.getCell("A9").value)).toMatch(
      /^1 item was drafted by AI and reviewed on \d{4}-\d\d-\d\d\.$/,
    );
  },
);
