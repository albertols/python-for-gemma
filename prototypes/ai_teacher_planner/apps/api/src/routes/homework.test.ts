import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { moveChange, TEACHER_PRINCIPAL } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// Task B.4: homework reminders. On the "m2-planned" seed, today Friday 20 November 2026,
// 13 1 has ch3#3 on 23 Nov P5, ch3#4 on 25 Nov P2, the whole-slot assessment a-ch2 on
// 27 Nov P6, ch4#1 on 30 Nov P5 and ch4#2 on 2 Dec P2.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner(
  fixedToday = "2026-11-20",
  principal: Parameters<typeof buildTestApp>[3] = TEACHER_PRINCIPAL,
  seed = true,
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-homework-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday, dataDir, testRoutes: true },
    undefined,
    undefined,
    principal,
  );
  if (seed) {
    const res = await app.request("/api/test/reset", {
      method: "POST",
      headers: { "x-planner-test": "1", "content-type": "application/json" },
      body: JSON.stringify({ state: "m2-planned" }),
    });
    expect(res.status).toBe(200);
  }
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
const add = (app: App, body: unknown) =>
  send(app, "POST", "/api/homework", body);
const list = async (app: App) =>
  (await send(app, "GET", "/api/homework")).body.items as Json[];
/** 13 1's lessons on the seed, by the slot each is in. */
const SLOT: Record<string, string> = {
  "ch3#3": "13 1|2026-11-23|5",
  "ch3#4": "13 1|2026-11-25|2",
  "ch4#1": "13 1|2026-11-30|5",
};
const nextLesson = (lessonId: string, text = "Read pages 40 to 42") => ({
  groupId: "13 1",
  lessonId,
  slotKey: SLOT[lessonId] ?? "13 1|2026-11-23|5",
  text,
  due: { kind: "next-lesson" },
});

test("homework set in ch3#3 is checked in 13 1's next lesson, 25 Nov period 2, and the course is the group's", async () => {
  const app = await planner();
  const res = await add(app, nextLesson("ch3#3", "  Read pages 40 to 42 "));
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({
    courseId: COURSE,
    groupId: "13 1",
    lessonId: "ch3#3",
    setInSlotKey: "13 1|2026-11-23|5",
    text: "Read pages 40 to 42",
    due: { kind: "next-lesson" },
    checkedAt: null,
    setIn: { slotKey: "13 1|2026-11-23|5", date: "2026-11-23" },
    checkIn: { slotKey: "13 1|2026-11-25|2", date: "2026-11-25" },
    status: "upcoming",
  });
  expect(await list(app)).toEqual([res.body]);
});

test("a whole-slot assessment is still a lesson she teaches the group: homework from ch3#4 is checked there", async () => {
  const app = await planner();
  const res = await add(app, nextLesson("ch3#4"));
  expect(res.body.checkIn).toEqual({
    slotKey: "13 1|2026-11-27|6",
    date: "2026-11-27",
  });
});

test("due on a date with no 13 1 lesson: the next day she teaches them", async () => {
  const app = await planner();
  const res = await add(app, {
    ...nextLesson("ch3#3"),
    due: { kind: "date", date: "2026-11-28" },
  });
  expect(res.body.due).toEqual({ kind: "date", date: "2026-11-28" });
  expect(res.body.checkIn.date).toBe("2026-11-30");
});

test("the reminder follows its lesson when she moves the lesson on the board", async () => {
  const app = await planner();
  const set = await add(app, nextLesson("ch4#1"));
  expect(set.body.checkIn.slotKey).toBe("13 1|2026-12-02|2");
  const change = moveChange({
    courseId: COURSE,
    groupId: "13 1",
    lessonId: "ch4#1",
    toSlotKey: "13 1|2026-11-25|2",
    pins: [],
  });
  const p = await send(app, "POST", "/api/changes/preview", change);
  expect(p.status).toBe(200);
  const a = await send(app, "POST", "/api/changes/apply", {
    change,
    mode: "apply",
    accept: p.body.proposals.map((x: Json) => ({
      planId: x.planId,
      baseRevisionId: x.baseRevisionId,
      candidateKey: x.candidateKey,
    })),
  });
  expect(a.status).toBe(200);
  const [after] = await list(app);
  expect(after.setIn.slotKey).toBe("13 1|2026-11-25|2");
  expect(after.checkIn.slotKey).toBe("13 1|2026-11-27|6");
});

test("on the due day it is due; Checked stores the time; Not checked yet clears it", async () => {
  const app = await planner("2026-11-25");
  const set = await add(app, nextLesson("ch3#3"));
  expect(set.body.status).toBe("due");
  const checked = await send(app, "PATCH", `/api/homework/${set.body.id}`, {
    checked: true,
  });
  expect(checked.status).toBe(200);
  expect(checked.body.status).toBe("checked");
  expect(typeof checked.body.checkedAt).toBe("string");
  const undone = await send(app, "PATCH", `/api/homework/${set.body.id}`, {
    checked: false,
  });
  expect(undone.body).toMatchObject({ checkedAt: null, status: "due" });
});

test("remove takes it away; an unknown id is a 404", async () => {
  const app = await planner();
  const set = await add(app, nextLesson("ch3#3"));
  expect(
    (await send(app, "DELETE", `/api/homework/${set.body.id}`)).status,
  ).toBe(200);
  expect(await list(app)).toEqual([]);
  expect(
    (await send(app, "DELETE", `/api/homework/${set.body.id}`)).status,
  ).toBe(404);
  expect(
    (await send(app, "PATCH", "/api/homework/nope", { checked: true })).status,
  ).toBe(404);
});

test("a spare lesson (exam practice) takes homework, kept by its slot, with the same due-day rules", async () => {
  const app = await planner();
  const placed = (
    await send(app, "GET", "/api/placements?from=2026-12-04&to=2026-12-31")
  ).body.placements as Json[];
  const spare = placed.find((p) => p.groupId === "13 1" && p.kind === "flex");
  expect(spare).toBeDefined();
  const res = await add(app, {
    ...nextLesson(spare.lessonId, "Finish the past paper"),
    slotKey: spare.slotKey,
  });
  expect(res.status).toBe(201);
  expect(res.body.setIn).toEqual({ slotKey: spare.slotKey, date: spare.date });
  const later = placed
    .filter((p) => p.groupId === "13 1" && p.date > spare.date)
    .map((p) => p.date)
    .sort()[0];
  expect(res.body.checkIn.date).toBe(later);
});

test("refused: a slot of another group, or one that is not in the timetable", async () => {
  const app = await planner();
  const other = await add(app, {
    ...nextLesson("ch3#3"),
    slotKey: "13 3|2026-11-23|5",
  });
  expect(other.status).toBe(422);
  expect(other.body.error.code).toBe("not-a-slot");
  expect(
    (await add(app, { ...nextLesson("ch3#3"), slotKey: "13 1|2026-11-22|1" }))
      .status,
  ).toBe(422);
});

test("refused: empty or long text, a non-lesson id, an unknown group, a wrong date", async () => {
  const app = await planner();
  const empty = await add(app, nextLesson("ch3#3", "   "));
  expect(empty.status).toBe(422);
  expect(empty.body.error.message).toBe("Write what the homework is.");
  expect((await add(app, nextLesson("ch3#3", "a".repeat(201)))).status).toBe(
    422,
  );
  expect((await add(app, nextLesson("ch3#3", "é".repeat(200)))).status).toBe(
    201,
  );
  expect((await add(app, nextLesson("draft:x:y"))).status).toBe(422);
  expect(
    (
      await add(app, {
        ...nextLesson("ch3#3"),
        groupId: "99 9",
        slotKey: "99 9|2026-11-23|5",
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await add(app, {
        ...nextLesson("ch3#3"),
        due: { kind: "date", date: "2026-02-30" },
      })
    ).status,
  ).toBe(422);
});

test("a role that may only view can read the list but cannot add, check or remove", async () => {
  const viewer = await planner(
    "2026-11-20",
    { role: "head-of-department" },
    false,
  );
  expect((await send(viewer, "GET", "/api/homework")).status).toBe(200);
  expect((await add(viewer, nextLesson("ch3#3"))).status).toBe(403);
  expect(
    (await send(viewer, "PATCH", "/api/homework/x", { checked: true })).status,
  ).toBe(403);
  expect((await send(viewer, "DELETE", "/api/homework/x")).status).toBe(403);
  const student = await planner("2026-11-20", { role: "student" }, false);
  expect((await send(student, "GET", "/api/homework")).status).toBe(403);
});
