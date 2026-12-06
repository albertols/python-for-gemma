import {
  type Disruption,
  freshOnHead,
  type ParityReport,
  parity,
  sequence,
} from "@planner/domain";
import {
  paceWorldOn,
  SEED_TIMETABLE,
  shortWorld,
  withDisruptions,
} from "@planner/fixtures";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import {
  AGAINST_DEPARTMENT,
  COVER_WORK,
  measuredAgainst,
  TeacherLedMissed,
  WhereToday,
} from "./ParityScreen.tsx";
import {
  gapSentence,
  jitterSentence,
  ParityTable,
  slackWords,
} from "./ParityTable.tsx";

/** shortWorld after 13 3 loses its lesson on 17 November, period 5: one short before a1 (spec 17, scenario 6). */
function shortReport(): ParityReport {
  const world = shortWorld();
  const head = sequence(world);
  const closure: Disruption = {
    id: "closure",
    scope: { kind: "group", groupId: "13 3" },
    from: "2026-11-17",
    to: "2026-11-17",
    periods: [5],
    effect: "cancelled",
    reason: "Closure",
    source: "teacher",
  };
  const inputs = withDisruptions(world, [closure]);
  const [report] = parity({
    snapshot: freshOnHead(inputs, head),
    inputs,
    timetable: SEED_TIMETABLE,
    unitOf: () => "U1",
  });
  if (!report) throw new Error("no report");
  return report;
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

test("a slack in words: level, N spare, N short", () => {
  expect([0, 1, 3, -1, -2].map(slackWords)).toEqual([
    "level",
    "1 spare",
    "3 spare",
    "1 short",
    "2 short",
  ]);
});

test("the jitter line, verbatim for one lesson", () => {
  expect(jitterSentence(1)).toBe(
    "These groups are normally up to 1 lesson apart during a fortnight, because of the timetable",
  );
  expect(jitterSentence(2)).toBe(
    "These groups are normally up to 2 lessons apart during a fortnight, because of the timetable",
  );
  expect(jitterSentence(0)).toBe(
    "These groups normally stay level during a fortnight, because of the timetable",
  );
});

test("the gap today is named only when it is more than the timetable explains (spec 10.7)", () => {
  const within = "The groups are within the timetable's normal difference.";
  expect(gapSentence(null)).toBe(within);
  expect(
    gapSentence({
      ahead: "13 3",
      behind: "13 1",
      lessons: 1,
      beyondJitter: false,
    }),
  ).toBe(within);
  expect(
    gapSentence({
      ahead: "13 5",
      behind: "13 1",
      lessons: 3,
      beyondJitter: true,
    }),
  ).toBe(
    "13 5 is 3 lessons ahead of 13 1. That is more than the timetable explains.",
  );
});

test("the table: one row per checkpoint, one column per group, words with an icon, and See options only where a group is short", () => {
  const report = shortReport();
  const html = renderToStaticMarkup(
    createElement(ParityTable, { report, open: null, onSeeOptions: () => {} }),
  );
  expect(html).toContain("<caption");
  const headers = [...html.matchAll(/<th scope="col"[^>]*>([^<]*)</g)].map(
    (m) => m[1],
  );
  expect(headers).toEqual(["Checkpoint", "13 1", "13 3", "13 5"]);
  expect(html.match(/<th scope="row"/g)).toHaveLength(
    report.checkpoints.length,
  );
  // the a1 row: 13 1 has its spare lesson, 13 3 is short, 13 5 is level
  const a1 = html.split("<tr").find((r) => r.includes(">a1<")) ?? "";
  expect(text(a1)).toMatch(
    /^.*a1 .* 1 spare 1 short See options for 13 3 before a1 level$/,
  );
  expect(a1).toContain('data-icon="spare"');
  expect(a1).toContain('data-icon="short"');
  expect(a1).toContain('data-icon="level"');
  expect(html.match(/See options/g)).toHaveLength(1);
  // the icon is decoration: the words carry the meaning
  expect(html.match(/<svg[^>]*aria-hidden="true"/g)?.length).toBe(
    report.checkpoints.length * 3,
  );
});

test("teacher-led lessons missed, per group and unit, with the cover-work sentence", () => {
  const html = renderToStaticMarkup(
    createElement(TeacherLedMissed, {
      missed: [
        { groupId: "13 3", unit: "U1", lessons: 3 },
        { groupId: "13 5", unit: "Not in a unit", lessons: 1 },
      ],
    }),
  );
  expect(text(html)).toContain("13 3, U1: 3 lessons");
  expect(text(html)).toContain("13 5, Not in a unit: 1 lesson");
  expect(html).toContain(COVER_WORK);
  expect(COVER_WORK).toBe("The class covered these with cover work.");
  const none = renderToStaticMarkup(
    createElement(TeacherLedMissed, { missed: [] }),
  );
  expect(none).toContain("No teacher-led lessons were missed.");
  expect(none).not.toContain(COVER_WORK);
});

test("where each group is today: its next lesson on the up-to-date plan and the lessons delivered, or that none is left", () => {
  const html = renderToStaticMarkup(
    createElement(WhereToday, {
      positions: [
        {
          groupId: "13 1",
          nextLessonId: "ch3#2",
          itemTitle: "Markets",
          lessonName: "Markets 2 of 4",
          slotKey: "13 1|2026-11-20|6",
          delivered: 8,
        },
        {
          groupId: "13 3",
          nextLessonId: null,
          itemTitle: null,
          lessonName: null,
          slotKey: null,
          delivered: 17,
        },
      ],
      gap: null,
      jitter: 1,
    }),
  );
  expect(text(html)).toContain(
    "13 1: 8 lessons delivered; next is Markets 2 of 4, Friday 20 November, period 6",
  );
  expect(text(html)).toContain(
    "13 3: 17 lessons delivered; no lesson left to teach in the plan",
  );
  expect(text(html)).toContain(
    "The groups are within the timetable's normal difference.",
  );
  expect(text(html)).toContain(
    "These groups are normally up to 1 lesson apart during a fortnight, because of the timetable",
  );
});

// ---- M6 Task 6.2: 11D against the department's dates ----

/** 13 1 alone (as 11D is) with c1 at 7 lessons, measured against the department: 2 short before a1. */
function departmentReport(): ParityReport {
  const w = paceWorldOn("ial-business-u4", ["13 1"]);
  const world = {
    ...w,
    items: w.items.map((i) => (i.id === "c1" ? { ...i, lessons: 7 } : i)),
  };
  const [report] = parity({
    snapshot: sequence(world),
    inputs: world,
    timetable: SEED_TIMETABLE,
    unitOf: () => "U1",
    againstDepartment: true,
  });
  if (!report) throw new Error("no report");
  return report;
}

test("against the department: one column for the group, one row per dated assessment", () => {
  const report = departmentReport();
  const html = renderToStaticMarkup(
    createElement(ParityTable, { report, open: null, onSeeOptions: () => {} }),
  );
  const headers = [...html.matchAll(/<th scope="col"[^>]*>([^<]*)</g)].map(
    (m) => m[1],
  );
  expect(headers).toEqual(["Checkpoint", "13 1"]);
  expect(html.match(/<th scope="row"/g)).toHaveLength(1);
  expect(text(html)).toContain("a1");
  expect(text(html)).toContain("2 short See options for 13 1 before a1");
});

test("the sentence that says what a report is measured against", () => {
  expect(AGAINST_DEPARTMENT).toBe(
    "Compared with the department's assessment dates.",
  );
  expect(measuredAgainst(departmentReport())).toBe(AGAINST_DEPARTMENT);
  expect(measuredAgainst(shortReport())).toBeNull();
});

test("one group against the department: where it is today, with no gap and no jitter line", () => {
  const html = renderToStaticMarkup(
    createElement(WhereToday, {
      positions: [
        {
          groupId: "11D",
          nextLessonId: "ch1#1",
          itemTitle: "Demand",
          lessonName: "Demand 1 of 3",
          slotKey: "11D|2026-11-24|3",
          delivered: 0,
        },
      ],
      gap: null,
      jitter: 0,
      against: "department",
    }),
  );
  expect(text(html)).toContain(
    "11D: 0 lessons delivered; next is Demand 1 of 3, Tuesday 24 November, period 3",
  );
  expect(text(html)).not.toContain("timetable");
  expect(text(html)).not.toContain("groups");
});
