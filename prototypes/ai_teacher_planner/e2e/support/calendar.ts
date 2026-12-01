import fs from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  CALENDAR_FILE,
  CALENDARS_DIR,
  type CalendarVersion,
  RESOURCES_DIR,
} from "./paths.ts";
import { openSetup } from "./setup.ts";

/** Puts one calendar version where the import button finds it, as the school sending a new file would. */
export function putCalendar(version: CalendarVersion): void {
  fs.copyFileSync(
    path.join(CALENDARS_DIR, `${version}.xlsx`),
    path.join(RESOURCES_DIR, CALENDAR_FILE),
  );
}

/** The re-import panel Setup opens when a calendar is already stored. */
export const reimportPanel = (page: Page) =>
  page.getByRole("region", { name: "Importing the calendar again" });

/** Opens Setup and presses "Import the school calendar"; the seed has a calendar, so the re-import panel opens. */
export async function openReimport(page: Page) {
  await openSetup(page, "calendar");
  const previewed = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/calendar/import/preview") &&
      r.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Import the school calendar" })
    .click();
  expect((await previewed).status()).toBe(200);
  const panel = reimportPanel(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Reading the calendar file...")).toHaveCount(0);
  return panel;
}

/** Imports the calendar file from Setup: the re-import panel, then "Record and apply". */
export async function importFromSetup(page: Page) {
  const panel = await openReimport(page);
  const applied = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/calendar/import/apply") &&
      r.request().method() === "POST",
  );
  await panel.getByRole("button", { name: "Record and apply" }).click();
  expect((await applied).status()).toBe(200);
  await expect(
    page.getByRole("status").filter({ hasText: "Calendar imported" }),
  ).toBeVisible();
  await expect(page.getByText(/Imported on/)).toBeVisible();
}
