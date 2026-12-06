import { expect, test } from "vitest";
import {
  answerSentence,
  answersFor,
  confirmable,
  confirmSentence,
  draftQuestion,
  groupsOf,
  lessonLabel,
  MAX_WEEKS,
  missedNote,
  moreWeeksSentence,
  OTHER_OUTCOMES,
  type WaitingLesson,
  weekHeading,
  weeksToShow,
} from "./check-in-model.ts";

const lesson = (
  groupId: string,
  lessonId: string,
  date: string,
  title = "Demand",
): WaitingLesson => ({
  kind: "lesson",
  index: Number(lessonId.split("#")[1]),
  of: 3,
  courseId: "ial-business-u4",
  groupId,
  lessonId,
  slotKey: `${groupId}|${date}|5`,
  date,
  title,
});
const week = (weekOf: string) => ({ weekOf, lessons: [] });

test("at most four weeks are shown, the oldest first, and the rest are counted", () => {
  const weeks = ["10-05", "10-12", "10-19", "10-26", "11-02", "11-09"].map(
    (d) => week(`2026-${d}`),
  );
  const { shown, hidden } = weeksToShow(weeks);
  expect(MAX_WEEKS).toBe(4);
  expect(shown.map((w) => w.weekOf)).toEqual([
    "2026-10-05",
    "2026-10-12",
    "2026-10-19",
    "2026-10-26",
  ]);
  expect(hidden).toBe(2);
  expect(weeksToShow(weeks.slice(0, 4))).toEqual({
    shown: weeks.slice(0, 4),
    hidden: 0,
  });
  expect(weeksToShow([])).toEqual({ shown: [], hidden: 0 });
});

test("the words for the weeks that are not shown", () => {
  expect(moreWeeksSentence(1)).toBe("and 1 more week");
  expect(moreWeeksSentence(3)).toBe("and 3 more weeks");
});

test("a week's lessons are grouped one row per group, groups in order, lessons by date", () => {
  const rows = groupsOf([
    lesson("13 3", "ch1#1", "2026-10-26"),
    lesson("13 1", "ch1#2", "2026-10-28"),
    lesson("13 1", "ch1#1", "2026-10-26"),
    lesson("13 3", "ch1#2", "2026-10-30"),
  ]);
  expect(
    rows.map((r) => [r.groupId, r.lessons.map((l) => l.lessonId)]),
  ).toEqual([
    ["13 1", ["ch1#1", "ch1#2"]],
    ["13 3", ["ch1#1", "ch1#2"]],
  ]);
});

test("headings and the sentences that say what was saved", () => {
  expect(weekHeading("2026-11-16")).toBe("Week of Monday 16 November");
  expect(confirmSentence("13 1", "2026-11-16")).toBe(
    "Confirmed 13 1 for the week of Monday 16 November.",
  );
  const l = lesson("13 3", "ch1#1", "2026-10-26");
  expect(answerSentence(l, "skipped", false)).toBe(
    "13 3, Demand 1 of 3, Monday 26 October, period 5: saved as not finished: teach it again.",
  );
  expect(answerSentence(l, "half", false)).toBe(
    "13 3, Demand 1 of 3, Monday 26 October, period 5: saved as half done: carry on next lesson.",
  );
  expect(answerSentence(l, "homework", false)).toBe(
    "13 3, Demand 1 of 3, Monday 26 October, period 5: saved as set as homework.",
  );
  expect(answerSentence(l, "cover", true)).toBe(
    "13 3, Demand 1 of 3, Monday 26 October, period 5: saved as cover. The plan is now out of date: the notice above offers See what changes.",
  );
});

test("each lesson is named by its number and period, so the halves of a double differ", () => {
  const a = lesson("13 3", "ch1#2", "2026-11-12");
  const b = {
    ...lesson("13 3", "ch1#3", "2026-11-12"),
    slotKey: "13 3|2026-11-12|4",
  };
  expect(lessonLabel(a)).toBe("Demand 2 of 3, Thursday 12 November, period 5");
  expect(lessonLabel(b)).toBe("Demand 3 of 3, Thursday 12 November, period 4");
  // a spare lesson has no number
  expect(
    lessonLabel({
      ...a,
      lessonId: "flex:13 3:cp:a-ch3#1",
      title: "Past paper",
      index: null,
      of: null,
    }),
  ).toBe("Past paper, Thursday 12 November, period 5");
});

const draft: WaitingLesson = {
  kind: "draft",
  courseId: "ial-business-u4",
  groupId: "13 1",
  lessonId: "draft:ial-business-u4:13/A level/Report 4: Long",
  slotKey: "13 1|2027-03-05|6",
  date: "2027-03-05",
  title: "Assessment for Report 4",
  index: null,
  of: null,
};

test("a draft asks 'Assessment for Report 4: sat as planned?' and offers only sat as planned or not sat", () => {
  expect(draftQuestion(draft)).toBe("Assessment for Report 4: sat as planned?");
  expect(answersFor(draft)).toEqual([
    { value: "taught", label: "Sat as planned" },
    { value: "skipped", label: "Not sat" },
  ]);
});

test("a lesson can be answered cover, skipped or homework, with 'not as planned'", () => {
  expect(answersFor(lesson("13 1", "ch1#1", "2026-11-16"))).toBeNull();
});

test("a draft's saved sentence says sat as planned or not sat, never 'taught' or 'skipped'", () => {
  expect(answerSentence(draft, "skipped", false)).toBe(
    "13 1, Assessment for Report 4, Friday 5 March, period 6: saved as not sat.",
  );
  expect(answerSentence(draft, "taught", false)).toBe(
    "13 1, Assessment for Report 4, Friday 5 March, period 6: saved as sat as planned.",
  );
});

test("the check-in titles an extra 'Prices 3 of 3 · extra', and an answer says it too", () => {
  const extra: WaitingLesson = {
    ...lesson("13 1", "x:ch4#1", "2026-12-04", "Prices"),
    index: 3,
    of: 3,
    slotKey: "13 1|2026-12-04|6",
    extra: { n: 1, of: 1, reason: "set in most invented past papers" },
  };
  expect(lessonLabel(extra)).toBe(
    "Prices 3 of 3 · extra, Friday 4 December, period 6",
  );
  expect(answerSentence(extra, "taught", false)).toBe(
    "13 1, Prices 3 of 3 · extra, Friday 4 December, period 6: saved as taught.",
  );
  // her own lesson of the item says nothing of the kind
  const { extra: _, ...own } = extra;
  expect(lessonLabel({ ...own, lessonId: "ch4#2", index: 2 })).toBe(
    "Prices 2 of 3, Friday 4 December, period 6",
  );
});

test('the answers beside "as planned" use her words, and the stored values are unchanged', () => {
  expect(OTHER_OUTCOMES).toEqual([
    { value: "cover", label: "Cover" },
    { value: "skipped", label: "Not finished: teach it again" },
    { value: "half", label: "Half done: carry on next lesson" },
    { value: "homework", label: "Set as homework" },
  ]);
});

const herAssessment: WaitingLesson = {
  kind: "assessment",
  courseId: "ial-business-u4",
  groupId: "13 1",
  lessonId: "a-ch2",
  slotKey: "13 1|2026-11-27|6",
  date: "2026-11-27",
  title: "Unit test",
  index: null,
  of: null,
};

test("one of her assessments asks whether it happened and offers only Sat or Not sat (M6)", () => {
  expect(draftQuestion(herAssessment)).toBe(
    "Unit test: did this assessment happen?",
  );
  expect(answersFor(herAssessment)).toEqual([
    { value: "taught", label: "Sat" },
    { value: "skipped", label: "Not sat" },
  ]);
});

test("her assessment's saved sentence says sat or not sat", () => {
  expect(answerSentence(herAssessment, "taught", false)).toBe(
    "13 1, Unit test, Friday 27 November, period 6: saved as sat.",
  );
  expect(answerSentence(herAssessment, "skipped", false)).toBe(
    "13 1, Unit test, Friday 27 November, period 6: saved as not sat.",
  );
});

test("a week's one-click confirm leaves out an assessment the planner does not assume was sat", () => {
  const missed: WaitingLesson = { ...herAssessment, missed: true };
  const demand = lesson("13 1", "ch1#1", "2026-11-23");
  expect(confirmable([demand, herAssessment, missed])).toEqual([
    demand,
    herAssessment,
  ]);
  expect(missedNote(missed)).toBe(
    "Its lesson did not go as planned, so answer this one yourself.",
  );
  expect(missedNote(herAssessment)).toBeNull();
});

test("an assessment behind her position has no slot: its label says the day of her position, with no period (M6 gate fix)", () => {
  const behind: WaitingLesson = {
    ...herAssessment,
    slotKey: "",
    date: "2026-12-06",
    title: "Exam practice",
  };
  expect(lessonLabel(behind)).toBe("Exam practice, Sunday 6 December");
  expect(answerSentence(behind, "taught", false)).toBe(
    "13 1, Exam practice, Sunday 6 December: saved as sat.",
  );
});
