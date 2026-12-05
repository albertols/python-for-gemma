import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

test("one link per chapter: set, replaced, cleared; listed by course, then chapter", () => {
  const { contentFolderLinks: links } = createRepos(migratedDb());
  expect(links.list("ial-business-u4")).toEqual([]);
  links.set(
    "ial-business-u4",
    "ch3",
    "ial/1. Content/Y13/26 Topic",
    "2026-12-05T10:00:00.000Z",
  );
  links.set(
    "ial-business-u4",
    "ch1",
    "ial/1. Content/Y13/22 Topic",
    "2026-12-05T10:01:00.000Z",
  );
  links.set("ib-business", "ch1", "ibdp/1. Content/4.1 X", "t");
  links.set(
    "ial-business-u4",
    "ch3",
    "ial/1. Content/Y13/27 Topic",
    "2026-12-05T11:00:00.000Z",
  );
  expect(links.list("ial-business-u4")).toEqual([
    {
      courseId: "ial-business-u4",
      chapterId: "ch1",
      folderPath: "ial/1. Content/Y13/22 Topic",
      linkedAt: "2026-12-05T10:01:00.000Z",
    },
    {
      courseId: "ial-business-u4",
      chapterId: "ch3",
      folderPath: "ial/1. Content/Y13/27 Topic",
      linkedAt: "2026-12-05T11:00:00.000Z",
    },
  ]);
  expect(links.remove("ial-business-u4", "ch3")).toBe(true);
  expect(links.remove("ial-business-u4", "ch3")).toBe(false);
  expect(links.list("ial-business-u4").map((l) => l.chapterId)).toEqual([
    "ch1",
  ]);
  expect(links.list("ib-business")).toHaveLength(1);
});
