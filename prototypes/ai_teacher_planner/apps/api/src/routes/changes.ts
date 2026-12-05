import { createRoute, z } from "@hono/zod-openapi";
import {
  type PlanChange,
  SPARE_PURPOSES,
  SPARE_TITLE_LIMIT,
} from "@planner/domain";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { applyPlanChange } from "../usecases/apply-change.ts";
import { previewPlanChange } from "../usecases/preview-change.ts";
import { guard, type Principal } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  changePreview,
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

/** Her edit of a spare lesson (packages/domain plan.ts `FlexEdit`), keyed by its slot. */
const flexEdit = z.object({
  slotKey: z.string(),
  title: z.string().max(SPARE_TITLE_LIMIT).nullable(),
  purpose: z.enum(SPARE_PURPOSES).nullable(),
});
const homeworkMode = z.object({ groupId: z.string(), lessonId: z.string() });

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
    homework: z.array(homeworkMode).optional(),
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
    // M5: her spare-lesson edits, each a rename of the spare on its slot, and their removal (Task 5.4)
    flexEdits: z.array(flexEdit).optional(),
    removeFlexEdits: z.array(z.string()).optional(),
    // M5: a spare lesson's move: the spare the head places and its new slot; the planner moves her edit
    moveSpare: z.object({ lessonId: z.string(), to: z.string() }).optional(),
    // M5: "Teach it in class" (Task 5.4)
    removeHomework: z.array(homeworkMode).optional(),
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
    422: errorResponse(
      "The change makes no sense; the reason says why. move-not-allowed: a new slot pin or a spare lesson's move goes where a lesson cannot go (pinRefusal, spareMoveRefusal), or a merge or homework names a lesson behind her or in today or the next teaching day, with the reason. not-a-spare: an edit (a rename) names a slot with no spare lesson in the plan, or moveSpare names a spare the plan does not place. invalid-merges: a merge names a lesson the group does not have, a buffer lesson, or one merged already, with a reason each",
    ),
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
      "stale-proposal: a plan changed after the preview; nothing is stored, not even the fact. pin-unavailable: a new slot pin, a spare lesson's move, a merge or homework is refused (as the preview refuses it) or the plan cannot honour a pin of the change; nothing is stored",
    ),
    422: errorResponse(
      "The change makes no sense; the reason says why (as the preview's 422)",
    ),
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
