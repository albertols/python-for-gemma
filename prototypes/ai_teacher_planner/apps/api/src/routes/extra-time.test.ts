import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

const send = async (app: App, method: string, url: string, body?: unknown) => {
  const res = await app.request(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Json };
};
const url = (tail = "", course = COURSE) =>
  `/api/courses/${course}/extra-time${tail}`;

async function planner(state: string, today = "2026-11-20") {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-extra-"));
  dirs.push(dataDir);
  const app = await buildTestApp({
    fixedToday: today,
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

const row = (over: Json = {}) => ({
  itemId: "ch4",
  priority: 1,
  cap: 1,
  note: "my pick",
  ...over,
});

test("on m2c-extra-time the view has the defaults and no list; a course with no row reads the defaults, off for a board that is not IAL", async () => {
  const app = await planner("m2c-extra-time");
  const view = (await send(app, "GET", url())).body;
  expect(view).toMatchObject({
    settings: { courseId: COURSE, enabled: true, buffer: 2 },
    switchable: true,
    locked: null,
    draft: null,
    spread: null,
  });
  expect((await send(app, "GET", url("", "ib-business"))).body).toMatchObject({
    settings: { enabled: false, buffer: 2 },
    switchable: false,
  });
  expect((await send(app, "GET", url("", "nope"))).status).toBe(404);
});

test("settings, draft and lock round-trip through the routes", async () => {
  const app = await planner("m2c-extra-time");
  const put = await send(app, "PUT", url("/settings"), {
    enabled: true,
    buffer: 3,
  });
  expect(put).toMatchObject({
    status: 200,
    body: { courseId: COURSE, enabled: true, buffer: 3 },
  });
  const draft = await send(app, "PUT", url("/draft"), { rows: [row()] });
  expect(draft.status).toBe(200);
  expect(draft.body).toMatchObject({
    itemId: null,
    runId: null,
    edited: true,
    rows: [{ itemId: "ch4", label: "C4", title: "Prices", reasons: [] }],
  });
  expect((await send(app, "GET", url())).body.draft.rows).toHaveLength(1);
  const locked = await send(app, "POST", url("/lock"));
  expect(locked.status).toBe(200);
  expect(locked.body).toMatchObject({
    settings: { buffer: 3 },
    draft: null,
    locked: { rows: [{ itemId: "ch4", provenance: { origin: "teacher" } }] },
    spread: { buffer: 3, given: [{ itemId: "ch4", extras: 1 }] },
  });
});

test("every 422 says one reason: a buffer of 21, IAL only, an assessment in the list, a chapter twice, a long note", async () => {
  const app = await planner("m2c-extra-time");
  const issues = async (method: string, tail: string, body: unknown) => {
    const r = await send(app, method, url(tail), body);
    expect(r.status).toBe(422);
    return r.body.error.issues;
  };
  expect(
    await issues("PUT", "/settings", { enabled: true, buffer: 21 }),
  ).toEqual(["The buffer is 0 to 20 spare lessons per group."]);
  expect(
    await issues("PUT", "/settings", { enabled: true, buffer: -1 }),
  ).toEqual(["The buffer is 0 to 20 spare lessons per group."]);
  const ib = await send(app, "PUT", url("/settings", "ib-business"), {
    enabled: true,
    buffer: 2,
  });
  expect(ib.status).toBe(422);
  expect(ib.body.error.issues).toEqual([
    "In this version extra time is spread for IAL courses only.",
  ]);
  expect(
    await issues("PUT", "/draft", { rows: [row({ itemId: "a-ch2" })] }),
  ).toEqual(['"a-ch2" is an assessment, not a chapter.']);
  expect(await issues("PUT", "/draft", { rows: [row(), row()] })).toEqual([
    '"ch4" is listed twice.',
  ]);
  expect(
    await issues("PUT", "/draft", { rows: [row({ note: "x".repeat(201) })] }),
  ).toEqual(["Her note is at most 200 characters."]);
  expect(
    await issues("PUT", "/draft", { rows: [row({ itemId: "nope" })] }),
  ).toEqual(['"nope" is not a chapter of this scheme.']);
  // nothing was stored by a refused save
  expect((await send(app, "GET", url())).body.draft).toBeNull();
});

test("lock with no draft is a 409", async () => {
  const app = await planner("m2c-extra-time");
  const r = await send(app, "POST", url("/lock"));
  expect(r).toMatchObject({
    status: 409,
    body: {
      error: { code: "no-draft", message: "There is no draft list to lock." },
    },
  });
});

test("the OpenAPI document lists the extra-time routes", async () => {
  const doc = (await send(await buildTestApp(), "GET", "/openapi.json")).body;
  const listed = Object.entries(doc.paths).flatMap(([p, ops]) =>
    Object.keys(ops as object).map((m) => `${m.toUpperCase()} ${p}`),
  );
  expect(listed).toEqual(
    expect.arrayContaining([
      "GET /api/courses/{courseId}/extra-time",
      "PUT /api/courses/{courseId}/extra-time/settings",
      "PUT /api/courses/{courseId}/extra-time/draft",
      "POST /api/courses/{courseId}/extra-time/lock",
    ]),
  );
});
