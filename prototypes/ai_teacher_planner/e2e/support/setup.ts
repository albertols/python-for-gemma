import type { Page } from "@playwright/test";

/** The parts of Setup, each its own page under /setup (apps/web/src/screens/setup/SetupSections.tsx). */
export type SetupSection =
  | "calendar"
  | "groups"
  | "lessons-off"
  | "exams"
  | "timetable";

/** Opens one section of Setup, or the overview when no section is given. */
export async function openSetup(
  page: Page,
  section?: SetupSection,
): Promise<void> {
  await page.goto(section === undefined ? "/setup" : `/setup/${section}`);
}
