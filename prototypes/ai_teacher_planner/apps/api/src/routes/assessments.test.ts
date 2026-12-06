import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 6.4: GET /api/assessments (the calendar, its warnings, the report windows
// and parents' evenings) and PUT /api/assessments/{courseId}/{itemId}/groups/{groupId}
// (whether a group sat one of her assessments). "m2-planned": the synthetic
// scheme planned for the IAL course from 26 Oct (a-ch2 dated 27 Nov, whole
// lesson; a-ch3 dated 11 Dec, in a lesson); no other course has a plan.
// "m6-igcse": also the IGCSE course, 11D's plan accepted on 20 Nov.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const IAL = "ial-business-u4";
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

async function planner(
  state: string,
  options: {
    today?: string;
    principal?: Parameters<typeof buildTestApp>[3];
  } = {},
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-assess-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday: options.today ?? "2026-11-20", dataDir, testRoutes: true },
    undefined,
    undefined,
    options.principal,
  );
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state }),
  });
  expect(res.status).toBe(200);
  return app;
}
const sittingUrl = (itemId: string, groupId: string, course = IAL) =>
  `/api/assessments/${course}/${itemId}/groups/${encodeURIComponent(groupId)}`;
const entry = (body: Json, groupId: string, itemId: string) =>
  body.entries.find(
    (e: Json) => e.groupId === groupId && e.itemId === itemId,
  ) as Json;

test("the calendar lists each assessment once per group, at that group's own slot", async () => {
  const app = await planner("m2-planned");
  const { status, body } = await get(app, "/api/assessments");
  expect(status).toBe(200);
  const dates = (itemId: string) =>
    Object.fromEntries(
      body.entries
        .filter((e: Json) => e.itemId === itemId)
        .map((e: Json) => [e.groupId, e.date]),
    );
  expect(dates("a-ch2")).toEqual({
    "13 1": "2026-11-27",
    "13 3": "2026-12-01",
    "13 5": "2026-11-27",
  });
  expect(entry(body, "13 3", "a-ch2")).toMatchObject({
    courseId: IAL,
    origin: "scheme",
    marks: 20,
    durationMinutes: 30,
    extraTimeMinutes: 37,
    extraTimeWarning: null,
    scheduledDate: "2026-11-27",
    slotUse: "whole",
    state: "planned",
    termId: "T1",
    planned: true,
  });
  expect(Array.isArray(body.reportWindows)).toBe(true);
  expect(Array.isArray(body.parentsEvenings)).toBe(true);
});

test("each course says whether it has a plan; a course with none says so and gets no warnings", async () => {
  const app = await planner("m2-planned");
  const { body } = await get(app, "/api/assessments");
  const course = (id: string) =>
    body.courses.find((c: Json) => c.courseId === id) as Json;
  expect(course(IAL)).toMatchObject({
    hasPlan: true,
    upToDate: expect.any(Boolean),
    note: null,
    groupIds: ["13 1", "13 3", "13 5"],
  });
  expect(course("igcse-business")).toMatchObject({
    hasPlan: false,
    revisionId: null,
    note: "No plan yet",
    groupIds: ["11D"],
  });
  expect(
    body.warnings.filter((w: Json) =>
      ["11D", "IB S", "IB H"].includes(w.groupId),
    ),
  ).toEqual([]);
  // Year 13 has a-ch2 and a-ch3 in term 1, nothing in term 2, and term 3 is not checked
  expect(
    body.warnings.filter((w: Json) => w.kind === "too-few-in-term"),
  ).toEqual(
    ["13 1", "13 3", "13 5"].map((groupId) => ({
      kind: "too-few-in-term",
      groupId,
      termId: "T2",
      count: 0,
      needed: 2,
    })),
  );
});

test("11D's entries show the date it sits each assessment, with the department's date beside it", async () => {
  const app = await planner("m6-igcse");
  const { body } = await get(app, "/api/assessments");
  const a = entry(body, "11D", "a-ch2");
  expect(a).toMatchObject({
    courseId: "igcse-business",
    scheduledDate: "2026-11-27",
    planned: true,
  });
  expect(a.date >= "2026-11-27").toBe(true);
  expect(a.slotKey?.startsWith(`11D|${a.date}|`)).toBe(true);
});

test("a mock week confirmed after the plan warns the next time the calendar loads, and nothing is moved", async () => {
  const app = await planner("m2-planned");
  const before = (await get(app, "/api/assessments")).body;
  const course = (b: Json) => b.courses.find((c: Json) => c.courseId === IAL);
  const added = await send(app, "POST", "/api/disruptions", {
    scope: "year",
    yearGroup: 13,
    from: "2026-12-07",
    to: "2026-12-11",
    periods: null,
    reason: "Year 13 mock exams",
  });
  expect(added.status).toBe(201);
  const after = (await get(app, "/api/assessments")).body;
  expect(after.warnings).toContainEqual({
    kind: "in-exam-week",
    groupId: "13 1",
    itemId: "a-ch3",
    date: "2026-12-11",
    eventText: "Year 13 mock exams",
  });
  // the stored plan is the same; the calendar says it has not been re-planned
  expect(course(after).revisionId).toBe(course(before).revisionId);
  expect(course(after).upToDate).toBe(false);
});

test("she says whether a group sat an assessment once its slot has passed; coverage then counts it as confirmed", async () => {
  const app = await planner("m2-planned", { today: "2026-11-30" });
  const res = await send(app, "PUT", sittingUrl("a-ch2", "13 1"), {
    sat: true,
  });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({
    courseId: IAL,
    itemId: "a-ch2",
    groupId: "13 1",
    sat: true,
    recordedOn: "2026-11-30",
  });
  const { body } = await get(app, "/api/assessments");
  expect(entry(body, "13 1", "a-ch2").state).toBe("sat");
  expect(entry(body, "13 5", "a-ch2").state).toBe("assumed");
  const cov = (await get(app, `/api/coverage/${IAL}?groupId=13%201`)).body;
  const sp1 = cov.rows.find((r: Json) => r.specPointId === "sp1");
  expect(sp1.assessedBy).toEqual([
    expect.objectContaining({ itemId: "a-ch2", confirmed: true }),
  ]);
  // not sat: coverage leaves it out
  await send(app, "PUT", sittingUrl("a-ch2", "13 1"), { sat: false });
  expect(
    entry((await get(app, "/api/assessments")).body, "13 1", "a-ch2").state,
  ).toBe("not-sat");
  const again = (await get(app, `/api/coverage/${IAL}?groupId=13%201`)).body;
  expect(
    again.rows.find((r: Json) => r.specPointId === "sp1").assessedBy,
  ).toEqual([]);
});

test("a sitting is refused for a group whose slot is today or later, and for what is not hers", async () => {
  const app = await planner("m2-planned", { today: "2026-11-30" });
  // 13 3 sits a-ch2 on 1 Dec
  const later = await send(app, "PUT", sittingUrl("a-ch2", "13 3"), {
    sat: true,
  });
  expect(later.status).toBe(409);
  expect(later.body.error.code).toBe("not-sat-yet");
  expect(
    (await send(app, "PUT", sittingUrl("a-ch2", "11D"), { sat: true })).status,
  ).toBe(404);
  expect(
    (await send(app, "PUT", sittingUrl("ch1", "13 1"), { sat: true })).status,
  ).toBe(404);
  expect(
    (
      await send(app, "PUT", sittingUrl("a-ch2", "13 1", "nope"), {
        sat: true,
      })
    ).status,
  ).toBe(404);
  expect(
    (await send(app, "PUT", sittingUrl("a-ch2", "13 1"), { sat: "yes" }))
      .status,
  ).toBe(422);
  // nothing was stored by the refused calls
  const { body } = await get(app, "/api/assessments");
  expect(entry(body, "13 3", "a-ch2").state).toBe("planned");
});

test("the assessment calendar is not an admin's", async () => {
  const app = await planner("m2-planned", { principal: { role: "admin" } });
  expect((await get(app, "/api/assessments")).status).toBe(403);
  expect(
    (await send(app, "PUT", sittingUrl("a-ch2", "13 1"), { sat: true })).status,
  ).toBe(403);
});

test("the check-in asks whether a past assessment was sat, and the answer shows on the calendar", async () => {
  const app = await planner("m2-planned", { today: "2026-11-30" });
  const waiting = (await get(app, "/api/checkin")).body.weeks
    .flatMap((w: Json) => w.lessons)
    .filter((l: Json) => l.kind === "assessment");
  expect(waiting.map((l: Json) => [l.groupId, l.lessonId])).toEqual([
    ["13 5", "a-ch2"],
    ["13 1", "a-ch2"],
  ]);
  const res = await send(app, "POST", "/api/checkin", {
    entries: [
      { groupId: "13 1", lessonId: "a-ch2", outcome: "taught", note: null },
    ],
  });
  expect(res).toMatchObject({ status: 200, body: { written: 1 } });
  const { body } = await get(app, "/api/assessments");
  expect(entry(body, "13 1", "a-ch2").state).toBe("sat");
  expect(entry(body, "13 5", "a-ch2").state).toBe("assumed");
});

test("on m6-coverage, a-ch2 is placed on each group's slot behind her and is never no-slot (M6 gate fix)", async () => {
  const app = await planner("m6-coverage");
  const { body } = await get(app, "/api/assessments");
  expect(
    body.entries
      .filter((e: Json) => e.itemId === "a-ch2")
      .map((e: Json) => [e.groupId, e.slotKey, e.noSlot, e.state]),
  ).toEqual([
    ["13 1", "13 1|2026-11-13|6", false, "sat"],
    ["13 5", "13 5|2026-11-13|4", false, "assumed"],
    ["13 3", "13 3|2026-11-17|5", false, "assumed"],
  ]);
  expect(body.warnings.filter((w: Json) => w.kind === "no-slot")).toEqual([]);
});
