import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PlanRevision } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { ApiError } from "../errors.ts";
import { buildTestApp, seededRepos } from "../test-support.ts";
import { applyPlanChange } from "./apply-change.ts";
import { planStatus, proposePlan } from "./propose-plan.ts";
import { redoPlan, undoPlan } from "./undo-plan.ts";

// Task F.4 (M4 fixes): undo takes back the course's own decision rows the
// change that made the head stored; facts and school-wide rows stay (spec 10.8).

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
async function planner() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "planner-undo-"));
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

const status = async (app: App) =>
  (await get(app, `/api/plans/${COURSE}`)).body;
const undo = (app: App, baseRevisionId: string) =>
  send(app, "POST", `/api/plans/${COURSE}/undo`, { baseRevisionId });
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
/** Previews the change and applies it, accepting every proposal. */
async function previewAndApply(app: App, change: unknown) {
  const p = (await preview(app, change)).body;
  expect(p.proposals.length).toBeGreaterThan(0);
  const res = await apply(app, change, "apply", p.proposals);
  expect(res.status).toBe(200);
  return res.body;
}
/** The course's decision rows, as the engine reads them. */
async function decisions(app: App) {
  const i = (await get(app, `/api/plans/${COURSE}/inputs`)).body;
  return {
    pins: i.pins,
    merges: i.merges,
    flexEdits: i.flexEdits,
    coverChoices: i.coverChoices,
    homework: i.homework,
    holds: i.holds,
  };
}
/** Up to date, and a new proposal would move nothing. */
async function expectSettled(app: App) {
  expect((await status(app)).upToDate).toBe(true);
  const p = await send(app, "POST", `/api/plans/${COURSE}/proposals`);
  expect(p.status).toBe(200);
  expect(p.body.diff.entries).toEqual([]);
}

/** A slot pin for 13 3 (the seed's lessons after the freeze horizon: ch3#4 on 26 Nov P3, ch4#1 and ch4#2 on 3 Dec). */
const slotPin = (
  id = "p1",
  lessonId = "ch4#2",
  slotKey = "13 3|2026-11-26|3",
) => ({
  kind: "decisions",
  courseId: COURSE,
  pins: [{ id, groupId: "13 3", lessonId, kind: "slot", slotKey }],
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
const ABSENCE_SLOTS = [
  "13 5|2026-11-24|2",
  "13 3|2026-11-24|5",
  "13 1|2026-11-25|2",
  "13 3|2026-11-26|3",
  "13 5|2026-11-26|6",
];
const LOST = {
  slotKey: "13 1|2026-11-25|2",
  choice: "lost",
  swapLessonId: null,
};

test("a slot pin accepted, then undone: the pin is gone, the plan is up to date and a new proposal moves nothing", async () => {
  const app = await planner();
  const before = await status(app);
  const d0 = await decisions(app);
  await expectSettled(app);
  await previewAndApply(app, slotPin());
  const after = await status(app);
  expect(after.head.label).toBe("Plan decisions");
  expect((await decisions(app)).pins).toHaveLength(1);

  const res = await undo(app, after.head.id);
  expect(res.status).toBe(200);
  expect(res.body.head).toEqual(before.head);
  expect(res.body.upToDate).toBe(true);
  // one row put back: the pin
  expect(res.body.restored).toBe(1);
  expect(await decisions(app)).toEqual(d0);
  await expectSettled(app);
});

/** 13 3 loses lessons until it is one short before the ch3 assessment, and she re-plans, so the plan is up to date. */
async function shortAndReplanned(app: App) {
  for (const [date, periods] of [
    ["2026-11-24", [5]],
    ["2026-11-26", [3, 4]],
    ["2026-12-03", [3, 4]],
    ["2026-12-10", [3]],
  ] as const) {
    const saved = await send(app, "POST", "/api/disruptions", {
      scope: "groups",
      groupIds: ["13 3"],
      from: date,
      to: date,
      periods,
      reason: "Trip",
    });
    expect(saved.status).toBe(201);
  }
  const p = (await send(app, "POST", `/api/plans/${COURSE}/proposals`)).body;
  const accepted = await send(app, "POST", `/api/plans/${COURSE}/accept`, {
    baseRevisionId: p.baseRevisionId,
    candidateKey: p.candidateKey,
  });
  expect(accepted.status).toBe(200);
  await expectSettled(app);
}

test.each([
  ["condense", "merges"],
  ["homework", "homework"],
  ["hold-others", "holds"],
] as const)(
  "a catch-up option (%s) accepted, then undone: its %s are as before, up to date, nothing to propose",
  async (kind, rows) => {
    const app = await planner();
    await shortAndReplanned(app);
    const before = await status(app);
    const d0 = await decisions(app);
    const options = (
      await get(
        app,
        `/api/parity/${COURSE}/options?groupId=13%203&checkpointId=cp%3Aa-ch3`,
      )
    ).body.options;
    const option = options.find((o: Json) => o.kind === kind);
    expect(option.change.kind).toBe("decisions");
    const applied = await apply(app, option.change, "apply", [option.proposal]);
    expect(applied.status).toBe(200);
    expect((await decisions(app))[rows]).not.toEqual(d0[rows]);

    const res = await undo(app, applied.body.accepted[0].revisionId);
    expect(res.status).toBe(200);
    expect((await status(app)).head).toEqual(before.head);
    expect(await decisions(app)).toEqual(d0);
    await expectSettled(app);
  },
);

test("cover choices accepted, then undone: the choice is gone and the plan is the absence's plan again, up to date", async () => {
  const app = await planner();
  await previewAndApply(app, absence());
  const withAbsence = await status(app);
  await expectSettled(app);
  const d0 = await decisions(app);
  await previewAndApply(app, {
    kind: "set-cover-choices",
    coverChoices: [LOST],
  });
  const after = await status(app);
  expect((await decisions(app)).coverChoices).toEqual([LOST]);

  const res = await undo(app, after.head.id);
  expect(res.status).toBe(200);
  expect(res.body.restored).toBe(1);
  expect((await status(app)).head).toEqual(withAbsence.head);
  expect(await decisions(app)).toEqual(d0);
  await expectSettled(app);
});

test("an absence with a cover choice, undone: the absence stays and its lessons are stranded again; its cover choice goes", async () => {
  const app = await planner();
  const before = await status(app);
  await previewAndApply(app, absence([LOST]));
  expect((await decisions(app)).coverChoices).toEqual([LOST]);
  const after = await status(app);

  expect((await undo(app, after.head.id)).status).toBe(200);
  const now = await status(app);
  expect(now.head).toEqual(before.head);
  expect((await get(app, "/api/disruptions")).body).toHaveLength(1);
  expect((await decisions(app)).coverChoices).toEqual([]);
  expect(now.stranded.map((x: Json) => x.slotKey)).toEqual(ABSENCE_SLOTS);
  expect(now.upToDate).toBe(false);
});

test("two changes, two undos: each restores what it replaced, in order", async () => {
  const app = await planner();
  const first = await status(app);
  const d0 = await decisions(app);
  await previewAndApply(app, slotPin());
  const second = await status(app);
  const d1 = await decisions(app);
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    homework: [{ groupId: "13 3", lessonId: "ch4#2" }],
  });
  const third = await status(app);
  expect((await decisions(app)).homework).toHaveLength(1);

  expect((await undo(app, third.head.id)).status).toBe(200);
  expect((await status(app)).head).toEqual(second.head);
  expect(await decisions(app)).toEqual(d1);
  await expectSettled(app);

  expect((await undo(app, second.head.id)).status).toBe(200);
  expect((await status(app)).head).toEqual(first.head);
  expect(await decisions(app)).toEqual(d0);
  await expectSettled(app);
});

test("an undo of a plan that is no longer the head is refused, and nothing is stored", async () => {
  const app = await planner();
  const first = await status(app);
  await previewAndApply(app, slotPin());
  const head = (await status(app)).head;
  const d1 = await decisions(app);

  const res = await undo(app, first.head.id);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("stale-undo");
  expect((await status(app)).head).toEqual(head);
  expect(await decisions(app)).toEqual(d1);
});

test("a decision changed after the change is never wiped: undo is refused, naming it, and nothing is stored", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin("p1"));
  const head = (await status(app)).head;
  // decided later: a second pin, recorded without a plan
  const later = slotPin("p2", "ch4#1", "13 3|2026-12-10|3");
  expect((await apply(app, later, "record-only")).status).toBe(200);
  const d2 = await decisions(app);

  const res = await undo(app, head.id);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("decisions-changed");
  expect(res.body.error.message).toBe(
    'You changed pin 13 3 ch4#1 after "Plan decisions", so undo would lose it: change it back first, or keep this plan.',
  );
  expect(res.body.error.issues).toEqual(["pin 13 3 ch4#1"]);
  expect((await status(app)).head).toEqual(head);
  expect(await decisions(app)).toEqual(d2);
});

test("undoing a plain re-plan puts back no decision, and says so", async () => {
  const app = await planner();
  const first = await status(app);
  await shortAndReplanned(app);
  const replanned = await status(app);
  const d = await decisions(app);
  const res = await undo(app, replanned.head.id);
  expect(res.status).toBe(200);
  expect(res.body.restored).toBe(0);
  expect(res.body.head).toEqual(first.head);
  expect(await decisions(app)).toEqual(d);
});

test("a first plan cannot be undone", async () => {
  const app = await planner();
  const first = await status(app);
  expect(first.canUndo).toBe(false);
  const res = await undo(app, first.head.id);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("nothing-to-undo");
  expect((await status(app)).head).toEqual(first.head);
});

// ---- revisions stored before migration 0016 keep no record of what they replaced ----

test("a revision from before 0016 made by a change that may have stored decisions cannot be undone; one that could not have stored any can", async () => {
  const { db, repos, packs, dataDir } = await seededRepos("m2-planned");
  dirs.push(dataDir);
  const today = "2026-11-20";
  const at = new Date("2026-11-20T09:00:00Z");
  const first = repos.plans.head(COURSE);
  const p = applyPlanChange(
    repos,
    packs,
    { role: "teacher" },
    {
      change: {
        kind: "decisions",
        courseId: COURSE,
        homework: [{ groupId: "13 3", lessonId: "ch4#2" }],
      },
      mode: "record-only",
      accept: [],
    },
    today,
    at,
  );
  expect(p.accepted).toEqual([]);
  const proposal = proposePlan(repos, packs, COURSE, today);
  const applied = applyPlanChange(
    repos,
    packs,
    { role: "teacher" },
    {
      change: {
        kind: "decisions",
        courseId: COURSE,
        homework: [{ groupId: "13 3", lessonId: "ch4#2" }],
      },
      mode: "apply",
      accept: [
        {
          planId: COURSE,
          baseRevisionId: proposal.baseRevisionId,
          candidateKey: proposal.candidateKey,
        },
      ],
    },
    today,
    at,
  );
  const id = applied.accepted[0]?.revisionId as string;
  // as a revision written before the migration reads
  db.prepare("update plan_revisions set decisions = null where id = ?").run(id);
  const homework = repos.decisions.forCourse(COURSE).homework;

  expect(() => undoPlan(repos, COURSE, id)).toThrow(ApiError);
  try {
    undoPlan(repos, COURSE, id);
  } catch (err) {
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).code).toBe("undo-unknown");
  }
  expect(repos.plans.head(COURSE)?.id).toBe(id);
  expect(repos.decisions.forCourse(COURSE).homework).toEqual(homework);

  // a plain accept (a re-plan) never stores a decision: undo moves the head and leaves the rows
  db.prepare(
    "update plan_revisions set label = 'Re-plan on 20 November' where id = ?",
  ).run(id);
  undoPlan(repos, COURSE, id);
  expect(repos.plans.head(COURSE)?.id).toBe(first?.id);
  expect(repos.decisions.forCourse(COURSE).homework).toEqual(homework);
});

/**
 * A revision as one stored before 0016 sits in the database: its label as
 * written then, and no `decisions` record. Made the head, on top of `parent`.
 */
function rawPre0016Head(
  db: Awaited<ReturnType<typeof seededRepos>>["db"],
  parent: PlanRevision,
  id: string,
  label: string,
) {
  db.prepare(
    "insert into plan_revisions (id, plan_id, parent_id, label, created_at, snapshot) values (?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    parent.planId,
    parent.id,
    label,
    "2026-12-04T10:00:00.000Z",
    JSON.stringify(parent.snapshot),
  );
  db.prepare("update plans set head_id = ? where id = ?").run(
    id,
    parent.planId,
  );
}

test.each([
  "Plan decisions",
  "Cover choices",
  "Absent 24 Nov to 26 Nov",
  "Lessons cancelled 3 Dec",
])(
  "a raw pre-0016 row labelled %s, with no record, is refused with a sentence and nothing moves",
  async (label) => {
    const { db, repos, dataDir } = await seededRepos("m2-planned");
    dirs.push(dataDir);
    const first = repos.plans.head(COURSE) as PlanRevision;
    rawPre0016Head(db, first, "r:legacy", label);
    expect(repos.plans.decisionsOf("r:legacy")).toBeNull();
    let refused: ApiError | null = null;
    try {
      undoPlan(repos, COURSE, "r:legacy");
    } catch (err) {
      refused = err as ApiError;
    }
    expect(refused?.status).toBe(409);
    expect(refused?.code).toBe("undo-unknown");
    expect(refused?.message).toBe(
      `"${label}" was accepted before the planner kept what a change replaced, so undo cannot put its choices back. Change those choices where you made them instead.`,
    );
    expect(repos.plans.head(COURSE)?.id).toBe("r:legacy");
  },
);

test.each([
  "Re-plan on 2026-12-04",
  "Calendar events confirmed",
  "Calendar re-imported",
  "Cancellation removed",
])(
  "a raw pre-0016 row labelled %s, with no record, is undone as before: the head goes back, nothing put back",
  async (label) => {
    const { db, repos, dataDir } = await seededRepos("m2-planned");
    dirs.push(dataDir);
    const first = repos.plans.head(COURSE) as PlanRevision;
    rawPre0016Head(db, first, "r:legacy", label);
    expect(undoPlan(repos, COURSE, "r:legacy")).toBe(0);
    expect(repos.plans.head(COURSE)?.id).toBe(first.id);
  },
);

// ---- M6b Task R.1: what undo goes back to, and redo ----

const redo = (app: App, revisionId: string) =>
  send(app, "POST", `/api/plans/${COURSE}/redo`, { revisionId });
const brief = (r: Json) => ({ id: r.id, label: r.label });

test("the status names the plan undo goes back to, and nothing to redo before an undo", async () => {
  const app = await planner();
  const first = await status(app);
  expect(first.parent).toBeNull();
  expect(first.redo).toBeNull();
  await previewAndApply(app, slotPin());
  const after = await status(app);
  expect(after.parent).toEqual(brief(first.head));
  expect(after.redo).toBeNull();
});

test("undo then redo returns exactly the head she had, with the choice it stored", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin());
  const had = await status(app);
  const d1 = await decisions(app);

  const undone = await undo(app, had.head.id);
  expect(undone.status).toBe(200);
  expect(undone.body.redo).toEqual(brief(had.head));

  const res = await redo(app, had.head.id);
  expect(res.status).toBe(200);
  expect(res.body.restored).toBe(1);
  expect(res.body.head).toEqual(had.head);
  expect(res.body.redo).toBeNull();
  expect(res.body.canUndo).toBe(true);
  expect(await decisions(app)).toEqual(d1);
  await expectSettled(app);
});

test("two undos, then a redo: only the change undone last is offered, and once redone nothing is", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin());
  const second = await status(app);
  const d1 = await decisions(app);
  await previewAndApply(app, {
    kind: "decisions",
    courseId: COURSE,
    homework: [{ groupId: "13 3", lessonId: "ch4#2" }],
  });
  const third = await status(app);
  expect((await undo(app, third.head.id)).status).toBe(200);
  expect((await undo(app, second.head.id)).status).toBe(200);

  expect((await status(app)).redo).toEqual(brief(second.head));
  expect((await redo(app, second.head.id)).status).toBe(200);
  expect(await decisions(app)).toEqual(d1);
  // a redo clears the offer: only the change undone last, straight after the undo
  expect((await status(app)).redo).toBeNull();
  const again = await redo(app, third.head.id);
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("stale-redo");
  expect((await status(app)).head).toEqual(second.head);
});

test("redo is refused with a plain sentence once a newer plan was accepted, and nothing is stored", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin());
  const undoneHead = (await status(app)).head;
  expect((await undo(app, undoneHead.id)).status).toBe(200);
  await shortAndReplanned(app);
  const newer = await status(app);
  expect(newer.redo).toBeNull();
  const d = await decisions(app);

  const res = await redo(app, undoneHead.id);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("stale-redo");
  expect(res.body.error.message).toBe(
    '"Plan decisions" cannot be redone, because the plan has changed since you undid it.',
  );
  expect((await status(app)).head).toEqual(newer.head);
  expect(await decisions(app)).toEqual(d);
});

test("redo of a plan that was never undone, or of no such plan, is refused", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin());
  const head = (await status(app)).head;
  const notUndone = await redo(app, head.id);
  expect(notUndone.status).toBe(409);
  expect(notUndone.body.error.code).toBe("stale-redo");
  const unknown = await redo(app, "r:nothing");
  expect(unknown.status).toBe(409);
  expect(unknown.body.error.code).toBe("nothing-to-redo");
  expect(unknown.body.error.message).toBe("There is no undone change to redo.");
  expect((await status(app)).head).toEqual(head);
});

test("a decision changed after the undo is never wiped: redo is refused, naming it, and nothing is stored", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin("p1"));
  const undoneHead = (await status(app)).head;
  expect((await undo(app, undoneHead.id)).status).toBe(200);
  const later = slotPin("p2", "ch4#1", "13 3|2026-12-10|3");
  expect((await apply(app, later, "record-only")).status).toBe(200);
  const before = await status(app);
  const d = await decisions(app);

  const res = await redo(app, undoneHead.id);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe("decisions-changed");
  expect(res.body.error.message).toBe(
    'You changed pin 13 3 ch4#1 after undoing "Plan decisions", so redo would lose it: change it back first, or keep this plan.',
  );
  expect((await status(app)).head).toEqual(before.head);
  expect(await decisions(app)).toEqual(d);
});

test("redoing a plain re-plan puts back no decision", async () => {
  const app = await planner();
  await shortAndReplanned(app);
  const replanned = await status(app);
  expect((await undo(app, replanned.head.id)).status).toBe(200);
  const res = await redo(app, replanned.head.id);
  expect(res.status).toBe(200);
  expect(res.body.restored).toBe(0);
  expect(res.body.head).toEqual(replanned.head);
});

test("only the change undone last can be redone: undo R1, accept R2, undo R2, then redo R1 is refused and redo R2 works", async () => {
  const app = await planner();
  const start = await status(app);
  await previewAndApply(app, slotPin());
  const r1 = (await status(app)).head;
  expect((await undo(app, r1.id)).status).toBe(200);
  await shortAndReplanned(app);
  const r2 = (await status(app)).head;
  expect(r2.parentId).toBe(start.head.id);
  expect((await undo(app, r2.id)).status).toBe(200);
  expect((await status(app)).redo).toEqual(brief(r2));
  const d = await decisions(app);

  const refused = await redo(app, r1.id);
  expect(refused.status).toBe(409);
  expect(refused.body.error.code).toBe("stale-redo");
  expect(refused.body.error.message).toBe(
    '"Plan decisions" cannot be redone, because the plan has changed since you undid it.',
  );
  expect((await status(app)).head).toEqual(start.head);
  expect(await decisions(app)).toEqual(d);

  const res = await redo(app, r2.id);
  expect(res.status).toBe(200);
  expect(res.body.head).toEqual(r2);
});

test("a revision undone before the Redo button existed is never offered or redone", async () => {
  const { db, repos, packs } = await seededRepos("m2-planned");
  const first = repos.plans.head(COURSE);
  if (!first) throw new Error("no head");
  const child = { ...first, id: "r:later", parentId: first.id, label: "Later" };
  repos.plans.insertHead(child, COURSE, {});
  // the old way: the head moved back with no record that she just undid it
  repos.plans.setHead(COURSE, first.id, null);
  expect(planStatus(repos, packs, COURSE, "2026-11-24").redo).toBeNull();
  expect(() => redoPlan(repos, COURSE, child.id)).toThrow(/cannot be redone/);
  expect(repos.plans.head(COURSE)?.id).toBe(first.id);
  db.close();
});

test("an undo offers its change, and any new head clears the offer", async () => {
  const app = await planner();
  await previewAndApply(app, slotPin());
  const head = (await status(app)).head;
  expect((await undo(app, head.id)).body.redo).toEqual(brief(head));
  expect((await status(app)).redo).toEqual(brief(head));
  await shortAndReplanned(app);
  expect((await status(app)).redo).toBeNull();
});
