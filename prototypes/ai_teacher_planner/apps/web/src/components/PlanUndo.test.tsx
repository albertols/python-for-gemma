import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { CourseRow, PlanStatusData } from "../api/queries.ts";
import {
  goesBackTo,
  PlanUndo,
  redoButtonText,
  redone,
  UndoQuestion,
  undoButtonText,
  undoQuestion,
} from "./PlanUndo.tsx";

// M6b Task R.1: she pressed Undo by accident, and saw two identical buttons
// (one per course, the course only in a screen-reader span).

const IAL = { id: "ial-business-u4", title: "IAL Business Unit 4" };
const IGCSE = { id: "igcse-business", title: "IGCSE Business" };
const head = (id: string, label: string) =>
  ({
    id,
    planId: "p",
    parentId: "r:1",
    label,
    createdAt: "2026-12-06T09:00:00Z",
    snapshot: {},
  }) as unknown as NonNullable<PlanStatusData["head"]>;
const status = (over: Partial<PlanStatusData> = {}): PlanStatusData =>
  ({
    head: head("r:2", "Plan decisions"),
    canUndo: true,
    parent: { id: "r:1", label: "Re-plan on 2026-11-20" },
    redo: null,
    upToDate: true,
    withoutSlot: [],
    stranded: [],
    ...over,
  }) as PlanStatusData;
const render = (course: { id: string; title: string }, s: PlanStatusData) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <PlanUndo
        course={course as unknown as CourseRow}
        status={s}
        onSay={() => {}}
      />
    </QueryClientProvider>,
  );
const visible = (html: string) =>
  html
    .replace(/<span class="sr-only">.*?<\/span>/g, "")
    .replace(/<dialog[\s\S]*?<\/dialog>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

test("the undo button names its course where she can see it", () => {
  expect(undoButtonText("IAL Business Unit 4")).toBe(
    "Undo last change to IAL Business Unit 4",
  );
  expect(visible(render(IAL, status()))).toContain(
    "Undo last change to IAL Business Unit 4",
  );
  expect(visible(render(IGCSE, status()))).toContain(
    "Undo last change to IGCSE Business",
  );
});

test("the question says what undo takes back, for which course, and what the plan goes back to", () => {
  expect(
    `${undoQuestion("Plan decisions", "IAL Business Unit 4")} ${goesBackTo("Re-plan on 2026-11-20")}`,
  ).toBe(
    'Undo "Plan decisions" for IAL Business Unit 4? The plan goes back to "Re-plan on 2026-11-20".',
  );
  expect(goesBackTo(null)).toBe("The plan goes back to the one before it.");
});

test("the dialog asks with Undo and Keep it, and Keep it has the focus", () => {
  const html = renderToStaticMarkup(
    <UndoQuestion
      titleId="t"
      label="Plan decisions"
      courseTitle="IAL Business Unit 4"
      parentLabel="Re-plan on 2026-11-20"
      onUndo={() => {}}
      onKeep={() => {}}
    />,
  );
  expect(html).toContain(
    '<h2 id="t" class="text-lg font-semibold">Undo &quot;Plan decisions&quot; for IAL Business Unit 4?</h2>',
  );
  expect(html).toContain(
    "The plan goes back to &quot;Re-plan on 2026-11-20&quot;.",
  );
  const buttons = [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(
    (m) => m[1],
  );
  expect(buttons).toEqual(["Undo", "Keep it"]);
  // never the browser's confirm: an in-page dialog, opened by the button
  expect(html).not.toContain("confirm(");
});

test("the undo button opens the dialog rather than undoing at once", () => {
  const html = render(IAL, status());
  expect(html).toMatch(
    /<button[^>]*aria-haspopup="dialog"[^>]*>Undo last change/,
  );
  expect(html).toContain("<dialog");
});

test("after an undo, a Redo for that course says what it puts back", () => {
  expect(redoButtonText("Plan decisions", "IAL Business Unit 4")).toBe(
    'Redo "Plan decisions" for IAL Business Unit 4',
  );
  const s = status({
    head: head("r:1", "Re-plan on 2026-11-20"),
    canUndo: false,
    parent: null,
    redo: { id: "r:2", label: "Plan decisions" },
  });
  const text = visible(render(IAL, s));
  expect(text).toContain('Redo "Plan decisions" for IAL Business Unit 4');
  // a first plan has nothing to undo
  expect(text).not.toContain("Undo last change");
  // with both, Redo sits beside Undo
  const both = visible(
    render(IAL, status({ redo: { id: "r:3", label: "Homework" } })),
  );
  expect(both).toBe(
    'Undo last change to IAL Business Unit 4 Redo "Homework" for IAL Business Unit 4',
  );
  // nothing undone: no Redo
  expect(visible(render(IAL, status()))).not.toContain("Redo");
});

test("the redo line says what came back, in one sentence", () => {
  expect(redone("Plan decisions", 1)).toBe(
    "Redid: Plan decisions, so the plan and the choice it stored are back as they were before you undid it.",
  );
  expect(redone("Plan decisions", 3)).toBe(
    "Redid: Plan decisions, so the plan and the 3 choices it stored are back as they were before you undid it.",
  );
  expect(redone("Re-plan on 2026-11-20", 0)).toBe(
    "Redid: Re-plan on 2026-11-20, so the plan is back as it was before you undid it.",
  );
});
