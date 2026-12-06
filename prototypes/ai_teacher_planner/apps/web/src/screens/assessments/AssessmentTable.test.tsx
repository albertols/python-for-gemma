import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { AssessmentsData } from "../../api/queries.ts";
import { AssessmentTable } from "./AssessmentTable.tsx";
import { answerRequest, sittingBox } from "./assessments-model.ts";

type Entry = AssessmentsData["entries"][number];
const draft = (over: Partial<Entry>): Entry => ({
  courseId: "ial-business-u4",
  groupId: "13 1",
  itemId: "draft:r4:13 1",
  origin: "rule",
  title: "Assessment for Report 3",
  type: "Drafted from your rule",
  marks: 20,
  durationMinutes: 30,
  extraTimeMinutes: 37,
  extraTimeWarning: null,
  date: "2026-11-13",
  scheduledDate: null,
  slotKey: "k|2026-11-13|3",
  slotUse: "whole",
  state: "assumed",
  termId: "T1",
  planned: true,
  noSlot: false,
  ...over,
});
const render = (entries: Entry[]) =>
  renderToStaticMarkup(
    <AssessmentTable
      data={
        {
          courses: [],
          entries,
          warnings: [],
          examEvents: [],
          reportWindows: [],
          parentsEvenings: [],
        } as AssessmentsData
      }
      groups={[
        {
          id: "13 1",
          colour: "g4",
          courseTitle: "IAL Business Unit 4",
          hasPlan: true,
        },
      ]}
      terms={[{ firstPupilDay: "2026-11-09", lastPupilDay: "2026-11-27" }]}
      today="2026-11-20"
      busy={false}
      onAnswer={() => {}}
    />,
  );

test("ticking a draft that waits sends the lesson-log answer 'taught' for its draft id, not a sitting", () => {
  const e = draft({});
  const box = sittingBox(e, "2026-11-20");
  expect(box).toEqual({ kind: "check-in", checked: false });
  expect(answerRequest(e, box as NonNullable<typeof box>, true)).toEqual({
    kind: "check-in",
    entries: [
      {
        groupId: "13 1",
        lessonId: "draft:r4:13 1",
        outcome: "taught",
        note: null,
      },
    ],
  });
  // it cannot be unticked, and a locked draft sends nothing
  expect(
    answerRequest(e, { kind: "check-in", checked: false }, false),
  ).toBeNull();
  expect(answerRequest(e, { kind: "locked", checked: true }, true)).toBeNull();
});

test("her own assessment sends a sitting, either way", () => {
  const e = draft({ origin: "scheme", itemId: "a-ch2", state: "sat" });
  expect(answerRequest(e, { kind: "sitting", checked: true }, false)).toEqual({
    kind: "sitting",
    courseId: "ial-business-u4",
    itemId: "a-ch2",
    groupId: "13 1",
    sat: false,
  });
});

test("a waiting draft has an enabled Sat box; one answered as sat shows ticked and locked; one that did not happen is locked; a coming one has none", () => {
  const waiting = render([draft({})]);
  expect(waiting).toMatch(/<input[^>]*type="checkbox"(?![^>]*disabled)/);
  expect(waiting).toContain("Ticking it answers it in the check-in");

  const sat = render([draft({ state: "sat" })]);
  expect(sat).toMatch(/<input[^>]*checked/);
  expect(sat).toMatch(/<input[^>]*disabled/);
  expect(sat).toContain("Answered in the check-in on Today");

  const missed = render([draft({ state: "missed" })]);
  expect(missed).toMatch(/<input[^>]*disabled/);
  expect(missed).not.toMatch(/<input[^>]*checked/);

  const coming = render([draft({ date: "2026-11-25", state: "planned" })]);
  expect(coming).not.toContain('type="checkbox"');
});

test("a column names its course beside the group", () => {
  expect(render([])).toContain("IAL Business Unit 4");
});

test("a run of empty weeks is one line, this week stays a row, and the whole year is one click away (M6 gate)", () => {
  const html = renderToStaticMarkup(
    <AssessmentTable
      data={
        {
          courses: [],
          entries: [draft({ date: "2026-11-13" })],
          warnings: [],
          examEvents: [],
          reportWindows: [],
          parentsEvenings: [],
        } as AssessmentsData
      }
      groups={[
        {
          id: "13 1",
          colour: "g4",
          courseTitle: "IAL Business Unit 4",
          hasPlan: true,
        },
      ]}
      terms={[{ firstPupilDay: "2026-11-09", lastPupilDay: "2027-01-29" }]}
      today="2026-11-20"
      busy={false}
      onAnswer={() => {}}
    />,
  );
  expect(html).toContain('data-week="2026-11-16"');
  expect(html).toContain("This week");
  expect(html).toContain("23 November to 25 January");
  expect(html).toContain("No assessments");
  expect(html).not.toContain('data-week="2026-12-07"');
  expect(html).toContain("Show the whole year");
});
