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
  // files directly in a PP folder only: a folder below PP could be named after a student (Task B.6)
  "{ial,ibdp,igcse}/1. Content/**/PP/*",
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
const PRESENTATION_FOLDER = "pp";
/** Her slides: PowerPoint, Keynote or PDF; not Office's `~$` lock files or macOS's `._` files. */
export const PRESENTATION_FILE = /^(?![~.]).+\.(pptx|ppt|key|pdf)$/i;

/**
 * The chapter or sub-topic number a topic folder's name starts with: one or
 * two digits, maybe a dot and one or two more ("26", "4.1", "4.10"), or the
 * first of a range of two chapters ("35-36"). Not a year ("2025 …"), three
 * digits, a date ("12.05.2025 …", "05-12-2025 …"), a third level ("1.2.3") or
 * a number run into a word in any alphabet ("26Émilie").
 */
export function topicNumber(name: string): string | null {
  const m =
    /^([0-9]{1,2}(?:\.[0-9]{1,2})?)(?:-[0-9]{1,2})?(?![\p{L}\p{N}])(?![.\-/][0-9])/u.exec(
      name.normalize("NFC").trim(),
    );
  return m?.[1] ?? null;
}

/**
 * The words a folder between `1. Content` and a topic folder may be made of
 * (Task B.6): course, year and unit words, and the subject words of her
 * course and unit folders. Checked on her real folder by count (the golden
 * test): every folder she has above a topic is made of these. No first names.
 */
export const FOLDER_WORDS: ReadonlySet<string> = new Set(
  `content contents unit units topic topics theme themes chapter chapters section sections module modules
  paper papers core extension hl sl y yr year years ib ibdp dp ial igcse gcse
  and of the to in on for with at by a an as from into how what why
  intro introduction business businesses management managing manager managers economics
  activity activities purpose nature enterprise entrepreneur entrepreneurs entrepreneurship start up starting
  people human resource resources hrm hr organisation organization organisations organizations organisational
  organising organizing structure structures leadership motivation culture communication recruitment training workforce
  finance financial accounts accounting statements statement interpreting interpretation sources investment
  investments appraisal ratio ratios budget budgets cash flow costs cost revenue revenues profit profits break even
  breakeven contribution forecasting
  marketing market markets mix promotion pricing product products place customers customer consumer consumers
  demand supply elasticity competition competitors sales growth research development
  operations operation production quality location logistics chain capacity efficiency inventory lean innovation
  strategy strategies strategic tactical decision decisions making planning tools techniques theory theories
  models model analysis tree trees critical path network force field
  global globalisation globalization international multinational multinationals trading trade blocs emerging economy
  economies external environment influences factors corporate governance stakeholder stakeholders ethics ethical
  change sustainability digital physical objectives objective aims measuring success performance scale size
  small big firms firm ownership types competitive advantage industrial relations employment law data`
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
 * A presentation directly inside a `PP` folder of `<board>/1. Content/` (Task
 * B.6): its board, its topic folder (the folder that holds `PP`, as
 * root-relative segments) and its name. The topic folder must start with a
 * chapter or sub-topic number, and every folder between `1. Content` and it
 * must pass `isShownPathSegment`. A file in a folder below `PP` is never one:
 * that folder could be named after a student. Null for anything else, and for
 * anything the allowlist refuses (a denied folder name anywhere wins).
 */
export function contentPresentation(
  segments: readonly string[],
): { board: string; topic: string[]; name: string } | null {
  const [board, content] = segments;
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
  if (pp < 3 || fold(segments[pp] ?? "") !== PRESENTATION_FOLDER) return null;
  const topic = segments.slice(0, pp);
  const between = topic.slice(2, -1);
  if (
    topicNumber(topic.at(-1) ?? "") === null ||
    !between.every(isShownPathSegment) ||
    between.some((s) => fold(s) === PRESENTATION_FOLDER) ||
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

/** Is this file path on the allowlist? */
export function isAllowedSegments(segments: string[]): boolean {
  return (
    segments.length > 0 &&
    !segments.slice(0, -1).some(isDeniedFolderName) &&
    COMPILED.some((p) => matchSegments(p, segments, false))
  );
}

/** Could something allowed live at or beneath this directory? */
export function leadsToAllowed(segments: string[]): boolean {
  return (
    !segments.some(isDeniedFolderName) &&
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
