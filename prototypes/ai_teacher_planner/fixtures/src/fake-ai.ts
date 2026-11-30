import { SEED_TIMETABLE } from "./seed.ts";

/**
 * A picture of the seeded timetable as the fake reads it: IB H's Week 1 Monday room is read as 607
 * (the seed says 605), and the Week 1 Tuesday period 1 cell is smudged, so it is left empty and
 * reported as unsure. Everything else is exactly the seed.
 */
const READ_FROM_PICTURE = {
  entries: SEED_TIMETABLE.entries
    .filter((e) => !(e.week === "W1" && e.weekday === 2 && e.period === 1))
    .map((e) =>
      e.week === "W1" && e.weekday === 1 && e.period === 1
        ? { ...e, room: "607" }
        : e,
    ),
  duties: SEED_TIMETABLE.duties,
  unsure: [
    {
      week: "W1",
      weekday: 2,
      period: 1,
      note: "The code in this cell is smudged.",
    },
  ],
};

/**
 * What the fake AI answers in the running app (`PLANNER_AI=fake`): one canned output per skill,
 * keyed by skill id. The planner's FakeAiProvider checks each one against the skill's schema.
 * Synthetic only: it matches the seeded scheme and holds no real names.
 */
export const FAKE_AI_OUTPUTS: Record<string, unknown> = {
  "planner-import-timetable": READ_FROM_PICTURE,
  // Chapter 3, "Markets": one more lesson, with a reason she can read.
  "planner-suggest-lesson-counts": {
    suggestions: [
      {
        itemId: "ch3",
        lessons: 5,
        reason:
          "Demand and supply need a fifth lesson for worked examples before the first assessment.",
        tricky: false,
      },
    ],
  },
  // The synthetic Year 12 "Geography trip", the one event marked "not sure" that has a reason
  // in the AI's words: it stays not sure, because its wording does not say pupils miss lessons.
  "planner-classify-calendar-events": {
    suggestions: [
      {
        wordingKey: "geography trip",
        category: "trip",
        suggestion: "unsure",
        reason:
          "The wording does not say whether Year 12 misses lessons for the trip.",
      },
    ],
  },
  // The "needs more time" list for the seeded scheme: Markets (applies a model) and Prices
  // (examined often, one source opened and one not; and broad). Invented pages on example.org.
  "planner-rank-extra-time": {
    items: [
      {
        itemId: "ch3",
        priority: 1,
        cap: 2,
        reasons: [
          {
            kind: "applies-models",
            text: "applies an invented pricing model to a case",
            sourceIds: [],
          },
        ],
      },
      {
        itemId: "ch4",
        priority: 2,
        cap: 1,
        reasons: [
          {
            kind: "often-examined",
            text: "set in most invented past papers",
            sourceIds: ["s1", "s2"],
          },
          {
            kind: "broad-content",
            text: "covers four invented points",
            sourceIds: [],
          },
        ],
      },
    ],
    sources: [
      {
        id: "s1",
        url: "https://example.org/invented-examiners-report",
        title: "Invented examiners' report",
        checked: true,
      },
      {
        id: "s2",
        url: "https://example.org/invented-topic-list",
        title: "Invented topic list",
        checked: false,
      },
    ],
  },
};
