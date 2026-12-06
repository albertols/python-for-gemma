// Starts the planner for the browser tests: a fresh temporary data folder filled
// with the synthetic school year, a resources folder holding only synthetic files
// (the calendar workbook, two planning files, the specification and a few topic
// PowerPoints; never the real ones),
// and the API on its own port. Playwright's webServer runs this file. The folder's
// name is fixed (support/paths.ts) so a step can swap in another calendar version.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  buildSyntheticPlanningSheet,
  buildSyntheticSchedule,
  buildSyntheticWorkbook,
  syntheticUnitPdf,
} from "@planner/fixtures";
import {
  CALENDAR_FILE,
  CALENDARS_DIR,
  type CalendarVersion,
  E2E_ROOT,
  RESOURCES_DIR,
} from "./paths.ts";

const APP_ROOT = path.resolve(import.meta.dirname, "../..");
const port = process.env.E2E_PORT ?? "4320";
// a fixed name, so the steps can find the resources folder; whatever an earlier run left goes first
const tmp = E2E_ROOT;
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
const dataDir = path.join(tmp, "data");
const resourcesDir = RESOURCES_DIR;
fs.mkdirSync(resourcesDir);
// One unreadable Year 7 report date and one unreadable Year 11 parents' evening,
// so the import report has something to show. Year 11 Report 2 and the Year 13
// evening stay readable. The closure version is the same file as the school
// would send it again with Thursday 10 December 2026 closed (scenario 16).
const unreadable = { reportDates: "unreadable" } as const;
const versions: Record<CalendarVersion, Uint8Array> = {
  "as-seeded": await buildSyntheticWorkbook(unreadable),
  "closure-2026-12-10": await buildSyntheticWorkbook({
    ...unreadable,
    closeOn: "2026-12-10",
  }),
};
fs.mkdirSync(CALENDARS_DIR);
for (const [name, bytes] of Object.entries(versions))
  fs.writeFileSync(path.join(CALENDARS_DIR, `${name}.xlsx`), bytes);
// The one calendar workbook the import button can find: synthetic, in a throwaway folder.
fs.writeFileSync(path.join(resourcesDir, CALENDAR_FILE), versions["as-seeded"]);
// The two planning files the scheme screen's import button can find: synthetic, in the
// board's Planning folder, as her real ones sit.
const planningDir = path.join(resourcesDir, "ial", "Planning");
fs.mkdirSync(planningDir, { recursive: true });
fs.writeFileSync(
  path.join(planningDir, "Synthetic Planning.xlsx"),
  await buildSyntheticPlanningSheet(),
);
fs.writeFileSync(
  path.join(planningDir, "Synthetic Assessment Schedule.docx"),
  await buildSyntheticSchedule(),
);
// The specification "Draft the list" reads, where the allowlist expects her IAL one: invented
// text on the pages the synthetic pack names (11 to 18).
const specDir = path.join(resourcesDir, "ial", "ial Specification & Textbook");
fs.mkdirSync(specDir, { recursive: true });
fs.writeFileSync(
  path.join(specDir, "IAL BUSINESS SPECIFICATION.pdf"),
  syntheticUnitPdf(),
);
// Her topic PowerPoints (Task B.6), invented: topic folders named by their numbers (3 and 5
// have the numbers of chapters 3 and 5, so they are suggested; 30 has none), a folder named
// otherwise and a year-led one (never offered), a Mock Exams folder (always denied) and a
// subfolder below PP (its file is never listed).
const contentDir = path.join(resourcesDir, "ial", "1. Content", "Y13 Content");
for (const [folder, name] of [
  ["30 Prices", "Prices slides.pptx"],
  ["3 Markets", "Markets slides.pptx"],
  ["5 Firms", "Firms slides.pptx"],
  ["Revision ideas", "Ideas.pptx"],
  ["2025 student1", "Old.pptx"],
  ["Mock Exams", "Mock.pptx"],
  ["30 Prices/PP/student1", "student1 pitch.pptx"],
] as const) {
  const dir = folder.includes("/PP/")
    ? path.join(contentDir, folder)
    : path.join(contentDir, folder, "PP");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), "invented presentation");
}
// Task B.6b: two folders with chapter 6's number under the course's unit, so both are suggested:
// "6 Trade" with a PP folder, and "C6 Blocs", named with C, its PowerPoint directly in it with no
// PP folder. The PDF beside that PowerPoint and the file in a subfolder of C6 are never offered.
for (const [rel, text] of [
  [
    "Unit 4 Global Business/6 Trade/PP/Trade slides.pptx",
    "invented presentation",
  ],
  [
    "Unit 4 Global Business/C6 Blocs/Blocs slides.pptx",
    "invented presentation",
  ],
  ["Unit 4 Global Business/C6 Blocs/Blocs handout.pdf", "never offered"],
  [
    "Unit 4 Global Business/C6 Blocs/student1/student1 talk.pptx",
    "never offered",
  ],
] as const) {
  fs.mkdirSync(path.dirname(path.join(contentDir, rel)), { recursive: true });
  fs.writeFileSync(path.join(contentDir, rel), text);
}
// A file that is not a workbook at all, to see what she is told.
fs.writeFileSync(
  path.join(planningDir, "Unreadable Sheet.xlsx"),
  new Uint8Array([1, 2, 3]),
);

function cleanUp() {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const seed = spawnSync(
  process.execPath,
  ["scripts/seed-synthetic.ts", "--data-dir", dataDir],
  { cwd: APP_ROOT, stdio: "inherit" },
);
if (seed.status !== 0) {
  cleanUp();
  process.exit(seed.status ?? 1);
}

const api = spawn(process.execPath, ["apps/api/src/main.ts"], {
  cwd: APP_ROOT,
  stdio: "inherit",
  env: {
    ...process.env,
    PLANNER_PORT: port,
    PLANNER_DATA_DIR: dataDir,
    PLANNER_RESOURCES_DIR: resourcesDir,
    PLANNER_TIME_ZONE: "Europe/Madrid",
    PLANNER_AI: "fake",
    PLANNER_FIXED_TODAY: "2026-11-20",
    PLANNER_TEST_ROUTES: "1",
  },
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  api.kill("SIGTERM");
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, stop);
api.on("exit", (code) => {
  cleanUp();
  process.exit(stopping ? 0 : (code ?? 1));
});
