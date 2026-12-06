import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { syntheticScheme } from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
const R3 = "13/A level/Report 3: Long";
const R4 = "13/A level/Report 4: Long";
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
const ruleUrl = (course = COURSE) => `/api/courses/${course}/assessment-rule`;

async function planner(state: string, today = "2026-11-20") {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-rule-"));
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

const body = (over: Json = {}) => ({
  enabled: true,
  minDaysBefore: 7,
  maxDaysBefore: 14,
  usualMarks: 20,
  examPractice: true,
  choices: { [R3]: "mocks" },
  ...over,
});

test("on m2b-reports (today 2026-11-20) the view lists the four reports and what each needs", async () => {
  const app = await planner("m2b-reports");
  const view = (await get(app, ruleUrl())).body;
  expect(view.switchable).toBe(true);
  expect(view.reports.map((r: Json) => r.name)).toEqual([
    "Report 1: Short",
    "Report 2: Short",
    "Report 3: Long",
    "Report 4: Long",
  ]);
  expect(view.outcomes.map((o: Json) => [o.name, o.status, o.yours])).toEqual([
    ["Report 1: Short", "past", []],
    ["Report 2: Short", "yours", ["a-ch2"]],
    // the mocks need no draft, but her a-ch3 still falls in this report's period
    ["Report 3: Long", "not-class", ["a-ch3"]],
    ["Report 4: Long", "drafted", []],
  ]);
  expect(view.drafts.map((d: Json) => [d.slotKey, d.covers])).toEqual([
    ["13 1|2027-03-05|6", ["ch4"]],
    ["13 3|2027-03-04|4", ["ch4"]],
    ["13 5|2027-03-05|4", ["ch4"]],
  ]);
  expect(view.gone).toEqual([]);
  expect(view.skips).toEqual([]);
});

test("the head of m2b-reports holds no drafts, so the first proposal lists them", async () => {
  const app = await planner("m2b-reports");
  const status = (await get(app, `/api/plans/${COURSE}`)).body;
  expect(status.head.snapshot.drafts ?? []).toEqual([]);
  expect(status.upToDate).toBe(false);
  const proposal = await send(app, "POST", `/api/plans/${COURSE}/proposals`);
  expect(proposal.status).toBe(200);
  expect(
    proposal.body.diff.entries
      .filter((e: Json) => e.draft)
      .map((e: Json) => e.change),
  ).toEqual(["added", "added", "added"]);
});

test("a re-import that renames Report 3 lists it as new and keeps her old choice under No longer in the calendar", async () => {
  const { buildSyntheticWorkbook } = await import("@planner/fixtures");
  const { importCalendar } = await import("../usecases/import-calendar.ts");
  const { seededRepos, fakeGateway, SYNTHETIC_FILE } = await import(
    "../test-support.ts"
  );
  const s = await seededRepos("m2b-reports");
  dirs.push(s.dataDir);
  await importCalendar({
    gateway: fakeGateway({
      [SYNTHETIC_FILE]: await buildSyntheticWorkbook({
        year13Reports: true,
        renameReport: { from: "Report 3: Long", to: "Report 3: Full" },
      }),
    }),
    repos: s.repos,
    now: () => new Date("2026-11-24T10:00:00Z"),
  });
  const { assessmentRuleView } = await import("../usecases/assessment-rule.ts");
  const view = assessmentRuleView(s.repos, s.packs, COURSE, "2026-11-20");
  const renamed = view.reports.find((r) => r.name === "Report 3: Full");
  expect(renamed).toMatchObject({ isNew: true, choice: "class" });
  const outcome = view.outcomes?.find((o) => o.name === "Report 3: Full");
  expect([outcome?.status, outcome?.yours]).toEqual(["yours", ["a-ch3"]]);
  expect(view.gone).toEqual([{ reportKey: R3, choice: "mocks" }]);
});

test("a course with no stored rule gets the defaults, off, and no outcomes until it can be planned", async () => {
  const app = await planner("m1b");
  const igcse = (await get(app, ruleUrl("igcse-business"))).body;
  expect(igcse).toMatchObject({
    rule: {
      courseId: "igcse-business",
      enabled: false,
      minDaysBefore: 7,
      maxDaysBefore: 14,
      usualMarks: 20,
      examPractice: true,
      choices: {},
    },
    // M6: IGCSE can be switched on; with no stored rule it is off
    switchable: true,
    outcomes: null,
    drafts: [],
    gone: [],
  });
  expect((await get(app, ruleUrl("nope"))).status).toBe(404);
});

test("PUT stores the rule and returns it; the view shows it", async () => {
  const app = await planner("m2b-reports");
  const res = await send(app, "PUT", ruleUrl(), body({ usualMarks: 25 }));
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ courseId: COURSE, ...body({ usualMarks: 25 }) });
  expect((await get(app, ruleUrl())).body.rule).toEqual(res.body);
  // off: nothing is drafted, the choices stay
  await send(app, "PUT", ruleUrl(), body({ enabled: false }));
  const view = (await get(app, ruleUrl())).body;
  expect(view.drafts).toEqual([]);
  expect(view.rule.choices).toEqual({ [R3]: "mocks" });
});

test("every 422 of PUT assessment-rule", async () => {
  const app = await planner("m2b-reports");
  const refused = async (course: string, over: Json) => {
    const res = await send(app, "PUT", ruleUrl(course), body(over));
    expect(res.status).toBe(422);
    return res.body.error.issues as string[];
  };
  expect(await refused(COURSE, { minDaysBefore: -1 })).toEqual([
    "The latest days before a report cannot be below 0.",
  ]);
  expect(
    await refused(COURSE, { minDaysBefore: 10, maxDaysBefore: 9 }),
  ).toEqual([
    "The earliest days before a report cannot be fewer than the latest days before.",
  ]);
  expect(await refused(COURSE, { maxDaysBefore: 61 })).toEqual([
    "The earliest days before a report cannot be over 60.",
  ]);
  expect(await refused(COURSE, { usualMarks: 0 })).toEqual([
    "The usual marks must be from 1 to 200.",
  ]);
  expect(await refused(COURSE, { usualMarks: 201 })).toEqual([
    "The usual marks must be from 1 to 200.",
  ]);
  // one reason for each fault
  expect(
    await refused("igcse-business", { minDaysBefore: -1, usualMarks: 0 }),
  ).toHaveLength(2);
  // 60 is allowed, and switching it off is allowed for any board
  expect(
    (await send(app, "PUT", ruleUrl(), body({ maxDaysBefore: 60 }))).status,
  ).toBe(200);
  expect(
    (
      await send(
        app,
        "PUT",
        ruleUrl("igcse-business"),
        body({ enabled: false }),
      )
    ).status,
  ).toBe(200);
  expect((await send(app, "PUT", ruleUrl("nope"), body())).status).toBe(404);
  // nothing was stored by the refused calls
  expect((await get(app, ruleUrl())).body.rule.maxDaysBefore).toBe(60);
});

test("Not this time, then Draft it again, round-trips through the view's drafts", async () => {
  const app = await planner("m2b-reports");
  const skips = `${ruleUrl()}/skips`;
  expect((await get(app, ruleUrl())).body.drafts).toHaveLength(3);
  const on = await send(app, "PUT", skips, { reportKey: R4, skipped: true });
  expect(on).toMatchObject({ status: 200, body: { skips: [R4] } });
  // a repeated skip is still one
  expect(
    (await send(app, "PUT", skips, { reportKey: R4, skipped: true })).body,
  ).toEqual({ skips: [R4] });
  let view = (await get(app, ruleUrl())).body;
  expect(view.drafts).toEqual([]);
  expect(view.skips).toEqual([R4]);
  expect(view.outcomes.find((o: Json) => o.reportKey === R4).status).toBe(
    "skipped",
  );
  const off = await send(app, "PUT", skips, { reportKey: R4, skipped: false });
  expect(off.body).toEqual({ skips: [] });
  view = (await get(app, ruleUrl())).body;
  expect(view.drafts).toHaveLength(3);
  // not one of her reports
  const bad = await send(app, "PUT", skips, {
    reportKey: "13/A level/Report 9",
    skipped: true,
  });
  expect(bad.status).toBe(422);
  expect(bad.body.error.code).toBe("unknown-report");
  expect(
    (
      await send(app, "PUT", `${ruleUrl("nope")}/skips`, {
        reportKey: R4,
        skipped: true,
      })
    ).status,
  ).toBe(404);
});

test("forReport round-trips through the scheme PUT and GET, and two items linked to one report are refused", async () => {
  const app = await planner("m2b-reports");
  const items = syntheticScheme(COURSE);
  const target = items.find((i) => i.id === "a-ch3");
  if (!target?.assessment) throw new Error("no a-ch3");
  const linked = items.map((i) =>
    i.id === "a-ch3" && i.assessment
      ? { ...i, assessment: { ...i.assessment, date: null, forReport: R4 } }
      : i,
  );
  const saved = await send(app, "PUT", `/api/scheme/${COURSE}`, {
    items: linked,
    overrides: [],
  });
  expect(saved.status).toBe(200);
  const back = (await get(app, `/api/scheme/${COURSE}`)).body;
  expect(
    back.items.find((i: Json) => i.id === "a-ch3").assessment.forReport,
  ).toBe(R4);
  expect(
    back.items.find((i: Json) => i.id === "a-ch2").assessment,
  ).not.toHaveProperty("forReport");
  // her linked item counts for Report 4, so nothing is drafted for it
  const view = (await get(app, ruleUrl())).body;
  expect(view.outcomes.find((o: Json) => o.reportKey === R4)).toMatchObject({
    status: "yours",
    yours: ["a-ch3"],
  });

  const twice = linked.map((i) =>
    i.id === "a-ch2" && i.assessment
      ? { ...i, assessment: { ...i.assessment, date: null, forReport: R4 } }
      : i,
  );
  const refused = await send(app, "PUT", `/api/scheme/${COURSE}`, {
    items: twice,
    overrides: [],
  });
  expect(refused.status).toBe(422);
  expect(refused.body.error.issues).toEqual([
    `Two assessments are linked to "${R4}": "a-ch2" and "a-ch3".`,
  ]);
  // the refused save changed nothing
  const after = (await get(app, `/api/scheme/${COURSE}`)).body;
  expect(
    after.items.find((i: Json) => i.id === "a-ch2").assessment,
  ).not.toHaveProperty("forReport");
});

test("the OpenAPI document lists the three routes", async () => {
  const doc = (await get(await buildTestApp(), "/openapi.json")).body;
  const listed = Object.entries(doc.paths).flatMap(([p, ops]) =>
    Object.keys(ops as object).map((m) => `${m.toUpperCase()} ${p}`),
  );
  expect(listed).toEqual(
    expect.arrayContaining([
      "GET /api/courses/{courseId}/assessment-rule",
      "PUT /api/courses/{courseId}/assessment-rule",
      "PUT /api/courses/{courseId}/assessment-rule/skips",
    ]),
  );
});

const planNow = async (app: App) => {
  const p = (await send(app, "POST", `/api/plans/${COURSE}/proposals`)).body;
  const res = await send(app, "POST", `/api/plans/${COURSE}/accept`, {
    baseRevisionId: p.baseRevisionId,
    candidateKey: p.candidateKey,
  });
  expect(res.status).toBe(200);
};

test("POST make-mine answers 201 with her item, then 409 already-yours; Report 2 is 409 no-draft", async () => {
  const app = await planner("m2b-reports");
  await planNow(app);
  const url = `${ruleUrl()}/make-mine`;
  const none = await send(app, "POST", url, {
    reportKey: "13/A level/Report 2: Short",
  });
  expect(none.status).toBe(409);
  expect(none.body.error.code).toBe("no-draft");
  const made = await send(app, "POST", url, { reportKey: R4 });
  expect(made.status).toBe(201);
  expect(made.body.id).toBe("a-report-4-long");
  expect(made.body.assessment.forReport).toBe(R4);
  const again = await send(app, "POST", url, { reportKey: R4 });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("already-yours");
});

test("a head draft whose slot is gone is listed under withoutSlot", async () => {
  const app = await planner("m2b-reports");
  await planNow(app);
  const status = async () => (await get(app, `/api/plans/${COURSE}`)).body;
  expect((await status()).withoutSlot).toEqual([]);
  const timetable = (await get(app, "/api/timetable")).body;
  const version = timetable.versions[0];
  const entries = version.entries.filter(
    (e: Json) => !(e.groupId === "13 1" && e.weekday === 5 && e.period === 6),
  );
  expect(entries.length).toBeLessThan(version.entries.length);
  const saved = await send(app, "PUT", `/api/timetable/${version.id}`, {
    entries,
    duties: version.duties,
  });
  expect(saved.status).toBe(200);
  expect(
    (await status()).withoutSlot.filter(
      (w: Json) => w.id === `draft:${COURSE}:${R4}`,
    ),
  ).toEqual([
    {
      groupId: "13 1",
      id: `draft:${COURSE}:${R4}`,
      kind: "assessment",
      slotKey: "13 1|2027-03-05|6",
    },
  ]);
});

test("a group with no position: no outcomes and no drafts, and the view says which groups are missing", async () => {
  const app = await planner("m2-no-positions");
  await send(app, "PUT", ruleUrl(), body());
  const view = (await get(app, ruleUrl())).body;
  expect(view.outcomes).toBeNull();
  expect(view.drafts).toEqual([]);
  expect(view.missingPositions).toEqual(["13 1", "13 3", "13 5"]);
  const planned = (await get(await planner("m2b-reports"), ruleUrl())).body;
  expect(planned.missingPositions).toEqual([]);
  expect(planned.outcomes).not.toBeNull();
});

// Task F.6: the rule for IB courses, with IB's own defaults; drafts follow IB S (core) only.
const IB = "ib-business";

test("IB can switch the rule on, and a course with no stored rule gets IB's own defaults", async () => {
  const app = await planner("m4-ib");
  const view = (await get(app, ruleUrl(IB))).body;
  expect(view.switchable).toBe(true);
  expect(view.rule).toMatchObject({
    enabled: false,
    minDaysBefore: 7,
    maxDaysBefore: 14,
    examPractice: false,
  });
  const res = await send(
    app,
    "PUT",
    ruleUrl(IB),
    body({ examPractice: false, choices: {} }),
  );
  expect(res.status).toBe(200);
  expect(res.body.enabled).toBe(true);
});

test("IGCSE can be switched on (M6): stored off until she does, with the IAL defaults", async () => {
  const app = await planner("m1b");
  const view = (await get(app, ruleUrl("igcse-business"))).body;
  expect(view.switchable).toBe(true);
  expect(view.rule).toMatchObject({
    enabled: false,
    minDaysBefore: 7,
    maxDaysBefore: 14,
    usualMarks: 20,
    examPractice: true,
  });
  const res = await send(app, "PUT", ruleUrl("igcse-business"), body());
  expect(res.status).toBe(200);
  expect(res.body.enabled).toBe(true);
});

test("with the rule on for IB, every draft is for IB S and none for IB H", async () => {
  const app = await planner("m4-ib");
  await send(
    app,
    "PUT",
    ruleUrl(IB),
    body({ examPractice: false, choices: {} }),
  );
  const view = (await get(app, ruleUrl(IB))).body;
  expect(view.reports.length).toBeGreaterThan(0);
  expect(view.drafts.length).toBeGreaterThan(0);
  expect(new Set(view.drafts.map((d: Json) => d.groupId))).toEqual(
    new Set(["IB S"]),
  );
});
