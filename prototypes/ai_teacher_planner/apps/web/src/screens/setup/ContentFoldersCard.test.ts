import { expect, test } from "vitest";
import { summaryWords, unlinkedWords } from "./ContentFoldersCard.tsx";

const chapter = (over: Record<string, unknown> = {}) => ({
  id: "ch1",
  number: "4.1",
  title: "Intro",
  matchedBy: null,
  matchedFolderIds: [],
  linkedFolderId: null,
  linkMissing: false,
  files: 0,
  suggestedFolderId: null,
  ...over,
});
const view = (over: Record<string, unknown> = {}) => ({
  courseId: "ib-business",
  pack: "locked" as const,
  folders: [{ id: "f1", label: "Unit 4 / 4.1 Intro", code: "4.1" }],
  chapters: [
    chapter({ matchedBy: "number", files: 2 }),
    chapter({ id: "ch2", number: "4.2" }),
  ],
  ...over,
});

test("the summary says how many chapters have files, or what is missing", () => {
  // biome-ignore lint/suspicious/noExplicitAny: loose test data
  const words = (v: any) => summaryWords(v);
  expect(words(view())).toBe(
    "1 of 2 chapters has files from your content folder.",
  );
  expect(words(view({ folders: [] }))).toBe(
    "No topic folders with PowerPoints were found for this course.",
  );
  expect(words(view({ pack: "none", chapters: [] }))).toMatch(
    /^Lock this course's curriculum pack first/,
  );
});

test("the first option says what the chapter gets without a link", () => {
  // biome-ignore lint/suspicious/noExplicitAny: loose test data
  const words = (c: any) => unlinkedWords(c);
  expect(words(chapter({ matchedBy: "number", files: 2 }))).toBe(
    "By its number (2 files)",
  );
  expect(words(chapter({ matchedBy: "number", files: 1 }))).toBe(
    "By its number (1 file)",
  );
  expect(words(chapter())).toBe("No folder");
  expect(
    words(chapter({ matchedBy: "link", linkedFolderId: "f1", files: 1 })),
  ).toBe("No folder");
});

test("the summary says how many suggested folders wait for her", () => {
  // biome-ignore lint/suspicious/noExplicitAny: loose test data
  const words = (v: any) => summaryWords(v);
  expect(
    words(
      view({
        chapters: [
          chapter({ suggestedFolderId: "f1" }),
          chapter({ id: "ch2", suggestedFolderId: "f2" }),
          chapter({ id: "ch3" }),
        ],
      }),
    ),
  ).toBe(
    "0 of 3 chapters have files from your content folder. 2 suggested folders wait for you to accept them.",
  );
  expect(
    words(view({ chapters: [chapter({ suggestedFolderId: "f1" })] })),
  ).toBe(
    "0 of 1 chapter have files from your content folder. 1 suggested folder waits for you to accept it.",
  );
});
