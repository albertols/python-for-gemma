import type { DraftPlacement, ReportOutcome } from "@planner/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { ApiError } from "../../api/client.ts";
import {
  AssessmentRuleCard,
  GoneList,
  SaveFailure,
} from "./AssessmentRuleCard.tsx";
import type { RuleView } from "./assessment-rule-model.ts";
import { DraftedList } from "./DraftedList.tsx";

const render = (el: ReactElement) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(MemoryRouter, null, el),
    ),
  );

const row = (name: string, over = {}) => ({
  reportKey: `13/A level/${name}`,
  name,
  deadline: "2027-03-12" as string | null,
  choice: "class" as const,
  isNew: false,
  period: null,
  ...over,
});
const outcome = (name: string, over = {}): ReportOutcome => ({
  ...row(name),
  status: "drafted",
  yours: [],
  ...over,
});
const draft: DraftPlacement = {
  draftId: "draft:c:13/A level/Report 4: Long",
  reportKey: "13/A level/Report 4: Long",
  reportName: "Report 4: Long",
  deadline: "2027-03-12",
  groupId: "13 1",
  slotKey: "13 1|2027-03-05|6",
  slotUse: "whole",
  marks: 20,
  durationMinutes: 30,
  covers: [],
  window: { from: "2027-02-26", to: "2027-03-05" },
  fallback: false,
  state: "planned",
};
const view = (over: Partial<RuleView> = {}): RuleView => ({
  rule: {
    courseId: "c",
    enabled: true,
    minDaysBefore: 7,
    maxDaysBefore: 14,
    usualMarks: 20,
    examPractice: true,
    choices: {},
  },
  switchable: true,
  board: "IAL",
  reports: [row("Report 4: Long")],
  outcomes: [outcome("Report 4: Long")],
  gone: [],
  drafts: [draft],
  skips: [],
  missingPositions: [],
  ...over,
});
const card = (v: RuleView) =>
  render(
    createElement(AssessmentRuleCard, { courseId: "c", view: v, titles: {} }),
  );
const drafts = (v: RuleView) =>
  render(
    createElement(DraftedList, {
      courseId: "c",
      view: v,
      titles: {},
      locked: false,
    }),
  );

test("not an IAL or IB course: one sentence, no rows, no drafts", () => {
  const v = view({ switchable: false });
  expect(card(v)).toContain(
    "Assessments are drafted from a rule for IAL and IB courses in this version.",
  );
  expect(card(v)).not.toContain("Save the rule");
  expect(drafts(v)).toBe("");
});

test("no reports: the calendar sentence", () => {
  const v = view({ reports: [], outcomes: [], drafts: [] });
  expect(card(v)).toContain(
    "The calendar has no report deadlines for this course&#x27;s groups.",
  );
  expect(drafts(v)).toBe("");
});

test("no plan can be proposed: the card names the groups, the drafts list asks for positions", () => {
  const v = view({
    outcomes: null,
    drafts: [],
    missingPositions: ["13 3", "13 5"],
  });
  const c = card(v);
  expect(c).toContain("No plan can be made yet");
  expect(c).toContain("13 3 and 13 5");
  expect(c).not.toContain("Drafted for");
  const d = drafts(v);
  expect(d).toContain(
    "Lock the pack and say where each group is to see the drafts.",
  );
  expect(d).not.toContain("Make it mine");
});

test("no drafts: the nothing-drafted sentence", () =>
  expect(drafts(view({ drafts: [] }))).toContain(
    "Nothing drafted: your own assessments cover every report that needs one.",
  ));

test("drafts show Make it mine and Not this time", () => {
  const d = drafts(view());
  expect(d).toContain("Assessment for Report 4");
  expect(d).toContain("Make it mine");
  expect(d).toContain("Not this time");
});

test("a new report has the New badge; a stored one does not", () => {
  expect(
    card(view({ reports: [row("Report 4: Long", { isNew: true })] })),
  ).toContain(">New<");
  expect(card(view())).not.toContain(">New<");
});

test("an unreadable deadline says date unknown, with its status line", () => {
  const v = view({
    reports: [row("Report 5: Long", { deadline: null })],
    outcomes: [
      outcome("Report 5: Long", { deadline: null, status: "date-unknown" }),
    ],
    drafts: [],
  });
  const c = card(v);
  expect(c).toContain("date unknown");
  expect(c).toContain("Date unknown: correct it in Setup");
});

test("a skipped report offers Draft it again", () =>
  expect(
    card(
      view({
        outcomes: [outcome("Report 4: Long", { status: "skipped" })],
        drafts: [],
      }),
    ),
  ).toContain("Draft it again"));

test("a report gone from the calendar has a Remove button", () => {
  const out = render(
    createElement(GoneList, {
      gone: [{ reportKey: "13/A level/Report 3: Full", choice: "mocks" }],
      onRemove: () => {},
    }),
  );
  expect(out).toContain("No longer in the calendar");
  expect(out).toContain("Report 3: Full");
  expect(out).toContain("Remove");
  expect(
    render(createElement(GoneList, { gone: [], onRemove: () => {} })),
  ).toBe("");
  // and the card lists it
  expect(
    card(
      view({
        gone: [{ reportKey: "13/A level/Report 3: Full", choice: "mocks" }],
      }),
    ),
  ).toContain("No longer in the calendar");
});

test("a refused save shows the API's sentence and each fault", () => {
  const out = render(
    createElement(SaveFailure, {
      error: new ApiError(422, "invalid-rule", "The rule was not saved.", [
        "The latest days before a report cannot be below 0.",
        "The usual marks must be from 1 to 200.",
      ]),
    }),
  );
  expect(out).toContain('role="alert"');
  expect(out).toContain("The rule was not saved.");
  expect(out).toContain(
    "<li>0-The latest days before a report cannot be below 0.</li>".replace(
      "0-",
      "",
    ),
  );
  expect(out).toContain("The usual marks must be from 1 to 200.");
});
