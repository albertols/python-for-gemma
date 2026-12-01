import type { HlStatus, Runway } from "@planner/domain";
import { expect, test } from "vitest";
import {
  choiceLabel,
  finishByChange,
  flagSentence,
  insteadSentence,
  lessonName,
  NOTHING_READY,
  nothingReady,
  paper3Sentence,
  runwaySentence,
  slotPinChange,
  slotWhen,
  tracksSentence,
  unlockSentence,
} from "./hl-helper-model.ts";

const runwayOf = (hlSlots: number, eligibleLessons: number): Runway => ({
  fortnight: { w1: "2026-11-30", w2: "2026-12-07", breakBefore: false },
  hlSlots,
  eligibleLessons,
  enough: eligibleLessons >= hlSlots,
});
const titles = {
  k2: "Invented k2",
  k3: "k3",
  h1: "h1",
  p3: "Paper 3 preparation",
};
const topics = [
  { itemId: "h1", title: "h1", lastLessonId: "h1#2", finishBy: null },
  {
    itemId: "p3",
    title: "Paper 3 preparation",
    lastLessonId: "p3#4",
    finishBy: null,
  },
];

test("the runway in words: enough, or how many are ready for how many slots", () => {
  expect(runwaySentence(runwayOf(4, 6), "IB H")).toEqual({
    enough: true,
    text: "Next fortnight: 4 IB H lessons, 6 lessons ready.",
  });
  expect(runwaySentence(runwayOf(4, 2), "IB H")).toEqual({
    enough: false,
    text: "Next fortnight: 4 IB H lessons. Only 2 lessons are ready for 4 slots.",
  });
  expect(runwaySentence(runwayOf(1, 1), "IB H").text).toBe(
    "Next fortnight: 1 IB H lesson, 1 lesson ready.",
  );
  expect(runwaySentence(runwayOf(4, 1), "IB H").text).toBe(
    "Next fortnight: 4 IB H lessons. Only 1 lesson is ready for 4 slots.",
  );
  expect(runwaySentence(runwayOf(4, 0), "IB H").text).toBe(
    "Next fortnight: 4 IB H lessons. No lessons are ready for 4 slots.",
  );
  expect(runwaySentence(null, "IB H")).toEqual({
    enough: true,
    text: "There is no fortnight left in the school year.",
  });
});

test("when a topic unlocks, and what it waits for", () => {
  const status = (waitingFor: HlStatus["waitingFor"]): HlStatus => ({
    itemId: "h1",
    status: "unlocks",
    unlocksOn: "2026-12-14",
    waitingFor,
    why: [],
  });
  expect(
    unlockSentence(
      status([{ itemId: "k2", finishesOn: "2026-12-09" }]),
      titles,
      "IB S",
    ),
  ).toBe(
    "Unlocks Monday 14 December, after IB S finishes Invented k2 on 9 December",
  );
  expect(
    unlockSentence(
      status([
        { itemId: "k2", finishesOn: "2026-12-09" },
        { itemId: "k3", finishesOn: "2026-12-16" },
      ]),
      titles,
      "IB S",
    ),
  ).toBe(
    "Unlocks Monday 14 December, after IB S finishes Invented k2 on 9 December and k3 on 16 December",
  );
  expect(unlockSentence(status([]), titles, "IB S")).toBe(
    "Unlocks Monday 14 December",
  );
});

test("a slot, a lesson and the menu's words", () => {
  expect(slotWhen("IB H|2026-11-30|1")).toBe("Monday 30 November, period 1");
  expect(lessonName("h1#1", topics, titles)).toBe("h1 1 of 2");
  expect(lessonName("x:p3#1", topics, titles)).toBe(
    "Paper 3 preparation — extra lesson 1",
  );
  expect(
    choiceLabel({
      title: "Exam skills",
      lessonsLeft: 2,
      why: ["No prerequisites"],
      ready: true,
    }),
  ).toBe("Exam skills (2 lessons left): No prerequisites");
  expect(
    choiceLabel({
      title: "h1",
      lessonsLeft: 2,
      why: [
        "Needs k2, which IB S finishes on 9 December",
        "Available from 1 Feb",
      ],
      ready: false,
    }),
  ).toBe("h1: Needs k2, which IB S finishes on 9 December");
});

test("the Paper 3 mock: its date, no date yet, or none in the scheme", () => {
  expect(
    paper3Sentence(
      {
        itemId: "m3",
        title: "Paper 3 mock",
        date: "2026-12-21",
        slotsBefore: 8,
      },
      "IB H",
    ),
  ).toBe("Paper 3 mock: Monday 21 December. 8 IB H lessons before it.");
  expect(
    paper3Sentence(
      { itemId: "m3", title: "Paper 3 mock", date: null, slotsBefore: null },
      "IB H",
    ),
  ).toBe("Paper 3 mock: no date yet.");
  expect(paper3Sentence(null, "IB H")).toBe(
    "There is no HL assessment in the scheme yet, so no Paper 3 mock to count down to.",
  );
});

test("a flag names the lesson, its slot, the prerequisite and when it finishes, and what could go there instead", () => {
  const flag = {
    kind: "hl-prerequisite" as const,
    groupId: "IB H",
    lessonId: "h1#1",
    prerequisiteItemId: "k2",
    finishesOn: "2026-12-09",
    slotKey: "IB H|2026-11-30|1",
    instead: [],
  };
  expect(flagSentence(flag, topics, titles, "IB S")).toBe(
    "h1 1 of 2 on Monday 30 November, period 1 needs Invented k2 first, which IB S finishes on 9 December.",
  );
  expect(
    flagSentence({ ...flag, finishesOn: null }, topics, titles, "IB S"),
  ).toBe(
    "h1 1 of 2 on Monday 30 November, period 1 needs Invented k2 first, which is not in the plan.",
  );
  expect(insteadSentence([])).toBe("Nothing else is ready to teach there.");
  expect(
    insteadSentence([
      {
        itemId: "p3",
        title: "Paper 3 preparation",
        lessonsLeft: 4,
        rank: 1,
        why: [],
      },
      { itemId: "h3", title: "Exam skills", lessonsLeft: 2, rank: 2, why: [] },
    ]),
  ).toBe("Ready to teach there instead: Paper 3 preparation, Exam skills.");
});

test("a spare lesson with nothing ready says so", () => {
  expect(NOTHING_READY).toBe("Nothing is ready to teach in this lesson yet");
  expect(nothingReady({ spare: true, alternatives: [] })).toBe(true);
  expect(
    nothingReady({
      spare: true,
      alternatives: [
        {
          itemId: "p3",
          title: "p3",
          lessonsLeft: 1,
          rank: 1,
          why: [],
          pinLessonId: "p3#4",
        },
      ],
    }),
  ).toBe(false);
  expect(nothingReady({ spare: false, alternatives: [] })).toBe(false);
});

test("choosing a topic is a slot pin; Finish by is a not-after pin on the last lesson", () => {
  expect(
    slotPinChange("ib-business", "IB H", "IB H|2026-11-30|1", "h3#1"),
  ).toEqual({
    kind: "decisions",
    courseId: "ib-business",
    pins: [
      {
        id: "hl-slot:IB H|2026-11-30|1",
        groupId: "IB H",
        lessonId: "h3#1",
        kind: "slot",
        slotKey: "IB H|2026-11-30|1",
      },
    ],
  });
  expect(
    finishByChange("ib-business", "IB H", "h1", "h1#2", "2026-12-14"),
  ).toEqual({
    kind: "decisions",
    courseId: "ib-business",
    pins: [
      {
        id: "hl-finish:IB H:h1",
        groupId: "IB H",
        lessonId: "h1#2",
        kind: "not-after",
        date: "2026-12-14",
      },
    ],
  });
});

test("parity for a course whose groups follow different tracks says there is nothing to compare", () => {
  expect(
    tracksSentence([
      { id: "IB S", track: "core" },
      { id: "IB H", track: "hl" },
    ]),
  ).toBe("IB S and IB H are different tracks, so there is nothing to compare.");
  expect(tracksSentence([{ id: "11D", track: "core" }])).toBeNull();
});
