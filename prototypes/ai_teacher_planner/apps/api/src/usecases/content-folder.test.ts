import fs from "node:fs";
import { syntheticPack } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import { afterAll, expect, test } from "vitest";
import { ApiError } from "../errors.ts";
import type { PresentationFile } from "../gateway/resource-gateway.ts";
import { seededRepos } from "../test-support.ts";
import {
  buildIndex,
  type ContentFolder,
  courseFolders,
  createContentIndex,
  fileById,
  lessonFiles,
  linkFolder,
} from "./content-folder.ts";

// Task B.6. Every folder and file name is invented.

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

const file = (path: string, size = 10): PresentationFile => ({
  path,
  size,
  modifiedAt: "2026-11-01T09:00:00.000Z",
});
const IB = "ibdp/1. Content/Year 1/Unit 4";
const PRESENTATIONS = [
  file(`${IB}/4.1 Intro/PP/4.1 slides.pptx`),
  file(`${IB}/4.1 Intro/PP/Old/4.1 old.pdf`),
  file(`${IB}/4.2 Next/PP/4.2 slides.pptx`),
  file(`${IB}/4.10 Ten/PP/4.10.key`),
  file("ibdp/1. Content/Other/4.2 Again/PP/more 4.2.pptx"),
  file("ial/1. Content/Y13/26 Topic/PP/26 TEACHER.pptx"),
  file("ial/1. Content/Y13/27 Topic/PP/27 TEACHER.pptx"),
  // a topic folder that does not start with a number is never indexed (it could be a name)
  file("ial/1. Content/Y13/student1/PP/work.pptx"),
  file("igcse/1. Content/Unit 3/30/PP/30.pptx"),
];
const index = buildIndex(PRESENTATIONS);
const folder = (i: readonly ContentFolder[], label: string) => {
  const f = i.find((x) => x.label === label);
  if (!f) throw new Error(`no folder ${label}`);
  return f;
};

/** m4-hl-map (IAL ch1 to ch6, IB k1 to k3 on ch1 to ch3, h1 on ch6), the IB pack relocked with dotted numbers. */
async function world() {
  const s = await seededRepos("m4-hl-map");
  dirs.push(s.dataDir);
  const ib = {
    ...syntheticPack(),
    courseId: "ib-business",
    chapters: syntheticPack().chapters.map((c, i) => ({
      ...c,
      number: `4.${i + 1}`,
    })),
  };
  s.packs.saveDraft(ib);
  s.packs.saveLocked(await lockPack(ib, new Date("2026-11-24T10:00:00Z")));
  return s;
}
const NOW = new Date("2026-12-05T10:00:00.000Z");

test("the index: one folder per topic folder that starts with a number, its files sorted, ids that hide the path", () => {
  expect(index.map((f) => [f.board, f.label, f.code, f.files.length])).toEqual([
    ["ial", "Y13 / 26 Topic", null, 1],
    ["ial", "Y13 / 27 Topic", null, 1],
    ["ibdp", "Other / 4.2 Again", "4.2", 1],
    ["ibdp", "Year 1 / Unit 4 / 4.1 Intro", "4.1", 2],
    ["ibdp", "Year 1 / Unit 4 / 4.10 Ten", "4.10", 1],
    ["ibdp", "Year 1 / Unit 4 / 4.2 Next", "4.2", 1],
    ["igcse", "Unit 3 / 30", null, 1],
  ]);
  expect(JSON.stringify(index)).not.toContain("student1");
  const intro = folder(index, "Year 1 / Unit 4 / 4.1 Intro");
  expect(intro.files.map((f) => f.name)).toEqual([
    "4.1 old.pdf",
    "4.1 slides.pptx",
  ]);
  for (const f of [intro, ...intro.files]) {
    expect(f.id).toMatch(/^[0-9a-f]{24}$/);
    expect(f.id).not.toContain("4.1");
  }
  // the same path always has the same id, and different paths different ids
  expect(buildIndex(PRESENTATIONS)[3]?.id).toBe(intro.id);
  expect(
    new Set(index.flatMap((f) => [f.id, ...f.files.map((x) => x.id)])).size,
  ).toBe(index.length + index.reduce((n, f) => n + f.files.length, 0));
});

test("IB: a topic folder is matched to the chapter with its number, on every lesson of that chapter, for every group", async () => {
  const s = await world();
  const items = lessonFiles(s.repos, s.packs, index).filter((i) =>
    i.groupId.startsWith("IB"),
  );
  const of = (groupId: string, itemId: string) =>
    items
      .find((i) => i.groupId === groupId && i.itemId === itemId)
      ?.files.map((f) => f.name);
  // k1 is chapter 4.1, k2 is 4.2 (two folders carry that code), k3 is 4.3 (no folder); 4.10 is not 4.1
  expect(of("IB S", "k1")).toEqual(["4.1 old.pdf", "4.1 slides.pptx"]);
  expect(of("IB H", "k1")).toEqual(["4.1 old.pdf", "4.1 slides.pptx"]);
  expect(of("IB S", "k2")).toEqual(["4.2 slides.pptx", "more 4.2.pptx"]);
  expect(of("IB S", "k3")).toBeUndefined();
  // a view of a file has no path
  expect(Object.keys(items[0]?.files[0] ?? {}).sort()).toEqual([
    "id",
    "modifiedAt",
    "name",
    "size",
  ]);
});

test("IAL: nothing until she links a folder to a chapter; then every lesson of it has the files; a link can be changed and removed", async () => {
  const s = await world();
  const ial = () =>
    lessonFiles(s.repos, s.packs, index).filter((i) =>
      i.groupId.startsWith("13"),
    );
  expect(ial()).toEqual([]);
  const t26 = folder(index, "Y13 / 26 Topic");
  const t27 = folder(index, "Y13 / 27 Topic");
  linkFolder(s.repos, s.packs, index, {
    courseId: "ial-business-u4",
    chapterId: "ch3",
    folderId: t26.id,
    now: NOW,
  });
  expect(
    ial().map((i) => [i.groupId, i.itemId, i.files.map((f) => f.name)]),
  ).toEqual([
    ["13 1", "ch3", ["26 TEACHER.pptx"]],
    ["13 3", "ch3", ["26 TEACHER.pptx"]],
    ["13 5", "ch3", ["26 TEACHER.pptx"]],
  ]);
  expect(s.repos.contentFolderLinks.list("ial-business-u4")).toEqual([
    {
      courseId: "ial-business-u4",
      chapterId: "ch3",
      folderPath: "ial/1. Content/Y13/26 Topic",
      linkedAt: NOW.toISOString(),
    },
  ]);
  linkFolder(s.repos, s.packs, index, {
    courseId: "ial-business-u4",
    chapterId: "ch3",
    folderId: t27.id,
    now: NOW,
  });
  expect(ial()[0]?.files.map((f) => f.name)).toEqual(["27 TEACHER.pptx"]);
  linkFolder(s.repos, s.packs, index, {
    courseId: "ial-business-u4",
    chapterId: "ch3",
    folderId: null,
    now: NOW,
  });
  expect(ial()).toEqual([]);
});

test("a link wins over the folders matched by number, and a linked folder that has gone gives no files", async () => {
  const s = await world();
  const ten = folder(index, "Year 1 / Unit 4 / 4.10 Ten");
  linkFolder(s.repos, s.packs, index, {
    courseId: "ib-business",
    chapterId: "ch1",
    folderId: ten.id,
    now: NOW,
  });
  const k1 = () =>
    lessonFiles(s.repos, s.packs, index)
      .find((i) => i.groupId === "IB S" && i.itemId === "k1")
      ?.files.map((f) => f.name);
  expect(k1()).toEqual(["4.10.key"]);
  const without = buildIndex(
    PRESENTATIONS.filter((p) => !p.path.includes("4.10")),
  );
  expect(
    lessonFiles(s.repos, s.packs, without).find(
      (i) => i.groupId === "IB S" && i.itemId === "k1",
    ),
  ).toBeUndefined();
  const view = courseFolders(s.repos, s.packs, without, "ib-business");
  expect(view.chapters.find((c) => c.id === "ch1")).toMatchObject({
    linkedFolderId: null,
    linkMissing: true,
    files: 0,
  });
});

test("a link must be a folder of the course's own board and a chapter of its locked pack", async () => {
  const s = await world();
  const refused = (
    args: Partial<Parameters<typeof linkFolder>[3]>,
  ): [number, string] | null => {
    try {
      linkFolder(s.repos, s.packs, index, {
        courseId: "ial-business-u4",
        chapterId: "ch3",
        folderId: folder(index, "Y13 / 26 Topic").id,
        now: NOW,
        ...args,
      });
      return null;
    } catch (e) {
      if (e instanceof ApiError) return [e.status, e.message];
      throw e;
    }
  };
  expect(refused({ folderId: folder(index, "Unit 3 / 30").id })).toEqual([
    422,
    "That folder belongs to another course's board.",
  ]);
  expect(refused({ folderId: "0".repeat(24) })).toEqual([
    404,
    "That content folder is not there any more.",
  ]);
  expect(refused({ chapterId: "nope" })).toEqual([
    404,
    "There is no such chapter in the course's locked pack.",
  ]);
  expect(refused({ courseId: "nope" })).toEqual([
    404,
    "There is no such course.",
  ]);
  expect(refused({ courseId: "igcse-business" })?.[0]).toBe(409);
  expect(s.repos.contentFolderLinks.list("ial-business-u4")).toEqual([]);
});

test("the course view: its board's folders, and each chapter with how it gets its files", async () => {
  const s = await world();
  const ib = courseFolders(s.repos, s.packs, index, "ib-business");
  expect(ib.pack).toBe("locked");
  expect(ib.folders.map((f) => f.label)).toEqual([
    "Other / 4.2 Again",
    "Year 1 / Unit 4 / 4.1 Intro",
    "Year 1 / Unit 4 / 4.10 Ten",
    "Year 1 / Unit 4 / 4.2 Next",
  ]);
  expect(Object.keys(ib.folders[0] ?? {}).sort()).toEqual([
    "code",
    "id",
    "label",
  ]);
  expect(
    ib.chapters.map((c) => [
      c.number,
      c.matchedBy,
      c.files,
      c.matchedFolderIds.length,
    ]),
  ).toEqual([
    ["4.1", "number", 2, 1],
    ["4.2", "number", 2, 2],
    ["4.3", null, 0, 0],
    ["4.4", null, 0, 0],
    ["4.5", null, 0, 0],
    ["4.6", null, 0, 0],
  ]);
  const ial = courseFolders(s.repos, s.packs, index, "ial-business-u4");
  expect(ial.folders.map((f) => f.label)).toEqual([
    "Y13 / 26 Topic",
    "Y13 / 27 Topic",
  ]);
  expect(ial.chapters.every((c) => c.matchedBy === null)).toBe(true);
  expect(
    courseFolders(s.repos, s.packs, index, "igcse-business"),
  ).toMatchObject({
    pack: "none",
    chapters: [],
  });
});

test("the index is read once and kept for a while, then read again", async () => {
  let reads = 0;
  let clock = 0;
  const gateway = {
    presentations: async () => {
      reads++;
      return PRESENTATIONS;
    },
  };
  const cached = createContentIndex(gateway, () => clock);
  await cached.index();
  await cached.index();
  expect(reads).toBe(1);
  clock += 31_000;
  await cached.index();
  expect(reads).toBe(2);
});

test("a file is found by its id only; anything else is a 404", () => {
  const f = folder(index, "Y13 / 26 Topic").files[0];
  expect(fileById(index, f?.id ?? "")).toMatchObject({
    path: "ial/1. Content/Y13/26 Topic/PP/26 TEACHER.pptx",
  });
  for (const id of [
    "ial/1. Content/Y13/26 Topic/PP/26 TEACHER.pptx",
    folder(index, "Y13 / 26 Topic").id,
    "",
    "../x",
  ])
    expect(() => fileById(index, id), id).toThrow(ApiError);
});
