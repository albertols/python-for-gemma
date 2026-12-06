import type { ReviewState } from "@planner/domain";

/** "A", "A and B", "A, B and C". */
function listOf(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** "Needs Final accounts first." or "Needs nothing first.", by title (an unknown id as it is). */
export function needsText(
  ids: readonly string[],
  titles: ReadonlyMap<string, string>,
): string {
  if (ids.length === 0) return "Needs nothing first.";
  return `Needs ${listOf(ids.map((id) => titles.get(id) ?? id))} first.`;
}

/** "2.5 · Debt and equity", or the title alone when the topic has no syllabus code. */
export function topicHeading(t: { code: string; title: string }): string {
  return t.code === "" ? t.title : `${t.code} · ${t.title}`;
}

/** What she did with a suggestion she has reviewed. */
export function reviewedText(
  review: Exclude<ReviewState, "suggested">,
): string {
  return {
    accepted: "You accepted Claude's suggestion.",
    edited: "You changed Claude's suggestion before keeping it.",
    rejected: "You rejected Claude's suggestion.",
  }[review];
}

/** Why "Lock the map" waits: topics not reviewed yet, and suggestions for them. */
export function lockBlockText(waiting: number): string {
  return `Review every topic before you lock the map: ${
    waiting === 1 ? "1 is" : `${waiting} are`
  } waiting.`;
}

/** Waiting suggestions the map cannot show (their topic left the HL track): where to review them. */
export function elsewhereText(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "1 of them is for a topic no longer on the map: review it in AI activity."
    : `${n} of them are for topics no longer on the map: review them in AI activity.`;
}
