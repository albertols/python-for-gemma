import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import {
  GlanceBody,
  PREVIEW_FILES,
  PREVIEW_LINES,
  planPreview,
} from "./LessonGlance.tsx";

const file = (n: number) => ({
  id: `m${n}`,
  name: `Worksheet ${n}.pdf`,
  contentType: "application/pdf",
  size: 2048,
  createdAt: "2026-11-20T09:00:00.000Z",
});
const note = (text: string, files = 0) => ({
  lessonId: "ch3#2",
  text,
  materials: Array.from({ length: files }, (_, n) => file(n + 1)),
});

test("a short plan is shown whole, with nothing to show more of", () => {
  expect(planPreview("Starter\nCase study")).toEqual({
    shown: "Starter\nCase study",
    more: false,
  });
});

test("a long plan shows its first lines and says there is more", () => {
  const text = Array.from({ length: 12 }, (_, n) => `Step ${n + 1}`).join("\n");
  const { shown, more } = planPreview(text);
  expect(more).toBe(true);
  expect(shown.split("\n")).toHaveLength(PREVIEW_LINES);
  expect(shown.startsWith("Step 1\nStep 2")).toBe(true);
});

test("one very long line is cut too", () => {
  const { shown, more } = planPreview("word ".repeat(200));
  expect(more).toBe(true);
  expect(shown.length).toBeLessThan(260);
});

const render = (n: ReturnType<typeof note>[], open = false) =>
  renderToStaticMarkup(
    <GlanceBody notes={n} open={open} onToggle={() => {}} words="Prices" />,
  );

test("the plan and the files are shown, each file an open link", () => {
  const html = render([note("Bring the case study", 2)]);
  expect(html).toContain("Bring the case study");
  expect(html).toContain('href="/api/materials/m1"');
  expect(html).toContain("Worksheet 2.pdf");
  expect(html).not.toContain("Show all");
});

test("a long plan offers Show all, and Show less once it is open", () => {
  const long = Array.from({ length: 12 }, (_, n) => `Step ${n + 1}`).join("\n");
  const closed = render([note(long)]);
  expect(closed).toContain("Show all");
  expect(closed).toContain('aria-expanded="false"');
  expect(closed).not.toContain("Step 12");
  const open = render([note(long)], true);
  expect(open).toContain("Show less");
  expect(open).toContain("Step 12");
});

test("many files show the first few, and Show all lists the rest", () => {
  const closed = render([note("", PREVIEW_FILES + 3)]);
  expect(closed).toContain(`Worksheet ${PREVIEW_FILES}.pdf`);
  expect(closed).not.toContain(`Worksheet ${PREVIEW_FILES + 1}.pdf`);
  expect(closed).toContain("Show all");
  expect(render([note("", PREVIEW_FILES + 3)], true)).toContain(
    `Worksheet ${PREVIEW_FILES + 3}.pdf`,
  );
});

test("a lesson with neither says so", () => {
  expect(render([note("")])).toContain("No plan or files yet.");
});

test("a file name is only ever text", () => {
  const evil = { ...file(1), name: "<img src=x onerror=alert(1)>.pdf" };
  const html = render([{ ...note(""), materials: [evil] }]);
  expect(html).not.toContain("<img");
});
