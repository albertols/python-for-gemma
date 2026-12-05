import { expect, test } from "vitest";
import type { AiItemView, AiRunView } from "../api/jobs.ts";
import { reviewLink, showRuns } from "./activity-model.ts";

const run = (id: string): AiRunView => ({
  id,
  skillId: "planner-suggest-lesson-counts",
  status: "done",
  startedAt: "2026-11-24T10:00:00.000Z",
  durationMs: 1000,
  provider: "fake",
  model: "fake",
  failure: null,
  note: null,
  itemIds: [],
});
const item = (over: Partial<AiItemView>): AiItemView => ({
  id: "i1",
  runId: "r1",
  kind: "lesson-count",
  target: "ch3",
  courseId: "ial-business-u4",
  data: {},
  review: "suggested",
  reviewedAt: null,
  sources: [],
  ...over,
});

test("waiting for review keeps only the runs and items still awaiting her", () => {
  const runs = [run("r1"), run("r2"), run("r3")];
  const items = [
    item({ id: "a", runId: "r1" }),
    item({ id: "b", runId: "r1", review: "accepted" }),
    item({ id: "c", runId: "r2", review: "rejected" }),
  ];
  const shown = showRuns("waiting", runs, items);
  expect(shown.map((s) => s.run.id)).toEqual(["r1"]);
  expect(shown[0]?.items.map((i) => i.id)).toEqual(["a"]);
});

test("all runs lists every run with all of its items, including runs with none", () => {
  const runs = [run("r1"), run("r2")];
  const items = [
    item({ id: "a", runId: "r1" }),
    item({ id: "b", runId: "r1", review: "accepted" }),
  ];
  const shown = showRuns("all", runs, items);
  expect(shown.map((s) => [s.run.id, s.items.length])).toEqual([
    ["r1", 2],
    ["r2", 0],
  ]);
});

test.each([
  [{ kind: "lesson-count" }, "/scheme/ial-business-u4", "Scheme of work"],
  [{ kind: "extra-time-list" }, "/scheme/ial-business-u4", "Scheme of work"],
  [
    { kind: "hl-prerequisites" },
    "/setup/courses/ial-business-u4/hl-map",
    "Prerequisite map",
  ],
  [
    { kind: "curriculum-pack" },
    "/setup/courses/ial-business-u4/pack",
    "Curriculum pack",
  ],
  [{ kind: "event-suggestion" }, "/setup/calendar", "Calendar events"],
  [{ kind: "timetable-grid" }, "/setup/timetable", "Timetable"],
] as const)("an item of kind %j is reviewed at %s", (over, to, where) => {
  expect(reviewLink(item(over))).toEqual({ to, label: `Review in ${where}` });
});

test("a count with no course falls back to the scheme chooser", () => {
  expect(reviewLink(item({ courseId: null }))?.to).toBe("/scheme");
});

test("a kind with no screen has no link", () => {
  expect(reviewLink(item({ kind: "something-new" }))).toBeNull();
});
