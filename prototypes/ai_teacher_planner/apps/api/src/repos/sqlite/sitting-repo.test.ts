import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

test("a sitting is stored per course, assessment and group; a new answer replaces the old one", () => {
  const { sittings } = createRepos(migratedDb());
  expect(sittings.list("ial-business-u4")).toEqual([]);
  sittings.set("ial-business-u4", "a-ch2", "13 3", false, "2026-11-30");
  sittings.set("ial-business-u4", "a-ch2", "13 1", true, "2026-11-30");
  sittings.set("ib-business", "a1", "IB S", true, "2026-11-30");
  sittings.set("ial-business-u4", "a-ch2", "13 3", true, "2026-12-01");
  expect(sittings.list("ial-business-u4")).toEqual([
    {
      courseId: "ial-business-u4",
      itemId: "a-ch2",
      groupId: "13 1",
      sat: true,
      recordedOn: "2026-11-30",
    },
    {
      courseId: "ial-business-u4",
      itemId: "a-ch2",
      groupId: "13 3",
      sat: true,
      recordedOn: "2026-12-01",
    },
  ]);
  expect(sittings.list().map((s) => s.courseId)).toEqual([
    "ial-business-u4",
    "ial-business-u4",
    "ib-business",
  ]);
});
