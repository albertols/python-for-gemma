/**
 * The allowlist and its glob matcher. Pure: no file access here.
 *
 * Paths are relative to the resources root, split into segments, and compared
 * without regard to letter case. A pattern supports `*` (within one segment),
 * `**` (any number of whole segments) and `{a,b,c}` (alternatives).
 */

import type { Course } from "@planner/domain";

const IAL_SPECIFICATION =
  "ial/ial Specification & Textbook/IAL BUSINESS SPECIFICATION.pdf";

export const ALLOWLIST: readonly string[] = [
  "*Secondary Calendar*.xlsx",
  "timetable.png",
  "{ial,ibdp,igcse}/Planning/**",
  "{ial,ibdp,igcse}/1. Content/**/Planning/**",
  // files directly in a PP (or PPs, M6 gate) folder only: a folder below it could be named after a
  // student (Task B.6). One more rule under 1. Content is code, not a pattern: a PowerPoint directly
  // in a number-led chapter folder (isChapterFolderPresentation, Task B.6b), checked in isAllowedSegments.
  "{ial,ibdp,igcse}/1. Content/**/{PP,PPs}/*",
  "{ial,ibdp,igcse}/1. Content/**/Exam Practice/**",
  IAL_SPECIFICATION,
  "ibdp/ibdp Textbook & Guide/Business Management Guide.pdf",
  "ibdp/ibdp Textbook & Guide/Business Management Syllabus.pdf",
  "igcse/igcse Textbook and Specification/IGCSE spec.pdf",
];

/**
 * Each board's specification, as its fixed entry of ALLOWLIST (contract correction 11).
 * Only IAL in this version: extra time is spread for IAL courses only.
 */
export const SPEC_PDF: Partial<Record<Course["board"], string>> = {
  IAL: IAL_SPECIFICATION,
};

/**
 * Folder names that are never allowed, whatever the patterns say. The
 * patterns `**\/PP/**`, `**\/Planning/**` and `**\/Exam Practice/**` would
 * otherwise reach student work filed under assessment, mock, feedback, report,
 * scanned-paper, extended-essay or internal-assessment folders. Narrowing only.
 * Applies to directory segments, never to a file's own name (assessment
 * schedules in Planning folders must stay readable). Compared after NFC and
 * lower-casing.
 */
export const DENIED_FOLDER_NAMES = {
  contains: [
    "assessment",
    "mock",
    "feedback",
    "sample answer",
    "report",
    "scanned",
  ],
  equals: ["ee", "ia", "ias"],
  startsWith: ["ia ", "ias "],
} as const;

export function isDeniedFolderName(name: string): boolean {
  const n = fold(name);
  return (
    DENIED_FOLDER_NAMES.contains.some((w) => n.includes(w)) ||
    DENIED_FOLDER_NAMES.equals.some((w) => n === w) ||
    DENIED_FOLDER_NAMES.startsWith.some((w) => n.startsWith(w))
  );
}

export const BOARD_FOLDER = /^(ial|ibdp|igcse)$/i;
export const PLANNING_FOLDER = /^planning$/i;
/** Her planning sheets and assessment schedules; not Office's `~$` lock files. */
export const PLANNING_FILE = /^(?!~\$).+\.(xlsx|docx)$/i;

/** Is this path (root-relative segments) one of the files `find("planning-files")` returns? */
export function isPlanningFile(segments: string[]): boolean {
  const [board, folder, ...rest] = segments;
  const name = rest.at(-1);
  return (
    board !== undefined &&
    folder !== undefined &&
    name !== undefined &&
    BOARD_FOLDER.test(board) &&
    PLANNING_FOLDER.test(folder) &&
    PLANNING_FILE.test(name) &&
    isAllowedSegments(segments)
  );
}

/** The folder under each board that holds her topics (Task B.6). Compared folded, as the allowlist does. */
const CONTENT_FOLDER = "1. content";
/** Her slides folder in a topic folder: "PP", or "PPs" in some IGCSE topics (M6 gate), any letter case. */
const PRESENTATION_FOLDERS: ReadonlySet<string> = new Set(["pp", "pps"]);
export const isPresentationFolder = (name: string): boolean =>
  PRESENTATION_FOLDERS.has(fold(name));
/** Her slides: PowerPoint, Keynote or PDF; not Office's `~$` lock files or macOS's `._` files. */
export const PRESENTATION_FILE = /^(?![~.]).+\.(pptx|ppt|key|pdf)$/i;

/**
 * The chapter or sub-topic number a topic folder's name starts with: one or
 * two digits, maybe a dot and one or two more ("26", "4.1", "4.10"), or the
 * first of a range of two chapters ("35-36"). Not a year ("2025 …"), three
 * digits, a date ("12.05.2025 …", "05-12-2025 …"), a third level ("1.2.3") or
 * a number run into a word in any alphabet ("26Émilie").
 *
 * The number may follow a chapter mark (Task B.6b): a single `C` right before
 * it ("C27 …"), or `Ch` or `Chapter` with at most one space ("Ch 27",
 * "Chapter 30"), in any letter case. No other letter or word counts ("A27",
 * "Cara 27", "C 27"), and the rule for the number itself is unchanged.
 */
export function topicNumber(name: string): string | null {
  return topicNumbers(name)[0] ?? null;
}

/**
 * Every chapter number a topic folder's name starts with (M6 gate): the one of
 * `topicNumber`, and a second when two are joined by a range ("35-36"), "&" or
 * "and" ("23 & 24 …", "23 and 24 …"). The second is one or two digits, never a
 * year, a date or a number run into a word: then the name has no number at all
 * ("23 & 2025 …"). A month name after the number or numbers, full or short, in
 * any case, makes it a date, so no number either ("12 and 13 March", "31
 * December 2025"; "12 Marketing" is still 12). A dotted sub-topic code keeps
 * only its own number ("4.1-2" is 4.1), and is refused before "&" or "and".
 * Empty when the name does not start with a chapter number.
 */
export function topicNumbers(name: string): string[] {
  const m =
    /^(?:c|ch ?|chapter ?)?([0-9]{1,2}(?:\.[0-9]{1,2})?)(?:(?:-|\s*&\s*|\s+and\s+)([0-9]{1,2}))?(?![\p{L}\p{N}])(?![.\-/][0-9])(?!\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\p{L}))(?!(?:\s*&\s*|\s+and\s*)[0-9])/iu.exec(
      name.normalize("NFC").trim(),
    );
  if (m?.[1] === undefined) return [];
  return m[2] === undefined || m[1].includes(".") ? [m[1]] : [m[1], m[2]];
}

/**
 * The words a folder between `1. Content` and a topic folder may be made of
 * (Task B.6): the course, year and unit words, and the subject words her own
 * folders use (found by count on her real folder: every folder she has above
 * a topic is made of these). Nothing that is commonly a given name or surname.
 * A new folder with another word hides the topics below it until the word is
 * added here (the golden test counts them). "markets", "expansion",
 * "industries" and "companies" were added in Task B.6b for her IAL topic
 * folders 2 and 4 (checked by the controller; ordinary words from her pack's
 * own titles, not names).
 */
export const FOLDER_WORDS: ReadonlySet<string> = new Set(
  `content contents unit units topic topics theme themes chapter chapters section sections module modules
  paper papers core hl sl y yr year years ib ibdp dp ial igcse gcse business management economics
  and of the to in intro
  accounts activities finance financial global globalisation human managing marketing operations people
  planning resource resources
  markets expansion industries companies`
    .split(/\s+/)
    .filter((w) => w !== ""),
);

const YEAR_WORD = /^(y|yr|year)[0-9]{1,2}$/i;

/**
 * May a folder between `1. Content` and a topic folder be shown and stored
 * (Task B.6)? Every word of its name must be a number of one or two digits,
 * a year such as "Y13", or one of FOLDER_WORDS. A name with any other word
 * ("Year 12 Maria", "Maria Business", "12 Maria") is refused: it could be a
 * student's. Words are split on anything that is not a letter or a digit, in
 * any alphabet, so an accented name never looks like a listed word.
 */
export function isShownPathSegment(name: string): boolean {
  const words = name
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
  return (
    words.length > 0 &&
    words.every(
      (w) =>
        /^[0-9]{1,2}$/.test(w) ||
        YEAR_WORD.test(w) ||
        FOLDER_WORDS.has(w.toLowerCase()),
    )
  );
}

/**
 * Her slides directly in a chapter folder with no PP folder (Task B.6b):
 * PowerPoint or Keynote only, never a PDF or a Word file beside them, and not
 * Office's `~$` lock files or macOS's `._` files.
 */
export const CHAPTER_FOLDER_FILE = /^(?![~.]).+\.(pptx|ppt|key)$/i;

/**
 * Is this path a presentation directly inside a number-led chapter folder of
 * `<board>/1. Content/` (Task B.6b)? The one rule of the allowlist written as
 * code, because a glob cannot say "starts with a chapter number": the file is
 * a `.pptx`, `.ppt` or `.key` (CHAPTER_FOLDER_FILE); the folder holding it
 * starts with `topicNumber`; every folder between `1. Content` and it passes
 * `isShownPathSegment`; no folder on the path is PP (a file below a subfolder
 * of PP stays refused). A file in any other subfolder of a chapter folder is
 * never one: that folder could be named after a student. Denied folder names
 * are checked by `isAllowedSegments`, which calls this.
 */
export function isChapterFolderPresentation(
  segments: readonly string[],
): boolean {
  const [board, content] = segments;
  const name = segments.at(-1);
  const chapter = segments.at(-2);
  return (
    segments.length >= 4 &&
    board !== undefined &&
    content !== undefined &&
    name !== undefined &&
    chapter !== undefined &&
    BOARD_FOLDER.test(board) &&
    fold(content) === CONTENT_FOLDER &&
    CHAPTER_FOLDER_FILE.test(name) &&
    topicNumber(chapter) !== null &&
    segments.slice(2, -2).every(isShownPathSegment) &&
    !segments.slice(0, -1).some(isPresentationFolder)
  );
}

/**
 * A presentation of a topic folder of `<board>/1. Content/` (Task B.6): its
 * board, its topic folder (as root-relative segments) and its name. Either
 * directly inside the topic folder's `PP` folder (the topic folder is the one
 * holding `PP`), or a PowerPoint or Keynote directly inside the topic folder
 * itself (Task B.6b, `isChapterFolderPresentation`). The topic folder must
 * start with a chapter or sub-topic number, and every folder between
 * `1. Content` and it must pass `isShownPathSegment`. A file in a folder below
 * `PP`, or in any other subfolder of the topic folder, is never one: that
 * folder could be named after a student. Null for anything else, and for
 * anything the allowlist refuses (a denied folder name anywhere wins).
 */
export function contentPresentation(
  segments: readonly string[],
): { board: string; topic: string[]; name: string } | null {
  const [board, content] = segments;
  if (
    board !== undefined &&
    isChapterFolderPresentation(segments) &&
    isAllowedSegments([...segments])
  )
    return {
      board,
      topic: segments.slice(0, -1),
      name: segments.at(-1) ?? "",
    };
  const name = segments.at(-1);
  if (
    board === undefined ||
    content === undefined ||
    name === undefined ||
    !BOARD_FOLDER.test(board) ||
    fold(content) !== CONTENT_FOLDER ||
    !PRESENTATION_FILE.test(name)
  )
    return null;
  // the file sits directly in PP, and a topic folder sits between 1. Content and PP
  const pp = segments.length - 2;
  if (pp < 3 || !isPresentationFolder(segments[pp] ?? "")) return null;
  const topic = segments.slice(0, pp);
  const between = topic.slice(2, -1);
  if (
    topicNumber(topic.at(-1) ?? "") === null ||
    !between.every(isShownPathSegment) ||
    between.some(isPresentationFolder) ||
    !isAllowedSegments([...segments])
  )
    return null;
  return { board, topic, name };
}

/**
 * The sub-topic code a topic folder's name starts with, such as "4.1" in
 * "4.1 Intro to Marketing": numbers joined by dots, at least two. A plain
 * number ("26 Topic") or words first is no code.
 */
export function subTopicCode(name: string): string | null {
  const m = /^([0-9]+(?:\.[0-9]+)+)(?![\p{L}\p{N}])/u.exec(
    name.normalize("NFC").trim(),
  );
  return m?.[1] ?? null;
}

export const CALENDAR_WORKBOOK_PATTERN = "*Secondary Calendar*.xlsx";
export const TIMETABLE_IMAGE_PATTERN = "timetable.png";

/** Expand `{a,b}` groups (not nested) into every plain pattern. */
export function expandBraces(pattern: string): string[] {
  const open = pattern.indexOf("{");
  const close = open === -1 ? -1 : pattern.indexOf("}", open);
  if (open === -1 || close === -1) return [pattern];
  const head = pattern.slice(0, open);
  const tail = pattern.slice(close + 1);
  return pattern
    .slice(open + 1, close)
    .split(",")
    .flatMap((alt) => expandBraces(head + alt + tail));
}

/** Canonical form for comparison: composed Unicode, lower case. */
function fold(text: string): string {
  return text.normalize("NFC").toLowerCase();
}

function segmentRegex(segment: string): RegExp {
  const body = fold(segment)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]*");
  return new RegExp(`^${body}$`);
}

/**
 * Does the pattern (as segments) accept the path (as segments)?
 * `partial`: the path may stop early, as a directory that could lead to a match.
 * A trailing `**` needs at least one segment, so `Planning/**` is not `Planning`.
 */
function matchSegments(
  pattern: readonly string[],
  path: readonly string[],
  partial: boolean,
): boolean {
  const [head, ...rest] = pattern;
  if (head === undefined) return path.length === 0;
  if (head === "**") {
    if (rest.length === 0) return path.length > 0 || partial;
    for (let skip = 0; skip <= path.length; skip++)
      if (matchSegments(rest, path.slice(skip), partial)) return true;
    return false;
  }
  const [first, ...others] = path;
  if (first === undefined) return partial;
  return (
    segmentRegex(head).test(fold(first)) && matchSegments(rest, others, partial)
  );
}

function compile(patterns: readonly string[]): string[][] {
  return patterns.flatMap(expandBraces).map((p) => p.split("/"));
}

const COMPILED = compile(ALLOWLIST);

/** Does one glob match this path (segments, root-relative)? */
export function matchesGlob(pattern: string, segments: string[]): boolean {
  return compile([pattern]).some((p) => matchSegments(p, segments, false));
}

/**
 * Does the path go through a PP folder before `upTo` (Task B.6)? Then it is
 * below a subfolder of PP, which could be named after a student: refused,
 * whatever folder (another PP, Planning, Exam Practice) sits deeper.
 */
const throughPp = (segments: readonly string[], upTo: number) =>
  segments.slice(0, upTo).some(isPresentationFolder);

/**
 * The words, besides FOLDER_WORDS, that a textbook chapter title after
 * "Assessment of" may use (M6 gate, her IAL chapters 28 and 29: "Assessment of
 * a Country as a Market", "… as a Production Location"). A future "Assessment
 * of …" textbook title needs its words added here, or its folder stays denied.
 * Kept apart from FOLDER_WORDS so the rule for folders above a topic is not
 * loosened.
 */
export const ASSESSMENT_OF_TITLE_WORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "the",
  "as",
  "country",
  "market",
  "production",
  "location",
]);

/**
 * May this chapter folder's name carry "assessment" (M6 gate, tightened after
 * its review)? Only a textbook chapter title, in exactly this form: the chapter
 * number of one or two digits (with its optional C, Ch or Chapter mark), one
 * space, "Assessment of", one space, then words separated by single spaces,
 * each of them in FOLDER_WORDS or ASSESSMENT_OF_TITLE_WORDS ("C28 Assessment of
 * a Country as a Market"). Nothing may come between the number and
 * "Assessment" ("12 Peer Assessment of …" stays denied), at least one word
 * must follow "of", and no other word is allowed ("12 Assessment of Maria",
 * "28 Assessment of IA work" stay denied). Compared after NFC and lower-casing.
 */
export function isAssessmentOfChapterTitle(name: string): boolean {
  const m =
    /^(?:c|ch ?|chapter ?)?[0-9]{1,2} assessment of ([\p{L}\p{N}]+(?: [\p{L}\p{N}]+)*)$/u.exec(
      fold(name),
    );
  const words = m?.[1]?.split(" ") ?? [];
  return (
    words.length > 0 &&
    words.every(
      (w) => FOLDER_WORDS.has(w) || ASSESSMENT_OF_TITLE_WORDS.has(w),
    ) &&
    !isDeniedFolderName(m?.[1] ?? "")
  );
}

/**
 * Is the folder at `i` denied on this path? `isDeniedFolderName`, except for
 * the one exemption of `isAssessmentOfChapterTitle`, which holds only where
 * the folder is the chapter folder of `<board>/1. Content`: for a file, the
 * folder holding a presentation's PP folder, or holding a PowerPoint directly
 * (`isChapterFolderPresentation`); for a directory, the directory itself or the
 * one holding it when it is PP; and every folder between `1. Content` and it
 * passes `isShownPathSegment`, as for any topic folder the index takes. Never
 * above a chapter folder, below PP, in another subfolder of it (such as
 * `…/12 Topic/Exam Practice/12 Assessment of …`), under a folder named
 * otherwise, or anywhere else in the resources folder.
 */
function deniedAt(
  segments: readonly string[],
  i: number,
  kind: "file" | "dir",
): boolean {
  const name = segments[i] ?? "";
  if (!isDeniedFolderName(name)) return false;
  const [board, content] = segments;
  const last = segments.length - 1;
  const chapterPlace =
    kind === "file"
      ? (i === last - 1 && isChapterFolderPresentation(segments)) ||
        (i === last - 2 && isPresentationFolder(segments[last - 1] ?? ""))
      : i === last ||
        (i === last - 1 && isPresentationFolder(segments[last] ?? ""));
  const exempt =
    i >= 2 &&
    board !== undefined &&
    content !== undefined &&
    BOARD_FOLDER.test(board) &&
    fold(content) === CONTENT_FOLDER &&
    chapterPlace &&
    segments.slice(2, i).every(isShownPathSegment) &&
    isAssessmentOfChapterTitle(name);
  return !exempt;
}

/** Does a denied folder sit on this file's or directory's path (`deniedAt`)? */
export function hasDeniedFolder(
  segments: readonly string[],
  kind: "file" | "dir",
): boolean {
  const folders = kind === "file" ? segments.length - 1 : segments.length;
  for (let i = 0; i < folders; i++)
    if (deniedAt(segments, i, kind)) return true;
  return false;
}

/**
 * Is this file path on the allowlist? A file may sit in a PP folder, never
 * below one. Besides the patterns, the one code rule: a PowerPoint directly in
 * a number-led chapter folder (`isChapterFolderPresentation`, Task B.6b).
 */
export function isAllowedSegments(segments: string[]): boolean {
  return (
    segments.length > 0 &&
    !hasDeniedFolder(segments, "file") &&
    !throughPp(segments, segments.length - 2) &&
    (COMPILED.some((p) => matchSegments(p, segments, false)) ||
      isChapterFolderPresentation(segments))
  );
}

/**
 * Could something allowed live at or beneath this directory? (Every folder
 * under `<board>/1. Content` could, through the PP pattern; that also covers
 * the chapter folders of `isChapterFolderPresentation`.)
 */
export function leadsToAllowed(segments: string[]): boolean {
  return (
    !hasDeniedFolder(segments, "dir") &&
    !throughPp(segments, segments.length - 1) &&
    COMPILED.some((p) => matchSegments(p, segments, true))
  );
}

/**
 * Split a requested path into clean segments, or null when it must be refused:
 * empty, absolute, a drive letter, a backslash, a NUL byte, or any `..` segment.
 * `.` and doubled slashes are dropped.
 */
export function normaliseRelPath(rel: string): string[] | null {
  if (rel === "" || rel.includes("\0") || rel.includes("\\")) return null;
  if (rel.startsWith("/") || /^[a-zA-Z]:/.test(rel)) return null;
  const parts = rel.split("/");
  if (parts.includes("..")) return null;
  const segments = parts.filter((s) => s !== "" && s !== ".");
  return segments.length === 0 ? null : segments;
}
