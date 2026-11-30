import type { CalendarRow } from "@planner/domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ReimportPreviewData } from "../../api/queries.ts";
import {
  NOTHING_CHANGED,
  ReimportSummary,
  SCHOOL_CHANGED_DATE,
} from "./ReimportPanel.tsx";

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
const base: ReimportPreviewData = {
  ok: true,
  unchanged: false,
  fileHash: "f",
  findings: [],
  changes: [],
  newEvents: [],
  schoolChangedDates: [],
  preview: {
    proposals: [],
    affected: [],
    teacherLedLost: {},
    corrections: 0,
    logChanges: [],
  },
};
const html = (data: ReimportPreviewData) =>
  renderToStaticMarkup(createElement(ReimportSummary, { data }));
const text = (data: ReimportPreviewData) =>
  html(data)
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

test("the same file again is said in one line, and nothing else", () => {
  expect(text({ ...base, unchanged: true, changes: [] })).toBe(NOTHING_CHANGED);
});

test("a closure lists the day, and a new wording and a rewritten date of hers are listed", () => {
  const shown = text({
    ...base,
    changes: [
      {
        date: "2026-12-10",
        kind: "label-changed",
        before: row(),
        after: row({ weekLabel: null, rawLabel: null, hash: "h2" }),
      },
    ],
    newEvents: [
      {
        wordingKey: "geography field trip",
        text: "Geography field trip",
        column: "events",
        yearGroup: 12,
        dates: ["2026-12-02"],
        presort: { category: "trip", suggestion: "unsure", rule: "trip" },
      },
    ],
    schoolChangedDates: [
      {
        kind: "report-window",
        label: "Year 7 Report 1: Short",
        field: "dataDeadline",
        yours: "2027-03-12",
        raw: "Wednesday 10th March 2027",
        date: "2027-03-10",
      },
    ],
  });
  expect(shown).toContain(
    "Thursday 10 December 2026: was Week 2, now has no week label",
  );
  expect(shown).toContain('"Geography field trip", Year 12, 2 Dec');
  expect(shown).toContain(SCHOOL_CHANGED_DATE);
  expect(shown).toContain("Year 7 Report 1: Short, data deadline");
  expect(shown).not.toContain(NOTHING_CHANGED);
});

test("a file with an error says nothing can be saved and lists why", () => {
  const shown = text({
    ...base,
    ok: false,
    findings: [
      {
        kind: "missing-sheet",
        severity: "error",
        sheetRow: null,
        date: null,
        message: "The workbook has no calendar sheet.",
      },
    ],
  });
  expect(shown).toContain("nothing can be saved");
  expect(shown).toContain("The workbook has no calendar sheet.");
});
