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

test("Task B.6b: a chapter may have two folders; add keeps the others, set replaces them all, remove clears them all", () => {
  const { contentFolderLinks: links } = createRepos(migratedDb());
  const A = "ial/1. Content/Y13/1/27 Trade";
  const B = "ial/1. Content/Y13/2/C27 Blocs";
  links.add("ial-business-u4", "ch27", B, "t1");
  links.add("ial-business-u4", "ch27", A, "t2");
  links.add("ial-business-u4", "ch27", A, "t3"); // the same folder again is one link
  links.add("ial-business-u4", "ch28", B, "t4");
  expect(
    links.list("ial-business-u4").map((l) => [l.chapterId, l.folderPath]),
  ).toEqual([
    ["ch27", A],
    ["ch27", B],
    ["ch28", B],
  ]);
  links.set("ial-business-u4", "ch27", B, "t5");
  expect(
    links
      .list("ial-business-u4")
      .map((l) => [l.chapterId, l.folderPath, l.linkedAt]),
  ).toEqual([
    ["ch27", B, "t5"],
    ["ch28", B, "t4"],
  ]);
  links.add("ial-business-u4", "ch27", A, "t6");
  expect(links.remove("ial-business-u4", "ch27")).toBe(true);
  expect(links.list("ial-business-u4").map((l) => l.chapterId)).toEqual([
    "ch28",
  ]);
});
