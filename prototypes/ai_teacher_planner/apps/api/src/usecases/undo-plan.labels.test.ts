import fs from "node:fs";
import type { PlanRevision } from "@planner/domain";
import { afterAll, expect, test, vi } from "vitest";
import { ApiError } from "../errors.ts";
import { seededRepos } from "../test-support.ts";
import { undoPlan } from "./undo-plan.ts";

// The labels a revision stored before migration 0016 carries are frozen in her
// database. If `changeLabel` is ever reworded, undo must still recognise them,
// or her legacy "Plan decisions" head would be undone without its decisions
// (the 4 Dec bug again). Here every live label is reworded.
vi.mock("@planner/domain", async (original) => ({
  ...(await original<typeof import("@planner/domain")>()),
  changeLabel: () => "Reworded since",
}));

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test("a pre-0016 'Plan decisions' row is still refused after changeLabel is reworded", async () => {
  const { db, repos, dataDir } = await seededRepos("m2-planned");
  dirs.push(dataDir);
  const first = repos.plans.head(COURSE) as PlanRevision;
  db.prepare(
    "insert into plan_revisions (id, plan_id, parent_id, label, created_at, snapshot) values ('r:legacy', ?, ?, 'Plan decisions', '2026-12-04T10:00:00.000Z', ?)",
  ).run(first.planId, first.id, JSON.stringify(first.snapshot));
  db.prepare("update plans set head_id = 'r:legacy' where id = ?").run(COURSE);
  expect(() => undoPlan(repos, COURSE, "r:legacy")).toThrow(ApiError);
  try {
    undoPlan(repos, COURSE, "r:legacy");
  } catch (err) {
    expect((err as ApiError).code).toBe("undo-unknown");
  }
  expect(repos.plans.head(COURSE)?.id).toBe("r:legacy");
});
