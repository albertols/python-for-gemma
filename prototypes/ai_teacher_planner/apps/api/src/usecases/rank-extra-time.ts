import {
  type RankExtraTimeInput,
  type RankExtraTimeOutput,
  rankExtraTime,
} from "@planner/ai";
import {
  type CourseId,
  type ExtraTimeRow,
  listIssues,
  type Provenance,
  type ReviewState,
  specPointsFor,
  TEACHER,
} from "@planner/domain";
import { extractPdfText } from "@planner/importers";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import { SPEC_PDF } from "../gateway/allowlist.ts";
import type { ResourceGateway } from "../gateway/resource-gateway.ts";
import type { PackStore } from "../repos/ports.ts";
import {
  type AiRun,
  type ItemHandler,
  type JobContext,
  registerItemHandler,
  startJob,
} from "./ai-jobs.ts";
import {
  EXTRA_TIME_KIND,
  type ExtraTimeItemData,
  IAL_ONLY,
  MAX_NOTE_CHARACTERS,
} from "./extra-time.ts";
import { courseOrThrow, requireLockedPack } from "./plan-inputs.ts";
import { provenanceOf } from "./review-item.ts";

const SKILL = rankExtraTime.id;

/** A reason that shares this many words in a row with the specification text it was given is dropped. */
export const COPIED_WORDS = 10;

const NO_PAGES =
  "The locked pack does not say which pages of the specification hold this unit.";
const PAGES_MISSING =
  "None of the pages the locked pack names for this unit is in the specification PDF.";
const UNREADABLE =
  "The specification PDF could not be read, so there is nothing to send.";

/** The words of a text, lower-case, punctuation dropped; "Porter’s" and "Porter's" are one word. */
function wordsOf(text: string): string[] {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? []
  );
}

/**
 * Does `text` repeat `words` words in a row of the pages (all pages read as one text, so a
 * run across a line or a page break counts)? Case and punctuation are ignored.
 */
export function copiedRun(
  text: string,
  pages: readonly { text: string }[],
  words: number = COPIED_WORDS,
): boolean {
  const said = wordsOf(text);
  if (said.length < words) return false;
  const page = wordsOf(pages.map((p) => p.text).join("\n"));
  const runs = new Set<string>();
  for (let i = 0; i + words <= page.length; i++)
    runs.add(page.slice(i, i + words).join(" "));
  for (let i = 0; i + words <= said.length; i++)
    if (runs.has(said.slice(i, i + words).join(" "))) return true;
  return false;
}

/**
 * Starts Claude's draft of the "needs more time" list. The model gets the board, the in-scope
 * unit, her core-track teaching items (title, her count, their chapters and spec points) and
 * the text of the specification pages that unit's points name, read through the gateway; pages
 * past the PDF's end are left out. Never a group, a date, a note, an assessment or a file name.
 * 409 when the course is not IAL or its pack is not locked; 422 when the pages cannot be found
 * or the PDF cannot be read. The course id rides in the input for `toItems`; the skill's own
 * input schema drops it before the model sees anything.
 */
export async function draftExtraTime(
  ctx: JobContext,
  packs: PackStore,
  gateway: ResourceGateway,
  courseId: CourseId,
): Promise<AiRun> {
  const course = courseOrThrow(ctx.repos, courseId);
  if (course.board !== "IAL") throw new ApiError(409, "not-ial", IAL_ONLY);
  requireLockedPack(packs, courseId);
  const pack = packs.locked(courseId);
  const specPath = SPEC_PDF[course.board];
  if (pack === null || specPath === undefined)
    throw new ApiError(409, "not-ial", IAL_ONLY);

  const unit = pack.units.find((u) => u.inScope);
  const inScope = new Set(pack.units.filter((u) => u.inScope).map((u) => u.id));
  const wanted = new Set(
    pack.specPoints.flatMap((p) =>
      inScope.has(p.unitId) && p.page !== null ? [p.page] : [],
    ),
  );
  if (unit === undefined || wanted.size === 0)
    throw new ApiError(422, "spec-pages", NO_PAGES);

  let extracted: { number: number; text: string }[];
  try {
    extracted = (await extractPdfText(await gateway.read(specPath))).pages;
  } catch {
    throw new ApiError(422, "spec-unreadable", UNREADABLE);
  }
  const pages = extracted
    .filter((p) => wanted.has(p.number) && p.text !== "")
    .sort((a, b) => a.number - b.number)
    .map((p) => ({ page: p.number, text: p.text }));
  if (pages.length === 0) throw new ApiError(422, "spec-pages", PAGES_MISSING);

  const chapters = new Map(pack.chapters.map((c) => [c.id, c]));
  const items: RankExtraTimeInput["items"] = ctx.repos.scheme
    .items(courseId)
    .filter((i) => i.kind === "teaching" && i.track === "core")
    .map((i) => ({
      id: i.id,
      title: i.title,
      lessons: i.lessons,
      chapters: i.packRefs.flatMap((ref) => {
        const c = chapters.get(ref);
        return c ? [{ number: c.number, title: c.title }] : [];
      }),
      specPoints: specPointsFor(pack, i.packRefs).map((p) => ({
        code: p.code,
        title: p.title,
      })),
    }));
  const input: RankExtraTimeInput & { courseId: CourseId } = {
    courseId,
    board: pack.board.trim() === "" ? course.board : pack.board,
    unit: { code: unit.code, title: unit.title },
    items,
    pages,
  };
  return startJob(ctx, {
    skillId: SKILL,
    input,
    text: null,
    attachments: [],
  });
}

interface SentInput {
  courseId?: unknown;
  items?: { id: string }[];
  pages?: { text: string }[];
}

const isHttps = (url: string): boolean => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * The rows worth her review, and what was left out, by cause: an item she was not sent, a
 * repeated item (the first stays), a reason that copies the pages, an "often examined" reason
 * with no https source, and a row left with no reason.
 */
function sift(output: unknown, input: unknown) {
  const out = output as RankExtraTimeOutput;
  const sent = (input ?? {}) as SentInput;
  const known = new Set((sent.items ?? []).map((i) => i.id));
  const pages = sent.pages ?? [];
  const urlOf = new Map(out.sources.map((s) => [s.id, s.url]));
  const left = {
    notInScheme: 0,
    twice: 0,
    copied: 0,
    noSource: 0,
    noReason: 0,
  };
  const seen = new Set<string>();
  const rows: ExtraTimeItemData["rows"] = [];
  for (const item of out.items) {
    if (!known.has(item.itemId)) {
      left.notInScheme++;
      continue;
    }
    if (seen.has(item.itemId)) {
      left.twice++;
      continue;
    }
    seen.add(item.itemId);
    const reasons: ExtraTimeItemData["rows"][number]["reasons"] = [];
    for (const r of item.reasons) {
      if (copiedRun(r.text, pages)) {
        left.copied++;
        continue;
      }
      const sourceUrls =
        r.kind === "often-examined"
          ? [
              ...new Set(
                r.sourceIds.flatMap((id) => {
                  const url = urlOf.get(id);
                  return url !== undefined && isHttps(url) ? [url] : [];
                }),
              ),
            ]
          : [];
      if (r.kind === "often-examined" && sourceUrls.length === 0) {
        left.noSource++;
        continue;
      }
      reasons.push({ kind: r.kind, text: r.text, sourceUrls });
    }
    if (reasons.length === 0) {
      left.noReason++;
      continue;
    }
    rows.push({
      itemId: item.itemId,
      priority: item.priority as 1 | 2 | 3,
      cap: item.cap as 1 | 2,
      note: null,
      reasons,
    });
  }
  return { rows, left };
}

const counted = (
  n: number,
  one: string,
  many: string,
  why: [string, string],
) =>
  n === 0
    ? null
    : n === 1
      ? `1 ${one} was left out: ${why[0]}.`
      : `${n} ${many} were left out: ${why[1]}.`;

/** What a reviewed `extra-time-list` item may say: her priority, cap and note per row. Reasons are never hers to send. */
const reviewedRows = z.object({
  rows: z.array(
    z.object({
      itemId: z.string().min(1),
      priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      cap: z.union([z.literal(1), z.literal(2)]),
      note: z.string().nullable().optional(),
    }),
  ),
});

/** Claude's provenance for a row, with the row's own review state. */
function withReview(base: Provenance, review: ReviewState): Provenance {
  return base.ai === null ? base : { ...base, ai: { ...base.ai, review } };
}

/**
 * Claude's draft of the list: one item per run, the whole list. Locking it (her review) writes
 * the locked list; see `lockExtraTime`, which sends `accepted`, or `edited` with her rows.
 */
export const extraTimeHandler: ItemHandler = {
  kind: EXTRA_TIME_KIND,
  resource: "scheme-of-work",
  toItems(output, input) {
    const { courseId } = (input ?? {}) as SentInput;
    if (typeof courseId !== "string")
      throw new Error("The draft does not say which course it is for");
    const data: ExtraTimeItemData = { rows: sift(output, input).rows };
    return [{ target: courseId, courseId: courseId as CourseId, data }];
  },
  report(output, input) {
    const { left } = sift(output, input);
    const sentences = [
      counted(left.notInScheme, "chapter", "chapters", [
        "it is not in this scheme",
        "they are not in this scheme",
      ]),
      counted(left.twice, "chapter", "chapters", [
        "it was listed twice",
        "they were listed twice",
      ]),
      counted(left.copied, "reason", "reasons", [
        "it copied the specification's words",
        "they copied the specification's words",
      ]),
      counted(left.noSource, "reason", "reasons", [
        "it said the topic is often examined but cited no https page",
        "they said the topic is often examined but cited no https page",
      ]),
      counted(left.noReason, "chapter", "chapters", [
        "it had no reason left",
        "they had no reason left",
      ]),
    ].filter((s) => s !== null);
    return sentences.length === 0 ? null : sentences.join(" ");
  },
  /**
   * Writes the locked list from her reviewed rows. A row of Claude's keeps its reasons (from
   * the item as the run stored it: an edit cannot change them) with `ai` provenance, review
   * `accepted` when priority and cap are as Claude gave them, else `edited`; a row she added
   * is hers. Then the course's other suggested drafts are rejected and her draft row goes.
   */
  async apply(item, ctx, original) {
    if (item.courseId === null)
      throw new ApiError(
        422,
        "no-course",
        "This list does not say which course it is for, so it cannot be locked.",
      );
    const courseId = item.courseId;
    const reviewed = reviewedRows.safeParse(item.data);
    if (!reviewed.success)
      throw new ApiError(422, "invalid-list", "The list was not locked.", [
        "Each row has a chapter, a priority of 1, 2 or 3, and 1 or 2 extra lessons.",
      ]);
    const { repos } = ctx;
    const claude = new Map(
      (original.data as ExtraTimeItemData).rows.map((r) => [r.itemId, r]),
    );
    const opened = new Map(item.sources.map((s) => [s.url, s]));
    const base = provenanceOf(ctx, item);
    const rows: ExtraTimeRow[] = reviewed.data.rows.map((r) => {
      const note = r.note?.trim() ?? "";
      const theirs = claude.get(r.itemId);
      const own = {
        itemId: r.itemId,
        priority: r.priority,
        cap: r.cap,
        note: note === "" ? null : note,
      };
      if (theirs === undefined)
        return { ...own, reasons: [], provenance: TEACHER };
      const same = theirs.priority === r.priority && theirs.cap === r.cap;
      return {
        ...own,
        reasons: theirs.reasons.map((x) => ({
          kind: x.kind,
          text: x.text,
          sources: x.sourceUrls.map(
            (url) => opened.get(url) ?? { url, title: null, opened: false },
          ),
        })),
        provenance: withReview(base, same ? "accepted" : "edited"),
      };
    });
    const issues = listIssues(rows, repos.scheme.items(courseId));
    if (rows.some((r) => (r.note ?? "").length > MAX_NOTE_CHARACTERS))
      issues.push(`Her note is at most ${MAX_NOTE_CHARACTERS} characters.`);
    if (issues.length > 0)
      throw new ApiError(
        422,
        "invalid-list",
        "The list was not locked.",
        issues,
      );
    const at = ctx.now().toISOString();
    repos.transaction(() => {
      repos.extraTime.saveList({
        courseId,
        state: "locked",
        itemId: item.id,
        rows,
        savedAt: at,
      });
      for (const other of repos.ai.listItems({ review: "suggested" }))
        if (
          other.kind === EXTRA_TIME_KIND &&
          other.courseId === courseId &&
          other.id !== item.id
        )
          repos.ai.claimReview(other.id, "rejected", at, undefined);
      repos.extraTime.dropList(courseId, "draft");
    });
  },
};

/** Makes this the handler for locks of Claude's list. Called where the app is built, and by the seed. */
export function registerExtraTimeHandler(): void {
  registerItemHandler(SKILL, extraTimeHandler);
}
