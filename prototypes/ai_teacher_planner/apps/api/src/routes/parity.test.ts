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
const get = (app: App, url: string) => send(app, "GET", url);

/** A planner on a temporary data folder, reset to `state`, on 20 Nov 2026. */
async function planner(
  state: string,
  principal?: Parameters<typeof buildTestApp>[3],
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-parity-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true },
    undefined,
    undefined,
    principal,
  );
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state }),
  });
  expect(res.status).toBe(200);
  return app;
}
const slackAt = (body: Json, checkpointId: string) =>
  body.reports[0].checkpoints.find(
    (c: Json) => c.checkpoint.id === checkpointId,
  )?.slack;

test("parity for the accepted plan: one report for the three Year 13 groups", async () => {
  const app = await planner("m2-planned");
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.status).toBe(200);
  expect(res.body.revisionId).toBe(
    (await get(app, `/api/plans/${COURSE}`)).body.head.id,
  );
  expect(res.body.upToDate).toBe(true);
  expect(res.body.reports).toHaveLength(1);
  const [r] = res.body.reports;
  expect(r.groupIds).toEqual(["13 1", "13 3", "13 5"]);
  expect(r.jitter).toBe(1);
  expect(r.checkpoints[0].checkpoint.id).toBe("cp:a-ch2");
  expect(slackAt(res.body, "cp:a-ch2")).toEqual({
    "13 1": 0,
    "13 3": 1,
    "13 5": 0,
  });
  expect(slackAt(res.body, "cp:a-ch3")).toEqual({
    "13 1": 3,
    "13 3": 2,
    "13 5": 2,
  });
  // 13 3 is one lesson on: within the jitter
  expect(r.gapToday).toEqual({
    ahead: "13 3",
    behind: "13 1",
    lessons: 1,
    beyondJitter: false,
  });
  expect(r.teacherLedMissed).toEqual([]);
});

test("a cancellation recorded without re-planning is counted, and the reply says the plan is not up to date", async () => {
  const app = await planner("m2-planned");
  const head = (await get(app, `/api/plans/${COURSE}`)).body.head;
  // 13 3's lesson on 3 December, period 3, through the decide-later route
  const saved = await send(app, "POST", "/api/disruptions", {
    scope: "groups",
    groupIds: ["13 3"],
    from: "2026-12-03",
    to: "2026-12-03",
    periods: [3],
    reason: "Trip",
  });
  expect(saved.status).toBe(201);
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.status).toBe(200);
  expect(res.body.upToDate).toBe(false);
  expect(res.body.revisionId).toBe(head.id);
  // the lesson moves into 13 3's spare lesson before the ch3 assessment
  expect(slackAt(res.body, "cp:a-ch3")).toEqual({
    "13 1": 3,
    "13 3": 1,
    "13 5": 2,
  });
  // nothing was stored: the head is the one she accepted
  expect((await get(app, `/api/plans/${COURSE}`)).body.head).toEqual(head);
});

test("teacher-led lessons missed are counted per unit of the pack", async () => {
  const app = await planner("m2-planned");
  const saved = await send(app, "POST", "/api/disruptions", {
    scope: "teacher",
    from: "2026-11-24",
    to: "2026-11-24",
    periods: null,
    effect: "cover",
    reason: "Absent",
  });
  expect(saved.status).toBe(201);
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.body.reports[0].teacherLedMissed).toEqual([
    { groupId: "13 3", unit: "U1", lessons: 1 },
    { groupId: "13 5", unit: "U1", lessons: 1 },
  ]);
});

test("no plan yet: no reports", async () => {
  const app = await planner("m2-no-positions");
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ revisionId: null, upToDate: false, reports: [] });
});

test("an unknown course is 404", async () => {
  const app = await planner("m2-planned");
  expect((await get(app, "/api/parity/no-such-course")).status).toBe(404);
});

test("parity is the teacher's: a head of department may not see it", async () => {
  const app = await planner("m2-planned", { role: "head-of-department" });
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.status).toBe(403);
  expect(res.body.error.code).toBe("forbidden");
});

// ---- Task 3.5: catch-up options ----

/** Cancels 13 3's lessons through the decide-later route until it is one short before the ch3 assessment. */
async function shortBeforeCh3(app: App) {
  for (const [date, periods] of [
    ["2026-11-24", [5]],
    ["2026-11-26", [3, 4]],
    ["2026-12-03", [3, 4]],
    ["2026-12-10", [3]],
  ] as const) {
    const saved = await send(app, "POST", "/api/disruptions", {
      scope: "groups",
      groupIds: ["13 3"],
      from: date,
      to: date,
      periods,
      reason: "Trip",
    });
    expect(saved.status).toBe(201);
  }
}
const optionsUrl = (groupId: string, checkpointId: string) =>
  `/api/parity/${COURSE}/options?groupId=${encodeURIComponent(groupId)}&checkpointId=${encodeURIComponent(checkpointId)}`;

test("catch-up options for a group short before an assessment, each proposal with its candidate key", async () => {
  const app = await planner("m2-planned");
  const head = (await get(app, `/api/plans/${COURSE}`)).body.head;
  await shortBeforeCh3(app);
  const parityNow = await get(app, `/api/parity/${COURSE}`);
  expect(slackAt(parityNow.body, "cp:a-ch3")["13 3"]).toBe(-1);

  const res = await get(app, optionsUrl("13 3", "cp:a-ch3"));
  expect(res.status).toBe(200);
  expect(res.body.revisionId).toBe(head.id);
  const kinds = res.body.options.map((o: Json) => o.kind);
  expect(kinds).toEqual(["condense", "homework", "hold-others", "wait"]);
  for (const o of res.body.options) {
    expect(o.shortBefore).toBe(1);
    if (o.change === null) expect(o.proposal).toBeNull();
    else {
      expect(o.proposal.baseRevisionId).toBe(head.id);
      expect(o.proposal.candidateKey).toMatch(/^[0-9a-f]{64}$/);
      expect(o.shortAfter).toBe(0);
    }
  }
  // nothing was stored
  expect((await get(app, `/api/plans/${COURSE}`)).body.head).toEqual(head);
});

test("choosing an option goes through the change apply route with its change and candidate key", async () => {
  const app = await planner("m2-planned");
  await shortBeforeCh3(app);
  const res = await get(app, optionsUrl("13 3", "cp:a-ch3"));
  const homework = res.body.options.find((o: Json) => o.kind === "homework");
  const applied = await send(app, "POST", "/api/changes/apply", {
    change: homework.change,
    mode: "apply",
    accept: [
      {
        planId: COURSE,
        baseRevisionId: homework.proposal.baseRevisionId,
        candidateKey: homework.proposal.candidateKey,
      },
    ],
  });
  expect(applied.status).toBe(200);
  expect(applied.body.accepted).toHaveLength(1);
  const after = await get(app, `/api/parity/${COURSE}`);
  expect(after.body.upToDate).toBe(true);
  expect(after.body.revisionId).toBe(applied.body.accepted[0].revisionId);
  expect(slackAt(after.body, "cp:a-ch3")["13 3"]).toBe(0);
});

test("a group that is not short gets only 'wait'; an unknown group or checkpoint is 404", async () => {
  const app = await planner("m2-planned");
  const res = await get(app, optionsUrl("13 1", "cp:a-ch3"));
  expect(res.status).toBe(200);
  expect(res.body.options).toEqual([
    expect.objectContaining({ kind: "wait", levelAgainOn: null }),
  ]);
  expect((await get(app, optionsUrl("13 9", "cp:a-ch3"))).status).toBe(404);
  expect((await get(app, optionsUrl("13 3", "cp:nope"))).status).toBe(404);
  expect(
    (
      await get(
        app,
        "/api/parity/no-such-course/options?groupId=13%203&checkpointId=cp:a-ch3",
      )
    ).status,
  ).toBe(404);
});

test("no plan yet: no options", async () => {
  const app = await planner("m2-no-positions");
  const res = await get(app, optionsUrl("13 3", "cp:a-ch3"));
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ revisionId: null, options: [] });
});

test("catch-up options are the teacher's: a head of department may not see them", async () => {
  const app = await planner("m2-planned", { role: "head-of-department" });
  expect((await get(app, optionsUrl("13 3", "cp:a-ch3"))).status).toBe(403);
});
