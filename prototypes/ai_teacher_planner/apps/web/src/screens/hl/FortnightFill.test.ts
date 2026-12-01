import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { FortnightLessonData } from "../../api/queries.ts";
import { SPARE_EXPLANATION } from "../../lib/plan-words.ts";
import { FortnightFill } from "./FortnightFill.tsx";
import { NOTHING_READY } from "./hl-helper-model.ts";

const slot = (date: string, period: 1 | 2) => ({
  key: `IB H|${date}|${period}`,
  groupId: "IB H",
  date,
  period,
  weekLabel: "W1" as const,
  room: null,
  status: "open" as const,
  reasons: [],
  doubleWith: null,
});

const render = (lessons: FortnightLessonData[]) =>
  renderToStaticMarkup(
    createElement(FortnightFill, {
      lessons,
      hlGroupId: "IB H",
      chosen: null,
      onChoose: () => {},
      preview: null,
    }),
  );

test("an HL spare lesson with nothing ready says so beside the spare-lesson explanation", () => {
  const html = render([
    {
      slot: slot("2026-12-21", 1),
      lessonId: "flex:IB H:cp:block:T1b#1",
      title: "Spare lesson",
      spare: true,
      alternatives: [],
      notReady: [
        {
          itemId: "h1",
          title: "h1",
          lessonsLeft: 2,
          why: ["Needs k2, which IB S finishes on 22 December"],
          pinLessonId: "h1#1",
        },
      ],
    },
  ]);
  expect(html).toContain(`${NOTHING_READY}.`);
  expect(html).toContain(SPARE_EXPLANATION);
  // the menu still offers what is not ready, under its own group
  expect(html).toContain('<optgroup label="Not ready yet">');
  expect(html).not.toContain('<optgroup label="Ready to teach">');
});

test("a spare lesson where something is ready keeps only the explanation; the planned topic is not offered again", () => {
  const html = render([
    {
      slot: slot("2026-11-30", 1),
      lessonId: "p3#1",
      title: "Paper 3 preparation 1 of 4",
      spare: false,
      alternatives: [
        {
          itemId: "p3",
          title: "Paper 3 preparation",
          lessonsLeft: 4,
          rank: 1,
          why: ["No prerequisites"],
          pinLessonId: "p3#1",
        },
        {
          itemId: "h3",
          title: "Exam skills",
          lessonsLeft: 2,
          rank: 2,
          why: ["No prerequisites"],
          pinLessonId: "h3#1",
        },
      ],
      notReady: [],
    },
    {
      slot: slot("2026-12-21", 2),
      lessonId: "flex:IB H:cp:block:T1b#2",
      title: "Spare lesson",
      spare: true,
      alternatives: [
        {
          itemId: "h3",
          title: "Exam skills",
          lessonsLeft: 1,
          rank: 1,
          why: ["No prerequisites"],
          pinLessonId: "h3#2",
        },
      ],
      notReady: [],
    },
  ]);
  expect(html).not.toContain(NOTHING_READY);
  expect(html).toContain(SPARE_EXPLANATION);
  expect(html).toContain("Exam skills (2 lessons left): No prerequisites");
  expect(html).not.toContain("Paper 3 preparation (4 lessons left)");
});

test("a lesson she pinned there is not offered again, ready or not", () => {
  const html = render([
    {
      slot: slot("2026-11-30", 1),
      lessonId: "h1#1",
      title: "h1 1 of 2",
      spare: false,
      alternatives: [],
      notReady: [
        {
          itemId: "h1",
          title: "h1",
          lessonsLeft: 2,
          why: ["Needs k2, which IB S finishes on 9 December"],
          pinLessonId: "h1#1",
        },
      ],
    },
  ]);
  expect(html).not.toContain("h1: Needs k2");
  expect(html).toContain("No other HL topic can go here.");
});
