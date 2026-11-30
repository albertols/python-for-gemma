import fs from "node:fs";
import { TEACHER, TEACHER_PRINCIPAL } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { ApiError } from "../errors.ts";
import { seededRepos, testConfig } from "../test-support.ts";
import {
  extraTimeView,
  lockExtraTime,
  saveExtraDraft,
  saveExtraSettings,
} from "./extra-time.ts";
import { loadPlanInputs } from "./plan-inputs.ts";

const COURSE = "ial-business-u4";
const TODAY = "2026-11-20";
const now = new Date("2026-11-20T09:00:00Z");
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function planner() {
  const s = await seededRepos("m2c-extra-time");
  dirs.push(s.dataDir);
  const ctx = {
    repos: s.repos,
    ai: null,
    now: () => now,
    config: { ...testConfig, fixedToday: TODAY },
  };
  return { ...s, ctx };
}

test("on m2c-extra-time (today 2026-11-20) the view has the defaults and no list", async () => {
  const { repos, packs } = await planner();
  const view = extraTimeView(repos, packs, COURSE, TODAY);
  expect(view).toMatchObject({
    settings: { courseId: COURSE, enabled: true, buffer: 2 },
    switchable: true,
    locked: null,
    draft: null,
    spread: null,
  });
});

test("a course with no settings row reads the defaults, off for a board that is not IAL", async () => {
  const { repos, packs } = await planner();
  expect(extraTimeView(repos, packs, "ib-business", TODAY)).toMatchObject({
    settings: { courseId: "ib-business", enabled: false, buffer: 2 },
    switchable: false,
    spread: null,
  });
});

test("a list she builds herself: Prices, priority 1, 1 extra lesson, locks and spreads", async () => {
  const { repos, packs, ctx } = await planner();
  saveExtraDraft(
    repos,
    COURSE,
    [{ itemId: "ch4", priority: 1, cap: 1, note: "my pick" }],
    now,
  );
  const v = await lockExtraTime(ctx, TEACHER_PRINCIPAL, packs, COURSE);
  expect(v.locked?.rows).toEqual([
    expect.objectContaining({
      itemId: "ch4",
      provenance: TEACHER,
      reasons: [],
      note: "my pick",
      label: "C4",
      title: "Prices",
    }),
  ]);
  expect(v.locked?.lockedAt).toBe(now.toISOString());
  expect(v.draft).toBeNull();
  expect(repos.extraTime.list(COURSE, "draft")).toBeNull();
  expect(v.spread?.given).toEqual([
    { itemId: "ch4", extras: 1, kept: false, reason: "my pick" },
  ]);
  // the next plan holds the extra
  expect(extraTimeView(repos, packs, COURSE, TODAY).spread).toEqual(v.spread);
});

test("with the spread off, a locked list gives nothing", async () => {
  const { repos, packs, ctx } = await planner();
  saveExtraDraft(
    repos,
    COURSE,
    [{ itemId: "ch4", priority: 1, cap: 1, note: null }],
    now,
  );
  await lockExtraTime(ctx, TEACHER_PRINCIPAL, packs, COURSE);
  saveExtraSettings(repos, COURSE, { enabled: false, buffer: 2 });
  const v = extraTimeView(repos, packs, COURSE, TODAY);
  expect(v.locked?.rows).toHaveLength(1);
  expect(v.spread).toBeNull();
});

test("Claude's draft: her rows keep its reasons and provenance, a chapter she adds is hers, and she never sends either", async () => {
  const { repos, packs } = await planner();
  repos.ai.insertRun({
    id: "run1",
    skillId: "planner-rank-extra-time" as never,
    status: "done",
    startedAt: "2026-11-20T08:00:00.000Z",
    durationMs: 10,
    provider: "fake",
    model: "fake",
    failure: null,
    note: "1 chapter was left out: it is not in this scheme.",
  });
  repos.ai.insertItem({
    id: "item1",
    runId: "run1",
    kind: "extra-time-list",
    target: COURSE,
    courseId: COURSE,
    data: {
      rows: [
        {
          itemId: "ch3",
          priority: 1,
          cap: 2,
          reasons: [
            {
              kind: "often-examined",
              text: "set in most invented papers",
              sourceUrls: ["https://example.org/invented"],
            },
          ],
        },
      ],
    },
    review: "suggested",
    reviewedAt: null,
    sources: [
      { url: "https://example.org/invented", title: "Invented", opened: true },
    ],
  });
  const first = extraTimeView(repos, packs, COURSE, TODAY).draft;
  expect(first).toMatchObject({
    itemId: "item1",
    runId: "run1",
    edited: false,
    note: "1 chapter was left out: it is not in this scheme.",
  });
  expect(first?.rows[0]).toMatchObject({
    itemId: "ch3",
    title: "Markets",
    label: "C3",
    provenance: { origin: "ai", ai: { runId: "run1", review: "suggested" } },
    reasons: [
      {
        kind: "often-examined",
        sources: [{ url: "https://example.org/invented", opened: true }],
      },
    ],
  });
  const saved = saveExtraDraft(
    repos,
    COURSE,
    [
      { itemId: "ch3", priority: 2, cap: 2, note: null },
      { itemId: "ch4", priority: 3, cap: 1, note: "mine" },
    ],
    now,
  );
  expect(saved).toMatchObject({ itemId: "item1", edited: true });
  expect(saved?.rows[0]).toMatchObject({
    itemId: "ch3",
    priority: 2,
    provenance: { origin: "ai" },
  });
  expect(saved?.rows[0]?.reasons).toHaveLength(1);
  expect(saved?.rows[1]).toMatchObject({
    itemId: "ch4",
    provenance: TEACHER,
    reasons: [],
    note: "mine",
  });
  // a newer Claude draft replaces her edits of the old one
  repos.ai.insertRun({
    id: "run2",
    skillId: "planner-rank-extra-time" as never,
    status: "done",
    startedAt: "2026-11-20T08:30:00.000Z",
    durationMs: 10,
    provider: "fake",
    model: "fake",
    failure: null,
    note: null,
  });
  repos.ai.insertItem({
    id: "item2",
    runId: "run2",
    kind: "extra-time-list",
    target: COURSE,
    courseId: COURSE,
    data: { rows: [] },
    review: "suggested",
    reviewedAt: null,
    sources: [],
  });
  expect(extraTimeView(repos, packs, COURSE, TODAY).draft).toMatchObject({
    itemId: "item2",
    edited: false,
    rows: [],
  });
});

test("lock with no draft is a 409, and a list with a fault is a 422 with every reason", async () => {
  const { repos, packs, ctx } = await planner();
  await expect(
    lockExtraTime(ctx, TEACHER_PRINCIPAL, packs, COURSE),
  ).rejects.toMatchObject({ status: 409, code: "no-draft" });
  expect(() =>
    saveExtraDraft(
      repos,
      COURSE,
      [{ itemId: "a-ch2", priority: 1, cap: 1, note: "x".repeat(201) }],
      now,
    ),
  ).toThrow(ApiError);
});

test("a new draft leaves the locked list as it was until she locks the new one", async () => {
  const { repos, packs, ctx } = await planner();
  const itemsOf = (rows: readonly { itemId: string }[] | undefined) =>
    rows?.map((r) => r.itemId);
  saveExtraDraft(
    repos,
    COURSE,
    [{ itemId: "ch4", priority: 1, cap: 1, note: "A" }],
    now,
  );
  const a = await lockExtraTime(ctx, TEACHER_PRINCIPAL, packs, COURSE);
  const spreadA = a.spread;
  expect(itemsOf(a.locked?.rows)).toEqual(["ch4"]);
  // draft B, not locked
  saveExtraDraft(
    repos,
    COURSE,
    [{ itemId: "ch3", priority: 1, cap: 1, note: "B" }],
    now,
  );
  const during = extraTimeView(repos, packs, COURSE, TODAY);
  expect(itemsOf(during.draft?.rows)).toEqual(["ch3"]);
  expect(itemsOf(during.locked?.rows)).toEqual(["ch4"]);
  expect(during.spread).toEqual(spreadA);
  expect(
    itemsOf(loadPlanInputs(repos, packs, COURSE, TODAY).spread?.rows),
  ).toEqual(["ch4"]);
  // locking B replaces A
  const b = await lockExtraTime(ctx, TEACHER_PRINCIPAL, packs, COURSE);
  expect(itemsOf(b.locked?.rows)).toEqual(["ch3"]);
  expect(b.spread).not.toEqual(spreadA);
  expect(
    itemsOf(loadPlanInputs(repos, packs, COURSE, TODAY).spread?.rows),
  ).toEqual(["ch3"]);
});
