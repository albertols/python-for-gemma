import { expect, test } from "vitest";
import type { TodayData } from "../../api/queries.ts";
import { lessonsTodayWords } from "./TodayLessons.tsx";

const lessons = (...status: string[]) =>
  status.map((s) => ({
    slot: { status: s },
  })) as unknown as TodayData["lessons"];

test("the header counts the lessons, one by one", () => {
  expect(lessonsTodayWords(lessons("open"))).toBe("1 lesson today");
  expect(lessonsTodayWords(lessons("open", "open", "cover"))).toBe(
    "3 lessons today",
  );
});

test("cancelled lessons are counted apart, not as lessons she teaches", () => {
  expect(lessonsTodayWords(lessons("open", "cancelled"))).toBe(
    "1 lesson today, 1 cancelled",
  );
  expect(lessonsTodayWords(lessons("cancelled", "cancelled"))).toBe(
    "0 lessons today, 2 cancelled",
  );
});
