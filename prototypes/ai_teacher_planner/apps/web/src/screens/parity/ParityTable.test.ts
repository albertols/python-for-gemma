import {
  type Disruption,
  freshOnHead,
  type ParityReport,
  parity,
  sequence,
} from "@planner/domain";
import { SEED_TIMETABLE, shortWorld, withDisruptions } from "@planner/fixtures";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { COVER_WORK, nextLessons, TeacherLedMissed } from "./ParityScreen.tsx";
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

test("the gap today, and when it is more than the timetable explains", () => {
  expect(gapSentence(null)).toBe("Every group has taught as many lessons.");
  expect(
    gapSentence({
      ahead: "13 3",
      behind: "13 1",
      lessons: 1,
      beyondJitter: false,
    }),
  ).toBe("13 3 is 1 lesson ahead of 13 1.");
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

test("each group's next lesson from today on, never a spare lesson or a past one", () => {
  const next = nextLessons(
    [
      {
        groupId: "13 1",
        lessonId: "ch1#1",
        slotKey: "13 1|2026-11-19|2",
        state: "planned",
        mergedInto: null,
      },
      {
        groupId: "13 1",
        lessonId: "flex:13 1:cp:a1#1",
        slotKey: "13 1|2026-11-20|1",
        state: "planned",
        mergedInto: null,
      },
      {
        groupId: "13 1",
        lessonId: "ch1#3",
        slotKey: "13 1|2026-11-23|5",
        state: "planned",
        mergedInto: null,
      },
      {
        groupId: "13 1",
        lessonId: "ch1#2",
        slotKey: "13 1|2026-11-23|2",
        state: "planned",
        mergedInto: null,
      },
      {
        groupId: "13 3",
        lessonId: "ch1#2",
        slotKey: null,
        state: "planned",
        mergedInto: null,
      },
    ],
    ["13 1", "13 3"],
    "2026-11-20",
  );
  expect(next.get("13 1")).toEqual({
    lessonId: "ch1#2",
    slotKey: "13 1|2026-11-23|2",
  });
  expect(next.has("13 3")).toBe(false);
});
