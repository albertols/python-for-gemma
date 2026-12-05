import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 5.6: GET /api/plans/{courseId}/explain says why the plan put one lesson
// where it is (explainPlacement on the head she sees), with the lesson's
// specification points, its log and her notes. Today Friday 20 November 2026.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;

const IAL = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner(state: string) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-explain-"));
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
type App = Awaited<ReturnType<typeof planner>>;

async function explain(
  app: App,
  courseId: string,
  groupId: string,
  lessonId: string,
  slotKey?: string,
) {
  const q = new URLSearchParams({ groupId, lessonId });
  if (slotKey) q.set("slotKey", slotKey);
  const res = await app.request(`/api/plans/${courseId}/explain?${q}`);
  return { status: res.status, body: (await res.json()) as Json };
}

async function head(app: App, courseId: string): Promise<Json> {
  const res = await app.request(`/api/plans/${courseId}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as Json).head.snapshot;
}

test("a teaching lesson: its reason, the facts it rests on, its specification points with their codes", async () => {
  const app = await planner("m2-planned");
  const snapshot = await head(app, IAL);
  const later = snapshot.placements.find(
    (p: Json) =>
      p.groupId === "13 1" &&
      p.state === "planned" &&
      !p.lessonId.startsWith("flex:") &&
      p.slotKey > "13 1|2026-11-24",
  );
  const { status, body } = await explain(app, IAL, "13 1", later.lessonId);
  expect(status).toBe(200);
  expect(body.explanation.rule).toMatch(/^(scheme-order|brought-forward)$/);
  expect(body.explanation.sentence).not.toBe("");
  expect(body.explanation.inputs[0]).toMatchObject({
    label: "Date",
    value: expect.stringMatching(/, Week [12] \(from the school calendar\)$/),
  });
  expect(body.specPoints.length).toBeGreaterThan(0);
  for (const p of body.specPoints) {
    expect(p.code).not.toBe("");
    expect(p.title).not.toBe("");
  }
  expect(body.state).toBe("planned");
  expect(body.notes).toMatchObject({ text: "", materials: [] });
  expect(body.log).toEqual([]);
});

test("a lesson before today shows as the board shows it, with its log", async () => {
  const app = await planner("m2-planned");
  const snapshot = await head(app, IAL);
  const past = snapshot.placements.find(
    (p: Json) =>
      p.groupId === "13 1" &&
      p.slotKey !== null &&
      !p.lessonId.startsWith("flex:") &&
      p.slotKey < "13 1|2026-11-20",
  );
  const { body } = await explain(app, IAL, "13 1", past.lessonId, past.slotKey);
  expect(body.explanation.rule).toBe("history");
  // the board's shownState: not logged, still planned in the head, so assumed
  expect(["assumed", "taught", "cover", "skipped", "homework"]).toContain(
    body.state,
  );
  expect(Array.isArray(body.log)).toBe(true);
});

test("a spare lesson has no notes and no specification points", async () => {
  const app = await planner("m2-planned");
  const snapshot = await head(app, IAL);
  const spare = snapshot.placements.find(
    (p: Json) =>
      p.groupId === "13 1" &&
      p.lessonId.startsWith("flex:") &&
      p.slotKey > "13 1|2026-11-24",
  );
  const { status, body } = await explain(app, IAL, "13 1", spare.lessonId);
  expect(status).toBe(200);
  expect(body.explanation.rule).toMatch(/spare|revision/);
  expect(body.specPoints).toEqual([]);
  expect(body.notes).toBeNull();
});

test("unknown course, group of another course, or a lesson the plan does not place: 404", async () => {
  const app = await planner("m2-planned");
  expect((await explain(app, "nope", "13 1", "ch1#1")).status).toBe(404);
  expect((await explain(app, IAL, "IB S", "ch1#1")).status).toBe(404);
  expect((await explain(app, IAL, "13 1", "ch99#1")).status).toBe(404);
});

for (const state of ["m2-planned", "m4-ib"])
  test(`every placement of the ${state} seed has an explanation`, async () => {
    const app = await planner(state);
    const courses = (await (await app.request("/api/courses")).json()) as Json;
    let seen = 0;
    for (const c of courses.filter((x: Json) => x.hasPlan)) {
      const snapshot = await head(app, c.id);
      for (const p of snapshot.placements) {
        const { status, body } = await explain(
          app,
          c.id,
          p.groupId,
          p.lessonId,
          p.slotKey ?? undefined,
        );
        const where = `${p.groupId} ${p.lessonId}: ${body.explanation?.sentence}`;
        expect(status, where).toBe(200);
        expect(body.explanation.sentence, where).not.toBe("");
        expect(body.explanation.rule, where).not.toBe("unknown");
        // a spare lesson's count is a reason only when the group has more lessons than the tightest one
        const counts = body.explanation.sentence.match(
          /has (\d+) lessons? before .*; the group with the fewest has (\d+)\./,
        );
        if (counts)
          expect(Number(counts[1]), where).toBeGreaterThan(Number(counts[2]));
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(50);
  });
