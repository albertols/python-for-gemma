import { expect, test } from "vitest";
import { continuesAfter } from "./course-end.ts";

test("a course continues only when it ends after the calendar's last day", () => {
  expect(continuesAfter(null, "2027-07-16")).toBe(false);
  expect(continuesAfter("2028-05-31", "2027-07-16")).toBe(true);
  expect(continuesAfter("2027-07-16", "2027-07-16")).toBe(false);
  expect(continuesAfter("2027-06-01", "2027-07-16")).toBe(false);
  expect(continuesAfter("2028-05-31", null)).toBe(false);
});
