import { TEACHER } from "@planner/domain";
import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

const row = (itemId: string, note: string) => ({
  itemId,
  priority: 1 as const,
  cap: 2 as const,
  reasons: [],
  note,
  provenance: TEACHER,
});

test("settings and lists round-trip; the draft and the locked list are kept apart", () => {
  const repos = createRepos(migratedDb());
  repos.courses.seed([{ id: "c", title: "C", board: "IAL", revisionWeeks: 2 }]);
  expect(repos.extraTime.settings("c")).toBeNull();
  repos.extraTime.saveSettings({ courseId: "c", enabled: true, buffer: 2 });
  repos.extraTime.saveSettings({ courseId: "c", enabled: false, buffer: 5 });
  expect(repos.extraTime.settings("c")).toEqual({
    courseId: "c",
    enabled: false,
    buffer: 5,
  });
  expect(repos.extraTime.list("c", "draft")).toBeNull();
  const draft = {
    courseId: "c",
    state: "draft" as const,
    itemId: null,
    rows: [row("ch1", "one")],
    savedAt: "2026-11-20T09:00:00.000Z",
  };
  const locked = {
    ...draft,
    state: "locked" as const,
    rows: [row("ch2", "two")],
  };
  repos.extraTime.saveList(draft);
  repos.extraTime.saveList(locked);
  expect(repos.extraTime.list("c", "draft")).toEqual(draft);
  expect(repos.extraTime.list("c", "locked")).toEqual(locked);
  // saving again replaces: one draft and one locked list per course
  repos.extraTime.saveList({ ...draft, rows: [row("ch3", "three")] });
  expect(repos.extraTime.list("c", "draft")?.rows[0]?.itemId).toBe("ch3");
  repos.extraTime.dropList("c", "draft");
  repos.extraTime.dropList("c", "draft");
  expect(repos.extraTime.list("c", "draft")).toBeNull();
  expect(repos.extraTime.list("c", "locked")).toEqual(locked);
});

test("the database refuses a buffer of 21 and an unknown list state", () => {
  const repos = createRepos(migratedDb());
  repos.courses.seed([{ id: "c", title: "C", board: "IAL", revisionWeeks: 2 }]);
  expect(() =>
    repos.extraTime.saveSettings({ courseId: "c", enabled: true, buffer: 21 }),
  ).toThrow();
  expect(() =>
    repos.extraTime.saveList({
      courseId: "c",
      state: "old" as never,
      itemId: null,
      rows: [],
      savedAt: "x",
    }),
  ).toThrow();
});
