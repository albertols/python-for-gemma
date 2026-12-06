import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FakeAiProvider } from "@planner/ai/fake";
import { FAKE_AI_OUTPUTS } from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";
import { NOTHING_TO_ASK } from "../usecases/classify-events.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const URL = "/api/events/suggest";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** The synthetic year (seed "m1b"), with the fake AI's canned answer: the Year 12 "Geography trip" stays not sure. */
async function planner(
  over: { ai?: "fake" | "off"; role?: "teacher" | "student" } = {},
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-events-ai-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    {
      fixedToday: "2026-11-20",
      dataDir,
      testRoutes: true,
      ai: over.ai ?? "fake",
    },
    undefined,
    undefined,
    { role: over.role ?? "teacher" },
    new FakeAiProvider(FAKE_AI_OUTPUTS),
  );
  const reset = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1" },
  });
  expect(reset.status).toBe(200);
  return app;
}
const send = async (app: App, method: string, url: string, body?: unknown) => {
  const res = await app.request(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Json };
};
const get = async (app: App, url: string) => (await send(app, "GET", url)).body;
async function finished(app: App, id: string): Promise<Json> {
  for (let i = 0; i < 500; i++) {
    const run = await get(app, `/api/ai/jobs/${id}`);
    if (run.status !== "queued" && run.status !== "running") return run;
    await tick();
  }
  throw new Error("the job never finished");
}
const FAKE_REASON = (
  FAKE_AI_OUTPUTS["planner-classify-calendar-events"] as {
    suggestions: { reason: string }[];
  }
).suggestions[0]?.reason;
const trip = (list: Json[]) =>
  list.find((e) => e.wordingKey === "geography trip" && e.yearGroup === 12);

test("asking Claude starts the event-suggestion job; the events list shows the suggestion, still unconfirmed", async () => {
  const app = await planner();
  expect(trip(await get(app, "/api/events")).suggestion).toBeNull();
  const started = await send(app, "POST", URL);
  expect(started.status).toBe(202);
  expect(started.body.skillId).toBe("planner-classify-calendar-events");
  expect((await finished(app, started.body.id)).status).toBe("done");

  const list = await get(app, "/api/events");
  const [item] = await get(app, "/api/ai/items?review=suggested");
  expect(trip(list)).toMatchObject({
    presort: { suggestion: "unsure", category: "trip", rule: "trip" },
    classifications: [],
    suggestion: {
      itemId: item.id,
      runId: started.body.id,
      review: "suggested",
      suggestion: "unsure",
      category: "trip",
      reason: FAKE_REASON,
    },
  });
  // only the event asked about carries a suggestion
  expect(
    list.filter((e: Json) => e.suggestion !== null).map((e: Json) => e.text),
  ).toEqual(["Geography trip"]);
});

test("a suggestion she accepted still shows, marked reviewed; one she rejected is gone; neither confirms the event", async () => {
  const app = await planner();
  await finished(app, (await send(app, "POST", URL)).body.id);
  const [item] = await get(app, "/api/ai/items?review=suggested");
  const accepted = await send(app, "POST", `/api/ai/items/${item.id}/review`, {
    state: "accepted",
  });
  expect(accepted.status).toBe(200);
  expect(trip(await get(app, "/api/events"))).toMatchObject({
    classifications: [],
    suggestion: { itemId: item.id, review: "accepted" },
  });

  // asked again: the newest item for that event is the one shown
  await finished(app, (await send(app, "POST", URL)).body.id);
  const [again] = await get(app, "/api/ai/items?review=suggested");
  expect(trip(await get(app, "/api/events")).suggestion.itemId).toBe(again.id);
  await send(app, "POST", `/api/ai/items/${again.id}/review`, {
    state: "rejected",
  });
  expect(trip(await get(app, "/api/events"))).toMatchObject({
    classifications: [],
    suggestion: null,
  });
});

test("with nothing marked not sure left to ask, starting is refused with 409 and a plain sentence", async () => {
  const app = await planner();
  const open = (await get(app, "/api/events")).filter(
    (e: Json) => e.presort.suggestion === "unsure",
  );
  expect(open.length).toBeGreaterThan(0);
  for (const [i, e] of open.entries())
    expect(
      (
        await send(app, "PUT", `/api/events/classifications/k${i}`, {
          wordingKey: e.wordingKey,
          yearGroup: e.yearGroup,
          onlyDates: e.dates,
          decision: "no-effect",
          groupIds: null,
          periods: null,
          until: null,
        })
      ).status,
    ).toBe(200);
  const res = await send(app, "POST", URL);
  expect(res.status).toBe(409);
  expect(res.body.error).toEqual({
    code: "nothing-to-ask",
    message: NOTHING_TO_ASK,
  });
  expect(await get(app, "/api/ai/runs")).toEqual([]);
});

test("with the AI switched off, starting is refused with 409 and why", async () => {
  const app = await planner({ ai: "off" });
  const res = await send(app, "POST", URL);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("ai-off");
  expect(await get(app, "/api/ai/runs")).toEqual([]);
});

test("someone who may not edit the report calendar is refused", async () => {
  const app = await planner({ role: "student" });
  expect((await send(app, "POST", URL)).status).toBe(403);
});
