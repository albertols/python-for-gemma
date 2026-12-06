import { expect, test } from "vitest";
import {
  linkedWords,
  summaryWords,
  unlinkedWords,
} from "./ContentFoldersCard.tsx";

const chapter = (over: Record<string, unknown> = {}) => ({
  id: "ch1",
  number: "4.1",
  title: "Intro",
  matchedBy: null,
  matchedFolderIds: [],
  linkedFolderIds: [],
  linkMissing: false,
  files: 0,
  suggestedFolderIds: [],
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
    words(chapter({ matchedBy: "link", linkedFolderIds: ["f1"], files: 1 })),
  ).toBe("No folder");
});

test("the summary says how many suggested folders wait for her", () => {
  // biome-ignore lint/suspicious/noExplicitAny: loose test data
  const words = (v: any) => summaryWords(v);
  expect(
    words(
      view({
        chapters: [
          chapter({ suggestedFolderIds: ["f1"] }),
          chapter({ id: "ch2", suggestedFolderIds: ["f2"] }),
          chapter({ id: "ch3" }),
        ],
      }),
    ),
  ).toBe(
    "0 of 3 chapters have files from your content folder. 2 suggested folders wait for you to accept them.",
  );
  expect(
    words(view({ chapters: [chapter({ suggestedFolderIds: ["f1"] })] })),
  ).toBe(
    "0 of 1 chapter have files from your content folder. 1 suggested folder waits for you to accept it.",
  );
});

test("Task B.6b: two suggested folders for one chapter count as two", () => {
  // biome-ignore lint/suspicious/noExplicitAny: loose test data
  const words = (v: any) => summaryWords(v);
  expect(
    words(
      view({
        chapters: [
          chapter({ suggestedFolderIds: ["f1", "f2"] }),
          chapter({ id: "ch2", suggestedFolderIds: ["f3"] }),
        ],
      }),
    ),
  ).toBe(
    "0 of 2 chapters have files from your content folder. 3 suggested folders wait for you to accept them.",
  );
});

test("Task B.6b: what a chapter is linked to, in words: one folder, or two or more", () => {
  const labels: Record<string, string> = {
    f1: "1 / 27 Trade",
    f2: "2 / C27 Blocs",
  };
  const label = (id: string) => labels[id] ?? "";
  // biome-ignore lint/suspicious/noExplicitAny: loose test data
  const words = (c: any) => linkedWords(c, label);
  expect(
    words(chapter({ number: "27", title: "Trade", linkedFolderIds: ["f1"] })),
  ).toBe("27 Trade is linked to 1 / 27 Trade.");
  expect(
    words(
      chapter({ number: "27", title: "Trade", linkedFolderIds: ["f1", "f2"] }),
    ),
  ).toBe("27 Trade is linked to 1 / 27 Trade and 2 / C27 Blocs.");
  expect(words(chapter({ number: "27", title: "Trade" }))).toBe(
    "27 Trade has no linked folder now.",
  );
});
