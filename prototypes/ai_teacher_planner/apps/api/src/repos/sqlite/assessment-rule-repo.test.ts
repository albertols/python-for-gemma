import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

const rule = (over = {}) => ({
  courseId: "c",
  enabled: true,
  minDaysBefore: 7,
  maxDaysBefore: 14,
  usualMarks: 20,
  examPractice: true,
  choices: { "13/A level/Report 1": "class" as const },
  ...over,
});

test("rule, choices and skips round-trip; saving replaces the choices; a repeated skip is one row", () => {
  const repos = createRepos(migratedDb());
  repos.courses.seed([{ id: "c", title: "C", board: "IAL", revisionWeeks: 2 }]);
  expect(repos.rules.get("c")).toBeNull();
  repos.rules.save(rule());
  expect(repos.rules.get("c")).toEqual(rule());
  repos.rules.save(
    rule({
      enabled: false,
      usualMarks: 30,
      examPractice: false,
      choices: {
        "13/A level/Report 2": "mocks",
        "13/A level/Report 3": "nothing",
      },
    }),
  );
  expect(repos.rules.get("c")).toEqual(
    rule({
      enabled: false,
      usualMarks: 30,
      examPractice: false,
      choices: {
        "13/A level/Report 2": "mocks",
        "13/A level/Report 3": "nothing",
      },
    }),
  );
  expect(repos.rules.skips("c")).toEqual([]);
  repos.rules.setSkip("c", "13/A level/Report 4", true, "2026-11-20");
  repos.rules.setSkip("c", "13/A level/Report 4", true, "2026-11-21");
  repos.rules.setSkip("c", "13/A level/Report 2", true, "2026-11-21");
  expect(repos.rules.skips("c")).toEqual([
    "13/A level/Report 2",
    "13/A level/Report 4",
  ]);
  repos.rules.setSkip("c", "13/A level/Report 4", false, "2026-11-22");
  repos.rules.setSkip("c", "13/A level/Report 9", false, "2026-11-22");
  expect(repos.rules.skips("c")).toEqual(["13/A level/Report 2"]);
  expect(repos.rules.skips("other")).toEqual([]);
});
