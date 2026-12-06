import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 5.5: GET /api/plans/{courseId}/spans says, for each item of the scheme,
// when each group covers it. "m2-planned", today Friday 20 November 2026.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner(state: string) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-spans-"));
  dirs.push(dataDir);
  const app = await buildTestApp({
    fixedToday: "2026-11-20",
    dataDir,
    testRoutes: true,
  });
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state }),
  });
  expect(res.status).toBe(200);
  return app;
}
const spans = async (
  app: Awaited<ReturnType<typeof planner>>,
  course = COURSE,
) => {
  const res = await app.request(`/api/plans/${course}/spans`);
  return { status: res.status, body: (await res.json()) as Json };
};

test("each item of the scheme has a row, with its title and a span for 13 1, 13 3 and 13 5", async () => {
  const app = await planner("m2-planned");
  const { status, body } = await spans(app);
  expect(status).toBe(200);
  expect(body.items.length).toBeGreaterThan(3);
  const ch4 = body.items.find((i: Json) => i.itemId === "ch4");
  expect(ch4).toMatchObject({ title: expect.any(String) });
  expect(ch4.title).not.toBe("");
  expect(ch4.spans.map((s: Json) => s.groupId)).toEqual([
    "13 1",
    "13 3",
    "13 5",
  ]);
  for (const s of ch4.spans) {
    expect(s.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s.to >= s.from).toBe(true);
    expect(s.lessons).toBeGreaterThan(0);
    expect(s.declared).toBe(false);
  }
});

test("lessons before today count as taught the way the board shows them", async () => {
  const app = await planner("m2-planned");
  const { body } = await spans(app);
  const past = body.items.filter((i: Json) =>
    i.spans.every((s: Json) => s.to !== null && s.to < "2026-11-20"),
  );
  expect(past.length).toBeGreaterThan(0);
  for (const item of past)
    for (const s of item.spans) expect(s.delivered).toBe(s.lessons);
  // a chapter wholly after today has none done
  const future = body.items.filter((i: Json) =>
    i.spans.every((s: Json) => s.from !== null && s.from > "2026-11-20"),
  );
  expect(future.length).toBeGreaterThan(0);
  for (const item of future)
    for (const s of item.spans) expect(s.delivered).toBe(0);
});

test("an assessment has no row, and the rows follow the scheme's order", async () => {
  const app = await planner("m2-planned");
  const { body } = await spans(app);
  expect(body.items.some((i: Json) => i.itemId.startsWith("a-"))).toBe(false);
  const orders = body.items.map((i: Json) => i.order);
  expect(orders).toEqual([...orders].sort((a: number, b: number) => a - b));
});

test("a course that does not exist is a 404", async () => {
  const app = await planner("m2-planned");
  expect((await spans(app, "no-such-course")).status).toBe(404);
});
