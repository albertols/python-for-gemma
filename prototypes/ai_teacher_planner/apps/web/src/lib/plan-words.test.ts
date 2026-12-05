import { expect, test } from "vitest";
import { todayAssessmentWords } from "./plan-words.ts";

test("Today says a drafted assessment is from her rule, and her own is just itself", () => {
  const draft = {
    title: "Assessment for Report 4",
    slotUse: "whole" as const,
    fromRule: true,
  };
  expect(todayAssessmentWords(draft).whole).toBe(
    "Assessment for Report 4 (assessment, whole lesson) · Assessment (from your rule)",
  );
  expect(todayAssessmentWords({ ...draft, slotUse: "in-lesson" }).chip).toBe(
    "with Assessment for Report 4 · Assessment (from your rule)",
  );
  expect(todayAssessmentWords({ ...draft, fromRule: false }).whole).toBe(
    "Assessment for Report 4 (assessment, whole lesson)",
  );
});
