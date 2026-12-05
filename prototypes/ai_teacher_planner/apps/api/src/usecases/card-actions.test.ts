import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FROZEN_CANNOT_MOVE,
  HERE_ALREADY,
  HISTORY_CANNOT_MOVE,
  mergeChange,
  moveChange,
  NOT_A_SPARE,
  spareEditChange,
  splitChange,
} from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 5.4: merges, homework, unpinning and her spare-lesson edits are
// `decisions` changes she previews; the pins panel lists every pin, and first
// those the plan cannot honour. On the "m2-planned" seed, today Friday 20
// November 2026 (the horizon runs to Monday 23 November), 13 1 has ch4#1 on
// 30 Nov P5, ch4#2 on 2 Dec P2 and spare lessons from Friday 4 December P6.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
const SPARE_SLOT = "13 1|2026-12-04|6";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-cards-"));
  dirs.push(dataDir);
  const app = await buildTestApp({
    fixedToday: "2026-11-20",
    dataDir,
    testRoutes: true,
  });
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state: "m2-planned" }),
  });
  expect(res.status).toBe(200);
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
const preview = (app: App, change: unknown) =>
  send(app, "POST", "/api/changes/preview", change);
const apply = (app: App, change: unknown, proposals: Json[] = []) =>
  send(app, "POST", "/api/changes/apply", {
    change,
    mode: "apply",
    accept: proposals.map((p) => ({
      planId: p.planId,
      baseRevisionId: p.baseRevisionId,
      candidateKey: p.candidateKey,
    })),
  });
/** Previews and applies a change; the preview must come back with no conflict. */
async function previewAndApply(app: App, change: unknown) {
  const p = await preview(app, change);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  for (const proposal of p.body.proposals)
    expect(proposal.conflicts).toEqual([]);
  const a = await apply(app, change, p.body.proposals);
  expect(a.status, JSON.stringify(a.body)).toBe(200);
  return p.body;
}
const inputs = async (app: App) =>
  (await send(app, "GET", `/api/plans/${COURSE}/inputs`)).body;
const status = async (app: App) =>
  (await send(app, "GET", `/api/plans/${COURSE}`)).body;
const pins = async (app: App) => send(app, "GET", `/api/plans/${COURSE}/pins`);
/** 13 1's placements from 20 November to the end of the year, as the board shows them. */
async function board(app: App): Promise<Json[]> {
  const res = await send(
    app,
    "GET",
    "/api/placements?from=2026-11-20&to=2026-12-31",
  );
  return (res.body.placements as Json[]).filter((p) => p.groupId === "13 1");
}
const lessonSlots = (rows: Json[]) =>
  rows
    .filter((p) => p.kind !== "flex")
    .map((p) => `${p.lessonId}@${p.slotKey}`)
    .sort();
/** Cancels 13 1's lessons on one day, as "Lessons were cancelled" stores it (a fact, not yet re-planned). */
async function cancel13_1(app: App, date: string) {
  const res = await send(app, "POST", "/api/disruptions", {
    scope: "groups",
    groupIds: ["13 1"],
    from: date,
    to: date,
    periods: null,
    reason: "Trip",
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

test("a flex edit keeps every lesson on its slot, and the spare shows her title and purpose", async () => {
  const app = await planner();
  const before = await board(app);
  expect(before.find((p) => p.slotKey === SPARE_SLOT)).toMatchObject({
    kind: "flex",
    title: "Spare lesson",
  });
  const change = spareEditChange({
    courseId: COURSE,
    slotKey: SPARE_SLOT,
    title: "Mock feedback",
    purpose: "support",
  });
  const p = await previewAndApply(app, change);
  // nothing moves: the diff is empty ("No lesson moves")
  for (const proposal of p.proposals) expect(proposal.diff.entries).toEqual([]);
  const after = await board(app);
  expect(lessonSlots(after)).toEqual(lessonSlots(before));
  expect(after.find((p) => p.slotKey === SPARE_SLOT)).toMatchObject({
    lessonId: `flex:${SPARE_SLOT}`,
    title: "Mock feedback",
    purpose: "support",
    purposeFrom: "teacher",
  });
  // the edit reserved its slot in the accepted plan, so the plan is up to date
  expect((await status(app)).upToDate).toBe(true);
  // a second rename of the same spare changes no plan at all
  const again = spareEditChange({
    courseId: COURSE,
    slotKey: SPARE_SLOT,
    title: null,
    purpose: "exam-practice",
  });
  const p2 = await preview(app, again);
  expect(p2.body.proposals).toEqual([]);
  expect((await apply(app, again)).status).toBe(200);
  expect((await inputs(app)).flexEdits).toEqual([
    { slotKey: SPARE_SLOT, title: null, purpose: "exam-practice" },
  ]);
  expect((await status(app)).upToDate).toBe(true);
});

test("an edit on a slot with no spare lesson is refused: 422 not-a-spare, nothing stored", async () => {
  const app = await planner();
  const change = spareEditChange({
    courseId: COURSE,
    slotKey: "13 1|2026-11-30|5",
    title: "Mock feedback",
    purpose: null,
  });
  const p = await preview(app, change);
  expect(p.status).toBe(422);
  expect(p.body.error).toMatchObject({
    code: "not-a-spare",
    message: NOT_A_SPARE,
  });
  expect((await apply(app, change)).status).toBe(422);
  expect((await inputs(app)).flexEdits).toEqual([]);
});

test("the spare editor's title is at most 60 characters and its purpose one of the four", async () => {
  const app = await planner();
  const long = await preview(app, {
    kind: "decisions",
    courseId: COURSE,
    flexEdits: [{ slotKey: SPARE_SLOT, title: "x".repeat(61), purpose: null }],
  });
  expect(long.status).toBe(422);
  expect(long.body.error.code).toBe("invalid-request");
  const odd = await preview(app, {
    kind: "decisions",
    courseId: COURSE,
    flexEdits: [{ slotKey: SPARE_SLOT, title: null, purpose: "games" }],
  });
  expect(odd.status).toBe(422);
  expect(odd.body.error.code).toBe("invalid-request");
});

test("a spare lesson's move onto a slot cancelled after the board was drawn is refused at preview and at apply", async () => {
  const app = await planner();
  const move = moveChange({
    courseId: COURSE,
    groupId: "13 1",
    lessonId: (await board(app)).find((p) => p.slotKey === SPARE_SLOT).lessonId,
    toSlotKey: "13 1|2026-11-30|5",
    pins: [],
  });
  await cancel13_1(app, "2026-11-30");
  const p = await preview(app, move);
  expect(p.status).toBe(422);
  expect(p.body.error).toMatchObject({
    code: "move-not-allowed",
    message: "Trip",
  });
  const a = await apply(app, move);
  expect(a.status).toBe(409);
  expect(a.body.error.code).toBe("pin-unavailable");
  expect((await inputs(app)).flexEdits).toEqual([]);
});

test("a lesson merged with the next shares its cell, the lessons after move one slot earlier, and splitting takes it back", async () => {
  const app = await planner();
  const before = await board(app);
  const at = (rows: Json[], id: string) =>
    rows.find((p) => p.lessonId === id)?.slotKey;
  // ch3#4 on 25 November and ch4#1 on 30 November become one lesson
  const change = mergeChange({
    courseId: COURSE,
    groupId: "13 1",
    first: "ch3#4",
    second: "ch4#1",
  });
  await previewAndApply(app, change);
  expect((await inputs(app)).merges).toEqual([
    {
      id: "merge:13 1:ch3#4",
      groupId: "13 1",
      first: "ch3#4",
      second: "ch4#1",
    },
  ]);
  const after = await board(app);
  expect(at(after, "ch3#4")).toBe("13 1|2026-11-25|2");
  expect(at(after, "ch4#1")).toBe("13 1|2026-11-25|2");
  // the lesson after the pair is one slot earlier: Prices 2 of 2 takes Monday 30 November
  expect(at(after, "ch4#2")).toBe(at(before, "ch4#1"));
  await previewAndApply(
    app,
    splitChange({
      courseId: COURSE,
      groupId: "13 1",
      lessonIds: ["ch3#4", "ch4#1"],
      merges: (await inputs(app)).merges,
    }),
  );
  expect((await inputs(app)).merges).toEqual([]);
  expect(lessonSlots(await board(app))).toEqual(lessonSlots(before));
});

test("a merge that names a lesson the group does not have, or one merged already, is refused: 422 invalid-merges", async () => {
  const app = await planner();
  const unknown = await preview(app, {
    kind: "decisions",
    courseId: COURSE,
    merges: [{ id: "m", groupId: "13 1", first: "ch4#2", second: "ch4#9" }],
  });
  expect(unknown.status).toBe(422);
  expect(unknown.body.error).toMatchObject({
    code: "invalid-merges",
    issues: ['m: "ch4#9" is not a lesson of 13 1.'],
  });
  await previewAndApply(
    app,
    mergeChange({
      courseId: COURSE,
      groupId: "13 1",
      first: "ch4#1",
      second: "ch4#2",
    }),
  );
  const overlap = await preview(
    app,
    mergeChange({
      courseId: COURSE,
      groupId: "13 1",
      first: "ch3#4",
      second: "ch4#1",
    }),
  );
  expect(overlap.status).toBe(422);
  expect(overlap.body.error.issues).toEqual([
    'merge:13 1:ch3#4: "ch4#1" is already merged in merge:13 1:ch4#1.',
  ]);
});

test("a lesson set as homework takes no slot, and Teach it in class takes it back", async () => {
  const app = await planner();
  const before = await board(app);
  const homework = { groupId: "13 1", lessonId: "ch4#1" };
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    homework: [homework],
  });
  expect((await inputs(app)).homework).toEqual([homework]);
  expect(
    (await board(app)).find((p) => p.lessonId === "ch4#1"),
  ).toBeUndefined();
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    removeHomework: [homework],
  });
  expect((await inputs(app)).homework).toEqual([]);
  expect(lessonSlots(await board(app))).toEqual(lessonSlots(before));
});

test("the pins panel lists every pin with its lesson and slot, helper pins labelled, and the homework she set", async () => {
  const app = await planner();
  await previewAndApply(
    app,
    moveChange({
      courseId: COURSE,
      groupId: "13 1",
      lessonId: "ch4#1",
      toSlotKey: "13 1|2026-12-07|5",
      pins: [],
    }),
  );
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    pins: [
      {
        id: "na:13 3",
        groupId: "13 3",
        lessonId: "ch4#2",
        kind: "not-after",
        date: "2026-12-18",
      },
    ],
    homework: [{ groupId: "13 5", lessonId: "ch4#2" }],
  });
  const res = await pins(app);
  expect(res.status).toBe(200);
  expect(res.body.problems).toEqual([]);
  expect(res.body.edits).toEqual([]);
  expect(res.body.pins).toEqual([
    {
      id: "move:13 1:ch4#1",
      kind: "slot",
      groupId: "13 1",
      lessonId: "ch4#1",
      title: "Prices 1 of 2",
      slotKey: "13 1|2026-12-07|5",
      date: "2026-12-07",
      period: 5,
      fromHelper: false,
      conflict: null,
    },
    {
      id: "na:13 3",
      kind: "not-after",
      groupId: "13 3",
      lessonId: "ch4#2",
      title: "Prices 2 of 2",
      slotKey: null,
      date: "2026-12-18",
      period: null,
      fromHelper: false,
      conflict: null,
    },
  ]);
  expect(res.body.homework).toEqual([
    { groupId: "13 5", lessonId: "ch4#2", title: "Prices 2 of 2" },
  ]);
  expect((await send(app, "GET", "/api/plans/no-such/pins")).status).toBe(404);
});

test("a pin whose slot was then cancelled is listed first, with its conflict, and removing it is a change like any other", async () => {
  const app = await planner();
  await previewAndApply(
    app,
    moveChange({
      courseId: COURSE,
      groupId: "13 1",
      lessonId: "ch4#1",
      toSlotKey: "13 1|2026-12-07|5",
      pins: [],
    }),
  );
  await cancel13_1(app, "2026-12-07");
  const res = await pins(app);
  expect(res.body.pins).toEqual([]);
  expect(res.body.problems).toEqual([
    expect.objectContaining({
      id: "move:13 1:ch4#1",
      title: "Prices 1 of 2",
      conflict: expect.objectContaining({
        kind: "pin-slot-unavailable",
        pinId: "move:13 1:ch4#1",
      }),
    }),
  ]);
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    removePinIds: ["move:13 1:ch4#1"],
  });
  expect((await pins(app)).body.problems).toEqual([]);
});

test("a flex edit on a slot with no spare any more reserves nothing and is listed as not in the plan", async () => {
  const app = await planner();
  await previewAndApply(
    app,
    spareEditChange({
      courseId: COURSE,
      slotKey: SPARE_SLOT,
      title: "Mock feedback",
      purpose: null,
    }),
  );
  await cancel13_1(app, "2026-12-04");
  const res = await pins(app);
  expect(res.body.edits).toEqual([
    {
      slotKey: SPARE_SLOT,
      groupId: "13 1",
      date: "2026-12-04",
      period: 6,
      title: "Mock feedback",
      purpose: null,
    },
  ]);
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    removeFlexEdits: [SPARE_SLOT],
  });
  expect((await pins(app)).body.edits).toEqual([]);
});

test("a merge or homework of a lesson in today or the next teaching day, or behind her, is refused at preview (422) and at apply (409)", async () => {
  const app = await planner();
  const before = await inputs(app);
  // ch3#3 is on Monday 23 November, the next teaching day; ch3#2 is today
  const frozenMerge = mergeChange({
    courseId: COURSE,
    groupId: "13 1",
    first: "ch3#3",
    second: "ch3#4",
  });
  const frozenHomework = {
    kind: "decisions",
    courseId: COURSE,
    homework: [{ groupId: "13 1", lessonId: "ch3#2" }],
  };
  for (const change of [frozenMerge, frozenHomework]) {
    const p = await preview(app, change);
    expect(p.status).toBe(422);
    expect(p.body.error).toMatchObject({
      code: "move-not-allowed",
      message: FROZEN_CANNOT_MOVE,
    });
    const a = await apply(app, change);
    expect(a.status).toBe(409);
    expect(a.body.error).toMatchObject({
      code: "pin-unavailable",
      message: FROZEN_CANNOT_MOVE,
    });
  }
  // a lesson of last week, assumed taught
  const lastWeek = await send(
    app,
    "GET",
    "/api/placements?from=2026-11-16&to=2026-11-19",
  );
  const assumed = (lastWeek.body.placements as Json[]).find(
    (p) => p.groupId === "13 1" && p.kind !== "flex",
  );
  const history = await preview(app, {
    kind: "decisions",
    courseId: COURSE,
    homework: [{ groupId: "13 1", lessonId: assumed.lessonId }],
  });
  expect(history.status).toBe(422);
  expect(history.body.error.message).toBe(HISTORY_CANNOT_MOVE);
  const after = await inputs(app);
  expect(after.merges).toEqual(before.merges);
  expect(after.homework).toEqual(before.homework);
});

test("a spare lesson's move names the spare: her edit goes with it, and nothing else can pose as a move", async () => {
  const app = await planner();
  // her words on the spare lesson of Friday 4 December, then the spare moved to Monday 30 November
  await previewAndApply(
    app,
    spareEditChange({
      courseId: COURSE,
      slotKey: SPARE_SLOT,
      title: "Mock feedback",
      purpose: "support",
    }),
  );
  await previewAndApply(
    app,
    moveChange({
      courseId: COURSE,
      groupId: "13 1",
      lessonId: `flex:${SPARE_SLOT}`,
      toSlotKey: "13 1|2026-11-30|5",
      pins: [],
    }),
  );
  expect((await inputs(app)).flexEdits).toEqual([
    {
      slotKey: "13 1|2026-11-30|5",
      title: "Mock feedback",
      purpose: "support",
    },
  ]);
  const refused = async (change: unknown, code: string, message: string) => {
    const p = await preview(app, change);
    expect(p.status, JSON.stringify(change)).toBe(422);
    expect(p.body.error).toMatchObject({ code, message });
  };
  // an edit on a lesson's slot, removed and re-added in one change, is still a rename and is refused
  await refused(
    {
      kind: "decisions",
      courseId: COURSE,
      flexEdits: [{ slotKey: "13 1|2026-12-02|2", title: "x", purpose: null }],
      removeFlexEdits: ["13 1|2026-12-02|2"],
    },
    "not-a-spare",
    NOT_A_SPARE,
  );
  // an edit and an empty removal no longer make a move: a spare cannot come from nothing
  await refused(
    {
      kind: "decisions",
      courseId: COURSE,
      flexEdits: [{ slotKey: "13 1|2026-12-02|2", title: null, purpose: null }],
      removeFlexEdits: [],
    },
    "not-a-spare",
    NOT_A_SPARE,
  );
  // a move must name a spare lesson the plan has
  for (const lessonId of ["flex:13 1:cp:nowhere#9", "ch4#2"])
    await refused(
      {
        kind: "decisions",
        courseId: COURSE,
        moveSpare: { lessonId, to: "13 1|2026-12-07|5" },
      },
      "not-a-spare",
      NOT_A_SPARE,
    );
  // and go somewhere else
  await refused(
    {
      kind: "decisions",
      courseId: COURSE,
      moveSpare: {
        lessonId: "flex:13 1|2026-11-30|5",
        to: "13 1|2026-11-30|5",
      },
    },
    "move-not-allowed",
    HERE_ALREADY,
  );
  expect((await inputs(app)).flexEdits).toEqual([
    {
      slotKey: "13 1|2026-11-30|5",
      title: "Mock feedback",
      purpose: "support",
    },
  ]);
});
