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

/** "m4-ib-pack": m2-planned, and the synthetic pack locked for the IB course (u1: ch1 to ch5 core, ch6 HL only). */
async function planner(
  state = "m4-ib-pack",
  role: "teacher" | "student" = "teacher",
  ai = new FakeAiProvider(FAKE_AI_OUTPUTS),
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-pack-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true, ai: "fake" },
    undefined,
    undefined,
    { role },
    ai,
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
const scheme = async (app: App, course = IB) =>
  (await send(app, "GET", `/api/scheme/${course}`)).body;
const fromPack = (app: App, body: unknown = { unitOrder: ["u1"] }) =>
  send(app, "POST", `/api/scheme/${IB}/from-pack`, body);
async function finished(app: App, id: string): Promise<Json> {
  for (let i = 0; i < 500; i++) {
    const run = (await send(app, "GET", `/api/ai/jobs/${id}`)).body;
    if (run.status !== "queued" && run.status !== "running") return run;
    await tick();
  }
  throw new Error("the job never finished");
}
/** Builds the IB scheme from the pack and stores it, as accepting the preview does. */
async function built(app: App) {
  const preview = await fromPack(app);
  expect(preview.status).toBe(200);
  const saved = await send(app, "PUT", `/api/scheme/${IB}`, {
    items: preview.body.items,
    overrides: [],
  });
  expect(saved.status).toBe(200);
}

test("building from the pack is a preview: core topics then the HL one, all added, nothing stored", async () => {
  const app = await planner();
  const res = await fromPack(app);
  expect(res.status).toBe(200);
  expect(
    res.body.items.map((i: Json) => [i.id, i.track, i.lessons, i.packRefs]),
  ).toEqual([
    ["ch1", "core", 0, ["ch1"]],
    ["ch2", "core", 0, ["ch2"]],
    ["ch3", "core", 0, ["ch3"]],
    ["ch4", "core", 0, ["ch4"]],
    ["ch5", "core", 0, ["ch5"]],
    ["ch6", "hl", 0, ["ch6"]],
  ]);
  expect(res.body.findings).toEqual([]);
  expect(res.body.keptAssessments).toBe(0);
  expect(res.body.changes).toEqual(
    res.body.items.map((i: Json) => ({
      id: i.id,
      title: i.title,
      change: "added",
    })),
  );
  expect((await scheme(app)).items).toEqual([]);
});

test("building again keeps the counts she gave, so nothing would change", async () => {
  const app = await planner();
  await built(app);
  const stored = (await scheme(app)).items;
  const counted = stored.map((i: Json) => ({ ...i, lessons: 2 }));
  await send(app, "PUT", `/api/scheme/${IB}`, {
    items: counted,
    overrides: [],
  });
  const again = await fromPack(app);
  expect(again.body.items).toEqual(counted);
  expect(again.body.changes).toEqual([]);
});

test("a unit the pack does not have, or one named twice, is refused with a sentence", async () => {
  const app = await planner();
  const unknown = await fromPack(app, { unitOrder: ["u1", "u9"] });
  expect(unknown.status).toBe(422);
  expect(unknown.body.error).toMatchObject({
    code: "unknown-unit",
    message: 'The pack has no unit "u9".',
  });
  const twice = await fromPack(app, {
    unitOrder: ["u1"],
    hlUnitOrder: ["u1", "u1"],
  });
  expect(twice.status).toBe(422);
  expect(twice.body.error.message).toBe('The unit "u1" is named twice.');
});

test("building from the pack needs a locked pack, a known course and leave to edit the scheme", async () => {
  expect((await fromPack(await planner("m2-planned"))).status).toBe(409);
  const app = await planner();
  expect(
    (await send(app, "POST", "/api/scheme/nope/from-pack", { unitOrder: [] }))
      .status,
  ).toBe(404);
  expect((await fromPack(await planner("m4-ib-pack", "student"))).status).toBe(
    403,
  );
});

test("unit totals she types are stored and come back with the scheme; a save replaces them", async () => {
  const app = await planner();
  expect((await scheme(app)).unitTotals).toEqual({});
  const put = await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u1: 10 },
  });
  expect(put.status).toBe(200);
  expect((await scheme(app)).unitTotals).toEqual({ u1: 10 });
  await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, { unitTotals: {} });
  expect((await scheme(app)).unitTotals).toEqual({});
  // another course's totals are its own
  expect((await scheme(app, "ial-business-u4")).unitTotals).toEqual({});
});

test("a unit total that is not a whole number from 1 to 999, or a unit the pack lacks, is refused and nothing changes", async () => {
  const app = await planner();
  await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u1: 10 },
  });
  for (const lessons of [0, 1000, 2.5, "6", null]) {
    const res = await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
      unitTotals: { u1: lessons },
    });
    expect(res.status, String(lessons)).toBe(422);
  }
  const unknown = await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u9: 4 },
  });
  expect(unknown.status).toBe(422);
  expect(unknown.body.error.message).toBe('The pack has no unit "u9".');
  expect((await scheme(app)).unitTotals).toEqual({ u1: 10 });
});

test("unit totals need a locked pack, a known course and leave to edit the scheme", async () => {
  const body = { unitTotals: { u1: 10 } };
  expect(
    (
      await send(
        await planner("m2-planned"),
        "PUT",
        `/api/scheme/${IB}/unit-totals`,
        body,
      )
    ).status,
  ).toBe(409);
  expect(
    (await send(await planner(), "PUT", "/api/scheme/nope/unit-totals", body))
      .status,
  ).toBe(404);
  expect(
    (
      await send(
        await planner("m4-ib-pack", "student"),
        "PUT",
        `/api/scheme/${IB}/unit-totals`,
        body,
      )
    ).status,
  ).toBe(403);
});

test("split mode splits each track against its own total: the core topics against the unit's, the HL topic against the unit's IB H total", async () => {
  const fake = new FakeAiProvider(FAKE_AI_OUTPUTS);
  const app = await planner("m4-ib-pack", "teacher", fake);
  await built(app);
  const url = `/api/scheme/${IB}/suggest-counts`;
  const none = await send(app, "POST", url, { mode: "split" });
  expect(none.status).toBe(422);
  expect(none.body.error).toMatchObject({
    code: "unit-totals-needed",
    message:
      'Type the lessons for each unit before splitting them: "Markets", "Markets, IB H only".',
  });
  // the core total alone is not enough: the HL topic has no total of its own
  await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u1: 10 },
  });
  const hlMissing = await send(app, "POST", url, { mode: "split" });
  expect(hlMissing.status).toBe(422);
  expect(hlMissing.body.error.message).toBe(
    'Type the lessons for each unit before splitting them: "Markets, IB H only".',
  );
  await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u1: 10, "u1:hl": 3 },
  });
  const started = await send(app, "POST", url, { mode: "split" });
  expect(started.status).toBe(202);
  expect((await finished(app, started.body.id)).status).toBe("done");
  const sent = fake.calls.at(-1)?.input as Json;
  expect(sent.items.map((i: Json) => [i.id, i.unitId])).toEqual([
    ["ch1", "u1"],
    ["ch2", "u1"],
    ["ch3", "u1"],
    ["ch4", "u1"],
    ["ch5", "u1"],
    ["ch6", "u1:hl"],
  ]);
  expect(sent.unitTotals).toEqual([
    { unitId: "u1", lessons: 10 },
    { unitId: "u1:hl", lessons: 3 },
  ]);
  const items = (await send(app, "GET", "/api/ai/items?review=suggested")).body;
  expect(items.map((i: Json) => [i.target, i.data.from, i.data.to])).toEqual([
    ["ch1", 0, 2],
    ["ch2", 0, 2],
    ["ch3", 0, 2],
    ["ch4", 0, 2],
    ["ch5", 0, 2],
    ["ch6", 0, 3],
  ]);
});

test("an HL split that does not add up to the unit's IB H total is refused, naming that total, and stores nothing", async () => {
  // a fair core split, and the HL topic given one lesson more than its total of 3
  const fake = new FakeAiProvider({
    "planner-suggest-lesson-counts": {
      suggestions: [
        ...["ch1", "ch2", "ch3", "ch4", "ch5"].map((itemId) => ({
          itemId,
          lessons: 2,
          reason: "r",
          tricky: false,
        })),
        { itemId: "ch6", lessons: 4, reason: "r", tricky: false },
      ],
    },
  });
  const app = await planner("m4-ib-pack", "teacher", fake);
  await built(app);
  await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u1: 10, "u1:hl": 3 },
  });
  const started = await send(app, "POST", `/api/scheme/${IB}/suggest-counts`, {
    mode: "split",
  });
  const run = await finished(app, started.body.id);
  expect(run.status).toBe("failed");
  expect(run.failure).toBe(
    'The lessons for unit "Markets, IB H only" add up to 4, not its total of 3. Nothing was saved.',
  );
  expect(
    (await send(app, "GET", "/api/ai/items?review=suggested")).body,
  ).toEqual([]);
});

test("an IB H total is stored under the unit id with :hl; one for a unit the pack lacks is refused", async () => {
  const app = await planner();
  const put = await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { u1: 10, "u1:hl": 4 },
  });
  expect(put.status).toBe(200);
  expect((await scheme(app)).unitTotals).toEqual({ u1: 10, "u1:hl": 4 });
  const unknown = await send(app, "PUT", `/api/scheme/${IB}/unit-totals`, {
    unitTotals: { "u9:hl": 4 },
  });
  expect(unknown.status).toBe(422);
  expect(unknown.body.error.message).toBe('The pack has no unit "u9".');
});

test("with no body, or mode differences, suggest-counts asks for differences", async () => {
  const app = await planner("m2-planned");
  const url = "/api/scheme/ial-business-u4/suggest-counts";
  for (const body of [undefined, { mode: "differences" }]) {
    const started = await send(app, "POST", url, body);
    expect(started.status).toBe(202);
    await finished(app, started.body.id);
  }
  const items = (await send(app, "GET", "/api/ai/items?review=suggested")).body;
  expect(items.map((i: Json) => [i.target, i.data.to])).toEqual([
    ["ch3", 5],
    ["ch3", 5],
  ]);
  const bad = await send(app, "POST", url, { mode: "everything" });
  expect(bad.status).toBe(422);
});
