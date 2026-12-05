import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

const ial = {
  id: "ial-business-u4",
  title: "IAL Business Unit 4",
  board: "IAL" as const,
  revisionWeeks: 2,
  endsOn: null,
};
const ib = { ...ial, id: "ib-business", title: "IB", board: "IB" as const };

test("courses are seeded once, listed by id, and a later seed never changes one she edited", () => {
  const { courses } = createRepos(migratedDb());
  expect(courses.list()).toEqual([]);
  courses.seed([ib, ial]);
  expect(courses.list().map((c) => c.id)).toEqual([
    "ial-business-u4",
    "ib-business",
  ]);
  expect(courses.get("ial-business-u4")).toEqual(ial);
  expect(courses.setRevisionWeeks("ial-business-u4", 0)).toBe(true);
  courses.seed([ial]);
  expect(courses.get("ial-business-u4")?.revisionWeeks).toBe(0);
  expect(courses.setRevisionWeeks("nope", 1)).toBe(false);
  expect(courses.get("nope")).toBeNull();
});

test("a course end is stored, replaced and cleared, and a later seed never changes it", () => {
  const { courses } = createRepos(migratedDb());
  courses.seed([ib, ial]);
  expect(courses.get("ib-business")?.endsOn).toBeNull();
  expect(courses.setEndsOn("ib-business", "2028-05-31")).toBe(true);
  expect(courses.get("ib-business")?.endsOn).toBe("2028-05-31");
  expect(courses.get("ial-business-u4")?.endsOn).toBeNull();
  courses.seed([ib]);
  expect(courses.get("ib-business")?.endsOn).toBe("2028-05-31");
  expect(courses.setEndsOn("ib-business", null)).toBe(true);
  expect(courses.get("ib-business")?.endsOn).toBeNull();
  expect(courses.setEndsOn("nope", "2028-05-31")).toBe(false);
});
