import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { FortnightLessonData } from "../../api/queries.ts";
import { SPARE_EXPLANATION } from "../../lib/plan-words.ts";
import { FortnightCards } from "./FortnightCards.tsx";
import { lessonCards, NOTHING_READY } from "./hl-helper-model.ts";

const slot = (date: string, period: 1 | 2) => ({
  key: `IB H|${date}|${period}`,
  groupId: "IB H",
  date,
  period,
  weekLabel: "W1" as const,
  room: null,
  status: "open" as const,
  reasons: [],
  doubleWith: `IB H|${date}|${period === 1 ? 2 : 1}`,
});
const alt = (itemId: string, title: string, left: number) => ({
  itemId,
  title,
  lessonsLeft: left,
  rank: 1,
  why: ["No prerequisites"],
  pinLessonId: `${itemId}#1`,
});
const lesson = (
  date: string,
  period: 1 | 2,
  lessonId: string,
  title: string,
  extra: Partial<FortnightLessonData> = {},
): FortnightLessonData => ({
  slot: slot(date, period),
  lessonId,
  title,
  spare: false,
  chosen: false,
  chosenPinIds: [],
  alternatives: [],
  notReady: [],
  ...extra,
});

const render = (lessons: FortnightLessonData[], panel: string | null = null) =>
  renderToStaticMarkup(
    createElement(FortnightCards, {
      cards: lessonCards(lessons, "IB S"),
      hlGroupId: "IB H",
      panel,
      open: null,
      onToggle: () => {},
      onUse: () => {},
      onBack: () => {},
      preview: null,
      also: [{ itemId: "h3", text: "Exam skills · 6 lessons left" }],
    }),
  );

test("a card shows day and date, the topic, its progress, a reason, Change and the chips", () => {
  const html = render([
    lesson("2026-11-30", 1, "p3#1", "Paper 3 preparation 1 of 4", {
      alternatives: [
        alt("p3", "Paper 3 preparation", 4),
        alt("h3", "Exam skills", 2),
      ],
    }),
    lesson("2026-11-30", 2, "p3#2", "Paper 3 preparation 2 of 4"),
  ]);
  expect(html).toContain("Mon 30 Nov");
  expect(html).toContain("Periods 1–2");
  expect(html).toContain("Paper 3 preparation");
  expect(html).toContain("1–2 of 4");
  expect(html).toContain("Needs nothing from IB S");
  expect(html).toContain("Change");
  expect(html).toContain("Also ready now:");
  expect(html).toContain("Exam skills · 6 lessons left");
  expect(html).not.toContain("Your choice");
  expect(html.match(/aria-expanded/g)).toHaveLength(1);
});

test("Change lists the other teachable topics as radio buttons; Use this waits for one", () => {
  const html = render(
    [
      lesson("2026-11-30", 1, "p3#1", "Paper 3 preparation 1 of 4", {
        alternatives: [
          alt("p3", "Paper 3 preparation", 4),
          alt("h3", "Exam skills", 2),
        ],
      }),
      lesson("2026-11-30", 2, "p3#2", "Paper 3 preparation 2 of 4"),
    ],
    "IB H|2026-11-30|1",
  );
  expect(html.match(/type="radio"/g)).toHaveLength(1);
  expect(html).toContain("Exam skills");
  expect(html).toContain("2 lessons left");
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Use this/);
  expect(html).not.toContain("Back to the planned topic");
});

test("a card holding her choice says so and offers to take it back", () => {
  const html = render(
    [
      lesson("2026-11-30", 1, "h3#1", "Exam skills 1 of 2", {
        chosen: true,
        chosenPinIds: ["hl-slot:IB H|2026-11-30|1"],
        alternatives: [alt("p3", "Paper 3 preparation", 4)],
      }),
    ],
    "IB H|2026-11-30|1",
  );
  expect(html).toContain("Your choice");
  expect(html).toContain("Back to the planned topic");
});

test("a double with two topics shows both; spare lessons with nothing ready say so", () => {
  const two = render([
    lesson("2026-11-30", 1, "h3#1", "Exam skills 1 of 2"),
    lesson("2026-11-30", 2, "p3#1", "Paper 3 preparation 1 of 4"),
  ]);
  expect(two).toContain("Exam skills");
  expect(two).toContain("Paper 3 preparation");
  expect(two.match(/aria-expanded/g)).toHaveLength(2);
  const spare = render([
    lesson("2026-12-21", 1, "flex:IB H:cp:block:T1b#1", "Spare lesson", {
      spare: true,
    }),
    lesson("2026-12-21", 2, "flex:IB H:cp:block:T1b#2", "Spare lesson", {
      spare: true,
    }),
  ]);
  expect(spare).toContain(`${NOTHING_READY}.`);
  expect(spare).toContain(SPARE_EXPLANATION);
  expect(spare.match(/aria-expanded/g)).toHaveLength(1);
});

test("on a double, a topic with one lesson left says period 2 stays as planned", () => {
  const html = render(
    [
      lesson("2026-11-30", 1, "p3#1", "Paper 3 preparation 1 of 4", {
        alternatives: [
          alt("p3", "Paper 3 preparation", 4),
          alt("h3", "Exam skills", 1),
        ],
      }),
      lesson("2026-11-30", 2, "p3#2", "Paper 3 preparation 2 of 4"),
    ],
    "IB H|2026-11-30|1",
  );
  expect(html).toContain("1 lesson left: period 2 stays as planned");
});
