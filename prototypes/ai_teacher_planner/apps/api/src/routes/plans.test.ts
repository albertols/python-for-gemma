import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fitFor, type PlanInputs } from "@planner/domain";
import { syntheticPack, syntheticScheme } from "@planner/fixtures";
import { packHash } from "@planner/importers";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

const COURSE = "ial-business-u4";
const GROUPS = ["13 1", "13 3", "13 5"];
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

/** A planner on a temporary data folder, reset by the test route to `state`, with today fixed. */
async function planner(state: string | null, today = "2026-11-20") {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-plans-"));
  dirs.push(dataDir);
  const app = await buildTestApp({
    fixedToday: today,
    dataDir,
    testRoutes: true,
  });
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify(state === null ? {} : { state }),
  });
  expect(res.status).toBe(200);
  return { app, dataDir };
}
const propose = async (app: App) => {
  const res = await send(app, "POST", `/api/plans/${COURSE}/proposals`);
  expect(res.status).toBe(200);
  return res.body;
};
const accept = (app: App, p: Json) =>
  send(app, "POST", `/api/plans/${COURSE}/accept`, {
    baseRevisionId: p.baseRevisionId,
    candidateKey: p.candidateKey,
  });
const status = async (app: App) =>
  (await get(app, `/api/plans/${COURSE}`)).body;
const positionsAt = (nextLessonId: string) => ({
  positions: GROUPS.map((groupId) => ({
    groupId,
    nextLessonId,
    doneItemIds: [],
    asOf: "2026-11-20",
  })),
});
const date = (slotKey: string) => slotKey.split("|")[1] ?? "";

test("a scheme cannot be saved before the pack is locked", async () => {
  const { app } = await planner("m2-draft-pack");
  const res = await send(app, "PUT", `/api/scheme/${COURSE}`, {
    items: syntheticScheme(COURSE),
    overrides: [],
  });
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("pack-not-locked");
  expect((await get(app, `/api/scheme/${COURSE}`)).body.items).toEqual([]);
});

test("the first proposal, accepted, becomes the head", async () => {
  const { app } = await planner("m2-no-positions");
  expect((await status(app)).head).toBeNull();
  expect(
    (await send(app, "PUT", `/api/positions/${COURSE}`, positionsAt("ch1#1")))
      .status,
  ).toBe(200);
  const p = await propose(app);
  expect(p).toMatchObject({
    planId: COURSE,
    baseRevisionId: null,
    before: null,
  });
  expect(p.candidateKey).toMatch(/^[0-9a-f]{64}$/);
  expect(p.candidate.placements.length).toBeGreaterThan(0);
  // a proposal stores nothing
  expect((await status(app)).head).toBeNull();

  const res = await accept(app, p);
  expect(res.status).toBe(200);
  const now = await status(app);
  expect(now.head).toMatchObject({ planId: COURSE, parentId: null });
  expect(now.head.snapshot).toEqual(p.candidate);
  expect(now.canUndo).toBe(false);
  expect(now.upToDate).toBe(true);
});

test("accepting with an old base is refused and the head does not change", async () => {
  const { app } = await planner("m2-planned");
  const base = (await status(app)).head.id;
  // two proposals from one head; accept the first; accept the second: 409 stale-proposal
  const first = await propose(app);
  const second = await propose(app);
  expect(first.baseRevisionId).toBe(base);
  expect(second.baseRevisionId).toBe(base);
  expect((await accept(app, first)).status).toBe(200);
  const head = (await status(app)).head;
  expect(head.parentId).toBe(base);
  const refused = await accept(app, second);
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("stale-proposal");
  expect((await status(app)).head).toEqual(head);
});

test("accepting after the scheme changed is refused, because what she saw is no longer what would be stored", async () => {
  const { app } = await planner("m2-planned");
  const head = (await status(app)).head;
  // proposal; PUT scheme; accept with the old candidateKey: 409
  const p = await propose(app);
  const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
  const items = scheme.items.map((i: Json) =>
    i.id === "ch4" ? { ...i, lessons: 3 } : i,
  );
  expect(
    (await send(app, "PUT", `/api/scheme/${COURSE}`, { items, overrides: [] }))
      .status,
  ).toBe(200);
  const refused = await accept(app, p);
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("stale-proposal");
  expect((await status(app)).head).toEqual(head);
  // a fresh proposal of the changed scheme is accepted
  expect((await accept(app, await propose(app))).status).toBe(200);
});

test("undo restores the previous head exactly, and a second undo with nothing left is refused", async () => {
  const { app } = await planner("m2-planned");
  const before = await status(app);
  expect(before.canUndo).toBe(false);
  const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
  await send(app, "PUT", `/api/scheme/${COURSE}`, {
    items: scheme.items.map((i: Json) =>
      i.id === "ch3" ? { ...i, lessons: 6 } : i,
    ),
    overrides: [],
  });
  expect((await accept(app, await propose(app))).status).toBe(200);
  const after = await status(app);
  expect(after.canUndo).toBe(true);
  expect(after.head.snapshot).not.toEqual(before.head.snapshot);

  const undone = await send(app, "POST", `/api/plans/${COURSE}/undo`, {
    baseRevisionId: after.head.id,
  });
  expect(undone.status).toBe(200);
  const back = await status(app);
  expect(back.head).toEqual(before.head);
  expect(back.canUndo).toBe(false);
  const again = await send(app, "POST", `/api/plans/${COURSE}/undo`, {
    baseRevisionId: back.head.id,
  });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("nothing-to-undo");
  expect((await status(app)).head).toEqual(before.head);
});

test("lessons of the revision block come back as Revision and exam practice; other spare lessons as Spare lesson", async () => {
  const { app } = await planner("m2-planned");
  const revision = (await status(app)).head.snapshot.checkpoints.find(
    (c: Json) => c.id === "cp:revision",
  );
  expect(revision?.perGroupDate).toBeDefined();
  const year = (await get(app, "/api/placements?from=2026-11-20&to=2027-07-31"))
    .body;
  for (const g of GROUPS) {
    const starts = revision.perGroupDate[g] as string;
    const spare = year.placements.filter(
      (p: Json) => p.groupId === g && p.kind === "flex",
    );
    const inBlock = spare.filter((p: Json) => p.date >= starts);
    const before = spare.filter((p: Json) => p.date < starts);
    expect(inBlock.length).toBeGreaterThan(0);
    expect(before.length).toBeGreaterThan(0);
    for (const p of inBlock)
      expect(p).toMatchObject({
        inRevisionBlock: true,
        purpose: null,
        purposeFrom: null,
        title: "Revision and exam practice",
      });
    for (const p of before)
      expect(p).toMatchObject({
        inRevisionBlock: false,
        purpose: "exam-practice",
        purposeFrom: "rule",
        title: "Spare lesson",
      });
  }
});

test("placements for a week return titles and states for the board", async () => {
  const { app } = await planner("m2-planned");
  const week = (await get(app, "/api/placements?from=2026-11-09&to=2026-11-13"))
    .body;
  const titles: Record<string, string> = {
    ch1: "Demand",
    ch2: "Supply",
    ch3: "Markets",
    ch4: "Prices",
  };
  expect(week.placements.length).toBeGreaterThan(0);
  expect(new Set(week.placements.map((p: Json) => p.groupId))).toEqual(
    new Set(GROUPS),
  );
  for (const p of week.placements) {
    expect(p.date >= "2026-11-09" && p.date <= "2026-11-13").toBe(true);
    // today is 20 Nov: a past lesson with no answer from her is assumed
    expect(p).toMatchObject({ courseId: COURSE, state: "assumed" });
    if (p.lessonId.startsWith("flex:"))
      expect(p).toMatchObject({
        kind: "flex",
        title: "Spare lesson",
        provenance: { origin: "engine" },
      });
    else
      expect(p).toMatchObject({
        kind: "teaching",
        title: titles[p.itemId],
        provenance: { origin: "import" },
      });
  }
  // each group's lessons run forward in scheme order through the week
  for (const g of GROUPS) {
    const ids = week.placements
      .filter((p: Json) => p.groupId === g && !p.lessonId.startsWith("flex:"))
      .map((p: Json) => p.lessonId);
    const order = syntheticScheme(COURSE)
      .filter((i) => i.kind === "teaching")
      .flatMap((i) =>
        Array.from({ length: i.lessons }, (_, n) => `${i.id}#${n + 1}`),
      );
    expect(ids).toEqual(
      [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
    );
  }
  expect(week.assessments).toEqual([]);
  // a week still ahead is planned, spare lesson included
  const ahead = (
    await get(app, "/api/placements?from=2026-11-23&to=2026-11-27")
  ).body;
  expect(ahead.placements.length).toBeGreaterThan(0);
  expect(ahead.placements.every((p: Json) => p.state === "planned")).toBe(true);
  expect(ahead.placements).toContainEqual(
    expect.objectContaining({
      lessonId: "flex:13 3:cp:a-ch2#1",
      slotKey: "13 3|2026-11-26|4",
      state: "planned",
      title: "Spare lesson",
    }),
  );
  // the stored head is not changed by what the board shows
  expect(
    (await status(app)).head.snapshot.placements.find(
      (p: Json) => p.slotKey === week.placements[0].slotKey,
    ).state,
  ).toBe("planned");
  const test = (await get(app, "/api/placements?from=2026-11-27&to=2026-12-01"))
    .body;
  expect(
    test.assessments.map((a: Json) => [
      a.groupId,
      a.itemId,
      a.date,
      a.slotUse,
      a.title,
    ]),
  ).toEqual([
    // by slot: 13 5 sits it in P4 and 13 1 in P6 on 27 Nov; 13 3 has no lesson again until 1 Dec
    ["13 5", "a-ch2", "2026-11-27", "whole", "20 mark"],
    ["13 1", "a-ch2", "2026-11-27", "whole", "20 mark"],
    ["13 3", "a-ch2", "2026-12-01", "whole", "20 mark"],
  ]);
});

test("check-in lists assumed lessons by week, oldest first", async () => {
  // fixedToday three weeks after the plan
  const { app } = await planner("m2-planned");
  const { weeks } = (await get(app, "/api/checkin")).body;
  expect(weeks.map((w: Json) => w.weekOf)).toEqual([
    "2026-10-26",
    "2026-11-09",
    "2026-11-16",
  ]);
  const listed = weeks.flatMap((w: Json) => w.lessons);
  // every content lesson of the head before today, and nothing else
  const head = (await status(app)).head.snapshot;
  const past = head.placements.filter(
    (p: Json) =>
      p.slotKey !== null &&
      date(p.slotKey) < "2026-11-20" &&
      !p.lessonId.startsWith("flex:"),
  );
  expect(
    listed.map((l: Json) => `${l.groupId} ${l.lessonId} ${l.slotKey}`).sort(),
  ).toEqual(
    past.map((p: Json) => `${p.groupId} ${p.lessonId} ${p.slotKey}`).sort(),
  );
  for (const w of weeks) {
    const dates = w.lessons.map((l: Json) => l.date);
    expect(dates).toEqual([...dates].sort());
    expect(dates.every((d: string) => d >= w.weekOf)).toBe(true);
  }
  expect(listed[0]).toMatchObject({
    courseId: COURSE,
    lessonId: "ch1#1",
    title: "Demand",
    date: "2026-10-26",
  });
});

test("confirming a week writes one log entry per lesson and they leave the check-in", async () => {
  const { app } = await planner("m2-planned");
  const [first] = (await get(app, "/api/checkin")).body.weeks;
  const entries = first.lessons.map((l: Json) => ({
    groupId: l.groupId,
    lessonId: l.lessonId,
    outcome: "taught",
    note: null,
  }));
  expect(entries.length).toBeGreaterThan(0);
  const res = await send(app, "POST", "/api/checkin", { entries });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ written: entries.length, outOfDate: [] });
  expect(
    (await get(app, "/api/checkin")).body.weeks.map((w: Json) => w.weekOf),
  ).toEqual(["2026-11-09", "2026-11-16"]);
  // taught as planned: the plan is still the plan
  expect((await status(app)).upToDate).toBe(true);
  // a lesson that is not waiting for her is refused, and nothing is written
  const again = await send(app, "POST", "/api/checkin", {
    entries: entries.slice(0, 1),
  });
  expect(again.status).toBe(422);
  expect(again.body.error.code).toBe("not-assumed");
});

test("logging a skip leaves the plan not up to date and offers a proposal", async () => {
  const { app } = await planner("m2-planned");
  expect((await status(app)).upToDate).toBe(true);
  const [week] = (await get(app, "/api/checkin")).body.weeks;
  const lesson = week.lessons.find((l: Json) => l.groupId === "13 1");
  const res = await send(app, "POST", "/api/checkin", {
    entries: [
      {
        groupId: "13 1",
        lessonId: lesson.lessonId,
        outcome: "skipped",
        note: "Fire drill",
      },
    ],
  });
  expect(res.body).toEqual({ written: 1, outOfDate: [COURSE] });
  expect((await status(app)).upToDate).toBe(false);
  const p = await propose(app);
  expect(p.diff.entries).toContainEqual(
    expect.objectContaining({
      groupId: "13 1",
      lessonId: lesson.lessonId,
      change: "correction",
      toState: "skipped",
    }),
  );
});

test("positions for a lesson that does not exist are refused with the valid ids near it", async () => {
  const { app } = await planner("m2-no-positions");
  const body = positionsAt("ch1#1");
  body.positions[0] = { ...body.positions[0], nextLessonId: "ch2#9" } as never;
  const res = await send(app, "PUT", `/api/positions/${COURSE}`, body);
  expect(res.status).toBe(422);
  expect(res.body.error.code).toBe("unknown-lesson");
  expect(res.body.error.issues).toEqual([
    '13 1: "ch2#9" is not one of its lessons. Lessons near it: ch2#1, ch2#2, ch2#3, ch2#4.',
  ]);
  expect((await get(app, `/api/positions/${COURSE}`)).body).toEqual([]);
});

test("the check-in never lists a past spare lesson", async () => {
  // a spare lesson dated before today is dropped (Task 2.4), so it is not 'assumed' and not offered
  const { app } = await planner("m2-planned", "2026-12-09");
  const head = (await status(app)).head.snapshot;
  const pastSpare = head.placements.filter(
    (p: Json) =>
      p.lessonId.startsWith("flex:") && date(p.slotKey) < "2026-12-09",
  );
  expect(pastSpare.length).toBeGreaterThan(0);
  const listed = (await get(app, "/api/checkin")).body.weeks.flatMap(
    (w: Json) => w.lessons,
  );
  expect(listed.length).toBeGreaterThan(0);
  expect(listed.some((l: Json) => l.lessonId.startsWith("flex:"))).toBe(false);
});

test("a confirmed event that cancels a head placement's slot leaves the plan not up to date", async () => {
  // upToDate false; the plan is unchanged until she accepts
  const { app } = await planner("m2-planned");
  const before = await status(app);
  expect(before.upToDate).toBe(true);
  const mockWeek = before.head.snapshot.placements.filter(
    (p: Json) =>
      p.slotKey !== null &&
      date(p.slotKey) >= "2027-01-11" &&
      date(p.slotKey) <= "2027-01-15",
  );
  expect(mockWeek.length).toBeGreaterThan(0);
  const confirmed = await send(app, "PUT", "/api/events/classifications/m1", {
    wordingKey: "mock exams",
    yearGroup: 13,
    onlyDates: [
      "2027-01-11",
      "2027-01-12",
      "2027-01-13",
      "2027-01-14",
      "2027-01-15",
    ],
    decision: "cancels",
    groupIds: null,
    periods: null,
    until: null,
  });
  expect(confirmed.status).toBe(200);
  const after = await status(app);
  expect(after.upToDate).toBe(false);
  expect(after.head).toEqual(before.head);
});

test("revisionWeeks comes from the course and reaches the engine", async () => {
  // PUT /api/courses/ial-business-u4 { revisionWeeks: 0 }: the next proposal has no cp:revision
  const { app } = await planner("m2-planned");
  const hasRevision = (p: Json) =>
    p.candidate.checkpoints.some((c: Json) => c.id === "cp:revision") ||
    p.candidate.placements.some((x: Json) =>
      x.lessonId.includes(":cp:revision#"),
    );
  expect(hasRevision(await propose(app))).toBe(true);
  const put = await send(app, "PUT", `/api/courses/${COURSE}`, {
    revisionWeeks: 0,
  });
  expect(put.status).toBe(200);
  expect(put.body).toMatchObject({ id: COURSE, revisionWeeks: 0 });
  expect(hasRevision(await propose(app))).toBe(false);
  for (const bad of [-1, 1.5])
    expect(
      (await send(app, "PUT", `/api/courses/${COURSE}`, { revisionWeeks: bad }))
        .status,
    ).toBe(422);
  expect(
    (await send(app, "PUT", "/api/courses/nope", { revisionWeeks: 1 })).status,
  ).toBe(404);
});

test("a course end after the calendar's last day is stored, shown as continuesAfter, and cleared", async () => {
  // PUT /api/courses/{id} { endsOn }: GET /api/scheme/{id} totals say continuesAfter (M4 fixes, F.5)
  const { app } = await planner("m2-planned");
  const continues = async () =>
    Object.values((await get(app, `/api/scheme/${COURSE}`)).body.totals).map(
      (t) => (t as Json).continuesAfter,
    );
  expect((await continues()).every((c) => c === false)).toBe(true);
  const put = await send(app, "PUT", `/api/courses/${COURSE}`, {
    endsOn: "2099-05-31",
  });
  expect(put.status).toBe(200);
  expect(put.body).toMatchObject({ id: COURSE, endsOn: "2099-05-31" });
  expect(put.body.revisionWeeks).toBeGreaterThanOrEqual(0);
  expect(
    (await get(app, "/api/courses")).body.find((c: Json) => c.id === COURSE)
      .endsOn,
  ).toBe("2099-05-31");
  const after = await continues();
  expect(after.length).toBeGreaterThan(0);
  expect(after.every((c) => c === true)).toBe(true);
  // a course that ends inside this school year does not continue
  await send(app, "PUT", `/api/courses/${COURSE}`, { endsOn: "2000-01-01" });
  expect((await continues()).every((c) => c === false)).toBe(true);
  // null clears it, and an end date alone leaves the revision weeks as they were
  const cleared = await send(app, "PUT", `/api/courses/${COURSE}`, {
    endsOn: null,
  });
  expect(cleared.body.endsOn).toBeNull();
  expect(
    (await send(app, "PUT", `/api/courses/${COURSE}`, { endsOn: "May 2028" }))
      .status,
  ).toBe(422);
  expect(
    (await send(app, "PUT", "/api/courses/nope", { endsOn: "2028-05-31" }))
      .status,
  ).toBe(404);
});

test("the reset takes a state and the default stays m1b", async () => {
  // reset { state: 'm2-planned' } then reset with no body: M2 tables empty, data/packs and data/materials empty
  const { app, dataDir } = await planner("m2-planned");
  const courses = async () =>
    Object.fromEntries(
      (await get(app, "/api/courses")).body.map((c: Json) => [c.id, c]),
    );
  expect((await courses())[COURSE]).toMatchObject({
    pack: "locked",
    hasPlan: true,
  });
  expect(fs.readdirSync(path.join(dataDir, "packs")).length).toBeGreaterThan(0);
  fs.mkdirSync(path.join(dataDir, "materials", "13 1"), { recursive: true });
  fs.writeFileSync(path.join(dataDir, "materials", "13 1", "notes.pdf"), "x");

  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1" },
  });
  expect(res.status).toBe(200);
  const after = await courses();
  expect(Object.keys(after)).toEqual([COURSE, "ib-business", "igcse-business"]);
  for (const c of Object.values(after) as Json[])
    expect(c).toMatchObject({ pack: "none", hasPlan: false });
  expect(after[COURSE].groups.map((g: Json) => g.id)).toEqual(GROUPS);
  expect((await get(app, `/api/scheme/${COURSE}`)).body.items).toEqual([]);
  expect((await get(app, `/api/positions/${COURSE}`)).body).toEqual([]);
  expect((await get(app, "/api/checkin")).body.weeks).toEqual([]);
  expect((await status(app)).head).toBeNull();
  expect(fs.readdirSync(path.join(dataDir, "packs"))).toEqual([]);
  expect(fs.readdirSync(path.join(dataDir, "materials"))).toEqual([]);
  // the M1b seed is still there
  expect(
    (await get(app, "/api/calendar/days?from=2026-11-20&to=2026-11-20")).body,
  ).toHaveLength(1);
  const unknown = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state: "m9" }),
  });
  expect(unknown.status).toBe(422);
});

const tick = (app: App, unitId: string, checked = true) =>
  send(app, "PUT", `/api/packs/${COURSE}/draft/checked`, { unitId, checked });
const fixedDraft = () => ({ ...syntheticPack(), courseId: COURSE });

test("a direct lock of a mapped draft whose units are not checked is refused with 409 and the unit codes", async () => {
  const { app } = await planner("m2-draft-pack");
  await send(app, "PUT", `/api/packs/${COURSE}/draft`, fixedDraft());
  const refused = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("pack-unchecked");
  expect(refused.body.error.message).toBe("Units not checked yet: U1.");
  expect((await get(app, `/api/packs/${COURSE}`)).body.locked).toBeNull();
  // out-of-scope units (U2) are not asked for; ticking U1 is enough
  expect((await tick(app, "u1")).status).toBe(200);
  expect((await send(app, "POST", `/api/packs/${COURSE}/lock`)).status).toBe(
    200,
  );
});

test("editing a link under a ticked unit clears its tick, and lock is refused until it is checked again", async () => {
  const { app } = await planner("m2-draft-pack");
  await tick(app, "u1");
  const put = await send(
    app,
    "PUT",
    `/api/packs/${COURSE}/draft`,
    fixedDraft(),
  );
  expect(put.status).toBe(200);
  const review = (await get(app, `/api/packs/${COURSE}`)).body.review;
  expect(review.checkedUnits).toEqual([]);
  const refused = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(refused.status).toBe(409);
  expect(refused.body.error.message).toBe("Units not checked yet: U1.");
});

test("saving a draft with nothing changed in a ticked unit keeps its tick, and a change in another unit does not touch it", async () => {
  const { app } = await planner("m2-draft-pack");
  await tick(app, "u1");
  await tick(app, "u2");
  const stored = (await get(app, `/api/packs/${COURSE}`)).body.draft;
  await send(app, "PUT", `/api/packs/${COURSE}/draft`, stored);
  const ticks = async () =>
    (await get(app, `/api/packs/${COURSE}`)).body.review.checkedUnits.sort();
  expect(await ticks()).toEqual(["u1", "u2"]);
  const renamed = {
    ...stored,
    specPoints: stored.specPoints.map((p: Json) =>
      p.id === "sp7" ? { ...p, title: "Corrected" } : p,
    ),
  };
  await send(app, "PUT", `/api/packs/${COURSE}/draft`, renamed);
  expect(await ticks()).toEqual(["u1"]);
});

test("an unlinked point is still a 422, even when every unit is checked", async () => {
  const { app } = await planner("m2-draft-pack");
  await tick(app, "u1");
  const refused = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(refused.status).toBe(422);
  expect(refused.body.error.code).toBe("pack-not-ready");
});

test("ticking a unit is stored beside the draft and comes back; unticking removes it", async () => {
  const { app } = await planner("m2-draft-pack");
  expect((await tick(app, "u1")).body.checkedUnits).toEqual(["u1"]);
  const read = (await get(app, `/api/packs/${COURSE}`)).body.review;
  expect(read.checkedUnits).toEqual(["u1"]);
  // the notes written beside the draft are kept
  expect(read.linkReasons).toHaveLength(1);
  expect((await tick(app, "u1")).body.checkedUnits).toEqual(["u1"]);
  expect((await tick(app, "u1", false)).body.checkedUnits).toEqual([]);
});

test("a check for a unit the pack does not have, or for a locked pack, is refused", async () => {
  const { app } = await planner("m2-draft-pack");
  const unknown = await tick(app, "nope");
  expect(unknown.status).toBe(422);
  expect(unknown.body.error.message).toBe("This pack has no unit nope.");
  const locked = await planner("m2-no-positions");
  const refused = await tick(locked.app, "u1");
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("pack-locked");
});

test("a draft that differs from the locked pack is reported, can be ticked and locked again, and replaces the locked pack", async () => {
  const { app } = await planner("m2-no-positions");
  const read = async () => (await get(app, `/api/packs/${COURSE}`)).body;
  // the draft kept at lock time is the locked pack: nothing to lock again
  expect((await read()).unlockedChanges).toBe(false);
  const locked = (await read()).locked;
  const corrected = {
    ...fixedDraft(),
    specPoints: locked.specPoints.map((p: Json) =>
      p.id === "sp2" ? { ...p, title: "Corrected" } : p,
    ),
  };
  expect(
    (await send(app, "PUT", `/api/packs/${COURSE}/draft`, corrected)).status,
  ).toBe(200);
  expect((await read()).unlockedChanges).toBe(true);
  // the locked pack is still the one she locked
  expect((await read()).locked.hash).toBe(locked.hash);
  expect((await tick(app, "u1")).status).toBe(200);
  const again = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(again.status).toBe(200);
  expect(again.body.hash).not.toBe(locked.hash);
  const after = await read();
  expect(after.locked.hash).toBe(again.body.hash);
  expect(after.unlockedChanges).toBe(false);
});

test("lock refuses a chapter filed under a unit its spec points are not in, in one sentence", async () => {
  const { app } = await planner("m2-no-positions");
  const stored = (await get(app, `/api/packs/${COURSE}`)).body.locked;
  const wrong = {
    ...stored,
    chapters: stored.chapters.map((c: Json) =>
      c.id === "ch1" ? { ...c, unitId: "u2" } : c,
    ),
  };
  await send(app, "PUT", `/api/packs/${COURSE}/draft`, wrong);
  await tick(app, "u1");
  const refused = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(refused.status).toBe(422);
  expect(refused.body.error.issues).toEqual([
    "Chapter ch1 is filed under unit U2, but the spec points it links to are in unit U1.",
  ]);
});

test("a role that may not edit the scheme of work cannot tick a unit", async () => {
  const app = await buildTestApp({}, undefined, undefined, { role: "student" });
  const res = await app.request(`/api/packs/${COURSE}/draft/checked`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ unitId: "u1", checked: true }),
  });
  expect(res.status).toBe(403);
});

test("a draft pack comes with the AI's reasons and doubts, and a locked-only course with none", async () => {
  const draft = await planner("m2-draft-pack");
  const { review } = (await get(draft.app, `/api/packs/${COURSE}`)).body;
  expect(review.linkReasons).toContainEqual(
    expect.objectContaining({ chapterNumber: "1", specPointId: "sp1" }),
  );
  expect(review.unsure).toHaveLength(1);
  expect(review.meta).toMatchObject({ provider: "fake", model: "fake" });
  const locked = await planner("m2-no-positions");
  expect(
    (await get(locked.app, `/api/packs/${COURSE}`)).body.review,
  ).toBeNull();
});

test("the pack hash is async and the lock route awaits it", async () => {
  const { app } = await planner("m2-draft-pack");
  const packs = (await get(app, `/api/packs/${COURSE}`)).body;
  expect(packs.locked).toBeNull();
  expect(packs.draft.courseId).toBe(COURSE);
  const refused = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(refused.status).toBe(422);
  expect(refused.body.error.issues).toEqual([
    "Spec point 1.5 (Invented point 5) is linked to no chapter.",
  ]);
  const fixed = { ...syntheticPack(), courseId: COURSE };
  expect(
    (await send(app, "PUT", `/api/packs/${COURSE}/draft`, fixed)).status,
  ).toBe(200);
  await tick(app, "u1");
  const locked = await send(app, "POST", `/api/packs/${COURSE}/lock`);
  expect(locked.status).toBe(200);
  expect(locked.body.hash).toBe(await packHash(fixed));
  expect(locked.body.lockedAt).toBe("2026-11-24T10:00:00.000Z");
  expect((await get(app, `/api/packs/${COURSE}`)).body.locked).toEqual(
    locked.body,
  );
  expect(
    (await get(app, "/api/courses")).body.find((c: Json) => c.id === COURSE)
      .pack,
  ).toBe("locked");
});

test("the fit rule is one function: GET /api/scheme totals equal fitFor on GET /api/plans/{courseId}/inputs", async () => {
  const { app } = await planner("m2-planned");
  const same = async () => {
    const inputs = (await get(app, `/api/plans/${COURSE}/inputs`))
      .body as PlanInputs;
    const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
    const fits = fitFor(inputs);
    expect(fits.map((f) => f.groupId)).toEqual(GROUPS);
    for (const f of fits) {
      expect(scheme.totals[f.groupId]).toEqual({
        lessonsLeft: f.lessonsLeft,
        fits: f.fits,
        over: f.over,
        continuesAfter: false,
      });
      expect(scheme.slotsLeft[f.groupId]).toBe(f.slotsLeft);
    }
    return fits;
  };
  expect((await same()).every((f) => f.fits)).toBe(true);
  const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
  await send(app, "PUT", `/api/scheme/${COURSE}`, {
    items: scheme.items.map((i: Json) =>
      i.id === "ch4" ? { ...i, lessons: 200 } : i,
    ),
    overrides: [],
  });
  expect((await same()).every((f) => f.over > 0)).toBe(true);
});

test("a re-plan is named after the pinned today, never the machine's clock or the time of day, and is stored under that name", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-plans-"));
  dirs.push(dataDir);
  // the clock says late on 24 November; today is pinned to 20 November
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true },
    undefined,
    "2026-11-24T23:30:00Z",
  );
  const reset = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state: "m2-planned" }),
  });
  expect(reset.status).toBe(200);
  const p = await propose(app);
  expect(p.label).toBe("Re-plan on 2026-11-20");
  expect((await accept(app, p)).status).toBe(200);
  expect((await status(app)).head.label).toBe("Re-plan on 2026-11-20");
});

test("a proposal on a course with no positions says positions are needed", async () => {
  // 422, not an empty plan
  const { app } = await planner("m2-no-positions");
  const res = await send(app, "POST", `/api/plans/${COURSE}/proposals`);
  expect(res.status).toBe(422);
  expect(res.body.error.code).toBe("positions-needed");
  expect(res.body.error.message).toBe(
    "Say where each group is in the scheme before planning: 13 1, 13 3, 13 5.",
  );
});

/** Stores the scheme with `counts` changed (by item id), and `overrides`. */
async function withCounts(
  app: App,
  counts: Record<string, number>,
  overrides: unknown[] = [],
) {
  const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
  const saved = await send(app, "PUT", `/api/scheme/${COURSE}`, {
    items: scheme.items.map((i: Json) =>
      i.id in counts ? { ...i, lessons: counts[i.id] } : i,
    ),
    overrides,
  });
  expect(saved.status).toBe(200);
}

test("a course with a topic at 0 lessons cannot be planned, and the answer names the topics", async () => {
  const { app } = await planner("m2-planned");
  await withCounts(app, { ch2: 0, ch4: 0 });
  const res = await send(app, "POST", `/api/plans/${COURSE}/proposals`);
  expect(res.status).toBe(422);
  expect(res.body.error).toMatchObject({
    code: "counts-needed",
    message:
      "Give these topics a number of lessons before planning: Supply, Prices.",
  });
});

test("a topic at 0 that a group teaches for some lessons of its own can be planned", async () => {
  const { app } = await planner("m2-planned");
  await withCounts(app, { ch4: 0 }, [
    { groupId: "13 1", itemId: "ch4", lessons: 2 },
  ]);
  expect(
    (await send(app, "POST", `/api/plans/${COURSE}/proposals`)).status,
  ).toBe(200);
  // a group's own 0 does not count as a number of lessons
  await withCounts(app, { ch4: 0 }, [
    { groupId: "13 1", itemId: "ch4", lessons: 0 },
  ]);
  expect(
    (await send(app, "POST", `/api/plans/${COURSE}/proposals`)).status,
  ).toBe(422);
});

test("a change cannot be previewed on a course with a topic at 0 lessons, and the answer names the topics", async () => {
  const { app } = await planner("m2-planned");
  await withCounts(app, { ch3: 0 });
  const res = await send(app, "POST", "/api/changes/preview", {
    kind: "add-disruption",
    input: {
      scope: "groups",
      groupIds: ["13 3"],
      from: "2026-12-03",
      to: "2026-12-03",
      periods: [3],
      reason: "Closure",
    },
    coverChoices: [],
  });
  expect(res.status).toBe(422);
  expect(res.body.error).toMatchObject({
    code: "counts-needed",
    message: "Give these topics a number of lessons before planning: Markets.",
  });
});

test("a scheme with a negative or repeated group count, an unknown item or a part-minute length is refused with reasons", async () => {
  const { app } = await planner("m2-no-positions");
  const items = syntheticScheme(COURSE);
  const put = (body: unknown) =>
    send(app, "PUT", `/api/scheme/${COURSE}`, body);
  const refused = await put({
    items,
    overrides: [
      { groupId: "13 1", itemId: "ch2", lessons: -1 },
      { groupId: "13 3", itemId: "ch2", lessons: 5 },
      { groupId: "13 3", itemId: "ch2", lessons: 6 },
      { groupId: "13 5", itemId: "ch9", lessons: 2 },
      { groupId: "11D", itemId: "ch1", lessons: 2 },
    ],
  });
  expect(refused.status).toBe(422);
  expect(refused.body.error.code).toBe("invalid-scheme");
  expect(refused.body.error.issues).toEqual([
    '13 1 has a negative number of lessons for "ch2" (-1).',
    '13 3 has two counts for "ch2".',
    '13 5 has a count for "ch9", and there is no such item.',
    "11D is not a group of this course.",
  ]);
  const halfMinute = items.map((i) =>
    i.assessment
      ? { ...i, assessment: { ...i.assessment, durationMinutes: 22.5 } }
      : i,
  );
  const fraction = await put({ items: halfMinute, overrides: [] });
  expect(fraction.status).toBe(422);
  expect(fraction.body.error.message).toMatch(/durationMinutes/);
  expect((await get(app, `/api/scheme/${COURSE}`)).body.items).toEqual(items);
  expect(
    (
      await put({
        items,
        overrides: [{ groupId: "13 3", itemId: "ch2", lessons: 5 }],
      })
    ).status,
  ).toBe(200);
  expect((await get(app, `/api/scheme/${COURSE}`)).body.overrides).toEqual([
    { groupId: "13 3", itemId: "ch2", lessons: 5 },
  ]);
});

test("every course-scoped route answers 404 for a course that does not exist", async () => {
  const { app } = await planner("m2-planned");
  const calls: [string, string, unknown?][] = [
    ["PUT", "/api/courses/nope", { revisionWeeks: 1 }],
    ["GET", "/api/packs/nope"],
    ["PUT", "/api/packs/nope/draft", { ...syntheticPack(), courseId: "nope" }],
    ["POST", "/api/packs/nope/lock"],
    ["GET", "/api/scheme/nope"],
    ["PUT", "/api/scheme/nope", { items: [], overrides: [] }],
    ["GET", "/api/positions/nope"],
    ["PUT", "/api/positions/nope", { positions: [] }],
    ["GET", "/api/plans/nope"],
    ["GET", "/api/plans/nope/inputs"],
    ["POST", "/api/plans/nope/proposals"],
    [
      "POST",
      "/api/plans/nope/accept",
      { baseRevisionId: "r:any", candidateKey: "k" },
    ],
    [
      "POST",
      "/api/plans/nope/accept",
      { baseRevisionId: null, candidateKey: "k" },
    ],
    ["POST", "/api/plans/nope/undo", { baseRevisionId: "r:any" }],
    ["POST", "/api/plans/nope/redo", { revisionId: "r:any" }],
  ];
  const answers: string[] = [];
  for (const [method, url, body] of calls) {
    const res = await send(app, method, url, body);
    answers.push(`${method} ${url} ${res.status} ${res.body.error?.code}`);
  }
  expect(answers).toEqual(
    calls.map(([method, url]) => `${method} ${url} 404 not-found`),
  );
});

test("a pack file that cannot be read is reported in a sentence, not as a server error", async () => {
  const { app, dataDir } = await planner("m2-planned");
  fs.writeFileSync(
    path.join(dataDir, "packs", `${COURSE}.draft.json`),
    "{ not json",
  );
  const packs = await get(app, `/api/packs/${COURSE}`);
  expect(packs.status).toBe(422);
  expect(packs.body.error).toEqual({
    code: "pack-unreadable",
    message: `The pack file could not be read: ${COURSE}.draft.json is not JSON.`,
  });
  fs.writeFileSync(
    path.join(dataDir, "packs", `${COURSE}.draft.json`),
    JSON.stringify({ ...syntheticPack(), courseId: COURSE, units: "none" }),
  );
  const notAPack = await get(app, `/api/packs/${COURSE}`);
  expect(notAPack.status).toBe(422);
  expect(notAPack.body.error.message).toBe(
    `The pack file could not be read: ${COURSE}.draft.json, units: Invalid input: expected array, received string.`,
  );
});

test("a cancellation saved directly leaves the head as it is; the status lists its stranded lessons, spare lessons left out", async () => {
  const { app } = await planner("m2-planned");
  const before = await status(app);
  expect(before.stranded).toEqual([]);
  // 13 3 on 26 November: period 3 holds ch3#4, period 4 a spare lesson
  const saved = await send(app, "POST", "/api/disruptions", {
    scope: "groups",
    groupIds: ["13 3"],
    from: "2026-11-26",
    to: "2026-11-26",
    periods: null,
    reason: "Trip",
  });
  expect(saved.status).toBe(201);
  const after = await status(app);
  expect(after.head.id).toBe(before.head.id);
  expect(after.upToDate).toBe(false);
  expect(after.stranded).toEqual([
    {
      groupId: "13 3",
      lessonId: "ch3#4",
      slotKey: "13 3|2026-11-26|3",
      state: "planned",
      pinned: false,
      mergedInto: null,
      viaCover: false,
    },
  ]);
  // accepting the new plan leaves nothing stranded
  expect((await accept(app, await propose(app))).status).toBe(200);
  expect((await status(app)).stranded).toEqual([]);
});

test("a head lesson whose slot is gone from the timetable is listed in the status and first in the proposal", async () => {
  const { app } = await planner("m2-planned");
  expect((await status(app)).withoutSlot).toEqual([]);
  // she takes 13 1's Week 2 Monday period 5 out of the timetable
  const timetable = (await get(app, "/api/timetable")).body;
  const version = timetable.versions[0];
  const entries = version.entries.filter(
    (e: Json) =>
      !(
        e.groupId === "13 1" &&
        e.week === "W2" &&
        e.weekday === 1 &&
        e.period === 5
      ),
  );
  expect(entries.length).toBe(version.entries.length - 1);
  const saved = await send(app, "PUT", `/api/timetable/${version.id}`, {
    entries,
    duties: version.duties,
  });
  expect(saved.status).toBe(200);
  const after = await status(app);
  expect(after.upToDate).toBe(false);
  // spare lessons on later Week 2 Mondays lose their slot too, but they are not lessons she must teach
  expect(after.withoutSlot).toEqual([
    {
      groupId: "13 1",
      id: "ch3#3",
      kind: "lesson",
      slotKey: "13 1|2026-11-23|5",
    },
  ]);
  const p = await propose(app);
  expect(p.diff.entries[0]).toMatchObject({
    groupId: "13 1",
    lessonId: "ch3#3",
    from: "13 1|2026-11-23|5",
    hitByDisruption: true,
    slotGone: true,
  });
});
