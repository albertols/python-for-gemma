import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HORIZON_TARGET } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 5.2: GET /api/plans/{courseId}/move-targets lists where a lesson can go,
// with the lesson's own title and what each slot holds. "m2-planned", today
// Friday 20 November 2026 (the horizon runs to Monday 23 November): 13 1 has
// ch3#4 on 25 Nov P2, the whole-slot assessment a-ch2 on 27 Nov P6, ch4#1 on
// 30 Nov P5 and spare lessons from 4 December.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-targets-"));
  dirs.push(dataDir);
  const app = await buildTestApp({
    fixedToday: "2026-11-20",
    dataDir,
    testRoutes: true,
  });
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state: "m2-planned" }),
  });
  expect(res.status).toBe(200);
  return app;
}
const targets = async (
  app: Awaited<ReturnType<typeof planner>>,
  groupId: string,
  lessonId: string,
  course = COURSE,
) => {
  const res = await app.request(
    `/api/plans/${course}/move-targets?groupId=${encodeURIComponent(groupId)}&lessonId=${encodeURIComponent(lessonId)}`,
  );
  return { status: res.status, body: (await res.json()) as Json };
};
const at = (list: Json[], key: string) =>
  list.find((t) => t.slotKey === key) as Json;

test("a planned lesson lists the group's slots from today with what each holds", async () => {
  const app = await planner();
  const { status, body } = await targets(app, "13 1", "ch4#1");
  expect(status).toBe(200);
  expect(body).toMatchObject({
    movable: true,
    reason: null,
    title: expect.stringMatching(/ 1 of \d+$/),
  });
  // the horizon is listed, not allowed, with the pre-flight's sentence
  expect(at(body.targets, "13 1|2026-11-23|5")).toMatchObject({
    allowed: false,
    reason: HORIZON_TARGET,
  });
  // a whole-slot assessment is not allowed and says what is there
  expect(at(body.targets, "13 1|2026-11-27|6")).toMatchObject({
    allowed: false,
    reason: "An assessment is in this lesson",
    holdsTitle: expect.any(String),
  });
  // a lesson that is not pinned can be displaced: allowed, and its title is named
  expect(at(body.targets, "13 1|2026-11-25|2")).toMatchObject({
    allowed: true,
    reason: null,
    holdsTitle: expect.stringMatching(/ 4 of \d+$/),
  });
  // its own slot is listed, not allowed
  expect(at(body.targets, "13 1|2026-11-30|5")).toMatchObject({
    allowed: false,
    reason: "This lesson is here already.",
  });
  // a free slot has no title
  const free = body.targets.find((t: Json) => t.holds === null);
  if (free) expect(free.holdsTitle).toBeNull();
});

test("a lesson that cannot move says why once, and every target agrees", async () => {
  const app = await planner();
  const { status, body } = await targets(app, "13 1", "ch3#3");
  expect(status).toBe(200);
  expect(body.movable).toBe(false);
  expect(body.reason).toEqual(expect.any(String));
  expect(body.targets.every((t: Json) => !t.allowed)).toBe(true);
});

test("an unknown course or a group of another course is 404", async () => {
  const app = await planner();
  expect((await targets(app, "13 1", "ch4#1", "nope")).status).toBe(404);
  expect((await targets(app, "9Z", "ch4#1")).status).toBe(404);
});
