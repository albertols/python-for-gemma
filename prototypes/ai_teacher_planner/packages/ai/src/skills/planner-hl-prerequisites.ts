import { z } from "zod";
import type { SkillDefinition } from "../registry.ts";

/** A topic as the model sees it: its id (to answer with), the syllabus code ("" when none) and the title. */
const topic = z.object({
  id: z.string(),
  code: z.string(),
  title: z.string(),
});

/** Ids, codes and titles only: no lessons, dates, notes, groups or course. */
const input = z.object({
  hlItems: z.array(topic),
  coreItems: z.array(topic),
});

const output = z.object({
  links: z.array(
    z.object({
      hlItemId: z.string().min(1),
      /** Ids from coreItems; empty when the topic can be taught without any of them. */
      prerequisiteItemIds: z.array(z.string()),
      /** One sentence, in the syllabus's own terms. */
      reason: z.string().min(1).max(300),
    }),
  ),
});

export type HlPrerequisitesInput = z.infer<typeof input>;
export type HlPrerequisitesOutput = z.infer<typeof output>;

export const hlPrerequisites: SkillDefinition<
  HlPrerequisitesInput,
  HlPrerequisitesOutput
> = {
  id: "planner-hl-prerequisites",
  input,
  output,
  tools: [],
  model: "sonnet",
  promptPath: ".claude/skills/planner-hl-prerequisites/SKILL.md",
};
