import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** A recorded stream in this folder, one string per non-empty line. */
export function fixtureLines(name: string): string[] {
  return readFileSync(join(here, name), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "");
}

/** The recorded run, one string per line (5 lines: init, assistant, user, rate limit, result). */
export const recordedLines = fixtureLines("claude-stream-ok.ndjson");

/**
 * Two runs recorded live on 30 Nov 2026 with `--tools "WebSearch,WebFetch"` and
 * `--allowedTools "WebSearch WebFetch"` (sanitized: no personal data, no real paths):
 * - web-ok: a WebSearch, then a WebFetch of one public examiners' report that worked;
 * - web-fail: a WebFetch of a page that does not exist. Its tool_result is NOT marked
 *   is_error: the text says "404 Page not found", and the model reported opened=false.
 */
export const webOkLines = fixtureLines("claude-stream-web-ok.ndjson");
export const webFailLines = fixtureLines("claude-stream-web-fail.ndjson");
/** The one page web-ok fetched. */
export const WEB_OK_FETCHED =
  "https://qualifications.pearson.com/content/dam/pdf/International-Advanced-Level/Business/2018/Exam-materials/wbs14-01-pef-20250814.pdf";
/** The page web-fail asked for, which does not exist. */
export const WEB_FAIL_ASKED =
  "https://qualifications.pearson.com/content/dam/pdf/this-page-does-not-exist-planner-test.pdf";

/** A copy of `lines` with its last (result) line changed. */
export function changeResult(
  lines: readonly string[],
  change: (r: Record<string, unknown>) => void,
): string[] {
  const out = [...lines];
  const result = JSON.parse(out.at(-1) ?? "{}") as Record<string, unknown>;
  change(result);
  out[out.length - 1] = JSON.stringify(result);
  return out;
}

/** The recording with the last (result) line changed. */
export function withResult(change: (r: Record<string, unknown>) => void) {
  return changeResult(recordedLines, change);
}
