import { expect, test } from "vitest";
import {
  dayToShow,
  monthBounds,
  monthOf,
  monthRows,
  nextWeekday,
  parseView,
  previousWeekday,
  pupilEdges,
  shiftMonth,
  spanWords,
  VIEWS,
} from "./view-model.ts";

// Mondays of weeks that have pupil days: the autumn weeks, then after the break
const mondays = ["2026-12-14", "2026-12-21", "2027-01-04", "2027-01-11"];

test("the address names a view; no view, or one we do not know, is the fortnight", () => {
  expect(parseView("day")).toBe("day");
  expect(parseView("week")).toBe("week");
  expect(parseView("month")).toBe("month");
  expect(parseView("unit")).toBe("unit");
  expect(parseView(null)).toBe("fortnight");
  expect(parseView("fortnight")).toBe("fortnight");
  expect(parseView("nope")).toBe("fortnight");
  expect(VIEWS.map((v) => v.id)).toEqual([
    "fortnight",
    "day",
    "week",
    "month",
    "unit",
  ]);
});

test("a day is shown on its own date; a weekend shows the Monday after", () => {
  expect(dayToShow(mondays, "2026-12-16")).toBe("2026-12-16");
  expect(dayToShow(mondays, "2026-12-19")).toBe("2026-12-21");
  expect(dayToShow(mondays, "2026-12-20")).toBe("2026-12-21");
});

test("a day in a week with no pupil days shows the first day of the next week that has some", () => {
  expect(dayToShow(mondays, "2026-12-30")).toBe("2027-01-04");
  expect(dayToShow(mondays, "2027-02-01")).toBeNull();
});

test("the next and previous day skip weekends and weeks with no pupil days", () => {
  expect(nextWeekday(mondays, "2026-12-18")).toBe("2026-12-21");
  expect(nextWeekday(mondays, "2026-12-25")).toBe("2027-01-04");
  expect(nextWeekday(mondays, "2027-01-15")).toBeNull();
  expect(previousWeekday(mondays, "2026-12-21")).toBe("2026-12-18");
  expect(previousWeekday(mondays, "2027-01-04")).toBe("2026-12-25");
  expect(previousWeekday(mondays, "2026-12-14")).toBeNull();
});

test("a month is read from any date in it, and moves by whole months", () => {
  expect(monthOf("2026-12-22")).toBe("2026-12");
  expect(monthBounds("2026-12")).toEqual({
    from: "2026-12-01",
    to: "2026-12-31",
  });
  expect(monthBounds("2028-02").to).toBe("2028-02-29");
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2027-01", -1)).toBe("2026-12");
});

test("a month is laid out in rows of Monday to Sunday, padded with empty days", () => {
  const rows = monthRows("2026-12");
  // 1 Dec 2026 is a Tuesday, 31 Dec a Thursday: five rows
  expect(rows).toHaveLength(5);
  expect(rows[0]?.map((d) => d)).toEqual([
    null,
    "2026-12-01",
    "2026-12-02",
    "2026-12-03",
    "2026-12-04",
    "2026-12-05",
    "2026-12-06",
  ]);
  expect(rows.at(-1)?.[3]).toBe("2026-12-31");
  expect(rows.at(-1)?.[4]).toBeNull();
  expect(rows.flat().filter((d) => d !== null)).toHaveLength(31);
});

test("a span is said as dates and lessons taught, or declared", () => {
  expect(
    spanWords({
      from: "2026-11-17",
      to: "2026-11-19",
      lessons: 3,
      delivered: 0,
      declared: false,
    }),
  ).toEqual({ dates: "17 Nov to 19 Nov", taught: "0 of 3 taught" });
  expect(
    spanWords({
      from: "2026-11-17",
      to: "2026-11-17",
      lessons: 1,
      delivered: 1,
      declared: false,
    }).dates,
  ).toBe("17 Nov");
  expect(
    spanWords({
      from: null,
      to: null,
      lessons: 3,
      delivered: 3,
      declared: true,
    }),
  ).toEqual({ dates: "Declared", taught: "3 of 3 taught" });
  expect(
    spanWords({
      from: null,
      to: null,
      lessons: 0,
      delivered: 0,
      declared: false,
    }),
  ).toEqual({ dates: "Not taught", taught: "" });
});

test("the edges of the year are the first and last pupil days of the first and last weeks", () => {
  const first = [
    { date: "2026-08-31", kind: "holiday" },
    { date: "2026-09-03", kind: "holiday" },
    { date: "2026-09-04", kind: "pupil" },
    { date: "2026-09-05", kind: "weekend" },
  ];
  const last = [
    { date: "2027-06-28", kind: "pupil" },
    { date: "2027-06-29", kind: "pupil" },
    { date: "2027-06-30", kind: "holiday" },
  ];
  expect(pupilEdges(first, last)).toEqual({
    first: "2026-09-04",
    last: "2027-06-29",
  });
  expect(pupilEdges(undefined, undefined)).toEqual({ first: null, last: null });
});
