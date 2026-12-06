import fs from "node:fs";
import path from "node:path";
import type { SkillId } from "@planner/ai";
import { FakeAiProvider } from "@planner/ai/fake";
import { TEACHER_PRINCIPAL } from "@planner/domain";
import {
  buildSyntheticWorkbook,
  FAKE_AI_OUTPUTS,
  syntheticUnitPdf,
} from "@planner/fixtures";
import { loadConfig } from "../config.ts";
import type { Database } from "../db/connection.ts";
import { SPEC_PDF } from "../gateway/allowlist.ts";
import {
  ResourceDenied,
  type ResourceGateway,
} from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { type JobContext, whenIdle } from "./ai-jobs.ts";
import { lockExtraTime } from "./extra-time.ts";
import { firstRun } from "./first-run.ts";
import { importCalendar } from "./import-calendar.ts";
import { draftExtraTime, registerExtraTimeHandler } from "./rank-extra-time.ts";
import { type SeedState, seedM2 } from "./seed-m2.ts";
import { lockIbPack, seedHlMap, seedIb } from "./seed-m4.ts";
import { seedCoverage, seedIgcse } from "./seed-m6.ts";

const FILE = "Synthetic Secondary Calendar 2026-27.xlsx";
const COURSE = "ial-business-u4";

/** A gateway over one synthetic file held in memory. It never touches the disk. */
function syntheticGateway(file: string, bytes: Uint8Array): ResourceGateway {
  return {
    isAllowed: (p) => p === file,
    async read(p) {
      if (p !== file) throw new ResourceDenied(p);
      return bytes;
    },
    async list() {
      return [
        {
          name: file,
          kind: "file",
          modifiedAt: "2026-11-20T00:00:00.000Z",
          size: bytes.length,
        },
      ];
    },
    async find(pattern) {
      return pattern === "calendar-workbook" && file === FILE ? [FILE] : [];
    },
    async presentations() {
      return [];
    },
  };
}

/**
 * "m2c-list-locked": the fake AI drafts the "needs more time" list from the synthetic
 * specification, through the same use cases the routes call, and she locks it as it came.
 * The seed never builds the app, so it registers the lock's handler itself.
 */
async function lockFakeList(
  repos: Repos,
  packs: PackStore,
  dataDir: string,
  now: () => Date,
): Promise<void> {
  registerExtraTimeHandler();
  const ctx: JobContext = {
    repos,
    ai: new FakeAiProvider(
      FAKE_AI_OUTPUTS as Partial<Record<SkillId, unknown>>,
    ),
    now,
    config: loadConfig({
      PLANNER_DATA_DIR: dataDir,
      PLANNER_AI: "fake",
      PLANNER_FIXED_TODAY: "2026-11-20",
      PLANNER_TIME_ZONE: "Europe/Madrid",
    }),
  };
  const spec = SPEC_PDF.IAL as string;
  const run = await draftExtraTime(
    ctx,
    packs,
    syntheticGateway(spec, syntheticUnitPdf()),
    COURSE,
  );
  await whenIdle(ctx);
  if (repos.ai.getRun(run.id)?.status !== "done")
    throw new Error("The fake draft of the list did not finish");
  await lockExtraTime(ctx, TEACHER_PRINCIPAL, packs, COURSE);
}

/** Removes everything inside a folder of the data folder, keeping the folder. */
function emptyFolder(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir))
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}

/**
 * For the browser tests only: empties every table, the pack files and the
 * lesson materials, then stores her timetable, terms and courses again and
 * imports the synthetic calendar. That is `"m1b"`, what every M1 and M1b
 * scenario expects; the M2 states add the synthetic M2 data on top (`seedM2`).
 */
export async function resetToSeed(
  db: Database,
  repos: Repos,
  stores: { packs: PackStore; dataDir: string },
  now: () => Date,
  state: SeedState = "m1b",
): Promise<void> {
  const tables = db
    .prepare(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != 'schema_migrations'",
    )
    .all() as { name: string }[];
  db.pragma("foreign_keys = OFF");
  try {
    db.transaction(() => {
      for (const { name } of tables) db.exec(`delete from "${name}"`);
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
  stores.packs.clear();
  emptyFolder(path.join(stores.dataDir, "materials"));
  firstRun(repos);
  await importCalendar({
    gateway: syntheticGateway(FILE, await buildSyntheticWorkbook()),
    repos,
    now,
  });
  if (state !== "m1b") await seedM2(repos, stores.packs, now, state);
  // The head was accepted before the Year 13 reports existed, so it holds no drafts: they reach the plan as a proposal.
  if (state === "m2b-reports")
    await importCalendar({
      gateway: syntheticGateway(
        FILE,
        await buildSyntheticWorkbook({ year13Reports: true }),
      ),
      repos,
      now,
    });
  if (state === "m2c-list-locked")
    await lockFakeList(repos, stores.packs, stores.dataDir, now);
  if (state === "m4-ib-pack") await lockIbPack(stores.packs, now);
  if (state === "m4-hl-map") await seedHlMap(repos, stores.packs, now);
  if (state === "m4-ib") await seedIb(repos, stores.packs, now);
  if (state === "m6-igcse") await seedIgcse(repos, stores.packs, now);
  if (state === "m6-coverage") seedCoverage(repos, stores.packs, now);
}
