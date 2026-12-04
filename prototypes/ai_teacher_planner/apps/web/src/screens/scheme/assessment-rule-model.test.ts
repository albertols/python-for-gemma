import type { DraftPlacement, ReportOutcome } from "@planner/domain";
import { expect, test } from "vitest";
import {
  coversText,
  deadlineText,
  draftLine,
  groupsText,
  lengthText,
  outcomeOnly,
  reportLine,
  statusLine,
} from "./assessment-rule-model.ts";

const outcome = (over: Partial<ReportOutcome>): ReportOutcome => ({
  reportKey: "13/A level/Report 2: Short",
  name: "Report 2: Short",
  deadline: "2026-12-09",
  choice: "class",
  isNew: false,
  period: null,
  status: "yours",
  yours: ["a-ch2"],
  ...over,
});
const titles = { "a-ch2": "20 mark", a: "A", b: "B" };
const d13_1: DraftPlacement = {
  draftId: "draft:c:13/A level/Report 4: Long",
  reportKey: "13/A level/Report 4: Long",
  reportName: "Report 4: Long",
  deadline: "2027-03-12",
  groupId: "13 1",
  slotKey: "13 1|2027-03-05|6",
  slotUse: "whole",
  marks: 20,
  durationMinutes: 30,
  covers: ["ch4"],
  window: { from: "2027-02-26", to: "2027-03-05" },
  fallback: false,
  state: "planned",
};
const names = { ch4: "Prices" };

test("a report line", () =>
  expect(reportLine(outcome({}), titles, [])).toBe(
    "Report 2: Short · Wed 9 Dec 2026 · Covered by your assessment: 20 mark",
  ));

test("a draft line", () =>
  expect(draftLine(d13_1, names)).toBe(
    "13 1 · Friday 5 March, period 6 · 30 minutes, whole lesson · Covers Prices · 7 days before Report 4 (12 Mar)",
  ));

test("several covered items read first to last", () => {
  expect(coversText(["Demand", "Supply", "Markets"])).toBe(
    "Covers Demand to Markets (3 topics)",
  );
  expect(coversText(["Demand", "Supply"])).toBe("Covers Demand and Supply");
  expect(coversText(["Demand"])).toBe("Covers Demand");
  expect(coversText([])).toBe("");
});

test("every status has a line, or none for the two the radio already says", () => {
  const groups = ["13 1", "13 3", "13 5"];
  const line = (status: ReportOutcome["status"], over = {}) =>
    statusLine(outcome({ status, ...over }), titles, groups);
  expect(line("past")).toBe("Past");
  expect(line("yours")).toBe("Covered by your assessment: 20 mark");
  expect(line("yours", { yours: ["a", "b"] })).toBe(
    "Covered by your assessment: A and B",
  );
  expect(line("drafted")).toBe("Drafted for 13 1, 13 3 and 13 5");
  expect(statusLine(outcome({ status: "drafted" }), titles, [])).toBe(
    "Drafted, and sat in every group",
  );
  expect(line("skipped")).toBe("Not this time");
  expect(line("no-lesson")).toBe("No lesson in its period");
  expect(line("date-unknown")).toBe("Date unknown: correct it in Setup");
  expect(line("not-class")).toBeNull();
  // mocks count: nothing to say, even when one of her assessments falls in the period
  expect(line("not-class", { choice: "mocks", yours: ["a"] })).toBeNull();
});

test("dates and lengths", () => {
  expect(deadlineText("2026-12-09")).toBe("Wed 9 Dec 2026");
  expect(deadlineText(null)).toBe("date unknown");
  expect(lengthText(30, "whole")).toBe("30 minutes, whole lesson");
  expect(lengthText(15, "in-lesson")).toBe("15 minutes, part of a lesson");
  expect(lengthText(null, "whole")).toBe("whole lesson");
  expect(groupsText(["13 1"])).toBe("13 1");
  expect(groupsText(["13 1", "13 3"])).toBe("13 1 and 13 3");
});

test("what the rule's usual marks work out to", () => {
  expect(outcomeOnly(20, "IAL")).toBe("30 minutes, whole lesson");
  expect(outcomeOnly(10, "IAL")).toBe("15 minutes, part of a lesson");
  // IB and IGCSE have no default length for a mark, so no minutes
  expect(outcomeOnly(20, "IB")).toBe("whole lesson");
  expect(outcomeOnly(20, "IGCSE")).toBe("whole lesson");
});
