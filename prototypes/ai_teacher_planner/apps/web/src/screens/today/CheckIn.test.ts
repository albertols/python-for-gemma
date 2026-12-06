import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CheckInLoading, CheckInView } from "./CheckIn.tsx";
import type { WaitingWeek } from "./check-in-model.ts";

const week = (weekOf: string, groups: string[]): WaitingWeek => ({
  weekOf,
  lessons: groups.map((g) => ({
    kind: "lesson" as const,
    courseId: "ial-business-u4",
    groupId: g,
    lessonId: "ch1#1",
    slotKey: `${g}|${weekOf}|5`,
    date: weekOf,
    title: "Demand",
    index: 1,
    of: 3,
  })),
});
const html = (weeks: WaitingWeek[], error: string | null = null) =>
  renderToStaticMarkup(
    createElement(CheckInView, {
      weeks,
      colours: new Map(),
      busy: false,
      error,
      onSave: async () => true,
    }),
  );
const MONDAYS = [
  "2026-10-05",
  "2026-10-12",
  "2026-10-19",
  "2026-10-26",
  "2026-11-02",
  "2026-11-09",
];

test("six waiting weeks show only the oldest, with one button for the other five", () => {
  const out = html(MONDAYS.map((m) => week(m, ["13 1"])));
  expect(out.match(/<h3/g)).toHaveLength(1);
  expect(out).toContain("Week of Monday 5 October");
  expect(out).not.toContain("Week of Monday 12 October");
  expect(out).toContain("5 more weeks wait for an answer — Show");
  expect(out).toContain('aria-expanded="false"');
});

test("one week waiting has no button for others", () => {
  const out = html([week(MONDAYS[0] ?? "", ["13 1"])]);
  expect(out).not.toContain("more week");
});

test("two weeks: the second waits behind a button", () => {
  const out = html(MONDAYS.slice(0, 2).map((m) => week(m, ["13 1"])));
  expect(out).toContain("1 more week waits for an answer — Show");
});

test("each group has one button for its whole week and each lesson its own way out", () => {
  const out = html([week("2026-11-16", ["13 1", "13 3"])]);
  expect(out.match(/Confirm 13 [13]/g)).toHaveLength(2);
  expect(out).toContain("for the week of Monday 16 November");
  expect(out).toContain(
    'aria-label="Not as planned: 13 3, Demand 1 of 3, Monday 16 November, period 5"',
  );
});

test("with nothing waiting it says so in one line", () => {
  const out = html([]);
  expect(out).toContain("Nothing to confirm: every past lesson has an answer.");
  expect(out).not.toContain("<h3");
});

test("a refused save is shown as an alert", () => {
  expect(html([week("2026-11-16", ["13 1"])], "Nothing was saved.")).toContain(
    'role="alert"',
  );
});

test("two lessons of a double have different button names and legends", () => {
  const w = week("2026-11-09", ["13 3"]);
  const [first] = w.lessons;
  if (!first) throw new Error("a lesson");
  w.lessons = [
    {
      ...first,
      lessonId: "ch1#2",
      slotKey: "13 3|2026-11-12|3",
      date: "2026-11-12",
      index: 2,
    },
    {
      ...first,
      lessonId: "ch1#3",
      slotKey: "13 3|2026-11-12|4",
      date: "2026-11-12",
      index: 3,
    },
  ];
  const out = html([w]);
  const names = [...out.matchAll(/aria-label="(Not as planned[^"]*)"/g)].map(
    (m) => m[1],
  );
  expect(names).toEqual([
    "Not as planned: 13 3, Demand 2 of 3, Thursday 12 November, period 3",
    "Not as planned: 13 3, Demand 3 of 3, Thursday 12 November, period 4",
  ]);
});

test("while the lessons load, the section says so", () => {
  expect(renderToStaticMarkup(createElement(CheckInLoading))).toContain(
    "Loading the check-in",
  );
});

test("a draft row asks whether it was sat and offers only Sat as planned and Not sat", () => {
  const out = html([
    {
      weekOf: "2027-03-01",
      lessons: [
        {
          kind: "draft",
          courseId: "ial-business-u4",
          groupId: "13 1",
          lessonId: "draft:ial-business-u4:13/A level/Report 4: Long",
          slotKey: "13 1|2027-03-05|6",
          date: "2027-03-05",
          title: "Assessment for Report 4",
          index: null,
          of: null,
        },
      ],
    },
  ]);
  expect(out).toContain("Assessment for Report 4: sat as planned?");
  expect(out).toContain("Sat as planned");
  expect(out).toContain("Not sat");
  // no way into the cover, skipped or homework form, which the planner would refuse
  expect(out).not.toContain("Not as planned");
  expect(out).not.toContain("Set as homework");
  expect(out).not.toContain("Cover");
});

test("one of her assessments whose slot has passed asks whether it happened, with Sat and Not sat only (M6)", () => {
  const out = html([
    {
      weekOf: "2026-11-23",
      lessons: [
        {
          kind: "assessment",
          courseId: "ial-business-u4",
          groupId: "13 1",
          lessonId: "a-ch2",
          slotKey: "13 1|2026-11-27|6",
          date: "2026-11-27",
          title: "Unit test",
          index: null,
          of: null,
        },
      ],
    },
  ]);
  expect(out).toContain("Unit test: did this assessment happen?");
  expect(out).toContain(
    'aria-label="Sat: 13 1, Unit test, Friday 27 November, period 6"',
  );
  expect(out).toContain(
    'aria-label="Not sat: 13 1, Unit test, Friday 27 November, period 6"',
  );
  expect(out).not.toContain("Not as planned");
  expect(out).not.toContain("Sat as planned");
});

test("a missed assessment is answered on its own: a group with nothing else that week has no Confirm button", () => {
  const out = html([
    {
      weekOf: "2026-12-07",
      lessons: [
        {
          kind: "assessment",
          courseId: "ial-business-u4",
          groupId: "13 1",
          lessonId: "a-ch3",
          slotKey: "13 1|2026-12-11|6",
          date: "2026-12-11",
          title: "Unit test",
          index: null,
          of: null,
          missed: true,
        },
      ],
    },
  ]);
  expect(out).toContain("Unit test: did this assessment happen?");
  expect(out).toContain(
    "Its lesson did not go as planned, so answer this one yourself.",
  );
  expect(out).not.toContain("Confirm 13 1");
});

test("an assessment with no slot names no period (M6 gate fix)", () => {
  const out = html([
    {
      weekOf: "2026-11-30",
      lessons: [
        {
          kind: "assessment",
          courseId: "igcse-business",
          groupId: "11D",
          lessonId: "a-x",
          slotKey: "",
          date: "2026-12-06",
          title: "Exam practice",
          index: null,
          of: null,
        },
      ],
    },
  ]);
  expect(out).toContain("Exam practice: did this assessment happen?");
  expect(out).not.toContain("period");
});
