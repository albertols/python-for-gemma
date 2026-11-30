import { z } from "zod";
import type { SkillDefinition } from "../registry.ts";

/**
 * What the model gets (built by the API's draftExtraTime): the board, the in-scope unit,
 * her scheme's core-track teaching items with their chapters and spec points, and the text
 * of the specification pages that unit's points name. Never a group, a date, a note, an
 * assessment or a file name.
 */
const input = z.object({
  board: z.string(),
  unit: z.object({ code: z.string(), title: z.string() }),
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      lessons: z.number().int().min(0),
      chapters: z.array(z.object({ number: z.string(), title: z.string() })),
      specPoints: z.array(z.object({ code: z.string(), title: z.string() })),
    }),
  ),
  pages: z.array(z.object({ page: z.number().int().min(1), text: z.string() })),
});

/**
 * The ranked list. Sources sit at the top level and reasons point at them by id, so the
 * CLI adapter can check each one against the run's own stream (contract correction 6).
 */
const output = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string(),
        priority: z.number().int().min(1).max(3),
        cap: z.number().int().min(1).max(2),
        reasons: z
          .array(
            z.object({
              kind: z.enum([
                "applies-models",
                "often-examined",
                "broad-content",
              ]),
              text: z.string().min(1).max(200),
              sourceIds: z.array(z.string()),
            }),
          )
          .min(1),
      }),
    )
    .max(15),
  sources: z
    .array(
      z.object({
        id: z.string(),
        url: z.string(),
        title: z.string().nullable(),
        checked: z.boolean(),
      }),
    )
    .max(20),
});

export type RankExtraTimeInput = z.infer<typeof input>;
export type RankExtraTimeOutput = z.infer<typeof output>;

/** The only skill with tools: it searches for examiners' reports and opens what it cites. */
export const rankExtraTime: SkillDefinition<
  RankExtraTimeInput,
  RankExtraTimeOutput
> = {
  id: "planner-rank-extra-time",
  input,
  output,
  tools: ["WebSearch", "WebFetch"],
  model: "opus",
  promptPath: ".claude/skills/planner-rank-extra-time/SKILL.md",
};
