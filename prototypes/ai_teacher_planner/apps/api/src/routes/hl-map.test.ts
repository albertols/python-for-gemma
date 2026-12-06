import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FakeAiProvider } from "@planner/ai/fake";
import { FAKE_AI_OUTPUTS } from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const IB = "ib-business";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** "m4-hl-map": m2-planned, the synthetic pack locked for the IB course and its scheme (k1 to k3 core; h1, h2, p3 HL). */
async function planner(
  role: "teacher" | "student" = "teacher",
  state = "m4-hl-map",
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-hl-map-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true, ai: "fake" },
    undefined,
    undefined,
    { role },
    new FakeAiProvider(FAKE_AI_OUTPUTS),
  );
  const reset = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state }),
  });
  expect(reset.status).toBe(200);
  return app;
}
const send = async (app: App, method: string, url: string, body?: unknown) => {
  const res = await app.request(url, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  return { status: res.status, body: (await res.json()) as Json };
};
async function finished(app: App, id: string): Promise<Json> {
  for (let i = 0; i < 500; i++) {
    const run = (await send(app, "GET", `/api/ai/jobs/${id}`)).body;
    if (run.status !== "queued" && run.status !== "running") return run;
    await tick();
  }
  throw new Error("the job never finished");
}
const map = async (app: App) =>
  (await send(app, "GET", `/api/hl-map/${IB}`)).body;

test("asking for the map queues the skill; each HL topic then has a suggestion she reviews", async () => {
  const app = await planner();
  const before = await map(app);
  expect(before.lockedAt).toBeNull();
  expect(before.topics.map((t: Json) => t.suggestion)).toEqual([
    null,
    null,
    null,
  ]);

  const asked = await send(app, "POST", `/api/hl-map/${IB}/propose`);
  expect(asked.status).toBe(202);
  expect(asked.body.skillId).toBe("planner-hl-prerequisites");
  expect((await finished(app, asked.body.id)).status).toBe("done");

  const after = await map(app);
  expect(after.waiting).toBe(3);
  expect(
    after.topics.map((t: Json) => [
      t.id,
      t.suggestion.prerequisiteItemIds,
      t.suggestion.review,
    ]),
  ).toEqual([
    ["h1", ["k2"], "suggested"],
    ["h2", [], "suggested"],
    ["p3", [], "suggested"],
  ]);

  // she accepts h1 through the ordinary review route
  const reviewed = await send(
    app,
    "POST",
    `/api/ai/items/${after.topics[0].suggestion.id}/review`,
    { state: "accepted" },
  );
  expect(reviewed.status).toBe(200);
  const h1 = (await map(app)).topics[0];
  expect(h1.prerequisites).toEqual(["k2"]);
  expect(h1.prerequisitesProvenance.ai.review).toBe("accepted");
  // the scheme carries who set the prerequisites
  const scheme = (await send(app, "GET", `/api/scheme/${IB}`)).body;
  expect(
    scheme.items.find((i: Json) => i.id === "h1").prerequisitesProvenance.ai
      .review,
  ).toBe("accepted");
});

test("her own edit, the lock and the unlock; a locked map refuses changes, and the scheme save refuses a prerequisite change", async () => {
  const app = await planner();
  const edit = await send(app, "PUT", `/api/hl-map/${IB}/h2`, {
    prerequisites: ["k1"],
  });
  expect(edit.status).toBe(200);
  expect(edit.body.topics[1].prerequisites).toEqual(["k1"]);
  expect(edit.body.topics[1].prerequisitesProvenance.origin).toBe("teacher");

  const bad = await send(app, "PUT", `/api/hl-map/${IB}/h2`, {
    prerequisites: ["p3"],
  });
  expect(bad.status).toBe(422);
  expect(bad.body.error.issues).toEqual([
    '"h2" needs "p3" first, and only core topics can be needed first.',
  ]);
  expect(
    (await send(app, "PUT", `/api/hl-map/${IB}/nope`, { prerequisites: [] }))
      .status,
  ).toBe(404);
  expect(
    (await send(app, "PUT", `/api/hl-map/${IB}/k1`, { prerequisites: [] }))
      .status,
  ).toBe(422);

  // h1 and p3 were never reviewed: the lock refuses and names them; h2 (hers) is fine
  const early = await send(app, "POST", `/api/hl-map/${IB}/lock`);
  expect([early.status, early.body.error.code]).toEqual([409, "unreviewed"]);
  expect(early.body.error.message).toBe(
    "Review every topic before you lock the map: 2 are waiting (Invented chapter 6, Paper 3 preparation).",
  );
  for (const id of ["h1", "p3"])
    expect(
      (
        await send(app, "PUT", `/api/hl-map/${IB}/${id}`, {
          prerequisites: [],
        })
      ).status,
    ).toBe(200);
  const locked = await send(app, "POST", `/api/hl-map/${IB}/lock`);
  expect(locked.status).toBe(200);
  expect(locked.body.lockedAt).toBe("2026-11-24T10:00:00.000Z");

  const refused = await send(app, "PUT", `/api/hl-map/${IB}/h2`, {
    prerequisites: [],
  });
  expect([refused.status, refused.body.error.code]).toEqual([
    409,
    "map-locked",
  ]);
  expect(
    (await send(app, "POST", `/api/hl-map/${IB}/propose`)).body.error.code,
  ).toBe("map-locked");

  const scheme = (await send(app, "GET", `/api/scheme/${IB}`)).body;
  const save = (items: Json[]) =>
    send(app, "PUT", `/api/scheme/${IB}`, { items, overrides: [] });
  const changed = await save(
    scheme.items.map((i: Json) =>
      i.id === "h1" ? { ...i, prerequisites: ["k3"] } : i,
    ),
  );
  expect([changed.status, changed.body.error.code]).toEqual([
    409,
    "map-locked",
  ]);
  expect(
    (
      await save(
        scheme.items.map((i: Json) =>
          i.id === "h1" ? { ...i, lessons: 5 } : i,
        ),
      )
    ).status,
  ).toBe(200);

  const unlocked = await send(app, "POST", `/api/hl-map/${IB}/unlock`);
  expect(unlocked.status).toBe(200);
  expect(unlocked.body.lockedAt).toBeNull();
  expect(
    (await send(app, "PUT", `/api/hl-map/${IB}/h2`, { prerequisites: [] }))
      .status,
  ).toBe(200);
});

test("the map is open to read; every change needs the right to edit the scheme", async () => {
  const app = await planner("student");
  expect((await send(app, "GET", `/api/hl-map/${IB}`)).status).toBe(200);
  for (const [method, url, body] of [
    ["POST", `/api/hl-map/${IB}/propose`, undefined],
    ["PUT", `/api/hl-map/${IB}/h1`, { prerequisites: [] }],
    ["POST", `/api/hl-map/${IB}/lock`, undefined],
    ["POST", `/api/hl-map/${IB}/unlock`, undefined],
  ] as const) {
    const res = await send(app, method, url, body);
    expect([url, res.status]).toEqual([url, 403]);
  }
});

test("an unknown course is a 404; a course with no HL topics has nothing to ask for", async () => {
  const app = await planner();
  expect((await send(app, "GET", "/api/hl-map/nope")).status).toBe(404);
  const ial = await send(app, "POST", "/api/hl-map/ial-business-u4/propose");
  expect([ial.status, ial.body.error.code]).toEqual([422, "no-hl-topics"]);
  const view = await send(app, "GET", "/api/hl-map/ial-business-u4");
  expect(view.body.topics).toEqual([]);
  expect(view.body.hlGroups).toEqual([]);
});
