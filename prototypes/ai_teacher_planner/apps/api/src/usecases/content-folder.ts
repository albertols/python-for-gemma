import { createHash } from "node:crypto";
import type { Course, CourseId, CurriculumPack } from "@planner/domain";
import { ApiError } from "../errors.ts";
import {
  contentPresentation,
  subTopicCode,
  topicNumber,
} from "../gateway/allowlist.ts";
import type {
  PresentationFile,
  ResourceGateway,
} from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, groupsOf, requireLockedPack } from "./plan-inputs.ts";

/**
 * Her topic PowerPoints (M5b, Task B.6). A read-only index of the presentations
 * under `<board>/1. Content/**​/<topic>/PP/`, taken from `ResourceGateway`
 * (names, sizes and dates; nothing is opened), matched to the chapters of each
 * course's locked pack: by the sub-topic code the topic folder starts with (IB:
 * "4.1 …" is chapter 4.1), or by the folder she linked to the chapter (IAL,
 * IGCSE). Nothing here is sent to a model or put in an export.
 */

/** The board folder each course's files sit in (as the planning files, import-scheme.ts). */
export const BOARD_FOLDER = { IAL: "ial", IB: "ibdp", IGCSE: "igcse" } as const;

export interface ContentFile {
  id: string;
  /** Root-relative; never sent to the browser. */
  path: string;
  name: string;
  size: number;
  modifiedAt: string;
}

export interface ContentFolder {
  id: string;
  /** The topic folder (the one holding PP), root-relative; never sent to the browser. */
  path: string;
  /** The board folder, lower case: "ial", "ibdp" or "igcse". */
  board: string;
  /** The folders below `1. Content`, joined by " / ". */
  label: string;
  /** The sub-topic code its name starts with, such as "4.1"; null for a plain number. */
  code: string | null;
  /** The chapter or sub-topic number its name starts with: "4.1", or "26" for a plain number. */
  number: string;
  files: ContentFile[];
}

/** What the browser gets of a file: no path. */
export interface ContentFileView {
  id: string;
  name: string;
  size: number;
  modifiedAt: string;
}

/** A path's id: the same for the same path, and it does not show the path. */
const idOf = (kind: "folder" | "file", path: string) =>
  createHash("sha256").update(`${kind}:${path}`).digest("hex").slice(0, 24);

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Only a topic folder whose name starts with a chapter or sub-topic number is
 * indexed (IB "4.1 …", IAL and IGCSE "26 …"), only files directly in its PP
 * folder, and only when every folder above it is a course, year or unit folder
 * (`contentPresentation`, checked by the gateway too). A folder named any other
 * way could be named after a student, so it is left out.
 */

export function buildIndex(
  presentations: readonly PresentationFile[],
): ContentFolder[] {
  const folders = new Map<string, ContentFolder>();
  for (const p of presentations) {
    const found = contentPresentation(p.path.split("/"));
    if (found === null) continue;
    const topicName = found.topic.at(-1) ?? "";
    const number = topicNumber(topicName);
    if (number === null) continue;
    const path = found.topic.join("/");
    let folder = folders.get(path);
    if (folder === undefined) {
      folder = {
        id: idOf("folder", path),
        path,
        board: found.board.toLowerCase(),
        label: found.topic.slice(2).join(" / "),
        code: subTopicCode(topicName),
        number,
        files: [],
      };
      folders.set(path, folder);
    }
    folder.files.push({
      id: idOf("file", p.path),
      path: p.path,
      name: found.name,
      size: p.size,
      modifiedAt: p.modifiedAt,
    });
  }
  return [...folders.values()]
    .map((f) => ({
      ...f,
      files: f.files.sort((a, b) => byText(a.name, b.name)),
    }))
    .sort((a, b) => byText(a.board, b.board) || byText(a.label, b.label));
}

/** How long the index is kept before the folder is walked again. */
export const INDEX_KEPT_MS = 30_000;

/** The index, walked through the gateway at most once every INDEX_KEPT_MS. */
export function createContentIndex(
  gateway: Pick<ResourceGateway, "presentations">,
  clock: () => number = Date.now,
) {
  let kept: { at: number; index: Promise<ContentFolder[]> } | null = null;
  return {
    index(): Promise<ContentFolder[]> {
      const at = clock();
      if (kept === null || at - kept.at >= INDEX_KEPT_MS) {
        const index = gateway
          .presentations()
          .then(buildIndex)
          // No resources folder, or one that cannot be read, means no files.
          .catch(() => []);
        kept = { at, index };
      }
      return kept.index;
    },
  };
}
export type ContentIndex = ReturnType<typeof createContentIndex>;

const view = (f: ContentFile): ContentFileView => ({
  id: f.id,
  name: f.name,
  size: f.size,
  modifiedAt: f.modifiedAt,
});

interface ChapterMatch {
  /** The folders the chapter's files come from. */
  folders: ContentFolder[];
  matchedBy: "number" | "link" | null;
  /** Her link, when the folder is in the index. */
  linkedFolderId: string | null;
  /** She linked a folder that is no longer there. */
  linkMissing: boolean;
}

/** Each chapter of the pack, and the folders its files come from: her link wins, else the folders with its code. */
function matchChapters(
  repos: Repos,
  course: Course,
  pack: CurriculumPack,
  index: readonly ContentFolder[],
): Map<string, ChapterMatch> {
  const board = BOARD_FOLDER[course.board];
  const mine = index.filter((f) => f.board === board);
  const links = new Map(
    repos.contentFolderLinks
      .list(course.id)
      .map((l) => [l.chapterId, l.folderPath]),
  );
  const out = new Map<string, ChapterMatch>();
  for (const chapter of pack.chapters) {
    const link = links.get(chapter.id);
    if (link !== undefined) {
      const linked = mine.find((f) => f.path === link);
      out.set(chapter.id, {
        folders: linked ? [linked] : [],
        matchedBy: linked ? "link" : null,
        linkedFolderId: linked?.id ?? null,
        linkMissing: linked === undefined,
      });
      continue;
    }
    const code = subTopicCode(chapter.number);
    const byCode =
      code === null
        ? []
        : mine.filter((f) => f.code !== null && f.code === code);
    out.set(chapter.id, {
      folders: byCode,
      matchedBy: byCode.length > 0 ? "number" : null,
      linkedFolderId: null,
      linkMissing: false,
    });
  }
  return out;
}

const filesOf = (folders: readonly ContentFolder[]): ContentFile[] => {
  const seen = new Set<string>();
  return folders
    .flatMap((f) => f.files)
    .filter((f) => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    })
    .sort((a, b) => byText(a.name, b.name) || byText(a.path, b.path));
};

/**
 * For every group and every item of its course's scheme that has files: the
 * files of the item's chapters. A lesson of the item (`item#n`, or an extra
 * `x:item#n`) shows them; a spare lesson has none.
 */
export function lessonFiles(
  repos: Repos,
  packs: PackStore,
  index: readonly ContentFolder[],
): { groupId: string; itemId: string; files: ContentFileView[] }[] {
  const out: { groupId: string; itemId: string; files: ContentFileView[] }[] =
    [];
  for (const course of repos.courses.list()) {
    const pack = packs.locked(course.id);
    if (pack === null) continue;
    const chapters = matchChapters(repos, course, pack, index);
    const items = repos.scheme
      .items(course.id)
      .map((item) => ({
        itemId: item.id,
        files: filesOf(
          item.packRefs.flatMap((ref) => chapters.get(ref)?.folders ?? []),
        ).map(view),
      }))
      .filter((i) => i.files.length > 0);
    for (const group of groupsOf(repos, course.id))
      for (const item of items) out.push({ groupId: group.id, ...item });
  }
  return out;
}

export interface CourseFoldersView {
  courseId: CourseId;
  /** "none" when the course has no locked pack: there are no chapters to link yet. */
  pack: "locked" | "none";
  /** The topic folders of the course's board, to link a chapter to. */
  folders: { id: string; label: string; code: string | null }[];
  chapters: {
    id: string;
    number: string;
    title: string;
    matchedBy: "number" | "link" | null;
    matchedFolderIds: string[];
    linkedFolderId: string | null;
    linkMissing: boolean;
    files: number;
    /**
     * A folder she may accept for a chapter with no link and no folder by its
     * code: the one folder of the board whose plain leading number is the
     * chapter's number ("26 …" for chapter 26). Never linked until she accepts.
     */
    suggestedFolderId: string | null;
  }[];
}

const PLAIN_NUMBER = /^\d{1,2}$/;

/**
 * The one plain-numbered folder of `mine` with the chapter's number. When there
 * are several (a Year 12 and a Year 13 folder "3 …"), the one under a folder
 * named for the course's own unit ("Unit 4" in "IAL Business Unit 4"). Null
 * when there is none, or still more than one.
 */
function suggestionFor(
  chapterNumber: string,
  mine: readonly ContentFolder[],
  courseTitle: string,
): ContentFolder | null {
  const n = chapterNumber.trim();
  if (!PLAIN_NUMBER.test(n)) return null;
  const same = mine.filter(
    (f) =>
      f.code === null &&
      PLAIN_NUMBER.test(f.number) &&
      Number(f.number) === Number(n),
  );
  if (same.length === 1) return same[0] ?? null;
  const unit = /\bunit\s*(\d{1,2})\b/i.exec(courseTitle)?.[1];
  if (unit === undefined) return null;
  const inUnit = same.filter((f) =>
    new RegExp(`\\bunit\\s*${unit}\\b`, "i").test(f.label),
  );
  return inUnit.length === 1 ? (inUnit[0] ?? null) : null;
}

/** One course's content folders and chapters, for "Link a content folder to a chapter". */
export function courseFolders(
  repos: Repos,
  packs: PackStore,
  index: readonly ContentFolder[],
  courseId: CourseId,
): CourseFoldersView {
  const course = courseOrThrow(repos, courseId);
  const board = BOARD_FOLDER[course.board];
  const folders = index
    .filter((f) => f.board === board)
    .map((f) => ({ id: f.id, label: f.label, code: f.code }));
  const pack = packs.locked(courseId);
  if (pack === null) return { courseId, pack: "none", folders, chapters: [] };
  const matches = matchChapters(repos, course, pack, index);
  const mine = index.filter((f) => f.board === board);
  return {
    courseId,
    pack: "locked",
    folders,
    chapters: pack.chapters.map((c) => {
      const m = matches.get(c.id);
      const open = m !== undefined && m.matchedBy === null && !m.linkMissing;
      return {
        id: c.id,
        number: c.number,
        title: c.title,
        matchedBy: m?.matchedBy ?? null,
        matchedFolderIds: (m?.folders ?? []).map((f) => f.id),
        linkedFolderId: m?.linkedFolderId ?? null,
        linkMissing: m?.linkMissing ?? false,
        files: filesOf(m?.folders ?? []).length,
        suggestedFolderId: open
          ? (suggestionFor(c.number, mine, course.title)?.id ?? null)
          : null,
      };
    }),
  };
}

/**
 * She accepts the suggested folder for each of these chapters (one, or "Accept
 * all"). The suggestions are worked out again here, never taken from the
 * browser; a chapter without one refuses the whole lot, so nothing is stored.
 */
export function acceptSuggestions(
  repos: Repos,
  packs: PackStore,
  index: readonly ContentFolder[],
  args: { courseId: CourseId; chapterIds: readonly string[]; now: Date },
): void {
  requireLockedPack(packs, courseOrThrow(repos, args.courseId).id);
  const view = courseFolders(repos, packs, index, args.courseId);
  const chosen = args.chapterIds.map((id) => {
    const chapter = view.chapters.find((c) => c.id === id);
    if (chapter === undefined)
      throw new ApiError(
        404,
        "not-found",
        "There is no such chapter in the course's locked pack.",
      );
    const folder = index.find((f) => f.id === chapter.suggestedFolderId);
    if (folder === undefined)
      throw new ApiError(
        422,
        "no-suggestion",
        `There is no suggested folder for chapter ${chapter.number}.`,
      );
    return { chapterId: id, path: folder.path };
  });
  repos.transaction(() => {
    for (const c of chosen)
      repos.contentFolderLinks.set(
        args.courseId,
        c.chapterId,
        c.path,
        args.now.toISOString(),
      );
  });
}

/** Links a folder to a chapter, or removes the link (`folderId` null). Not a plan change: stored as she chooses it. */
export function linkFolder(
  repos: Repos,
  packs: PackStore,
  index: readonly ContentFolder[],
  args: {
    courseId: CourseId;
    chapterId: string;
    folderId: string | null;
    now: Date;
  },
): void {
  const course = courseOrThrow(repos, args.courseId);
  requireLockedPack(packs, course.id);
  const pack = packs.locked(course.id);
  if (!pack?.chapters.some((c) => c.id === args.chapterId))
    throw new ApiError(
      404,
      "not-found",
      "There is no such chapter in the course's locked pack.",
    );
  if (args.folderId === null) {
    repos.contentFolderLinks.remove(course.id, args.chapterId);
    return;
  }
  const folder = index.find((f) => f.id === args.folderId);
  if (folder === undefined)
    throw new ApiError(
      404,
      "not-found",
      "That content folder is not there any more.",
    );
  if (folder.board !== BOARD_FOLDER[course.board])
    throw new ApiError(
      422,
      "wrong-board",
      "That folder belongs to another course's board.",
    );
  repos.contentFolderLinks.set(
    course.id,
    args.chapterId,
    folder.path,
    args.now.toISOString(),
  );
}

/**
 * A file of the index by its id; anything else (a path, a folder's id) is a
 * 404. Its path is checked again as a content presentation (directly in PP of
 * a numbered topic folder) before anything opens it.
 */
export function fileById(
  index: readonly ContentFolder[],
  id: string,
): ContentFile {
  for (const folder of index)
    for (const f of folder.files)
      if (f.id === id && contentPresentation(f.path.split("/")) !== null)
        return f;
  throw new ApiError(
    404,
    "not-found",
    "That file is not in your content folder.",
  );
}

const CONTENT_TYPES: Record<string, string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppt: "application/vnd.ms-powerpoint",
  key: "application/vnd.apple.keynote",
  pdf: "application/pdf",
};

/** The content type for a presentation's name, by its extension. */
export function contentTypeOf(name: string): string {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}
