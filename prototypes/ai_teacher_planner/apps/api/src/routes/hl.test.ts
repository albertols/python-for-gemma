import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HORIZON_TARGET } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { buildTestApp } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;
type App = Awaited<ReturnType<typeof buildTestApp>>;

// Task 4.6: GET /api/hl/{courseId}, the HL helper, on the "m4-ib" seed (ibWorld's IB scheme
// plus h3 "Exam skills", positions IB S k1#1 and IB H h1#1 on 20 Nov, a first plan accepted).
const IB = "ib-business";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner(
  state = "m4-ib",
  role: "teacher" | "student" = "teacher",
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-hl-"));
  dirs.push(dataDir);
  const app = await buildTestApp(
    { fixedToday: "2026-11-20", dataDir, testRoutes: true },
    undefined,
    undefined,
    { role },
  );
  const reset = await app.request("/api/test/reset", {
    method: "POST",
    headers: { "x-planner-test": "1", "content-type": "application/json" },
    body: JSON.stringify({ state }),
  });
  expect(reset.status).toBe(200);
  return app;
}
const send = async (app: App, method: string, url: string, body?: unknown) => {
  const res = await app.request(url, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  return { status: res.status, body: (await res.json()) as Json };
};
const helper = async (app: App) => {
  const res = await send(app, "GET", `/api/hl/${IB}`);
  expect(res.status).toBe(200);
  return res.body;
};
const slotPin = (lessonId: string, slotKey: string) => ({
  kind: "decisions",
  courseId: IB,
  pins: [
    {
      id: `hl-slot:${slotKey}`,
      groupId: "IB H",
      lessonId,
      kind: "slot",
      slotKey,
    },
  ],
});
/** IB H's lessons in the candidate a preview gives, as "dd|p lessonId", in slot order, from 30 Nov. */
const ibhFrom30Nov = (preview: Json) =>
  (preview.proposals[0].candidate.placements as Json[])
    .filter(
      (p) =>
        p.groupId === "IB H" &&
        p.slotKey !== null &&
        p.slotKey >= "IB H|2026-11-30" &&
        p.slotKey < "IB H|2026-12-22",
    )
    .sort((a, b) => (a.slotKey < b.slotKey ? -1 : 1))
    .map((p) => `${p.slotKey.slice(5)} ${p.lessonId}`);

test("the helper route returns statuses, the runway and four slots for the next fortnight", async () => {
  const app = await planner();
  const view = await helper(app);
  expect(view.coreGroupId).toBe("IB S");
  expect(view.hlGroupId).toBe("IB H");
  expect(view.titles).toMatchObject({ k2: "k2", h3: "Exam skills" });
  expect(view.upToDate).toBe(true);
  expect(
    view.statuses.map((s: Json) => [s.itemId, s.status, s.unlocksOn]),
  ).toEqual([
    ["h1", "unlocks", "2026-12-14"],
    ["h2", "teachable", null],
    ["p3", "teachable", null],
    ["h3", "teachable", null],
  ]);
  expect(view.statuses[0].waitingFor).toEqual([
    { itemId: "k2", finishesOn: "2026-12-09" },
  ]);
  // measured on the seed: 4 IB H lessons in the fortnight of 30 Nov, p3 (4) and h3 (2) ready
  expect(view.runway).toEqual({
    fortnight: { w1: "2026-11-30", w2: "2026-12-07", breakBefore: false },
    hlSlots: 4,
    eligibleLessons: 6,
    enough: true,
  });
  expect(
    view.nextFortnight.map((n: Json) => [n.slot.key, n.lessonId, n.title]),
  ).toEqual([
    ["IB H|2026-11-30|1", "p3#1", "Paper 3 preparation 1 of 4"],
    ["IB H|2026-11-30|2", "p3#2", "Paper 3 preparation 2 of 4"],
    ["IB H|2026-12-07|1", "p3#3", "Paper 3 preparation 3 of 4"],
    ["IB H|2026-12-07|2", "p3#4", "Paper 3 preparation 4 of 4"],
  ]);
  const first = view.nextFortnight[0];
  expect(
    first.alternatives.map((t: Json) => [t.itemId, t.pinLessonId]),
  ).toEqual([
    ["p3", "p3#1"],
    ["h3", "h3#1"],
  ]);
  expect(first.alternatives[1].why).toEqual(["No prerequisites"]);
  expect(first.notReady).toEqual([
    {
      itemId: "h1",
      title: "h1",
      lessonsLeft: 2,
      why: ["Needs k2, which IB S finishes on 9 December"],
      pinLessonId: "h1#1",
    },
  ]);
  // teachable now: at IB H's next lesson, Monday 23 November, period 1
  expect(view.now.slot.key).toBe("IB H|2026-11-23|1");
  expect(view.now.teachable.map((t: Json) => t.itemId)).toEqual([
    "h2",
    "p3",
    "h3",
  ]);
  // each HL topic's last lesson, for "Finish by…"
  expect(
    view.topics.map((t: Json) => [t.itemId, t.title, t.lastLessonId]),
  ).toEqual([
    ["h1", "h1", "h1#2"],
    ["h2", "h2", "h2#2"],
    ["p3", "Paper 3 preparation", "p3#4"],
    ["h3", "Exam skills", "h3#2"],
  ]);
  expect(view.paper3).toBeNull();
  expect(view.conflicts).toEqual([]);
});

test("the seed's plan has h3 on 21 December", async () => {
  const app = await planner();
  const plan = (await send(app, "GET", `/api/plans/${IB}`)).body;
  expect(plan.head).not.toBeNull();
  const placements = (
    await send(app, "GET", "/api/placements?from=2026-12-21&to=2026-12-21")
  ).body.placements as Json[];
  expect(
    placements
      .filter((p) => p.groupId === "IB H")
      .map((p) => [p.slotKey, p.lessonId]),
  ).toEqual([
    ["IB H|2026-12-21|1", "h3#1"],
    ["IB H|2026-12-21|2", "h3#2"],
  ]);
});

test("with no HL group the route answers 404 with a sentence", async () => {
  const app = await planner();
  const res = await send(app, "GET", "/api/hl/ial-business-u4");
  expect(res.status).toBe(404);
  expect(res.body.error.message).toBe(
    "This course has no HL group, so there is nothing for the HL helper to show.",
  );
});

test("a course that does not exist is 404", async () => {
  const app = await planner();
  expect((await send(app, "GET", "/api/hl/nope")).status).toBe(404);
});

test("without a plan the route answers 409: make a plan first", async () => {
  const app = await planner("m4-hl-map");
  const res = await send(app, "GET", `/api/hl/${IB}`);
  expect(res.status).toBe(409);
  expect(res.body.error.message).toBe("Make a plan for this course first.");
});

test("choosing h3 for 30 November, period 1 previews a slot pin and the plan it gives", async () => {
  const app = await planner();
  const preview = await send(
    app,
    "POST",
    "/api/changes/preview",
    slotPin("h3#1", "IB H|2026-11-30|1"),
  );
  expect(preview.status).toBe(200);
  expect(ibhFrom30Nov(preview.body)).toEqual([
    "2026-11-30|1 h3#1",
    "2026-11-30|2 p3#1",
    "2026-12-07|1 p3#2",
    "2026-12-07|2 p3#3",
    "2026-12-14|1 p3#4",
    "2026-12-14|2 h1#1",
    "2026-12-21|1 h1#2",
    "2026-12-21|2 h3#2",
  ]);
  expect(preview.body.proposals[0].conflicts).toEqual([]);
});

test("choosing h1, which is not ready, previews the flag; once applied the helper shows it with what is teachable instead", async () => {
  const app = await planner();
  const change = slotPin("h1#1", "IB H|2026-11-30|1");
  const preview = await send(app, "POST", "/api/changes/preview", change);
  expect(preview.status).toBe(200);
  const flag = {
    kind: "hl-prerequisite",
    groupId: "IB H",
    lessonId: "h1#1",
    prerequisiteItemId: "k2",
    finishesOn: "2026-12-09",
  };
  expect(preview.body.proposals[0].conflicts).toContainEqual(flag);
  expect(ibhFrom30Nov(preview.body)).toContain("2026-12-21|1 h3#1");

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
  const view = await helper(app);
  expect(view.conflicts).toEqual([
    {
      ...flag,
      slotKey: "IB H|2026-11-30|1",
      instead: [
        expect.objectContaining({ itemId: "p3" }),
        expect.objectContaining({ itemId: "h3" }),
      ],
    },
  ]);
  // the pinned lesson is h1's first, so choosing h1 again pins its second
  expect(view.nextFortnight[0].lessonId).toBe("h1#1");
});

test("a slot holding her choice says so, and taking it back (removePinIds) restores the planned topic", async () => {
  const app = await planner();
  const key = "IB H|2026-11-30|1";
  expect((await helper(app)).nextFortnight.map((l: Json) => l.chosen)).toEqual([
    false,
    false,
    false,
    false,
  ]);
  const apply = async (change: Json) => {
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
  };
  await apply(slotPin("h3#1", key));
  const chosen = (await helper(app)).nextFortnight;
  expect(chosen.map((l: Json) => l.chosen)).toEqual([
    true,
    false,
    false,
    false,
  ]);
  expect(chosen[0].lessonId).toBe("h3#1");
  await apply({
    kind: "decisions",
    courseId: IB,
    removePinIds: [`hl-slot:${key}`],
  });
  const back = (await helper(app)).nextFortnight;
  expect(back.map((l: Json) => l.chosen)).toEqual([false, false, false, false]);
  expect(back[0].lessonId).toBe("p3#1");
});

test("the Paper 3 mock is the next planned HL assessment, with the IB H lessons before it", async () => {
  const app = await planner();
  const scheme = (await send(app, "GET", `/api/scheme/${IB}`)).body;
  const mock = (id: string, order: number, date: string | null) => ({
    id,
    courseId: IB,
    order,
    kind: "assessment",
    title: id === "m3" ? "Paper 3 mock" : "Second mock",
    lessons: 0,
    track: "hl",
    packRefs: [],
    prerequisites: [],
    availableFrom: null,
    note: null,
    assessment: {
      date,
      type: "mock",
      marks: null,
      durationMinutes: null,
      slotUse: "whole",
      status: "planned",
      covers: [],
    },
    provenance: { origin: "teacher", ai: null },
  });
  const saved = await send(app, "PUT", `/api/scheme/${IB}`, {
    items: [...scheme.items, mock("m4", 8, null), mock("m3", 9, "2026-12-21")],
    overrides: scheme.overrides,
  });
  expect(saved.status).toBe(200);
  const view = await helper(app);
  // dated before undated; 8 IB H lessons from 23 Nov before Monday 21 December
  expect(view.paper3).toEqual({
    itemId: "m3",
    title: "Paper 3 mock",
    date: "2026-12-21",
    slotsBefore: 8,
  });
  expect(view.upToDate).toBe(false);
});

test("a student may not read the helper", async () => {
  const app = await planner("m4-ib", "student");
  expect((await send(app, "GET", `/api/hl/${IB}`)).status).toBe(403);
});

test("the helper's choice of a frozen lesson is refused: 422 at preview, 409 at apply, with its sentence", async () => {
  const app = await planner();
  // today is Friday 20 November: Monday 23 November is the next teaching day
  const change = slotPin("h3#1", "IB H|2026-11-23|1");
  const preview = await send(app, "POST", "/api/changes/preview", change);
  expect(preview.status).toBe(422);
  expect(preview.body.error).toMatchObject({
    code: "move-not-allowed",
    message: HORIZON_TARGET,
  });
  const applied = await send(app, "POST", "/api/changes/apply", {
    change,
    mode: "apply",
    accept: [],
  });
  expect(applied.status).toBe(409);
  expect(applied.body.error).toMatchObject({
    code: "pin-unavailable",
    message: HORIZON_TARGET,
  });
  expect((await helper(app)).nextFortnight.map((l: Json) => l.chosen)).toEqual([
    false,
    false,
    false,
    false,
  ]);
});

test("a slot holding any pin of hers is chosen, and the helper lists its pins so taking it back removes them", async () => {
  const app = await planner();
  const key = "IB H|2026-11-30|1";
  // her move on the board, not the helper's own pin id
  const change = {
    kind: "decisions",
    courseId: IB,
    pins: [
      {
        id: "move:IB H:h3#1",
        groupId: "IB H",
        lessonId: "h3#1",
        kind: "slot",
        slotKey: key,
      },
    ],
  };
  const apply = async (body: Json) => {
    const preview = await send(app, "POST", "/api/changes/preview", body);
    expect(preview.status).toBe(200);
    const applied = await send(app, "POST", "/api/changes/apply", {
      change: body,
      mode: "apply",
      accept: preview.body.proposals.map((p: Json) => ({
        planId: p.planId,
        baseRevisionId: p.baseRevisionId,
        candidateKey: p.candidateKey,
      })),
    });
    expect(applied.status).toBe(200);
  };
  await apply(change);
  const [first] = (await helper(app)).nextFortnight;
  expect(first).toMatchObject({
    lessonId: "h3#1",
    chosen: true,
    chosenPinIds: ["move:IB H:h3#1"],
  });
  // the lesson pinned here is the one a choice here would pin again
  expect(
    first.alternatives.find((t: Json) => t.itemId === "h3")?.pinLessonId,
  ).toBe("h3#1");
  // choosing again on that slot must take her move away: the helper sends the slot's pins to remove
  const refused = await send(
    app,
    "POST",
    "/api/changes/preview",
    slotPin("p3#1", key),
  );
  expect(refused.status).toBe(422);
  expect(refused.body.error.message).toBe(
    "You put Exam skills 1 of 2 here. Unpin it first.",
  );
  await apply({ ...slotPin("p3#1", key), removePinIds: first.chosenPinIds });
  const again = (await helper(app)).nextFortnight[0];
  expect(again.chosenPinIds).toEqual([`hl-slot:${key}`]);
  await apply({
    kind: "decisions",
    courseId: IB,
    removePinIds: again.chosenPinIds,
  });
  const back = (await helper(app)).nextFortnight;
  expect(back.map((l: Json) => l.chosen)).toEqual([false, false, false, false]);
  expect(back[0].lessonId).toBe("p3#1");
});
