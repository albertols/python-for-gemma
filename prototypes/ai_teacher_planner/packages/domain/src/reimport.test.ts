import {
  SEED_GROUPS,
  SEED_TERMS,
  SEED_TIMETABLE,
  syntheticRows,
  withClosure,
  withReworded,
} from "@planner/fixtures";
import { expect, test } from "vitest";
import { type CalendarRow, toCalendarDays } from "./calendar.ts";
import { eventCandidates } from "./events.ts";
import { diffCalendar, newCandidates } from "./reimport.ts";
import { buildSlots } from "./slots.ts";

const rows = syntheticRows();
const MOCK_WEEK = [
  "2027-01-11",
  "2027-01-12",
  "2027-01-13",
  "2027-01-14",
  "2027-01-15",
];

/** The wordings she could confirm in these rows, for the seed groups and timetable. */
const candidatesOf = (r: readonly CalendarRow[]) => {
  const days = toCalendarDays(r, SEED_TERMS);
  const slots = buildSlots({
    days,
    timetables: [SEED_TIMETABLE],
    groups: SEED_GROUPS,
    disruptions: [],
  });
  return eventCandidates({ rows: r, days, groups: SEED_GROUPS, slots });
};

test("the same rows give no changes", () =>
  expect(diffCalendar(rows, rows)).toEqual([]));

test("a day that loses its label is label-changed", () =>
  expect(diffCalendar(rows, withClosure("2026-12-10"))).toEqual([
    expect.objectContaining({ date: "2026-12-10", kind: "label-changed" }),
  ]));

test("a label-changed entry carries the row before and after", () => {
  const [change] = diffCalendar(rows, withClosure("2026-12-10"));
  expect(change?.before).toMatchObject({ date: "2026-12-10", weekLabel: "W2" });
  expect(change?.after).toMatchObject({
    date: "2026-12-10",
    weekLabel: null,
    secondaryEvent: "School closed",
  });
});

test("changed event text is text-changed and gives a new candidate", () => {
  const next = withReworded("Mock exams", "Mock examinations");
  const changes = diffCalendar(rows, next);
  expect(changes.map((c) => [c.date, c.kind])).toEqual(
    MOCK_WEEK.map((d) => [d, "text-changed"]),
  );
  const before = candidatesOf(rows);
  const fresh = newCandidates(before, candidatesOf(next));
  // asked again as a new wording, for each year she teaches that has the mock
  // week, on the same days as the old wording (the days she teaches that year)
  const old = before.filter((c) => c.wordingKey === "mock exams");
  expect(old.map((c) => c.yearGroup).sort()).toEqual([11, 13]);
  expect(fresh.map((c) => [c.yearGroup, c.wordingKey, c.dates])).toEqual(
    old.map((c) => [c.yearGroup, "mock examinations", c.dates]),
  );
  expect(fresh.every((c) => c.presort.category === "mock-exams")).toBe(true);
});

test("the same wordings give no new candidate", () =>
  expect(newCandidates(candidatesOf(rows), candidatesOf(rows))).toEqual([]));

test("a wording with more dates is not new", () => {
  const before = candidatesOf(rows);
  const grown = before.map((c) => ({
    ...c,
    dates: [...c.dates, "2027-06-01"],
  }));
  expect(newCandidates(before, grown)).toEqual([]);
});

test("row order does not matter", () => {
  const next = withReworded(
    "Mock exams",
    "Mock examinations",
    withClosure("2026-12-10"),
  );
  const sorted = diffCalendar(rows, next);
  expect(sorted.map((c) => c.date)).toEqual(["2026-12-10", ...MOCK_WEEK]);
  expect(diffCalendar([...rows].reverse(), [...next].reverse())).toEqual(
    sorted,
  );
});

test("a day only in the new rows is added, a day only in the old is removed", () => {
  const last = rows.filter((r) => r.date !== "2026-08-01");
  const next = rows.filter((r) => r.date !== "2027-06-30");
  expect(diffCalendar(last, next)).toEqual([
    {
      date: "2026-08-01",
      kind: "added",
      before: null,
      after: rows.find((r) => r.date === "2026-08-01"),
    },
    {
      date: "2027-06-30",
      kind: "removed",
      before: rows.find((r) => r.date === "2027-06-30"),
      after: null,
    },
  ]);
});

test("rows with the same hash are the same row", () => {
  // the hash is what was imported: a row is compared by it, not field by field
  const same = rows.map((r) =>
    r.date === "2026-12-10" ? { ...r, byYear: { ...r.byYear } } : r,
  );
  expect(diffCalendar(rows, same)).toEqual([]);
});
