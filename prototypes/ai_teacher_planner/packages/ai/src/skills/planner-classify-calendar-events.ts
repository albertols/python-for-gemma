import type { EventCategory } from "@planner/domain";
import { z } from "zod";
import type { SkillDefinition } from "../registry.ts";

/** The engine's event categories, the fixed meanings of the pre-sort table. */
const CATEGORIES = [
  "staff-only",
  "mock-exams",
  "external-exam",
  "study-leave",
  "coursework",
  "half-day",
  "trip",
  "assembly",
  "meeting",
  "other",
] as const satisfies readonly EventCategory[];
// a type error here names an engine category missing from the list
type Missing = Exclude<EventCategory, (typeof CATEGORIES)[number]>;
const everyCategory: [Missing] extends [never] ? true : Missing = true;
void everyCategory;

/** The wording of each event marked "not sure", its year (null for the whole school) and its column. Never a date. */
const input = z.object({
  candidates: z
    .array(
      z.object({
        wordingKey: z.string(),
        text: z.string(),
        yearGroup: z.number().int().min(7).max(13).nullable(),
        column: z.enum(["secondary", "events", "assessments"]),
      }),
    )
    .min(1),
});

/** One wording's suggestion. The planner checks an edit of hers against it too. */
export const eventSuggestion = z.object({
  wordingKey: z.string(),
  category: z.enum(CATEGORIES),
  suggestion: z.enum(["cancels", "no-effect", "unsure"]),
  reason: z.string().min(1).max(200),
});

const output = z.object({ suggestions: z.array(eventSuggestion) });

export type ClassifyCalendarEventsInput = z.infer<typeof input>;
export type ClassifyCalendarEventsOutput = z.infer<typeof output>;

export const classifyCalendarEvents: SkillDefinition<
  ClassifyCalendarEventsInput,
  ClassifyCalendarEventsOutput
> = {
  id: "planner-classify-calendar-events",
  input,
  output,
  tools: [],
  model: "haiku",
  promptPath: ".claude/skills/planner-classify-calendar-events/SKILL.md",
};
