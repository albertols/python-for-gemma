import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHANGE_LOG_NOTE, type PlanChange } from "@planner/domain";
import { buildSyntheticWorkbook, syntheticSpecPdf } from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { ApiError } from "../errors.ts";
import {
  buildTestApp,
  fakeGateway,
  SYNTHETIC_FILE,
  SYNTHETIC_SPEC_PATH,
  seededRepos,
} from "../test-support.ts";
import { previewPlanChange } from "./preview-change.ts";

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

/** A planner reset to `m2-planned` on a temporary data folder, today 20 November 2026. */
async function planner(files?: Record<string, Uint8Array>) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-changes-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true },
    files ? fakeGateway(files) : undefined,
  );
  const res = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state: "m2-planned" }),
  });
  expect(res.status).toBe(200);
  return app;
}

const status = async (app: App) =>
  (await get(app, `/api/plans/${COURSE}`)).body;
const preview = (app: App, change: unknown) =>
  send(app, "POST", "/api/changes/preview", change);
const apply = (
  app: App,
  change: unknown,
  mode: "apply" | "record-only",
  proposals: Json[] = [],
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

/** She is away Tuesday 24 to Thursday 26 November 2026, with cover. */
const absence = (coverChoices: Json[] = []) => ({
  kind: "add-disruption",
  input: {
    scope: "teacher",
    from: "2026-11-24",
    to: "2026-11-26",
    periods: null,
    effect: "cover",
    reason: "Absent",
  },
  coverChoices,
});
/** Her Year 13 lessons in those days: five lessons and a spare lesson (13 3, 26 Nov P4). */
const ABSENCE_SLOTS = [
  "13 5|2026-11-24|2",
  "13 3|2026-11-24|5",
  "13 1|2026-11-25|2",
  "13 3|2026-11-26|3",
  "13 5|2026-11-26|6",
];

test("a preview stores nothing", async () => {
  const app = await planner();
  const before = await status(app);
  const inputs = (await get(app, `/api/plans/${COURSE}/inputs`)).body;
  const p = await preview(
    app,
    absence([
      { slotKey: "13 1|2026-11-25|2", choice: "lost", swapLessonId: null },
    ]),
  );
  expect(p.status).toBe(200);
  expect(p.body.proposals).toHaveLength(1);
  expect(p.body.proposals[0].candidateKey).toMatch(/^[0-9a-f]{64}$/);
  expect(p.body.affected.map((a: Json) => a.slotKey)).toEqual(ABSENCE_SLOTS);
  // 13 1 losing its lesson holds back the lesson the others had brought forward
  // into 26 November, so each keeps one lesson under cover
  expect(p.body.teacherLedLost).toEqual({ "13 3": 1, "13 5": 1 });
  expect(p.body.corrections).toBe(0);
  expect((await get(app, "/api/disruptions")).body).toEqual([]);
  expect(await status(app)).toEqual(before);
  expect((await get(app, `/api/plans/${COURSE}/inputs`)).body).toEqual(inputs);
});

test("record and apply stores the disruption and the new revisions together", async () => {
  const app = await planner();
  const before = await status(app);
  const p = (await preview(app, absence())).body;
  const res = await apply(app, absence(), "apply", p.proposals);
  expect(res.status).toBe(200);
  expect(res.body.accepted).toEqual([
    { planId: COURSE, revisionId: expect.stringMatching(/^r:/) },
  ]);
  const stored = (await get(app, "/api/disruptions")).body;
  expect(stored).toMatchObject([
    {
      scope: { kind: "teacher" },
      from: "2026-11-24",
      to: "2026-11-26",
      effect: "cover",
      reason: "Absent",
      source: "teacher",
    },
  ]);
  const now = await status(app);
  expect(now.head.parentId).toBe(before.head.id);
  expect(now.head.label).toBe("Absent 2026-11-24 to 2026-11-26");
  expect(now.head.snapshot).toEqual(p.proposals[0].candidate);
  expect(now.upToDate).toBe(true);
  expect(now.stranded).toEqual([]);
});

test("record only stores the disruption; heads do not change; the plans report stranded lessons", async () => {
  const app = await planner();
  const before = await status(app);
  const res = await apply(app, absence(), "record-only");
  expect(res.status).toBe(200);
  expect(res.body.accepted).toEqual([]);
  expect((await get(app, "/api/disruptions")).body).toHaveLength(1);
  const now = await status(app);
  expect(now.head).toEqual(before.head);
  expect(now.upToDate).toBe(false);
  // the spare lesson on 26 November is not a lesson to teach, so five, not six
  expect(now.stranded.map((p: Json) => p.slotKey)).toEqual(ABSENCE_SLOTS);
});

test("record only refuses proposals to accept", async () => {
  const app = await planner();
  const p = (await preview(app, absence())).body;
  const res = await apply(app, absence(), "record-only", p.proposals);
  expect(res.status).toBe(422);
  expect((await get(app, "/api/disruptions")).body).toEqual([]);
});

test("a stale proposal stores nothing, not even the disruption", async () => {
  // change the scheme between preview and apply: 409; GET /api/disruptions is empty
  const app = await planner();
  const head = (await status(app)).head;
  const p = (await preview(app, absence())).body;
  const scheme = (await get(app, `/api/scheme/${COURSE}`)).body;
  const items = scheme.items.map((i: Json) =>
    i.id === "ch4" ? { ...i, lessons: 3 } : i,
  );
  expect(
    (await send(app, "PUT", `/api/scheme/${COURSE}`, { items, overrides: [] }))
      .status,
  ).toBe(200);
  const res = await apply(app, absence(), "apply", p.proposals);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("stale-proposal");
  expect((await get(app, "/api/disruptions")).body).toEqual([]);
  expect((await status(app)).head).toEqual(head);
});

test("undo after apply returns the plan to its parent and keeps the disruption, so the lessons are stranded again", async () => {
  const app = await planner();
  const before = await status(app);
  const p = (await preview(app, absence())).body;
  expect((await apply(app, absence(), "apply", p.proposals)).status).toBe(200);
  const applied = (await status(app)).head;
  expect(
    (
      await send(app, "POST", `/api/plans/${COURSE}/undo`, {
        baseRevisionId: applied.id,
      })
    ).status,
  ).toBe(200);
  const now = await status(app);
  expect(now.head).toEqual(before.head);
  expect((await get(app, "/api/disruptions")).body).toHaveLength(1);
  expect(now.stranded.map((x: Json) => x.slotKey)).toEqual(ABSENCE_SLOTS);
});

test("deciding later and then choosing: set-cover-choices previews and applies like any change", async () => {
  const app = await planner();
  expect((await apply(app, absence(), "record-only")).status).toBe(200);
  const head = (await status(app)).head;
  const choose = {
    kind: "set-cover-choices",
    coverChoices: [
      { slotKey: "13 1|2026-11-25|2", choice: "lost", swapLessonId: null },
    ],
  };
  const p = (await preview(app, choose)).body;
  expect(p.proposals).toHaveLength(1);
  expect(p.affected.map((a: Json) => a.slotKey)).toEqual(["13 1|2026-11-25|2"]);
  // against the plan she is on, which has no cover yet; 13 1's lost lesson holds
  // back the lesson 13 3 and 13 5 had brought forward
  expect(p.teacherLedLost).toEqual({ "13 3": 1, "13 5": 1 });
  const res = await apply(app, choose, "apply", p.proposals);
  expect(res.status).toBe(200);
  const now = await status(app);
  expect(now.head.parentId).toBe(head.id);
  expect(now.head.snapshot).toEqual(p.proposals[0].candidate);
  expect(now.stranded).toEqual([]);
  expect(now.upToDate).toBe(true);
  const inputs = (await get(app, `/api/plans/${COURSE}/inputs`)).body;
  expect(inputs.coverChoices).toEqual(choose.coverChoices);
});

test("one slot has one cover choice: the last one given wins, and a later choice replaces it", async () => {
  const app = await planner();
  const slotKey = "13 3|2026-11-24|5";
  const twice = absence([
    { slotKey, choice: "lost", swapLessonId: null },
    { slotKey, choice: "swap", swapLessonId: "ch4#1" },
  ]);
  expect((await apply(app, twice, "record-only")).status).toBe(200);
  const inputsOf = async () =>
    (await get(app, `/api/plans/${COURSE}/inputs`)).body.coverChoices;
  expect(await inputsOf()).toEqual([
    { slotKey, choice: "swap", swapLessonId: "ch4#1" },
  ]);
  const keep = {
    kind: "set-cover-choices",
    coverChoices: [
      { slotKey, choice: "keep", swapLessonId: null },
      { slotKey: "13 5|2026-11-24|2", choice: "lost", swapLessonId: null },
    ],
  };
  expect((await apply(app, keep, "record-only")).status).toBe(200);
  expect(await inputsOf()).toEqual([
    { slotKey, choice: "keep", swapLessonId: null },
    { slotKey: "13 5|2026-11-24|2", choice: "lost", swapLessonId: null },
  ]);
});

test("an absence entered for last week writes its cover entries in both modes, and the preview counts them", async () => {
  const app = await planner();
  const lastWeek = {
    ...absence(),
    input: { ...absence().input, from: "2026-11-17", to: "2026-11-18" },
  };
  const p = (await preview(app, lastWeek)).body;
  // only history changes: nothing to re-plan
  expect(p.proposals).toEqual([]);
  const past = p.affected.filter((a: Json) => !a.lessonId.startsWith("flex:"));
  expect(p.corrections).toBe(past.length);
  expect(p.corrections).toBeGreaterThan(0);
  expect((await apply(app, lastWeek, "record-only")).status).toBe(200);
  const week = (
    await get(app, "/api/placements?from=2026-11-17&to=2026-11-18")
  ).body.placements.filter((x: Json) =>
    p.affected.some(
      (a: Json) => a.groupId === x.groupId && a.lessonId === x.lessonId,
    ),
  );
  expect(week).toHaveLength(p.corrections);
  for (const x of week) expect(x.state).toBe("cover");
});

/** Her absence last week, Tuesday 17 and Wednesday 18 November 2026 (today is 20 November). */
const lastWeek = (coverChoices: Json[] = []) => ({
  ...absence(coverChoices),
  input: { ...absence().input, from: "2026-11-17", to: "2026-11-18" },
});
/** The board's state of each lesson the preview named, on 17 and 18 November. */
const statesOf = async (app: App, affected: Json[]) =>
  Object.fromEntries(
    (
      await get(app, "/api/placements?from=2026-11-17&to=2026-11-18")
    ).body.placements
      .filter((x: Json) =>
        affected.some(
          (a: Json) =>
            a.groupId === x.groupId &&
            a.lessonId === x.lessonId &&
            a.slotKey === x.slotKey,
        ),
      )
      .map((x: Json) => [x.slotKey, x.state]),
  );
const LOST_13_1 = "13 1|2026-11-18|2";

test("deciding later on a past absence, then marking a lesson lost: the planner's cover entry becomes a skip and the lesson is taught again", async () => {
  const app = await planner();
  const recorded = (await preview(app, lastWeek())).body;
  expect(recorded.affected.map((a: Json) => a.slotKey)).toContain(LOST_13_1);
  expect((await apply(app, lastWeek(), "record-only")).status).toBe(200);
  const lesson = recorded.affected.find((a: Json) => a.slotKey === LOST_13_1);
  const choose = {
    kind: "set-cover-choices",
    coverChoices: [{ slotKey: LOST_13_1, choice: "lost", swapLessonId: null }],
  };
  const p = (await preview(app, choose)).body;
  expect(p.corrections).toBe(1);
  expect(p.logChanges).toEqual([
    expect.objectContaining({
      groupId: "13 1",
      lessonId: lesson.lessonId,
      slotKey: LOST_13_1,
      outcome: "skipped",
      note: CHANGE_LOG_NOTE,
    }),
  ]);
  expect(p.proposals).toHaveLength(1);
  const res = await apply(app, choose, "apply", p.proposals);
  expect(res.status).toBe(200);
  expect(res.body.corrections).toBe(1);
  const now = await status(app);
  expect(now.head.snapshot).toEqual(p.proposals[0].candidate);
  const states = now.head.snapshot.placements
    .filter((x: Json) => x.groupId === "13 1" && x.lessonId === lesson.lessonId)
    .map((x: Json) => x.state)
    .sort();
  expect(states).toEqual(["planned", "skipped"]);
  expect((await statesOf(app, [lesson]))[LOST_13_1]).toBe("skipped");
});

test("a proposal that rests on the log entries a change writes is accepted with the preview's key", async () => {
  // a past absence with 13 1's lesson lost: the skip is written in the same transaction as the accept
  const app = await planner();
  const change = lastWeek([
    { slotKey: LOST_13_1, choice: "lost", swapLessonId: null },
  ]);
  const p = (await preview(app, change)).body;
  expect(p.proposals).toHaveLength(1);
  expect(p.logChanges.map((e: Json) => e.outcome)).toContain("skipped");
  const res = await apply(app, change, "apply", p.proposals);
  expect(res.status).toBe(200);
  expect(res.body.corrections).toBe(p.corrections);
  expect((await status(app)).head.snapshot).toEqual(p.proposals[0].candidate);
});

test("removing a past absence deletes the planner's entries, so the lessons are assumed again, and keeps a lesson she confirmed herself", async () => {
  const app = await planner();
  const p = (await preview(app, lastWeek())).body;
  const [mine, ...rest] = p.affected;
  // she confirms one of them in the check-in first
  expect(
    (
      await send(app, "POST", "/api/checkin", {
        entries: [
          {
            groupId: mine.groupId,
            lessonId: mine.lessonId,
            outcome: "taught",
            note: null,
          },
        ],
      })
    ).status,
  ).toBe(200);
  expect((await apply(app, lastWeek(), "record-only")).status).toBe(200);
  const recorded = await statesOf(app, p.affected);
  expect(recorded[mine.slotKey]).toBe("taught");
  for (const a of rest) expect(recorded[a.slotKey]).toBe("cover");
  const [row] = (await get(app, "/api/disruptions")).body;
  const remove = { kind: "remove-disruption", batchId: row.batchId };
  const back = (await preview(app, remove)).body;
  expect(back.corrections).toBe(rest.length);
  expect(back.logChanges.map((e: Json) => [e.slotKey, e.outcome])).toEqual(
    rest.map((a: Json) => [a.slotKey, "assumed"]),
  );
  const res = await apply(app, remove, "record-only");
  expect(res.status).toBe(200);
  expect(res.body.corrections).toBe(rest.length);
  const after = await statesOf(app, p.affected);
  expect(after[mine.slotKey]).toBe("taught");
  for (const a of rest) expect(after[a.slotKey]).toBe("assumed");
});

test("the direct route records a past absence with the same entries as record only, and its removal deletes them", async () => {
  const app = await planner();
  const p = (await preview(app, lastWeek())).body;
  const saved = await send(app, "POST", "/api/disruptions", lastWeek().input);
  expect(saved.status).toBe(201);
  const recorded = await statesOf(app, p.affected);
  expect(Object.values(recorded)).toHaveLength(p.affected.length);
  for (const a of p.affected) expect(recorded[a.slotKey]).toBe("cover");
  const removed = await send(
    app,
    "DELETE",
    `/api/disruptions/batch/${saved.body[0].batchId}`,
  );
  expect(removed.status).toBe(200);
  expect(removed.body).toEqual({ removed: 1 });
  for (const a of p.affected)
    expect((await statesOf(app, p.affected))[a.slotKey]).toBe("assumed");
});

test("her own check-in note may not be the planner's note", async () => {
  const app = await planner();
  const [week] = (await get(app, "/api/checkin")).body.weeks;
  const [lesson] = week.lessons;
  const res = await send(app, "POST", "/api/checkin", {
    entries: [
      {
        groupId: lesson.groupId,
        lessonId: lesson.lessonId,
        outcome: "taught",
        note: CHANGE_LOG_NOTE,
      },
    ],
  });
  expect(res.status).toBe(422);
  expect(res.body.error.issues).toEqual([
    `The note for ${lesson.groupId} ${lesson.lessonId} is the planner's own wording. Write it in your own words.`,
  ]);
});

test("cover goes only with her own absence, and the direct route takes her absence too", async () => {
  const app = await planner();
  const groupCover = await preview(app, {
    kind: "add-disruption",
    input: {
      scope: "groups",
      groupIds: ["13 1"],
      from: "2026-11-25",
      to: "2026-11-25",
      periods: null,
      effect: "cover",
      reason: "Away",
    },
    coverChoices: [],
  });
  expect(groupCover.status).toBe(422);
  expect(groupCover.body.error.code).toBe("cover-needs-teacher");
  const direct = await send(app, "POST", "/api/disruptions", absence().input);
  expect(direct.status).toBe(201);
  expect(direct.body).toMatchObject([
    { scope: { kind: "teacher" }, effect: "cover" },
  ]);
  const now = await status(app);
  expect(now.upToDate).toBe(false);
  expect(now.stranded.map((x: Json) => x.slotKey)).toEqual(ABSENCE_SLOTS);
});

test("removing a disruption previews the lessons moving back and is applied by its batch", async () => {
  const app = await planner();
  const p = (await preview(app, absence())).body;
  expect((await apply(app, absence(), "apply", p.proposals)).status).toBe(200);
  const [row] = (await get(app, "/api/disruptions")).body;
  const remove = { kind: "remove-disruption", batchId: row.batchId };
  const back = (await preview(app, remove)).body;
  expect(back.proposals).toHaveLength(1);
  expect(back.teacherLedLost).toEqual({ "13 1": -1, "13 3": -2, "13 5": -2 });
  expect((await apply(app, remove, "apply", back.proposals)).status).toBe(200);
  expect((await get(app, "/api/disruptions")).body).toEqual([]);
  expect((await status(app)).upToDate).toBe(true);
  const missing = await preview(app, remove);
  expect(missing.status).toBe(404);
});

test("confirming a calendar event with a plan previews it first", async () => {
  // in m2-planned the Year 13 mock week holds only spare lessons: the proposal moves no lesson
  const app = await planner();
  const confirm = {
    kind: "classify-events",
    classifications: [
      {
        id: "m1",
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
      },
    ],
  };
  const p = (await preview(app, confirm)).body;
  expect(p.proposals).toHaveLength(1);
  expect(p.proposals[0].diff.entries).toEqual([]);
  const res = await apply(app, confirm, "apply", p.proposals);
  expect(res.status).toBe(200);
  const events = (await get(app, "/api/events")).body;
  const mocks = events.find(
    (e: Json) => e.wordingKey === "mock exams" && e.yearGroup === 13,
  );
  expect(mocks.classifications).toMatchObject([
    { id: "m1", decision: "cancels", provenance: "teacher" },
  ]);
  expect((await status(app)).upToDate).toBe(true);
});

test("a decision is previewed and stored for its course", async () => {
  const app = await planner();
  const homework = {
    kind: "decisions",
    courseId: COURSE,
    homework: [{ groupId: "13 3", lessonId: "ch4#2" }],
  };
  const p = (await preview(app, homework)).body;
  expect(p.proposals).toHaveLength(1);
  expect(p.proposals[0].diff.entries).toContainEqual(
    expect.objectContaining({
      groupId: "13 3",
      lessonId: "ch4#2",
      change: "state",
      toState: "homework",
    }),
  );
  expect((await apply(app, homework, "apply", p.proposals)).status).toBe(200);
  const inputs = (await get(app, `/api/plans/${COURSE}/inputs`)).body;
  expect(inputs.homework).toEqual(homework.homework);
  const elsewhere = await preview(app, {
    kind: "decisions",
    courseId: COURSE,
    homework: [{ groupId: "11D", lessonId: "ch4#2" }],
  });
  expect(elsewhere.status).toBe(422);
});

test("a preview or apply of a disruption needs the report calendar as well as the lesson plans", async () => {
  const { repos, packs, dataDir } = await seededRepos("m2-planned");
  dirs.push(dataDir);
  const hod = { role: "head-of-department" as const };
  const change: PlanChange = {
    kind: "add-disruption",
    input: absence().input as Json,
    coverChoices: [],
  };
  expect(() =>
    previewPlanChange(repos, packs, hod, change, "2026-11-20", new Date()),
  ).toThrow(ApiError);
  try {
    previewPlanChange(repos, packs, hod, change, "2026-11-20", new Date());
  } catch (err) {
    expect((err as ApiError).status).toBe(403);
  }
  // a decision is the lesson plans' alone: the route's guard checks that
  const decision: PlanChange = {
    kind: "decisions",
    courseId: COURSE,
    homework: [],
  };
  expect(
    previewPlanChange(repos, packs, hod, decision, "2026-11-20", new Date())
      .proposals,
  ).toEqual([]);
});

test("once a plan exists, saving the timetable, the terms, a cancellation or a calendar import through their own routes still works and leaves the head unchanged; the plan reports upToDate false and lists the stranded lessons", async () => {
  const files = {
    [SYNTHETIC_FILE]: await buildSyntheticWorkbook(),
    [SYNTHETIC_SPEC_PATH]: syntheticSpecPdf(),
  };
  const app = await planner(files);
  const head = (await status(app)).head;
  const strandedNow = async () => {
    const s = await status(app);
    expect(s.head).toEqual(head);
    expect(s.upToDate).toBe(false);
    return s.stranded.map((x: Json) => x.slotKey);
  };

  // a cancellation: 13 3 on 26 November
  expect(
    (
      await send(app, "POST", "/api/disruptions", {
        scope: "groups",
        groupIds: ["13 3"],
        from: "2026-11-26",
        to: "2026-11-26",
        periods: null,
        reason: "Trip",
      })
    ).status,
  ).toBe(201);
  expect(await strandedNow()).toContain("13 3|2026-11-26|3");

  // the timetable: 13 1's Week 2 Monday period 5 goes
  const version = (await get(app, "/api/timetable")).body.versions[0];
  const entries = version.entries.filter(
    (e: Json) =>
      !(
        e.groupId === "13 1" &&
        e.week === "W2" &&
        e.weekday === 1 &&
        e.period === 5
      ),
  );
  expect(
    (
      await send(app, "PUT", `/api/timetable/${version.id}`, {
        entries,
        duties: version.duties,
      })
    ).status,
  ).toBe(200);
  expect(await strandedNow()).toContain("13 1|2026-11-23|5");

  // the terms: the autumn term ends on 2 December (the plan's last lessons are in early December)
  const terms = (await get(app, "/api/terms")).body.map((t: Json) =>
    t.id === "T1" ? { ...t, lastPupilDay: "2026-12-02" } : t,
  );
  expect((await send(app, "PUT", "/api/terms", terms)).status).toBe(200);
  expect(await strandedNow()).toContain("13 3|2026-12-03|3");

  // a calendar import: the new calendar stops on 1 December
  files[SYNTHETIC_FILE] = await buildSyntheticWorkbook({
    rowsUntil: "2026-12-01",
  });
  expect((await send(app, "POST", "/api/calendar/import")).status).toBe(200);
  expect(await strandedNow()).toContain("13 1|2026-12-02|2");
});

test("the same absence entered twice takes each lesson once, and removing one leaves the other in force", async () => {
  const app = await planner();
  const p = (await preview(app, absence())).body;
  expect((await apply(app, absence(), "apply", p.proposals)).status).toBe(200);
  const head = (await status(app)).head;
  // the second entry changes no plan: the slots are already under cover
  const again = (await preview(app, absence())).body;
  expect(again.proposals).toEqual([]);
  expect((await apply(app, absence(), "record-only")).status).toBe(200);
  const rows = (await get(app, "/api/disruptions")).body;
  expect(rows).toHaveLength(2);
  const remove = { kind: "remove-disruption", batchId: rows[1].batchId };
  expect((await preview(app, remove)).body.proposals).toEqual([]);
  expect((await apply(app, remove, "record-only")).status).toBe(200);
  const now = await status(app);
  expect(now.head).toEqual(head);
  expect(now.upToDate).toBe(true);
  expect(now.stranded).toEqual([]);
});
