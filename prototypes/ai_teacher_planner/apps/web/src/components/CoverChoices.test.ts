import type { CoverChoice, Placement } from "@planner/domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import {
  CHOICE_LABEL,
  CoverChoices,
  type CoverLesson,
  coverChoicesOf,
  swapOptions,
} from "./CoverChoices.tsx";

const at = (
  groupId: string,
  lessonId: string,
  slotKey: string | null,
  extra: Partial<Placement> = {},
): Placement => ({
  groupId,
  lessonId,
  slotKey,
  state: "planned",
  pinned: false,
  mergedInto: null,
  viaCover: false,
  ...extra,
});

const COVER = "13 3|2026-11-24|5";
/** 13 3's plan around its cover lesson, in no particular order, with another group's lessons mixed in. */
const PLAN: Placement[] = [
  at("13 3", "ch4#1", "13 3|2026-12-01|5"),
  at("13 3", "ch3#2", "13 3|2026-11-23|1", { state: "assumed" }),
  at("13 3", "ch3#3", COVER),
  at("13 3", "ch3#4", "13 3|2026-11-26|3"),
  at("13 3", "flex:13 3:cp:a-ch2#1", "13 3|2026-11-26|4"),
  at("13 1", "ch3#4", "13 1|2026-11-25|2"),
  at("13 3", "ch4#2", "13 3|2026-12-03|3"),
  at("13 3", "ch4#3", "13 3|2026-12-03|4", { mergedInto: "ch4#2" }),
  at("13 3", "x:ch4#1", "13 3|2026-12-08|5"),
  at("13 3", "ch4#4", "13 3|2026-12-10|3"),
  at("13 3", "ch5#1", "13 3|2026-12-10|4"),
  at("13 3", "ch3#1", null),
];
const name = (_g: string, id: string) => `name of ${id}`;

test("the swaps offered are the group's next five lessons after the cover lesson, in slot order", () => {
  expect(swapOptions(PLAN, COVER, name)).toEqual([
    // spare lessons, the second of a merged pair, other groups, past and unplaced lessons are left out
    { lessonId: "ch3#4", title: "name of ch3#4" },
    { lessonId: "ch4#1", title: "name of ch4#1" },
    { lessonId: "ch4#2", title: "name of ch4#2" },
    { lessonId: "x:ch4#1", title: "name of x:ch4#1" },
    { lessonId: "ch4#4", title: "name of ch4#4" },
  ]);
});

test("a later period on the same day comes after the cover lesson; an earlier one does not", () => {
  const plan = [
    at("13 3", "ch3#3", COVER),
    at("13 3", "ch3#2", "13 3|2026-11-24|4"),
    at("13 3", "ch3#4", "13 3|2026-11-24|6"),
  ];
  expect(swapOptions(plan, COVER, name).map((o) => o.lessonId)).toEqual([
    "ch3#4",
  ]);
});

const LESSONS: CoverLesson[] = [
  {
    slotKey: "13 3|2026-11-24|5",
    groupId: "13 3",
    lessonId: "ch3#3",
    title: "Markets 3 of 4",
  },
  {
    slotKey: "13 1|2026-11-25|2",
    groupId: "13 1",
    lessonId: "ch3#4",
    title: "Markets 4 of 4",
  },
];

test("each lesson is kept as cover work unless she chose otherwise", () => {
  const lost: CoverChoice = {
    slotKey: "13 1|2026-11-25|2",
    choice: "lost",
    swapLessonId: null,
  };
  expect(coverChoicesOf(LESSONS, new Map([[lost.slotKey, lost]]))).toEqual([
    { slotKey: "13 3|2026-11-24|5", choice: "keep", swapLessonId: null },
    lost,
  ]);
});

const html = (choices: Map<string, CoverChoice>) =>
  renderToStaticMarkup(
    createElement(CoverChoices, {
      lessons: LESSONS,
      choices,
      swaps: new Map([
        [
          "13 3|2026-11-24|5",
          [
            { lessonId: "ch3#4", title: "Markets 4 of 4" },
            { lessonId: "ch4#1", title: "Prices 1 of 3" },
          ],
        ],
        ["13 1|2026-11-25|2", []],
      ]),
      onChange: () => {},
    }),
  );

test("every lesson has its own group of the three choices, with cover work chosen first", () => {
  const out = html(new Map());
  expect(out).toContain("What each class did");
  expect(out.match(/<fieldset/g)).toHaveLength(2);
  expect(out).toContain("13 3, Markets 3 of 4, Tuesday 24 November, period 5");
  expect(out).toContain(
    "13 1, Markets 4 of 4, Wednesday 25 November, period 2",
  );
  for (const label of Object.values(CHOICE_LABEL))
    expect(out.split(label)).toHaveLength(3);
  expect(out.match(/type="radio"[^>]*checked=""/g)).toHaveLength(2);
  expect(CHOICE_LABEL).toEqual({
    keep: "Class did the planned lesson as cover work",
    swap: "Swap in another lesson",
    lost: "Lesson lost",
  });
  // nothing to pick yet
  expect(out).not.toContain("<select");
});

test("a swap names the lesson taught instead; a group with no later lesson cannot swap", () => {
  const out = html(
    new Map([
      [
        "13 3|2026-11-24|5",
        {
          slotKey: "13 3|2026-11-24|5",
          choice: "swap" as const,
          swapLessonId: "ch4#1",
        },
      ],
    ]),
  );
  expect(out).toContain("Lesson to teach instead");
  expect(out).toMatch(
    /<option value="ch4#1" selected="">Prices 1 of 3<\/option>/,
  );
  expect(out).toContain("No later lesson to swap in");
  expect(out.match(/disabled=""/g)).toHaveLength(1);
});
