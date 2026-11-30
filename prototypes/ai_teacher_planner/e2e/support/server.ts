// Starts the planner for the browser tests: a fresh temporary data folder filled
// with the synthetic school year, a resources folder holding only synthetic files
// (the calendar workbook, two planning files and the specification; never the real ones),
// and the API on its own port. Playwright's webServer runs this file.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildSyntheticPlanningSheet,
  buildSyntheticSchedule,
  buildSyntheticWorkbook,
  syntheticUnitPdf,
} from "@planner/fixtures";

const APP_ROOT = path.resolve(import.meta.dirname, "../..");
const port = process.env.E2E_PORT ?? "4320";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "planner-e2e-"));
const dataDir = path.join(tmp, "data");
const resourcesDir = path.join(tmp, "resources");
fs.mkdirSync(resourcesDir);
// The one calendar workbook the import button can find: synthetic, in a throwaway folder.
fs.writeFileSync(
  path.join(resourcesDir, "Synthetic Secondary Calendar 2026-27.xlsx"),
  // One unreadable Year 7 report date and one unreadable Year 11 parents' evening,
  // so the import report has something to show. Year 11 Report 2 and the Year 13
  // evening stay readable.
  await buildSyntheticWorkbook({ reportDates: "unreadable" }),
);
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
