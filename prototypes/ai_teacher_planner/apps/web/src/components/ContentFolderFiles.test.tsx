import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import {
  CONTENT_FOLDER_LABEL,
  ContentFileList,
  contentFilesFor,
} from "./ContentFolderFiles.tsx";
import { GlanceBody } from "./LessonGlance.tsx";

// Task B.6. Invented file names.

const f = (id: string, name: string) => ({
  id,
  name,
  size: 2048,
  modifiedAt: "2026-11-01T09:00:00.000Z",
});
const items = [
  { groupId: "13 1", itemId: "ch3", files: [f("a", "Markets.pptx")] },
  {
    groupId: "13 1",
    itemId: "ch4",
    files: [f("a", "Markets.pptx"), f("b", "Elasticity.pdf")],
  },
  { groupId: "13 3", itemId: "ch3", files: [f("c", "Other group.pptx")] },
];

test("a lesson, an extra lesson or a merged pair of the item gets its files, once each; a spare lesson none", () => {
  const names = (g: string, ids: string[]) =>
    contentFilesFor(items, g, ids).map((x) => x.name);
  expect(names("13 1", ["ch3#2"])).toEqual(["Markets.pptx"]);
  expect(names("13 1", ["x:ch3#1"])).toEqual(["Markets.pptx"]);
  expect(names("13 1", ["ch3#4", "ch4#1"])).toEqual([
    "Markets.pptx",
    "Elasticity.pdf",
  ]);
  expect(names("13 3", ["ch3#1"])).toEqual(["Other group.pptx"]);
  expect(names("13 1", ["flex:13 1:c1#1"])).toEqual([]);
  expect(names("13 1", ["ch9#1"])).toEqual([]);
  expect(names("13 5", ["ch3#1"])).toEqual([]);
});

test("the files are marked as from her content folder, each an Open link that downloads it", () => {
  const html = renderToStaticMarkup(
    <ContentFileList files={[f("a", "Markets.pptx")]} />,
  );
  expect(html).toContain(CONTENT_FOLDER_LABEL);
  expect(html).toContain('href="/api/content-folder/files/a"');
  expect(html).toContain("download");
  expect(html).toContain("Markets.pptx");
  expect(renderToStaticMarkup(<ContentFileList files={[]} />)).toBe("");
});

test("a card shows her content-folder files apart from her own, and is not 'empty' with only those", () => {
  const html = renderToStaticMarkup(
    <GlanceBody
      notes={[{ lessonId: "ch3#2", text: "", materials: [] }]}
      contentFiles={[f("a", "Markets.pptx")]}
      open={false}
      onToggle={() => {}}
      words="Markets"
    />,
  );
  expect(html).not.toContain("No plan or files yet.");
  expect(html).toContain(CONTENT_FOLDER_LABEL);
  expect(html).toContain("Markets.pptx");
});

test("many content-folder files on a card are cut to the first few until Show all", () => {
  const many = Array.from({ length: 6 }, (_, n) =>
    f(`k${n}`, `Deck ${n}.pptx`),
  );
  const closed = renderToStaticMarkup(
    <GlanceBody
      notes={[{ lessonId: "ch3#2", text: "", materials: [] }]}
      contentFiles={many}
      open={false}
      onToggle={() => {}}
      words="Markets"
    />,
  );
  expect(closed).toContain("Show all");
  expect(closed).toContain("Deck 2.pptx");
  expect(closed).not.toContain("Deck 5.pptx");
  const open = renderToStaticMarkup(
    <GlanceBody
      notes={[{ lessonId: "ch3#2", text: "", materials: [] }]}
      contentFiles={many}
      open
      onToggle={() => {}}
      words="Markets"
    />,
  );
  expect(open).toContain("Deck 5.pptx");
});
