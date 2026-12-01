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

/** In "differences" mode: chapter 3, "Markets", one more lesson, with a reason she can read. */
export const FAKE_MARKETS_SUGGESTION = {
  itemId: "ch3",
  lessons: 5,
  reason:
    "Demand and supply need a fifth lesson for worked examples before the first assessment.",
  tricky: false,
};

interface CountsInput {
  mode?: string;
  items?: { id: string; unitId?: string | null }[];
  unitTotals?: { unitId: string; lessons: number }[];
}

/**
 * The fake lesson-count skill. In "differences" mode it suggests one more lesson for Markets.
 * In "split" mode it shares each unit's total evenly across the unit's topics, in the order
 * sent, the first topics taking one more when it does not divide, so the split adds up.
 */
export function fakeLessonCounts(input: unknown): unknown {
  const given = (input ?? {}) as CountsInput;
  if (given.mode !== "split") return { suggestions: [FAKE_MARKETS_SUGGESTION] };
  const items = given.items ?? [];
  return {
    suggestions: (given.unitTotals ?? []).flatMap(({ unitId, lessons }) => {
      const topics = items.filter((i) => i.unitId === unitId);
      const each = Math.floor(lessons / Math.max(1, topics.length));
      const extra = lessons - each * topics.length;
      return topics.map((t, n) => ({
        itemId: t.id,
        lessons: each + (n < extra ? 1 : 0),
        reason: `An even share of the unit's ${lessons} lessons.`,
        tricky: false,
      }));
    }),
  };
}

/**
 * What the fake AI answers in the running app (`PLANNER_AI=fake`): one canned output per skill,
 * keyed by skill id, or a function of the skill's input (the FakeAiProvider calls it). The planner's FakeAiProvider checks each one against the skill's schema.
 * Synthetic only: it matches the seeded scheme and holds no real names.
 */
export const FAKE_AI_OUTPUTS: Record<string, unknown> = {
  "planner-import-timetable": READ_FROM_PICTURE,
  "planner-suggest-lesson-counts": fakeLessonCounts,
  // The synthetic Year 12 "Geography trip", the one event marked "not sure" that has a reason
  // in the AI's words: it stays not sure, because its wording does not say pupils miss lessons.
  "planner-classify-calendar-events": {
    suggestions: [
      {
        wordingKey: "geography trip",
        category: "trip",
        suggestion: "unsure",
        reason:
          "The wording does not say whether pupils miss lessons for the trip.",
      },
    ],
  },
  // The HL prerequisite map for the IB world (ibWorld and the "m4-hl-map" seed): h1 needs k2;
  // h2 and Paper 3 preparation need nothing first.
  "planner-hl-prerequisites": {
    links: [
      {
        hlItemId: "h1",
        prerequisiteItemIds: ["k2"],
        reason:
          "This topic is worked from the content of k2, so k2 comes first.",
      },
      {
        hlItemId: "h2",
        prerequisiteItemIds: [],
        reason:
          "This topic can be taught on its own, without any core topic first.",
      },
      {
        hlItemId: "p3",
        prerequisiteItemIds: [],
        reason:
          "Paper 3 preparation practises exam skills and needs no core topic first.",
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
