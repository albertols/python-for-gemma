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
  expect(res.body).toEqual({
    against: "groups",
    revisionId: null,
    upToDate: false,
    reports: [],
    positions: [],
  });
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

test("a catch-up condense still applies: its lessons are planned and after the freeze horizon", async () => {
  const app = await planner("m2-planned");
  await shortBeforeCh3(app);
  const res = await get(app, optionsUrl("13 3", "cp:a-ch3"));
  const condense = res.body.options.find((o: Json) => o.kind === "condense");
  const preview = await send(
    app,
    "POST",
    "/api/changes/preview",
    condense.change,
  );
  expect(preview.status).toBe(200);
  const applied = await send(app, "POST", "/api/changes/apply", {
    change: condense.change,
    mode: "apply",
    accept: [
      {
        planId: COURSE,
        baseRevisionId: condense.proposal.baseRevisionId,
        candidateKey: condense.proposal.candidateKey,
      },
    ],
  });
  expect(applied.status).toBe(200);
  const after = await get(app, `/api/parity/${COURSE}`);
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

// ---- Task 3.9: the "m3-short" seed state, where one lost 13 3 lesson leaves it short ----

/** 13 3's lesson on one day, period 3, cancelled for a closure: previewed, then recorded and applied. */
async function closeAndApply(app: App, date: string) {
  const change = {
    kind: "add-disruption",
    input: {
      scope: "groups",
      groupIds: ["13 3"],
      from: date,
      to: date,
      periods: [3],
      reason: "Closure",
    },
    coverChoices: [],
  };
  const preview = await send(app, "POST", "/api/changes/preview", change);
  expect(preview.status).toBe(200);
  const applied = await send(app, "POST", "/api/changes/apply", {
    change,
    mode: "apply",
    accept: preview.body.proposals.map((p: Json) => ({
      planId: p.planId,
      baseRevisionId: p.baseRevisionId,
      candidateKey: p.candidateKey,
    })),
  });
  expect(applied.status).toBe(200);
  expect(applied.body.accepted).toHaveLength(1);
}
const shortAt = (body: Json, checkpointId: string) =>
  body.reports[0].checkpoints.find(
    (c: Json) => c.checkpoint.id === checkpointId,
  )?.lessonsShort;

test("m3-short: ch3 has 8 lessons, a second plan was accepted on 20 November, and only 13 1 has a spare lesson before the ch3 assessment", async () => {
  const app = await planner("m3-short");
  const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
  expect(scheme.items.find((i: Json) => i.id === "ch3").lessons).toBe(8);
  const status = (await get(app, `/api/plans/${COURSE}`)).body;
  expect(status.head.id).toBe("r:seed-short-plan");
  expect(status.canUndo).toBe(true);
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.body.upToDate).toBe(true);
  expect(slackAt(res.body, "cp:a-ch3")).toEqual({
    "13 1": 1,
    "13 3": 0,
    "13 5": 0,
  });
  for (const c of res.body.reports[0].checkpoints)
    expect(Object.values(c.lessonsShort).flat()).toEqual([]);
});

test("m3-short: 13 3's lesson on 3 December, period 3, lost and applied, leaves 13 3 one short before the ch3 assessment, with options", async () => {
  const app = await planner("m3-short");
  await closeAndApply(app, "2026-12-03");
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.body.upToDate).toBe(true);
  expect(shortAt(res.body, "cp:a-ch3")).toEqual({
    "13 1": [],
    "13 3": ["ch3#8"],
    "13 5": [],
  });
  expect(slackAt(res.body, "cp:a-ch3")["13 3"]).toBe(-1);
  const options = await get(app, optionsUrl("13 3", "cp:a-ch3"));
  expect(options.status).toBe(200);
  expect(
    options.body.options.filter((o: Json) => o.change !== null).length,
  ).toBeGreaterThan(0);
  expect(options.body.options[0]).toMatchObject({
    kind: "condense",
    title: "Condense two lessons into one",
    shortBefore: 1,
    shortAfter: 0,
  });
});

test("m3-short: 13 3's lesson on 26 November, period 3, lost and applied, takes its spare lesson and nobody is short", async () => {
  const app = await planner("m3-short");
  await closeAndApply(app, "2026-11-26");
  const res = await get(app, `/api/parity/${COURSE}`);
  for (const c of res.body.reports[0].checkpoints)
    expect(Object.values(c.lessonsShort).flat()).toEqual([]);
});

// ---- Task 3.9 fix round 1: where each group is, on the up-to-date plan ----

test("each group's place today: its next lesson on the plan made today, with its title, and the lessons delivered", async () => {
  const app = await planner("m2-planned");
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.body.positions).toEqual([
    {
      groupId: "13 1",
      nextLessonId: "ch3#2",
      itemTitle: "Markets",
      lessonName: "Markets 2 of 4",
      slotKey: "13 1|2026-11-20|6",
      delivered: 8,
    },
    {
      groupId: "13 3",
      nextLessonId: "ch3#3",
      itemTitle: "Markets",
      lessonName: "Markets 3 of 4",
      slotKey: "13 3|2026-11-24|5",
      delivered: 9,
    },
    {
      groupId: "13 5",
      nextLessonId: "ch3#3",
      itemTitle: "Markets",
      lessonName: "Markets 3 of 4",
      slotKey: "13 5|2026-11-24|2",
      delivered: 9,
    },
  ]);
});

test("a lesson cancelled and not yet re-planned is never named as next: the place comes from the plan made today", async () => {
  const app = await planner("m2-planned");
  const saved = await send(app, "POST", "/api/disruptions", {
    scope: "groups",
    groupIds: ["13 3"],
    from: "2026-11-24",
    to: "2026-11-24",
    periods: [5],
    reason: "Trip",
  });
  expect(saved.status).toBe(201);
  // the head still holds 13 3's lesson on that slot
  const status = (await get(app, `/api/plans/${COURSE}`)).body;
  expect(status.stranded.map((p: Json) => p.slotKey)).toContain(
    "13 3|2026-11-24|5",
  );
  const res = await get(app, `/api/parity/${COURSE}`);
  expect(res.body.upToDate).toBe(false);
  const p13_3 = res.body.positions.find((p: Json) => p.groupId === "13 3");
  expect(p13_3.nextLessonId).toBe("ch3#3");
  expect(p13_3.slotKey).not.toBe("13 3|2026-11-24|5");
  expect(p13_3.slotKey > "13 3|2026-11-24|5").toBe(true);
});

test("no plan: no positions", async () => {
  const app = await planner("m2-no-positions");
  expect((await get(app, `/api/parity/${COURSE}`)).body.positions).toEqual([]);
});

// ---- M6 Task 6.2: 11D against the department's dates ("m6-igcse") ----

const IGCSE = "igcse-business";

test("m6-igcse: 11D alone on the IGCSE plan is measured against the department's dated assessments", async () => {
  const app = await planner("m6-igcse");
  const res = await get(app, `/api/parity/${IGCSE}`);
  expect(res.status).toBe(200);
  expect(res.body.against).toBe("department");
  expect(res.body.revisionId).toBe(
    (await get(app, `/api/plans/${IGCSE}`)).body.head.id,
  );
  expect(res.body.upToDate).toBe(true);
  expect(res.body.reports).toHaveLength(1);
  const [r] = res.body.reports;
  expect(r.against).toBe("department");
  expect(r.groupIds).toEqual(["11D"]);
  expect(r.jitter).toBe(0);
  expect(r.gapToday).toBeNull();
  // the scheme's dated assessments only: no block ends, no revision
  expect(r.checkpoints.map((c: Json) => c.checkpoint.id)).toEqual([
    "cp:a-ch2",
    "cp:a-ch3",
  ]);
  // measured on m6-igcse: the synthetic calendar leaves 11D two lessons
  // (24 Nov, P3 and P4) before its slot for the 20-mark test (30 Nov, P3),
  // with 7 lessons due; two more (1 Dec) before the 12-mark question, with 11 due
  expect(r.checkpoints.map((c: Json) => c.slack)).toEqual([
    { "11D": -5 },
    { "11D": -7 },
  ]);
  expect(r.checkpoints[0].lessonsShort["11D"]).toEqual([
    "ch1#3",
    "ch2#1",
    "ch2#2",
    "ch2#3",
    "ch2#4",
  ]);
  expect(res.body.positions.map((p: Json) => p.groupId)).toEqual(["11D"]);
});

test("only the IGCSE course is measured against the department: the IAL groups are compared with each other, and IB S alone has no report", async () => {
  const ial = await get(await planner("m6-igcse"), `/api/parity/${COURSE}`);
  expect(ial.body.against).toBe("groups");
  expect(ial.body.reports.map((r: Json) => r.against)).toEqual(["groups"]);
  const ib = await get(await planner("m4-ib"), "/api/parity/ib-business");
  expect(ib.body.against).toBe("groups");
  expect(ib.body.reports).toEqual([]);
});

test("m6-igcse: catch-up for 11D offers no 'hold the others', and 'wait' names the department's dates", async () => {
  const app = await planner("m6-igcse");
  const options = await get(
    app,
    `/api/parity/${IGCSE}/options?groupId=11D&checkpointId=cp:a-ch2`,
  );
  expect(options.status).toBe(200);
  const kinds = options.body.options.map((o: Json) => o.kind);
  expect(kinds).not.toContain("hold-others");
  expect(kinds.at(-1)).toBe("wait");
  const wait = options.body.options.at(-1);
  expect(wait.shortBefore).toBe(5);
  expect(wait.detail).toContain("level with the department's dates");
  expect(wait.detail).not.toContain("other groups");
});
