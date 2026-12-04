import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FROZEN_CANNOT_MOVE,
  HORIZON_TARGET,
  moveChange,
} from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task 5.1: a move is a slot pin, and the server refuses the pins the engine
// would honour by moving what never moves on its own, or could not honour.
// On the "m2-planned" seed, today Friday 20 November 2026 (the horizon runs to
// Monday 23 November), 13 1 has ch3#3 on 23 Nov P5, ch3#4 on 25 Nov P2, the
// whole-slot assessment a-ch2 on 27 Nov P6, ch4#1 on 30 Nov P5, ch4#2 on 2 Dec
// P2 and spare lessons from 4 December.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-moves-"));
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
const apply = (
  app: App,
  change: unknown,
  proposals: Json[] = [],
  mode: "apply" | "record-only" = "apply",
) =>
  send(app, "POST", "/api/changes/apply", {
    change,
    mode,
    accept: proposals.map((p) => ({
      planId: p.planId,
      baseRevisionId: p.baseRevisionId,
      candidateKey: p.candidateKey,
    })),
  });
const inputs = async (app: App) =>
  (await send(app, "GET", `/api/plans/${COURSE}/inputs`)).body;
const headOf = async (app: App) =>
  (await send(app, "GET", `/api/plans/${COURSE}`)).body.head;
const placed = (snapshot: Json, lessonId: string, groupId = "13 1") =>
  (snapshot.placements as Json[]).filter(
    (p) => p.groupId === groupId && p.lessonId === lessonId,
  );
const move = (lessonId: string, toSlotKey: string, pins: Json[] = []) =>
  moveChange({ courseId: COURSE, groupId: "13 1", lessonId, toSlotKey, pins });
const pin = (id: string, lessonId: string, slotKey: string) => ({
  id,
  groupId: "13 1",
  lessonId,
  kind: "slot",
  slotKey,
});

/** Previews and applies a change; the preview must come back clean. */
async function moveAndApply(app: App, change: unknown) {
  const p = await preview(app, change);
  expect(p.status).toBe(200);
  expect(p.body.proposals[0].conflicts).toEqual([]);
  const a = await apply(app, change, p.body.proposals);
  expect(a.status).toBe(200);
  return p.body;
}

test("a move previews as a pin, applies, and moving the lesson again leaves one pin", async () => {
  const app = await planner();
  const first = await moveAndApply(app, move("ch4#1", "13 1|2026-11-25|2"));
  expect(placed(first.proposals[0].candidate, "ch4#1")).toEqual([
    expect.objectContaining({ slotKey: "13 1|2026-11-25|2", pinned: true }),
  ]);
  expect((await inputs(app)).pins).toEqual([
    pin("move:13 1:ch4#1", "ch4#1", "13 1|2026-11-25|2"),
  ]);
  await moveAndApply(
    app,
    move("ch4#1", "13 1|2026-12-04|6", (await inputs(app)).pins),
  );
  expect((await inputs(app)).pins).toEqual([
    pin("move:13 1:ch4#1", "ch4#1", "13 1|2026-12-04|6"),
  ]);
  expect(placed((await headOf(app)).snapshot, "ch4#1")).toEqual([
    expect.objectContaining({ slotKey: "13 1|2026-12-04|6", pinned: true }),
  ]);
});

test("a pin onto a whole-slot assessment is refused at preview (422) and at apply (409), and nothing is stored", async () => {
  const app = await planner();
  const head = await headOf(app);
  const change = move("ch4#1", "13 1|2026-11-27|6");
  const p = await preview(app, change);
  expect(p.status).toBe(422);
  expect(p.body.error).toMatchObject({
    code: "move-not-allowed",
    message: "An assessment is in this lesson",
  });
  const a = await apply(app, change);
  expect(a.status).toBe(409);
  expect(a.body.error).toMatchObject({
    code: "pin-unavailable",
    message: "An assessment is in this lesson",
  });
  expect((await inputs(app)).pins).toEqual([]);
  expect(await headOf(app)).toEqual(head);
});

test("a frozen lesson cannot move, and no lesson can move into today or the next teaching day", async () => {
  const app = await planner();
  const frozen = await preview(app, move("ch3#3", "13 1|2026-12-04|6"));
  expect(frozen.status).toBe(422);
  expect(frozen.body.error.message).toBe(FROZEN_CANNOT_MOVE);
  const intoHorizon = await preview(app, move("ch4#1", "13 1|2026-11-23|5"));
  expect(intoHorizon.status).toBe(422);
  expect(intoHorizon.body.error.message).toBe(HORIZON_TARGET);
  expect(
    (await apply(app, move("ch4#1", "13 1|2026-11-23|5"))).body.error.code,
  ).toBe("pin-unavailable");
});

test("the lesson chosen was cancelled after the preview: the apply answers 409 and stores nothing", async () => {
  const app = await planner();
  const change = move("ch4#1", "13 1|2026-12-07|5");
  const p = await preview(app, change);
  expect(p.status).toBe(200);
  expect(
    (
      await send(app, "POST", "/api/disruptions", {
        scope: "groups",
        groupIds: ["13 1"],
        from: "2026-12-07",
        to: "2026-12-07",
        periods: null,
        reason: "Trip",
      })
    ).status,
  ).toBe(201);
  const a = await apply(app, change, p.body.proposals);
  expect(a.status).toBe(409);
  expect(a.body.error).toMatchObject({
    code: "pin-unavailable",
    message: "Trip",
  });
  expect((await inputs(app)).pins).toEqual([]);
});

test("a pin the engine cannot honour shows its conflict in the preview, and the apply answers 409 in both modes", async () => {
  const app = await planner();
  const change = {
    kind: "decisions",
    courseId: COURSE,
    pins: [pin("move:13 1:ch9#1", "ch9#1", "13 1|2026-12-07|5")],
  };
  const p = await preview(app, change);
  expect(p.status).toBe(200);
  expect(p.body.proposals[0].conflicts).toContainEqual(
    expect.objectContaining({
      kind: "pin-lesson-unknown",
      pinId: "move:13 1:ch9#1",
    }),
  );
  for (const [mode, proposals] of [
    ["apply", p.body.proposals],
    ["record-only", []],
  ] as const) {
    const a = await apply(app, change, proposals, mode);
    expect(a.status).toBe(409);
    expect(a.body.error).toMatchObject({
      code: "pin-unavailable",
      message: "This lesson is not in the scheme, so it cannot be pinned.",
    });
  }
  expect((await inputs(app)).pins).toEqual([]);
});

test("one slot pin per lesson and per slot, whoever made it", async () => {
  const app = await planner();
  // a pin of ch4#1 under another id (as the HL helper names its pins)
  await moveAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    pins: [pin("hl-slot:13 1|2026-12-04|6", "ch4#1", "13 1|2026-12-04|6")],
  });
  // her move of the same lesson, sent without removePinIds: the other pin goes
  await moveAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    pins: [pin("move:13 1:ch4#1", "ch4#1", "13 1|2026-12-07|5")],
  });
  expect((await inputs(app)).pins).toEqual([
    pin("move:13 1:ch4#1", "ch4#1", "13 1|2026-12-07|5"),
  ]);
  // recorded and not yet applied, a pin on 9 December is not on the board;
  // a later pin of another lesson on that slot replaces it
  const recorded = {
    kind: "decisions",
    courseId: COURSE,
    pins: [pin("a", "ch4#2", "13 1|2026-12-09|2")],
  };
  expect((await apply(app, recorded, [], "record-only")).status).toBe(200);
  const later = {
    kind: "decisions",
    courseId: COURSE,
    pins: [pin("b", "ch3#4", "13 1|2026-12-09|2")],
  };
  expect((await preview(app, later)).status).toBe(200);
  expect((await apply(app, later, [], "record-only")).status).toBe(200);
  expect((await inputs(app)).pins.map((p: Json) => p.id)).toEqual([
    "b",
    "move:13 1:ch4#1",
  ]);
});

test("a slot holding a lesson she pinned is refused, unless the change replaces that pin", async () => {
  const app = await planner();
  await moveAndApply(app, move("ch4#1", "13 1|2026-12-07|5"));
  const onto = move("ch4#2", "13 1|2026-12-07|5");
  const p = await preview(app, onto);
  expect(p.status).toBe(422);
  expect(p.body.error.message).toMatch(/^You put .+ here\. Unpin it first\.$/);
  const replacing = {
    kind: "decisions",
    courseId: COURSE,
    pins: [pin("move:13 1:ch4#2", "ch4#2", "13 1|2026-12-07|5")],
    removePinIds: ["move:13 1:ch4#1"],
  };
  await moveAndApply(app, replacing);
  expect((await inputs(app)).pins).toEqual([
    pin("move:13 1:ch4#2", "ch4#2", "13 1|2026-12-07|5"),
  ]);
});

test("a spare lesson moves by moving her edit, and undo puts it back", async () => {
  const app = await planner();
  const spare = "flex:13 1:cp:a-ch3#1";
  const change = moveChange({
    courseId: COURSE,
    groupId: "13 1",
    lessonId: spare,
    toSlotKey: "13 1|2026-11-30|5",
    pins: [],
  });
  const p = await moveAndApply(app, change);
  expect(placed(p.proposals[0].candidate, "flex:13 1|2026-11-30|5")).toEqual([
    expect.objectContaining({ slotKey: "13 1|2026-11-30|5" }),
  ]);
  expect((await inputs(app)).flexEdits).toEqual([
    { slotKey: "13 1|2026-11-30|5", title: null, purpose: null },
  ]);
  const head = await headOf(app);
  const moved = await moveAndApply(
    app,
    moveChange({
      courseId: COURSE,
      groupId: "13 1",
      lessonId: "flex:13 1|2026-11-30|5",
      toSlotKey: "13 1|2026-12-02|2",
      pins: [],
      flexEdits: (await inputs(app)).flexEdits,
    }),
  );
  expect(moved.proposals[0].diff.entries.length).toBeGreaterThan(0);
  expect((await inputs(app)).flexEdits).toEqual([
    { slotKey: "13 1|2026-12-02|2", title: null, purpose: null },
  ]);
  const undo = await send(app, "POST", `/api/plans/${COURSE}/undo`, {
    baseRevisionId: (await headOf(app)).id,
  });
  expect(undo.status).toBe(200);
  expect((await inputs(app)).flexEdits).toEqual([
    { slotKey: "13 1|2026-11-30|5", title: null, purpose: null },
  ]);
  expect((await headOf(app)).id).toBe(head.id);
});

test("an edit for a slot of another course's group is refused", async () => {
  const app = await planner();
  const res = await preview(app, {
    kind: "decisions",
    courseId: COURSE,
    flexEdits: [{ slotKey: "IB S|2026-11-30|1", title: null, purpose: null }],
  });
  expect(res.status).toBe(422);
  expect(res.body.error.code).toBe("group-not-in-course");
});
