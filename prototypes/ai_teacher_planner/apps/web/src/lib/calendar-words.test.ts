import type { CalendarRow } from "@planner/domain";
import { expect, test } from "vitest";
import {
  changeSentence,
  eventSourceSentence,
  schoolChangedSentence,
} from "./calendar-words.ts";

const row = (over: Partial<CalendarRow> = {}): CalendarRow => ({
  date: "2026-12-10",
  rawLabel: "W2",
  weekLabel: "W2",
  afterSchool: null,
  datesOfImportance: null,
  secondaryEvent: null,
  byYear: {},
  hash: "h1",
  ...over,
});

test("a day that lost its week label says which week it was and that it now has none", () => {
  expect(
    changeSentence({
      date: "2026-12-10",
      kind: "label-changed",
      before: row(),
      after: row({ rawLabel: null, weekLabel: null, hash: "h2" }),
    }),
  ).toBe("Thursday 10 December 2026: was Week 2, now has no week label");
});

test("a relabelled day, a day whose notes changed, a new day and a day gone each get their own sentence", () => {
  expect(
    changeSentence({
      date: "2026-12-10",
      kind: "label-changed",
      before: row({ weekLabel: null, rawLabel: null }),
      after: row({ weekLabel: "W1", rawLabel: "W1", hash: "h2" }),
    }),
  ).toBe("Thursday 10 December 2026: had no week label, now Week 1");
  expect(
    changeSentence({
      date: "2026-12-10",
      kind: "text-changed",
      before: row(),
      after: row({ hash: "h2" }),
    }),
  ).toBe("Thursday 10 December 2026: its notes or events changed");
  expect(
    changeSentence({
      date: "2026-12-10",
      kind: "added",
      before: null,
      after: row(),
    }),
  ).toBe("Thursday 10 December 2026: new in the calendar");
  expect(
    changeSentence({
      date: "2026-12-10",
      kind: "removed",
      before: row(),
      after: null,
    }),
  ).toBe("Thursday 10 December 2026: no longer in the calendar");
});

test("a date she fixed whose text the school changed says what it was and what the file says now", () => {
  expect(
    schoolChangedSentence({
      kind: "report-window",
      label: "Year 7 Report 1: Short",
      field: "dataDeadline",
      yours: "2027-03-12",
      raw: "Wednesday 10th March 2027",
      date: "2027-03-10",
    }),
  ).toBe(
    'Year 7 Report 1: Short, data deadline: you had 12 March 2027; the file now says "Wednesday 10th March 2027" (10 March 2027).',
  );
  expect(
    schoolChangedSentence({
      kind: "parents-evening",
      label: "Year 11 Parent Meeting",
      field: "date",
      yours: "2026-10-28",
      raw: "Parent Meeting: soon",
      date: null,
    }),
  ).toBe(
    'Year 11 Parent Meeting: you had 28 October 2026; the file now says "Parent Meeting: soon", which cannot be read as a date.',
  );
});

test("where an event's sort came from: the rule's words, or no rule", () => {
  expect(eventSourceSentence("trip")).toBe('Sorted by the rule for "trip".');
  expect(eventSourceSentence(null)).toBe("No rule matched this wording.");
});
