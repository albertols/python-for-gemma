import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 6.3: GET /api/coverage/{courseId}?groupId= reads coverage of the locked
// pack for one group, from the head the board shows. "m2-planned": the
// synthetic pack locked for the IAL course and the synthetic scheme, planned
// from 26 Oct, today Friday 20 November 2026 (ch1 and ch2 are behind 13 1,
// a-ch2 is on 27 Nov).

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

async function planner(
  state: string,
  principal?: Parameters<typeof buildTestApp>[3],
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-coverage-"));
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
const url = (groupId: string, course = COURSE) =>
  `/api/coverage/${course}?groupId=${encodeURIComponent(groupId)}`;

test("coverage of every spec point for 13 1, read from the head the board shows", async () => {
  const app = await planner("m2-planned");
  const { status, body } = await get(app, url("13 1"));
  expect(status).toBe(200);
  expect(body).toMatchObject({
    courseId: COURSE,
    groupId: "13 1",
    revisionId: (await get(app, `/api/plans/${COURSE}`)).body.head.id,
    pack: { unlockedChanges: false },
    note: null,
  });
  expect(body.units.map((u: Json) => u.id)).toEqual(["u1", "u2"]);
  expect(body.rows.map((r: Json) => r.specPointId)).toEqual([
    "sp1",
    "sp2",
    "sp3",
    "sp4",
    "sp5",
    "sp6",
    "sp7",
    "sp8",
  ]);
  const row = (id: string) => body.rows.find((r: Json) => r.specPointId === id);
  // ch1's lessons are before 20 Nov and still planned in the head: assumed
  expect(row("sp1")).toMatchObject({
    state: "taught",
    linkedItems: ["ch1"],
    deliveredItems: ["ch1"],
    basis: ["assumed"],
    // a-ch2 is on 27 Nov: not sat yet, and ch3 and ch4 are still to teach
    assessedBy: [],
    comingAssessment: {
      itemId: "a-ch2",
      date: "2026-11-27",
      title: "20 mark",
      text: "Assessment coming: 20 mark, 27 November",
    },
    flag: null,
    readFrom: "13 1",
  });
  expect(row("sp4").state).toBe("not-started");
  expect(row("sp5")).toMatchObject({
    state: "not-in-scheme",
    note: "Not in your scheme",
  });
  expect(row("sp6")).toMatchObject({ state: "out-of-scope", note: "HL only" });
  expect(row("sp7").state).toBe("out-of-scope");
  expect(body.titles.ch1).toBe("Demand");
  const { flagged, ...states } = body.summary;
  expect(
    Object.values(states).reduce((n: number, v) => n + (v as number), 0),
  ).toBe(8);
  expect(body.sentence).toMatch(
    /^Taught \d+, partly \d+, not started \d+, not in your scheme 1$/,
  );
});

test("coverage is for one group: 13 3 is read on its own lessons", async () => {
  const app = await planner("m2-planned");
  const one = (await get(app, url("13 1"))).body;
  const three = (await get(app, url("13 3"))).body;
  expect(three.groupId).toBe("13 3");
  for (const r of three.rows)
    expect(r.readFrom === null || r.readFrom === "13 3").toBe(true);
  expect(one.rows.map((r: Json) => r.specPointId)).toEqual(
    three.rows.map((r: Json) => r.specPointId),
  );
});

test("a pack that is not locked is 409, with a link to the pack review", async () => {
  const app = await planner("m2-draft-pack");
  const res = await get(app, url("13 1"));
  expect(res.status).toBe(409);
  expect(res.body.error).toEqual({
    code: "pack-not-locked",
    message: "Review and lock the pack for this course first.",
    link: `setup/courses/${COURSE}/pack`,
  });
});

test("pack changes she has not locked are noted; coverage uses the locked pack", async () => {
  const app = await planner("m2-planned");
  const { draft } = (await get(app, `/api/packs/${COURSE}`)).body;
  const changed = {
    ...draft,
    chapters: draft.chapters.map((c: Json) =>
      c.id === "ch4" ? { ...c, specPointIds: ["sp4", "sp5"] } : c,
    ),
  };
  expect(
    (await send(app, "PUT", `/api/packs/${COURSE}/draft`, changed)).status,
  ).toBe(200);
  const { body } = await get(app, url("13 1"));
  expect(body.pack.unlockedChanges).toBe(true);
  expect(body.note).toBe(
    "Your pack changes are not locked yet; coverage uses the locked pack.",
  );
  // the locked pack still links sp5 to ch5 alone
  expect(body.rows.find((r: Json) => r.specPointId === "sp5").state).toBe(
    "not-in-scheme",
  );
});

test("a group of another course, an unknown course, and a course with no plan are 404", async () => {
  const app = await planner("m2-planned");
  expect((await get(app, url("11D"))).status).toBe(404);
  expect((await get(app, url("13 1", "no-such-course"))).status).toBe(404);
  const noPlan = await planner("m2-no-positions");
  const res = await get(noPlan, url("13 1"));
  expect(res.status).toBe(404);
  expect(res.body.error.message).toBe("This course has no accepted plan.");
});

test("a group is required", async () => {
  const app = await planner("m2-planned");
  expect((await get(app, `/api/coverage/${COURSE}`)).status).toBe(422);
});

test("coverage is the teacher's: a head of department may not see it", async () => {
  const app = await planner("m2-planned", { role: "head-of-department" });
  const res = await get(app, url("13 1"));
  expect(res.status).toBe(403);
  expect(res.body.error.code).toBe("forbidden");
});

// Task 6.5: the browser state "m6-coverage" (m2-planned, then ch1 to ch4
// declared done for 13 1 and a-ch2 dated and sat on 13 Nov) is the world of
// scenario 11: the unit has ended for 13 1, a-ch2 assesses ch1 and ch2, and
// nothing assesses ch4.
test("m6-coverage: 13 1's unit has ended; ch4's points were never assessed, ch1's were", async () => {
  const app = await planner("m6-coverage");
  const { status, body } = await get(app, url("13 1"));
  expect(status).toBe(200);
  const row = (code: string) =>
    body.rows.find((r: Json) => r.code === code) as Json;
  const sp4 = body.rows.find((r: Json) => r.specPointId === "sp4") as Json;
  const sp1 = body.rows.find((r: Json) => r.specPointId === "sp1") as Json;
  expect(sp4).toMatchObject({
    state: "taught",
    flag: "taught-never-assessed",
    basis: ["declared"],
  });
  expect(sp1).toMatchObject({ state: "taught", flag: null });
  expect(sp1.assessedBy).toHaveLength(1);
  expect(sp1.assessedBy[0].confirmed).toBe(true);
  expect(row(sp1.code)).toBeDefined();
  // the other groups have not moved
  const other = await get(app, url("13 3"));
  expect(other.body.rows.find((r: Json) => r.specPointId === "sp4").state).toBe(
    "not-started",
  );
});
