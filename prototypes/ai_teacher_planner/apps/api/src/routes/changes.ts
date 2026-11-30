import { createRoute, z } from "@hono/zod-openapi";
import type { PlanChange } from "@planner/domain";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { applyPlanChange } from "../usecases/apply-change.ts";
import {
  type ChangePreviewResult,
  previewPlanChange,
} from "../usecases/preview-change.ts";
import { guard, type Principal } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  disruptionInput,
  errorResponse,
  eventClassificationInput,
  isoDate,
  storedDisruption,
  term,
  timetableVersion,
} from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});

const coverChoice = z.object({
  slotKey: z.string(),
  choice: z.enum(["keep", "swap", "lost"]),
  swapLessonId: z.string().nullable(),
});
const pin = z.discriminatedUnion("kind", [
  z.object({
    id: z.string(),
    groupId: z.string(),
    lessonId: z.string(),
    kind: z.literal("slot"),
    slotKey: z.string(),
  }),
  z.object({
    id: z.string(),
    groupId: z.string(),
    lessonId: z.string(),
    kind: z.literal("not-after"),
    date: isoDate,
  }),
]);

/** A `PlanChange` (packages/domain reflow.ts). Her confirmations carry their id; their provenance is always "teacher". */
export const planChange = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("add-disruption"),
    input: disruptionInput,
    coverChoices: z.array(coverChoice),
  }),
  z.object({ kind: z.literal("remove-disruption"), batchId: z.string() }),
  z.object({
    kind: z.literal("classify-events"),
    classifications: z.array(
      eventClassificationInput.extend({ id: z.string() }),
    ),
  }),
  z.object({
    kind: z.literal("set-cover-choices"),
    coverChoices: z.array(coverChoice),
  }),
  z.object({ kind: z.literal("set-timetable"), version: timetableVersion }),
  z.object({ kind: z.literal("set-terms"), terms: z.array(term) }),
  z.object({
    kind: z.literal("decisions"),
    courseId: z.string(),
    pins: z.array(pin).optional(),
    merges: z
      .array(
        z.object({
          id: z.string(),
          groupId: z.string(),
          first: z.string(),
          second: z.string(),
        }),
      )
      .optional(),
    homework: z
      .array(z.object({ groupId: z.string(), lessonId: z.string() }))
      .optional(),
    holds: z
      .array(
        z.object({
          id: z.string(),
          checkpointId: z.string(),
          firstDeferredLessonId: z.string(),
        }),
      )
      .optional(),
    removePinIds: z.array(z.string()).optional(),
    removeMergeIds: z.array(z.string()).optional(),
  }),
]);

/** The body as the engine's type: her confirmations are hers. */
function toPlanChange(body: z.infer<typeof planChange>): PlanChange {
  if (body.kind !== "classify-events") return body;
  return {
    kind: "classify-events",
    classifications: body.classifications.map((k) => ({
      ...k,
      provenance: "teacher" as const,
    })),
  };
}

const changePreview = z
  .custom<ChangePreviewResult>(() => true)
  .openapi({
    type: "object",
    description:
      "A ChangePreview (packages/domain reflow.ts): one proposal per plan the change re-plans, each with its candidateKey; the lessons it hits; teacher-led lessons lost per group; and how many log entries it writes for past lessons",
  });

const preview = createRoute({
  method: "post",
  path: "/api/changes/preview",
  ...guard("lesson-plans", "edit"),
  request: { body: { content: json(planChange), required: true } },
  responses: {
    200: {
      description: "What the change would do to every plan. Nothing is stored",
      content: json(changePreview),
    },
    403: errorResponse(
      "A disruption or a calendar confirmation needs the report calendar too",
    ),
    404: errorResponse("There is no such cancellation or course"),
    409: errorResponse("A confirmation id or date is already taken"),
    422: errorResponse("The change makes no sense; the reason says why"),
  },
});
const apply = createRoute({
  method: "post",
  path: "/api/changes/apply",
  ...guard("lesson-plans", "edit"),
  request: {
    body: {
      content: json(
        z.object({
          change: planChange,
          mode: z.enum(["apply", "record-only"]),
          accept: z.array(
            z.object({
              planId: z.string(),
              baseRevisionId: z.string().nullable(),
              candidateKey: z.string().min(1),
            }),
          ),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "Stored in one transaction: the fact or decision, its log entries for past lessons, and (apply) the accepted plans",
      content: json(
        z.object({
          disruptions: z.array(storedDisruption),
          corrections: z.number(),
          accepted: z.array(
            z.object({ planId: z.string(), revisionId: z.string() }),
          ),
        }),
      ),
    },
    403: errorResponse(
      "A disruption or a calendar confirmation needs the report calendar too",
    ),
    404: errorResponse("There is no such cancellation or course"),
    409: errorResponse(
      "stale-proposal: a plan changed after the preview; nothing is stored, not even the fact",
    ),
    422: errorResponse("The change makes no sense; the reason says why"),
  },
});

export function changeRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  const principalOf = (c: { get: (key: never) => unknown }) =>
    c.get("principal" as never) as Principal;
  return createRouter()
    .openapi(preview, (c) => {
      const at = now();
      return c.json(
        previewPlanChange(
          repos,
          packs,
          principalOf(c),
          toPlanChange(c.req.valid("json")),
          todayOf(config, at),
          at,
        ),
        200,
      );
    })
    .openapi(apply, (c) => {
      const at = now();
      const body = c.req.valid("json");
      return c.json(
        applyPlanChange(
          repos,
          packs,
          principalOf(c),
          { ...body, change: toPlanChange(body.change) },
          todayOf(config, at),
          at,
        ),
        200,
      );
    });
}
