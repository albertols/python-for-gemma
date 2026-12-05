import os from "node:os";
import path from "node:path";

/**
 * The browser tests' throwaway folder, the same for the server (support/server.ts)
 * and the steps: its `resources` folder holds the one calendar workbook the import
 * button finds, and `calendars` the other versions a step can put in its place.
 * Only one run uses port 4320 at a time, so one fixed name is enough.
 */
export const E2E_ROOT = path.join(os.tmpdir(), "planner-e2e-4320");
export const RESOURCES_DIR = path.join(E2E_ROOT, "resources");
export const CALENDARS_DIR = path.join(E2E_ROOT, "calendars");
export const CALENDAR_FILE = "Synthetic Secondary Calendar 2026-27.xlsx";
/** The calendar versions the server writes, by name: what the import button finds at the start, and the same file with the school closed on 10 December 2026. */
export const CALENDAR_VERSIONS = ["as-seeded", "closure-2026-12-10"] as const;
export type CalendarVersion = (typeof CALENDAR_VERSIONS)[number];
