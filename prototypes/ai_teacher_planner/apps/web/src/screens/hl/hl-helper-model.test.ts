import type { HlStatus, Runway } from "@planner/domain";
import { expect, test } from "vitest";
import type { FortnightLessonData } from "../../api/queries.ts";
import {
  afterSentence,
  alsoReady,
  checksQuiet,
  choiceLabel,
  comingUp,
  doublePins,
  finishByChange,
  flagSentence,
  insteadSentence,
  lessonCards,
  lessonName,
  NOTHING_READY,
  NOTHING_TO_CHECK,
  nothingReady,
  paper3Sentence,
  periodsWord,
  reasonLine,
  runwaySentence,
  slotPinChange,
  slotPinsChange,
  slotWhen,
  tracksSentence,
  unchooseChange,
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

// ---- the simpler HL helper (Task H.2) ----

const slotOf = (date: string, period: 1 | 2, week: "W1" | "W2" = "W1") => ({
  key: `IB H|${date}|${period}`,
  groupId: "IB H",
  date,
  period,
  weekLabel: week,
  room: null,
  status: "open" as const,
  reasons: [],
  doubleWith: `IB H|${date}|${period === 1 ? 2 : 1}`,
});
const alt = (itemId: string, title: string, left: number, why: string[]) => ({
  itemId,
  title,
  lessonsLeft: left,
  rank: 1,
  why,
  pinLessonId: `${itemId}#1`,
});
const lessonAt = (
  date: string,
  period: 1 | 2,
  lessonId: string | null,
  title: string,
  extra: Partial<FortnightLessonData> = {},
): FortnightLessonData => ({
  slot: slotOf(date, period),
  lessonId,
  title,
  spare: false,
  chosen: false,
  chosenPinIds: [],
  alternatives: [],
  notReady: [],
  ...extra,
});

test("a double lesson of one topic is one card: Periods 1–2 and 1–2 of 4", () => {
  const cards = lessonCards(
    [
      lessonAt("2026-11-30", 1, "p3#1", "Paper 3 preparation 1 of 4", {
        alternatives: [
          alt("p3", "Paper 3 preparation", 4, ["No prerequisites"]),
          alt("h3", "Exam skills", 2, ["No prerequisites"]),
        ],
      }),
      lessonAt("2026-11-30", 2, "p3#2", "Paper 3 preparation 2 of 4"),
      lessonAt("2026-12-07", 1, "p3#3", "Paper 3 preparation 3 of 4"),
      lessonAt("2026-12-07", 2, "p3#4", "Paper 3 preparation 4 of 4"),
    ],
    "IB S",
  );
  expect(cards).toHaveLength(2);
  expect(cards[0]).toMatchObject({
    slotKey: "IB H|2026-11-30|1",
    date: "2026-11-30",
    week: "W1",
    periods: [1, 2],
    topic: "Paper 3 preparation",
    progress: "1–2 of 4",
    reason: "Needs nothing from IB S",
    spare: false,
    chosen: false,
  });
  expect(cards[0]?.ready.map((c) => c.itemId)).toEqual(["h3"]);
  expect(cards[1]).toMatchObject({ progress: "3–4 of 4", periods: [1, 2] });
  expect(periodsWord([1, 2])).toBe("Periods 1–2");
  expect(periodsWord([2])).toBe("Period 2");
});

test("a double whose two periods hold different topics stays two cards, so neither topic is hidden", () => {
  const cards = lessonCards(
    [
      lessonAt("2026-11-30", 1, "h3#1", "Exam skills 1 of 2", { chosen: true }),
      lessonAt("2026-11-30", 2, "p3#1", "Paper 3 preparation 1 of 4"),
    ],
    "IB S",
  );
  expect(cards.map((c) => [c.periods, c.topic, c.progress, c.chosen])).toEqual([
    [[1], "Exam skills", "1 of 2", true],
    [[2], "Paper 3 preparation", "1 of 4", false],
  ]);
});

test("spare lessons join, say nothing is ready when so, and an extra lesson reads as one", () => {
  const spare = (p: 1 | 2) =>
    lessonAt("2026-12-21", p, `flex:IB H:cp:block:T1b#${p}`, "Spare lesson", {
      spare: true,
    });
  const [card] = lessonCards([spare(1), spare(2)], "IB S");
  expect(card).toMatchObject({
    topic: "Spare lesson",
    progress: null,
    spare: true,
    nothingReady: true,
    reason: null,
  });
  const [extra] = lessonCards(
    [
      lessonAt(
        "2026-12-14",
        1,
        "x:p3#1",
        "Paper 3 preparation — extra lesson 1",
      ),
    ],
    "IB S",
  );
  expect(extra).toMatchObject({
    topic: "Paper 3 preparation",
    progress: "extra lesson 1",
  });
});

test("one short reason line: what the core group has taught, or that nothing is needed", () => {
  expect(reasonLine(["No prerequisites"], "IB S")).toBe(
    "Needs nothing from IB S",
  );
  expect(
    reasonLine(["Needs Growth and evolution, which IB S has taught"], "IB S"),
  ).toBe("IB S has taught Growth and evolution");
  expect(
    reasonLine(
      ["Needs A, which IB S has taught", "Needs B, which IB S has taught"],
      "IB S",
    ),
  ).toBe("IB S has taught A and B");
  expect(reasonLine([], "IB S")).toBeNull();
});

test("the other teachable topics are chips, leaving out those a card already plans", () => {
  const cards = lessonCards(
    [lessonAt("2026-11-30", 1, "p3#1", "Paper 3 preparation 1 of 4")],
    "IB S",
  );
  const teachable = [
    {
      itemId: "p3",
      title: "Paper 3 preparation",
      lessonsLeft: 4,
      rank: 1,
      why: [],
    },
    { itemId: "h3", title: "Exam skills", lessonsLeft: 6, rank: 2, why: [] },
  ];
  expect(alsoReady(teachable, cards)).toEqual([
    { itemId: "h3", text: "Exam skills · 6 lessons left" },
  ]);
  expect(alsoReady(undefined, cards)).toEqual([]);
});

test("taking a choice back removes the pins the helper lists on the card's slots, whoever made them, and adds none", () => {
  expect(unchooseChange("ib-business", ["hl-slot:IB H|2026-11-30|1"])).toEqual({
    kind: "decisions",
    courseId: "ib-business",
    removePinIds: ["hl-slot:IB H|2026-11-30|1"],
  });
  expect(
    unchooseChange("ib-business", [
      "hl-slot:IB H|2026-11-30|2",
      "move:IB H:h3#1",
    ]),
  ).toEqual({
    kind: "decisions",
    courseId: "ib-business",
    removePinIds: ["hl-slot:IB H|2026-11-30|2", "move:IB H:h3#1"],
  });
});

test("choosing for a slot that holds her move removes that pin too, never the helper's own new one", () => {
  const key = "IB H|2026-11-30|1";
  expect(
    slotPinsChange(
      "ib-business",
      "IB H",
      [{ slotKey: key, lessonId: "p3#1" }],
      [`hl-slot:${key}`, "move:IB H:h3#1"],
    ),
  ).toEqual({
    kind: "decisions",
    courseId: "ib-business",
    pins: [
      {
        id: `hl-slot:${key}`,
        groupId: "IB H",
        lessonId: "p3#1",
        kind: "slot",
        slotKey: key,
      },
    ],
    removePinIds: ["move:IB H:h3#1"],
  });
  expect(
    slotPinsChange("ib-business", "IB H", [{ slotKey: key, lessonId: "p3#1" }]),
  ).not.toHaveProperty("removePinIds");
});

test("a double card's choice pins both periods: the topic's next lesson, then the one after", () => {
  const keys = ["IB H|2026-11-30|1", "IB H|2026-11-30|2"];
  expect(doublePins(keys, "h3#1", 2)).toEqual([
    { slotKey: keys[0], lessonId: "h3#1" },
    { slotKey: keys[1], lessonId: "h3#2" },
  ]);
  // one lesson left: period 2 stays as planned
  expect(doublePins(keys, "h3#2", 1)).toEqual([
    { slotKey: keys[0], lessonId: "h3#2" },
  ]);
  expect(doublePins([keys[0] as string], "h3#1", 2)).toEqual([
    { slotKey: keys[0], lessonId: "h3#1" },
  ]);
  const change = slotPinsChange(
    "ib-business",
    "IB H",
    doublePins(keys, "h3#1", 2),
  );
  expect(change).toMatchObject({ kind: "decisions", courseId: "ib-business" });
  expect(
    (
      change as { pins: { id: string; lessonId: string; kind: string }[] }
    ).pins.map((x) => [x.id, x.lessonId, x.kind]),
  ).toEqual([
    [`hl-slot:${keys[0]}`, "h3#1", "slot"],
    [`hl-slot:${keys[1]}`, "h3#2", "slot"],
  ]);
});

test("a joined card knows its slot keys and the pins that hold her choice there", () => {
  const [card] = lessonCards(
    [
      lessonAt("2026-11-30", 1, "h3#1", "Exam skills 1 of 2", {
        chosen: true,
        chosenPinIds: ["move:IB H:h3#1"],
      }),
      lessonAt("2026-11-30", 2, "h3#2", "Exam skills 2 of 2", {
        chosen: true,
        chosenPinIds: ["hl-slot:IB H|2026-11-30|2"],
      }),
    ],
    "IB S",
  );
  expect(card?.slotKeys).toEqual(["IB H|2026-11-30|1", "IB H|2026-11-30|2"]);
  expect(card?.chosenPinIds).toEqual([
    "hl-slot:IB H|2026-11-30|2",
    "move:IB H:h3#1",
  ]);
});

test("Coming up: months, one date pill for topics that unlock the same day, and what they wait for", () => {
  const titles2 = {
    "4.1": "4.1 Market share",
    "4.2": "4.2 Planning",
    a: "Porter's",
    b: "Sales forecasting",
    c: "HL market share",
  };
  const status = (
    itemId: string,
    unlocksOn: string | null,
    waitingFor: { itemId: string; finishesOn: string | null }[],
  ): HlStatus => ({
    itemId,
    status: "unlocks",
    unlocksOn,
    waitingFor,
    why: [],
  });
  const groups = comingUp(
    [
      status("c", "2027-01-25", [{ itemId: "4.1", finishesOn: "2027-01-21" }]),
      status("a", "2027-02-08", [{ itemId: "4.2", finishesOn: "2027-02-04" }]),
      status("b", "2027-02-08", [{ itemId: "4.2", finishesOn: "2027-02-04" }]),
      {
        itemId: "x",
        status: "teachable",
        unlocksOn: null,
        waitingFor: [],
        why: [],
      },
      {
        itemId: "y",
        status: "blocked",
        unlocksOn: null,
        waitingFor: [],
        why: [],
      },
    ],
    titles2,
    "IB S",
  );
  expect(groups.map((g) => g.month)).toEqual(["January", "February"]);
  expect(groups[1]?.dates).toHaveLength(1);
  expect(groups[1]?.dates[0]?.pill).toBe("8 Feb");
  expect(groups[1]?.dates[0]?.rows.map((r) => r.title)).toEqual([
    "Porter's",
    "Sales forecasting",
  ]);
  expect(groups[0]?.dates[0]?.rows[0]).toMatchObject({
    itemId: "c",
    title: "HL market share",
    after: "after IB S finishes 4.1 Market share (21 Jan)",
  });
  expect(
    afterSentence(
      [
        { itemId: "4.1", finishesOn: "2027-01-21" },
        { itemId: "4.2", finishesOn: null },
      ],
      titles2,
      "IB S",
    ),
  ).toBe(
    "after IB S finishes 4.1 Market share (21 Jan) and 4.2 Planning (not in the plan)",
  );
});

test("an unlock with no date goes last, under Later", () => {
  const groups = comingUp(
    [
      {
        itemId: "a",
        status: "unlocks",
        unlocksOn: null,
        waitingFor: [],
        why: [],
      },
      {
        itemId: "b",
        status: "unlocks",
        unlocksOn: "2027-01-25",
        waitingFor: [],
        why: [],
      },
    ],
    {},
    "IB S",
  );
  expect(groups.map((g) => g.month)).toEqual(["January", "Later"]);
  expect(groups[1]?.dates[0]?.pill).toBe("No date yet");
});

test("the checks are one quiet line when blocked, Paper 3 and flags are all empty", () => {
  expect(NOTHING_TO_CHECK).toBe(
    "Nothing blocked, nothing planned before what it needs.",
  );
  expect(checksQuiet({ blocked: 0, paper3: null, flags: 0 })).toBe(true);
  expect(checksQuiet({ blocked: 1, paper3: null, flags: 0 })).toBe(false);
  expect(checksQuiet({ blocked: 0, paper3: null, flags: 2 })).toBe(false);
  expect(
    checksQuiet({
      blocked: 0,
      paper3: { itemId: "m", title: "Mock", date: null, slotsBefore: null },
      flags: 0,
    }),
  ).toBe(false);
});
