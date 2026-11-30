import {
  type ClassifyCalendarEventsInput,
  type ClassifyCalendarEventsOutput,
  classifyCalendarEvents,
  eventSuggestion,
} from "@planner/ai";
import type { EventCandidate, EventClassification } from "@planner/domain";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import {
  type AiRun,
  type ItemHandler,
  type JobContext,
  registerItemHandler,
  startJob,
} from "./ai-jobs.ts";
import { loadPlanning } from "./planning.ts";

const SKILL = classifyCalendarEvents.id;

export const EVENT_SUGGESTION_KIND = "event-suggestion";
export const NOTHING_TO_ASK =
  "There are no events marked not sure left to ask about.";

type Sent = ClassifyCalendarEventsInput["candidates"][number];

/** One wording in one year (or the whole school): the same key a re-run gives, so the newest item can replace the older. */
export const eventTarget = (c: {
  yearGroup: number | null;
  wordingKey: string;
}) => `${c.yearGroup ?? "school"}|${c.wordingKey}`;
const targetOf = eventTarget;

/**
 * The events left to ask about: marked "not sure" by the pre-sort and not
 * confirmed by her, once per wording and year (the first one), so one run
 * never makes two items for one target.
 */
export function openCandidates(
  candidates: readonly EventCandidate[],
  classifications: readonly EventClassification[],
): EventCandidate[] {
  const confirmed = new Set(classifications.map(targetOf));
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const target = targetOf(c);
    if (c.presort.suggestion !== "unsure" || confirmed.has(target))
      return false;
    if (seen.has(target)) return false;
    seen.add(target);
    return true;
  });
}

/**
 * Asks the model about the calendar events the fixed pre-sort marked "not sure" and she has not
 * confirmed. Only each wording, its year and its column are sent: never a date, another column
 * or a calendar row. 409 when there is nothing left to ask. Nothing is confirmed by the answer:
 * each suggestion is an item she reviews, and she still confirms the event herself.
 */
export function suggestEventClassifications(ctx: JobContext): AiRun {
  const { candidates, classifications } = loadPlanning(ctx.repos);
  const open = openCandidates(candidates, classifications);
  if (open.length === 0)
    throw new ApiError(409, "nothing-to-ask", NOTHING_TO_ASK);
  const input: ClassifyCalendarEventsInput = {
    candidates: open.map((c) => ({
      wordingKey: c.wordingKey,
      text: c.text,
      yearGroup: c.yearGroup,
      column: c.column,
    })),
  };
  return startJob(ctx, { skillId: SKILL, input, text: null, attachments: [] });
}

/** The suggestions that answer a wording that was asked about (first answer only), one per year it was asked for, and how many were left out. */
function sift(output: unknown, input: unknown) {
  const { suggestions } = output as ClassifyCalendarEventsOutput;
  const sent = ((input ?? {}) as { candidates?: Sent[] }).candidates ?? [];
  const answered = new Set<string>();
  const kept: { asked: Sent; s: (typeof suggestions)[number] }[] = [];
  let dropped = 0;
  for (const s of suggestions) {
    const asked = sent.filter((c) => c.wordingKey === s.wordingKey);
    if (asked.length === 0 || answered.has(s.wordingKey)) {
      dropped++;
      continue;
    }
    answered.add(s.wordingKey);
    for (const c of asked) kept.push({ asked: c, s });
  }
  return { kept, dropped };
}

const itemData = eventSuggestion.extend({
  text: z.string(),
  yearGroup: z.number().int().min(7).max(13).nullable(),
});
/** What an event-suggestion item holds. */
export type EventSuggestionData = z.infer<typeof itemData>;

/**
 * Event suggestions: one item per wording and year. Accepting or editing one stores nothing in
 * her confirmations; the reviewed item is what the events list shows her, and she confirms the
 * event herself. An edit may change the suggestion, the category and the reason only.
 */
export const eventSuggestionHandler: ItemHandler = {
  kind: EVENT_SUGGESTION_KIND,
  resource: "report-calendar",
  toItems(output, input) {
    return sift(output, input).kept.map(({ asked, s }) => ({
      target: targetOf(asked),
      courseId: null,
      data: {
        wordingKey: asked.wordingKey,
        text: asked.text,
        yearGroup: asked.yearGroup,
        category: s.category,
        suggestion: s.suggestion,
        reason: s.reason,
      },
    }));
  },
  report(output, input) {
    const { dropped } = sift(output, input);
    if (dropped === 0) return null;
    return dropped === 1
      ? "1 suggestion was left out: it did not match an event that was asked about."
      : `${dropped} suggestions were left out: they did not match an event that was asked about.`;
  },
  async apply(item, _ctx, original) {
    const edit = itemData.safeParse(item.data);
    if (!edit.success)
      throw new ApiError(
        422,
        "invalid-suggestion",
        "A suggestion says cancels, no effect or not sure, with a category and a reason of 1 to 200 characters.",
      );
    const was = original.data as Partial<EventSuggestionData> | null;
    if (
      edit.data.wordingKey !== was?.wordingKey ||
      edit.data.yearGroup !== was?.yearGroup ||
      edit.data.text !== was?.text
    )
      throw new ApiError(
        422,
        "other-event",
        "An edit can change the suggestion, the category and the reason, not which event it is about.",
      );
  },
};

/** Makes this the handler for reviews of event suggestions. Called once where the app is built. */
export function registerEventSuggestionHandler(): void {
  registerItemHandler(SKILL, eventSuggestionHandler);
}
