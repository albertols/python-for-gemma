import { describe, expect, test } from "vitest";
import type { AssessmentsData } from "../../api/queries.ts";
import {
  dateWords,
  emptyWords,
  eventsIn,
  kindWords,
  lengthWords,
  reportRows,
  sittingBox,
  stateWords,
  warningSentence,
  weekRows,
  weeksOf,
} from "./assessments-model.ts";

type Entry = AssessmentsData["entries"][number];
const entry = (over: Partial<Entry>): Entry => ({
  courseId: "c",
  groupId: "13 1",
  itemId: "a-ch2",
  origin: "scheme",
  title: "20 mark",
  type: "Test",
  marks: 20,
  durationMinutes: 30,
  extraTimeMinutes: 37,
  extraTimeWarning: null,
  date: "2026-11-13",
  scheduledDate: "2026-11-13",
  slotKey: "k|2026-11-13|3",
  slotUse: "whole",
  state: "planned",
  termId: "T1",
  planned: true,
  noSlot: false,
  ...over,
});
const terms = [
  {
    id: "T1" as const,
    firstPupilDay: "2026-09-02",
    lastPupilDay: "2026-12-18",
  },
  {
    id: "T3" as const,
    firstPupilDay: "2027-04-19",
    lastPupilDay: "2027-07-02",
  },
];

test("one row per Monday from the first term to the last, and any date outside them", () => {
  const weeks = weeksOf(terms, [entry({ date: "2027-07-09" })]);
  expect(weeks[0]).toBe("2026-08-31");
  expect(weeks.at(-1)).toBe("2027-07-05");
  expect(weeks).toContain("2026-11-09");
  expect(new Set(weeks).size).toBe(weeks.length);
});

test("an assessment says its kind, marks and whether it takes the lesson", () => {
  expect(kindWords(entry({ type: "Test", marks: 20 }))).toBe(
    "Test, 20 marks, a whole lesson",
  );
  // the type already says the marks: not said twice
  expect(
    kindWords(entry({ title: "Unit test", type: "20 mark", marks: 20 })),
  ).toBe("20 mark, a whole lesson");
  expect(kindWords(entry({ marks: null, slotUse: "in-lesson" }))).toBe(
    "Test, part of a lesson",
  );
});

test("a type that is the title is not said again (M6 gate)", () => {
  expect(
    kindWords(entry({ title: "20 mark", type: "20 mark", marks: 20 })),
  ).toBe("a whole lesson");
  expect(
    kindWords(
      entry({
        title: "12 mark",
        type: "12 Mark",
        marks: 12,
        slotUse: "in-lesson",
      }),
    ),
  ).toBe("part of a lesson");
  // the title does not say the marks: they are still said
  expect(kindWords(entry({ title: "Test", type: "Test", marks: 20 }))).toBe(
    "20 marks, a whole lesson",
  );
});

test("the length is said with extra time, or as not set", () => {
  expect(lengthWords(entry({}))).toBe("30 minutes, 37 with extra time");
  expect(
    lengthWords(entry({ durationMinutes: null, extraTimeMinutes: null })),
  ).toBe("Length not set");
});

test("the group's own date, with the department's beside it when it differs", () => {
  expect(dateWords(entry({}))).toBe("Friday 13 November");
  expect(dateWords(entry({ date: "2026-11-17" }))).toBe(
    "Tuesday 17 November (department date: Friday 13 November)",
  );
  expect(dateWords(entry({ date: null, scheduledDate: null }))).toBe(
    "No date yet",
  );
});

test("each state of a sitting is said in words", () => {
  expect(stateWords(entry({ state: "sat" }))).toBe("Sat");
  expect(stateWords(entry({ state: "not-sat" }))).toBe("Not sat");
  expect(stateWords(entry({ state: "assumed" }))).toBe("Assumed sat");
  expect(stateWords(entry({ state: "missed" }))).toBe(
    "Its lesson did not happen",
  );
  expect(stateWords(entry({ state: "planned" }))).toBe("Coming up");
});

test("Sat is a box only for a past assessment; a draft is answered in the check-in", () => {
  const today = "2026-11-20";
  expect(sittingBox(entry({ state: "assumed" }), today)).toEqual({
    kind: "sitting",
    checked: false,
  });
  expect(sittingBox(entry({ state: "sat" }), today)).toEqual({
    kind: "sitting",
    checked: true,
  });
  expect(sittingBox(entry({ date: "2026-11-20" }), today)).toBeNull();
  expect(sittingBox(entry({ date: null }), today)).toBeNull();
  expect(
    sittingBox(entry({ origin: "rule", state: "assumed" }), today),
  ).toEqual({ kind: "check-in", checked: false });
  expect(sittingBox(entry({ origin: "rule", state: "sat" }), today)).toEqual({
    kind: "locked",
    checked: true,
  });
  expect(
    sittingBox(entry({ origin: "rule", state: "not-sat" }), today),
  ).toEqual({ kind: "locked", checked: false });
});

test("an exam event marks the weeks it spans for its groups only", () => {
  const events = [
    {
      groupIds: ["13 1"],
      from: "2026-11-30",
      to: "2026-12-02",
      text: "Year 13 mocks",
      category: "mock-exams" as const,
      countsFor: ["13 1"],
    },
  ];
  expect(eventsIn(events, "13 1", "2026-11-30")).toHaveLength(1);
  expect(eventsIn(events, "13 3", "2026-11-30")).toHaveLength(0);
  expect(eventsIn(events, "13 1", "2026-12-07")).toHaveLength(0);
  expect(eventsIn(events, "13 1", "2026-11-23")).toHaveLength(0);
});

const names = {
  titleOf: (_g: string, id: string) =>
    id === "u4" ? "Unit 4 mock review" : id,
};
test("a warning is a sentence naming the group and the thing", () => {
  expect(
    warningSentence(
      {
        kind: "same-week",
        groupId: "13 1",
        weekOf: "2026-11-23",
        itemIds: ["a", "b"],
      },
      names,
    ),
  ).toBe("13 1 has two assessments in the week of 23 November");
  expect(
    warningSentence(
      {
        kind: "too-few-in-term",
        groupId: "IB S",
        termId: "T1",
        count: 1,
        needed: 2,
      },
      names,
    ),
  ).toBe("IB S has 1 assessment in term 1; you need 2");
  expect(
    warningSentence(
      {
        kind: "too-few-in-term",
        groupId: "13 3",
        termId: "T2",
        count: 0,
        needed: 2,
      },
      names,
    ),
  ).toBe("13 3 has no assessments in term 2; you need 2");
  expect(
    warningSentence({ kind: "no-date", groupId: "13 3", itemId: "u4" }, names),
  ).toBe("13 3: 'Unit 4 mock review' has no date yet");
  expect(
    warningSentence(
      {
        kind: "in-exam-week",
        groupId: "13 1",
        itemId: "a",
        date: "2026-12-01",
        eventText: "Year 13 mocks",
      },
      names,
    ),
  ).toBe("13 1: 'a' is dated 1 December, in an exam week (Year 13 mocks)");
  expect(
    warningSentence(
      { kind: "no-slot", groupId: "13 1", itemId: "a", date: "2026-11-13" },
      names,
    ),
  ).toBe("13 1: 'a' is dated 13 November, but the plan has no lesson for it");
});

test("report dates: the next 14 days first, then the rest by date", () => {
  const rows = reportRows(
    [
      {
        id: "1",
        yearGroup: 11,
        programme: null,
        name: "Report 1",
        dataDeadline: "2027-03-10",
        hodReview: null,
        sentHome: null,
      },
      {
        id: "2",
        yearGroup: 11,
        programme: null,
        name: "Report 2",
        dataDeadline: "2026-11-30",
        hodReview: "2026-12-04",
        sentHome: "2026-12-11",
      },
      {
        id: "3",
        yearGroup: 11,
        programme: null,
        name: "Old",
        dataDeadline: "2026-10-01",
        hodReview: "2026-10-05",
        sentHome: "2026-10-09",
      },
    ],
    "2026-11-20",
  );
  expect(rows.map((r) => r.id)).toEqual(["2", "3", "1"]);
  expect(rows[0]?.soon).toBe(true);
  expect(rows[1]?.soon).toBe(false);
});

describe("the weeks shown by default (M6 gate)", () => {
  const entries = [
    // answered: an earlier term's week with nothing to answer is not shown
    entry({ date: "2026-10-09", state: "sat" }),
    // waits for her answer
    entry({ itemId: "a-x", date: "2026-11-13", state: "assumed" }),
    entry({ itemId: "a-y", date: "2027-05-07", state: "planned" }),
  ];
  const rows = (today: string, wholeYear = false) =>
    weekRows({
      weeks: weeksOf(terms, entries),
      terms,
      entries,
      events: [],
      groupIds: ["13 1"],
      today,
      wholeYear,
    });

  test("from the current term on, with an earlier week that still needs an answer", () => {
    const shown = rows("2027-04-28");
    expect(shown[0]).toEqual({
      kind: "week",
      monday: "2026-11-09",
      thisWeek: false,
    });
    expect(
      shown.some((r) => r.kind === "week" && r.monday === "2026-10-05"),
    ).toBe(false);
    // the current term starts on Monday 19 April; this week is shown as a week
    expect(shown[1]).toEqual({
      kind: "week",
      monday: "2027-04-19",
      thisWeek: false,
    });
    expect(shown).toContainEqual({
      kind: "week",
      monday: "2027-04-26",
      thisWeek: true,
    });
  });

  test("runs of empty weeks are one line; a lone empty week and this week stay rows", () => {
    const shown = rows("2027-04-28");
    expect(shown).toContainEqual({
      kind: "week",
      monday: "2027-05-03",
      thisWeek: false,
    });
    expect(shown.at(-1)).toEqual({
      kind: "empty",
      from: "2027-05-10",
      to: "2027-06-28",
    });
    expect(emptyWords({ from: "2026-12-21", to: "2027-05-03" })).toBe(
      "21 December to 3 May: no assessments",
    );
  });

  test("the whole year is every week, none collapsed", () => {
    const all = rows("2027-04-28", true);
    expect(all.every((r) => r.kind === "week")).toBe(true);
    expect(all).toHaveLength(weeksOf(terms, entries).length);
  });
});

test("an undated assessment of hers behind her position, assumed sat, has a Sat box (M6 gate fix)", () => {
  expect(
    sittingBox(
      entry({ date: null, slotKey: null, state: "assumed" }),
      "2026-12-07",
    ),
  ).toEqual({ kind: "sitting", checked: false });
  // an undated one still to come has none
  expect(
    sittingBox(
      entry({ date: null, slotKey: null, state: "planned" }),
      "2026-12-07",
    ),
  ).toBeNull();
});

test("an undated one behind her position keeps its Sat box once answered, either way, as the planner takes a changed answer (gate review)", () => {
  const behind = { date: null, slotKey: null };
  expect(sittingBox(entry({ ...behind, state: "sat" }), "2026-12-07")).toEqual({
    kind: "sitting",
    checked: true,
  });
  expect(
    sittingBox(entry({ ...behind, state: "not-sat" }), "2026-12-07"),
  ).toEqual({ kind: "sitting", checked: false });
});

test("an undated one behind her position does not say it still needs a date (gate review)", () => {
  expect(
    dateWords(
      entry({
        date: null,
        slotKey: null,
        scheduledDate: null,
        state: "assumed",
      }),
    ),
  ).toBe("No date: before your position");
  expect(
    dateWords(
      entry({
        date: null,
        slotKey: null,
        scheduledDate: null,
        state: "planned",
      }),
    ),
  ).toBe("No date yet");
});
