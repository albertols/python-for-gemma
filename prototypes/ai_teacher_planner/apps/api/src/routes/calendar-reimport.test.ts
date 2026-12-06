import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildSyntheticWorkbook,
  type SyntheticWorkbookOptions,
} from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { buildTestApp, fakeGateway, SYNTHETIC_FILE } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
/**
 * The school closes on Thursday 3 December 2026 (Week 1). In `m2-planned` 13 3
 * teaches ch4#1 and ch4#2 that day and 13 5 has a spare lesson. (On 10 December,
 * the engine scenario's closure, the IAL plan holds only spare lessons.)
 */
const CLOSED = "2026-12-03";
const LESSONS_ON_CLOSED = ["13 3|2026-12-03|3", "13 3|2026-12-03|4"];
const MOCK_WEEK = [
  "2027-01-11",
  "2027-01-12",
  "2027-01-13",
  "2027-01-14",
  "2027-01-15",
];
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

/**
 * A planner reset to `m2-planned` (the calendar imported, the IAL plan
 * accepted), today 20 November 2026. The resources folder holds one calendar
 * workbook, which `school.publish` replaces as the school would.
 */
async function planner() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-reimport-"));
  dirs.push(dataDir);
  const files: Record<string, Uint8Array> = {
    [SYNTHETIC_FILE]: await buildSyntheticWorkbook(),
  };
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true },
    fakeGateway(files),
  );
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state: "m2-planned" }),
  });
  expect(res.status).toBe(200);
  const school = {
    publish: async (options: SyntheticWorkbookOptions) => {
      files[SYNTHETIC_FILE] = await buildSyntheticWorkbook(options);
    },
  };
  return { app, school };
}

const status = async (app: App) =>
  (await get(app, `/api/plans/${COURSE}`)).body;
const dayOn = async (app: App, date: string) =>
  (await get(app, `/api/calendar/days?from=${date}&to=${date}`)).body[0];
const slotsOn = async (app: App, from: string, to = from) =>
  (await get(app, `/api/slots?from=${from}&to=${to}`)).body as Json[];
const preview = (app: App) => send(app, "POST", "/api/calendar/import/preview");
const apply = (
  app: App,
  fileHash: string,
  mode: "apply" | "record-only",
  proposals: Json[] = [],
) =>
  send(app, "POST", "/api/calendar/import/apply", {
    fileHash,
    mode,
    accept: proposals.map((p) => ({
      planId: p.planId,
      baseRevisionId: p.baseRevisionId,
      candidateKey: p.candidateKey,
    })),
  });
const dateOf = (slotKey: string) => slotKey.split("|")[1];

/** Her confirmation that "Mock exams" cancels Year 13's lessons in the mock week. */
const MOCKS_13 = {
  wordingKey: "mock exams",
  yearGroup: 13,
  onlyDates: MOCK_WEEK,
  decision: "cancels",
  groupIds: null,
  periods: null,
  until: null,
};

test("previewing a re-import stores nothing", async () => {
  const { app, school } = await planner();
  await school.publish({ closeOn: CLOSED });
  const summary = (await get(app, "/api/calendar/import")).body;
  const plan = await status(app);
  const res = await preview(app);
  expect(res.status).toBe(200);
  expect(res.body.ok).toBe(true);
  expect(res.body.fileHash).toMatch(/^[0-9a-f]{64}$/);
  expect(
    res.body.changes.map((c: Json) => [c.date, c.kind, c.after.weekLabel]),
  ).toEqual([[CLOSED, "label-changed", null]]);
  expect(res.body.newEvents).toEqual([]);
  expect(res.body.preview.proposals.map((p: Json) => p.planId)).toEqual([
    COURSE,
  ]);
  expect(res.body.preview.proposals[0].candidateKey).toMatch(/^[0-9a-f]{64}$/);
  // the lessons that day are what it hits (a spare lesson is not one)
  expect(
    res.body.preview.affected.map((a: Json) => [a.slotKey, a.lessonId]),
  ).toEqual([
    ["13 3|2026-12-03|3", "ch4#1"],
    ["13 3|2026-12-03|4", "ch4#2"],
  ]);
  // nothing stored: the old calendar, the old import, the same plan
  expect((await dayOn(app, CLOSED)).weekLabel).toBe("W1");
  expect((await slotsOn(app, CLOSED)).length).toBeGreaterThan(0);
  expect((await get(app, "/api/calendar/import")).body).toEqual(summary);
  expect(await status(app)).toEqual(plan);
});

test("re-importing the same workbook changes nothing and keeps the head", async () => {
  const { app } = await planner();
  const before = await status(app);
  const p = await preview(app);
  expect(p.body.ok).toBe(true);
  expect(p.body.changes).toEqual([]);
  expect(p.body.newEvents).toEqual([]);
  expect(p.body.preview.proposals).toEqual([]);
  const res = await apply(app, p.body.fileHash, "apply");
  expect(res.status).toBe(200);
  expect(res.body.accepted).toEqual([]);
  const after = await status(app);
  expect(after.head.id).toBe(before.head.id);
  expect(after.upToDate).toBe(true);
});

test("applying with record-only stores the new rows and leaves lessons on the closed day stranded", async () => {
  const { app, school } = await planner();
  const before = await status(app);
  expect(before.stranded).toEqual([]);
  await school.publish({ closeOn: CLOSED });
  const p = (await preview(app)).body;
  const res = await apply(app, p.fileHash, "record-only");
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ disruptions: [], corrections: 0, accepted: [] });
  expect((await dayOn(app, CLOSED)).weekLabel).toBeNull();
  expect(await slotsOn(app, CLOSED)).toEqual([]);
  const after = await status(app);
  expect(after.head.id).toBe(before.head.id);
  expect(after.upToDate).toBe(false);
  // a closed day has no slots: its lessons are stranded until she decides
  expect(after.stranded.map((s: Json) => s.slotKey)).toEqual(LESSONS_ON_CLOSED);
});

test("record and apply stores the new rows and the new revision together", async () => {
  const { app, school } = await planner();
  const before = await status(app);
  await school.publish({ closeOn: CLOSED });
  const p = (await preview(app)).body;
  const res = await apply(app, p.fileHash, "apply", p.preview.proposals);
  expect(res.status).toBe(200);
  expect(res.body.accepted).toEqual([
    { planId: COURSE, revisionId: expect.stringMatching(/^r:/) },
  ]);
  const after = await status(app);
  expect(after.head.parentId).toBe(before.head.id);
  expect(after.head.label).toBe("Calendar re-imported");
  expect(after.upToDate).toBe(true);
  expect(after.stranded).toEqual([]);
  expect(
    after.head.snapshot.placements.filter(
      (x: Json) => x.slotKey !== null && dateOf(x.slotKey) === CLOSED,
    ),
  ).toEqual([]);
  expect((await dayOn(app, CLOSED)).weekLabel).toBeNull();
});

test("applying after the file changed again is refused", async () => {
  const { app, school } = await planner();
  await school.publish({ closeOn: CLOSED });
  const summary = (await get(app, "/api/calendar/import")).body;
  const p = (await preview(app)).body;
  await school.publish({ closeOn: "2026-12-11" });
  const res = await apply(app, p.fileHash, "apply", p.preview.proposals);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("calendar-changed");
  expect(res.body.error.message).toBe(
    "The calendar file changed after you looked at it. Look at the changes again before you apply them.",
  );
  expect((await dayOn(app, CLOSED)).weekLabel).toBe("W1");
  expect((await get(app, "/api/calendar/import")).body).toEqual(summary);
});

test("a stale proposal is refused and stores nothing, not even the new rows", async () => {
  const { app, school } = await planner();
  await school.publish({ closeOn: CLOSED });
  const p = (await preview(app)).body;
  const res = await apply(app, p.fileHash, "apply", [
    { ...p.preview.proposals[0], candidateKey: "0".repeat(64) },
  ]);
  expect(res.status).toBe(409);
  expect((await dayOn(app, CLOSED)).weekLabel).toBe("W1");
});

test("a re-import whose workbook has an error stores nothing and keeps the old calendar", async () => {
  const { app, school } = await planner();
  const summary = (await get(app, "/api/calendar/import")).body;
  const plan = await status(app);
  await school.publish({ renameHeader: { from: "Week1/2", to: "Week" } });
  const p = await preview(app);
  expect(p.status).toBe(200);
  expect(p.body.ok).toBe(false);
  expect(p.body.findings.length).toBeGreaterThan(0);
  expect(p.body.findings.some((f: Json) => f.severity === "error")).toBe(true);
  expect(p.body.changes).toEqual([]);
  expect(p.body.newEvents).toEqual([]);
  expect(p.body.preview.proposals).toEqual([]);
  const res = await apply(app, p.body.fileHash, "record-only");
  expect(res.status).toBe(422);
  expect(res.body.error.code).toBe("calendar-has-errors");
  expect((await get(app, "/api/calendar/import")).body).toEqual(summary);
  expect(await status(app)).toEqual(plan);
  expect((await dayOn(app, CLOSED)).weekLabel).toBe("W1");
});

test("her corrections, decisions, confirmations and cancellations survive a re-import", async () => {
  const { app, school } = await planner();
  await send(app, "PUT", "/api/calendar/corrections/labels/2027-05-04", {
    weekLabel: "W1",
    note: null,
  });
  await send(app, "PUT", "/api/calendar/corrections/resolutions/2027-03-19", {
    decision: "no-lessons",
    reason: "Staff training",
  });
  expect(
    (await send(app, "PUT", "/api/events/classifications/m13", MOCKS_13))
      .status,
  ).toBe(200);
  expect(
    (
      await send(app, "POST", "/api/disruptions", {
        scope: "groups",
        groupIds: ["13 1"],
        from: "2026-11-25",
        to: "2026-11-25",
        periods: null,
        reason: "Trip",
      })
    ).status,
  ).toBe(201);
  const corrections = (await get(app, "/api/calendar/corrections")).body;
  const disruptions = (await get(app, "/api/disruptions")).body;
  const events = (await get(app, "/api/events")).body;
  expect(disruptions).toHaveLength(2);

  await school.publish({ closeOn: CLOSED });
  const p = (await preview(app)).body;
  expect(p.changes.map((c: Json) => c.date)).toEqual([CLOSED]);
  const res = await apply(app, p.fileHash, "apply", p.preview.proposals);
  expect(res.status).toBe(200);

  expect((await get(app, "/api/calendar/corrections")).body).toEqual(
    corrections,
  );
  expect((await get(app, "/api/disruptions")).body).toEqual(disruptions);
  expect((await get(app, "/api/events")).body).toEqual(events);
  // and each still does what it did
  expect(await dayOn(app, "2027-05-04")).toMatchObject({
    weekLabel: "W1",
    labelSource: "teacher",
  });
  expect(
    (await slotsOn(app, "2027-03-19")).every(
      (s: Json) => s.status === "cancelled",
    ),
  ).toBe(true);
  const mocks = (await slotsOn(app, "2027-01-11", "2027-01-15")).filter(
    (s: Json) => s.groupId.startsWith("13 "),
  );
  expect(mocks.length).toBeGreaterThan(0);
  expect(mocks.every((s: Json) => s.status === "cancelled")).toBe(true);
  const summary = (await get(app, "/api/calendar/import")).body;
  expect(summary.staleCorrections).toEqual([]);
  expect(summary.staleEvents).toEqual([]);
});

test("a reworded event is asked again, and her confirmation of the old wording is reported, not dropped", async () => {
  const { app, school } = await planner();
  await send(app, "PUT", "/api/events/classifications/m13", MOCKS_13);
  await school.publish({
    rewordEvent: { from: "Mock exams", to: "Mock examinations" },
  });
  const p = (await preview(app)).body;
  expect(p.ok).toBe(true);
  expect(p.changes.map((c: Json) => [c.date, c.kind])).toEqual(
    MOCK_WEEK.map((d) => [d, "text-changed"]),
  );
  expect(
    p.newEvents.map((e: Json) => [e.yearGroup, e.wordingKey]).sort(),
  ).toEqual([
    [11, "mock examinations"],
    [13, "mock examinations"],
  ]);
  // the findings are what Setup will show once it is applied
  expect(p.findings).toContainEqual(
    expect.objectContaining({
      kind: "orphaned-correction",
      severity: "error",
      message:
        'Your confirmation of "mock exams" for Year 13 no longer matches an event in the calendar, so it cancels no lessons',
    }),
  );
  const res = await apply(app, p.fileHash, "record-only");
  expect(res.status).toBe(200);
  // her confirmation is kept as she made it, and listed as stale until she acts on it
  const summary = (await get(app, "/api/calendar/import")).body;
  expect(summary.staleEvents).toEqual([
    { id: "m13", message: expect.stringContaining('"mock exams"') },
  ]);
});

test("there is nothing to re-import before the first import", async () => {
  const app = await buildTestApp(
    { fixedToday: "2026-11-20" },
    fakeGateway({ [SYNTHETIC_FILE]: await buildSyntheticWorkbook() }),
  );
  const p = await preview(app);
  expect(p.status).toBe(409);
  expect(p.body.error.code).toBe("no-calendar");
  const res = await apply(app, "0".repeat(64), "record-only");
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("no-calendar");
});
