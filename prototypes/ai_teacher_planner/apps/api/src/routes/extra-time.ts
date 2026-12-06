import { createRoute, z } from "@hono/zod-openapi";
import type { AiState } from "../ai-state.ts";
import type { Config } from "../config.ts";
import { ApiError } from "../errors.ts";
import type { ResourceGateway } from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import {
  type ExtraTimeView,
  extraTimeView,
  IAL_ONLY,
  lockExtraTime,
  saveExtraDraft,
  saveExtraSettings,
} from "../usecases/extra-time.ts";
import { courseOrThrow, requireLockedPack } from "../usecases/plan-inputs.ts";
import { draftExtraTime } from "../usecases/rank-extra-time.ts";
import { guard, type Principal } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { aiRun, errorResponse } from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ courseId: z.string() });

const settingsBody = z.object({
  enabled: z.boolean(),
  buffer: z.number().int(),
});
const settings = settingsBody.extend({ courseId: z.string() });
const draftBody = z.object({
  rows: z.array(
    z.object({
      itemId: z.string().min(1),
      priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      cap: z.union([z.literal(1), z.literal(2)]),
      note: z.string().nullable(),
    }),
  ),
});
const view = z
  .custom<ExtraTimeView>(() => true)
  .openapi({
    type: "object",
    description:
      "An ExtraTimeView (apps/api usecases/extra-time.ts): her settings, whether the spread can be switched on, the locked list, the draft list, and what a plan made today would spread",
  });
const draft = z
  .custom<NonNullable<ExtraTimeView["draft"]>>(() => true)
  .openapi({
    type: "object",
    description:
      "The draft of the list (ExtraTimeView.draft): where it came from, its rows with their titles and labels, and whether she has edited it",
  });

const get = createRoute({
  method: "get",
  path: "/api/courses/{courseId}/extra-time",
  request: { params },
  responses: {
    200: {
      description:
        "Her settings, the locked list, the draft and what a plan made today would spread. A course with no stored settings gets the defaults, switched off for a board that is not IAL",
      content: json(view),
    },
    404: errorResponse("There is no such course"),
  },
});
const putSettings = createRoute({
  method: "put",
  path: "/api/courses/{courseId}/extra-time/settings",
  ...guard("scheme-of-work", "edit"),
  request: { params, body: { content: json(settingsBody), required: true } },
  responses: {
    200: { description: "The stored settings", content: json(settings) },
    404: errorResponse("There is no such course"),
    422: errorResponse(
      "The buffer is not 0 to 20, or the spread is switched on for a board that is not IAL: one reason for each",
    ),
  },
});
const putDraft = createRoute({
  method: "put",
  path: "/api/courses/{courseId}/extra-time/draft",
  ...guard("scheme-of-work", "edit"),
  request: { params, body: { content: json(draftBody), required: true } },
  responses: {
    200: { description: "The stored draft", content: json(draft) },
    404: errorResponse("There is no such course"),
    422: errorResponse(
      "The list breaks a rule (an assessment, a chapter twice, a chapter not on the core track, too many rows, a note over 200 characters): one reason for each",
    ),
  },
});
const lock = createRoute({
  method: "post",
  path: "/api/courses/{courseId}/extra-time/lock",
  ...guard("scheme-of-work", "edit"),
  request: { params },
  responses: {
    200: { description: "The view with the list locked", content: json(view) },
    404: errorResponse("There is no such course"),
    409: errorResponse("There is no draft list to lock (no-draft)"),
    422: errorResponse("The draft breaks a rule: one reason for each"),
  },
});

const draftAi = createRoute({
  method: "post",
  path: "/api/courses/{courseId}/extra-time/draft-ai",
  ...guard("scheme-of-work", "edit"),
  request: { params },
  responses: {
    202: {
      description:
        "Claude's draft of the list is queued (skill planner-rank-extra-time, with WebSearch and WebFetch). Its rows become one AI item she reviews; the locked list is untouched until she locks the new one",
      content: json(aiRun),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse(
      "The course is not IAL, its pack is not locked yet, or the AI is switched off or not available, with why",
    ),
    422: errorResponse(
      "The locked pack names no specification page for the unit (spec-pages), or the specification PDF cannot be read (spec-unreadable)",
    ),
  },
});

export function extraTimeRoutes(deps: {
  ai: AiState;
  config: Config;
  gateway: ResourceGateway;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { ai, config, gateway, repos, packs, now } = deps;
  return createRouter()
    .openapi(get, (c) =>
      c.json(
        extraTimeView(
          repos,
          packs,
          c.req.valid("param").courseId,
          todayOf(config, now()),
        ),
        200,
      ),
    )
    .openapi(putSettings, (c) =>
      c.json(
        saveExtraSettings(
          repos,
          c.req.valid("param").courseId,
          c.req.valid("json"),
        ),
        200,
      ),
    )
    .openapi(putDraft, (c) => {
      const { courseId } = c.req.valid("param");
      const saved = saveExtraDraft(
        repos,
        courseId,
        c.req.valid("json").rows,
        now(),
        packs,
      );
      return c.json(saved as NonNullable<typeof saved>, 200);
    })
    .openapi(draftAi, async (c) => {
      const { courseId } = c.req.valid("param");
      // the course, its board and its locked pack are checked before the AI is
      const course = courseOrThrow(repos, courseId);
      if (course.board !== "IAL") throw new ApiError(409, "not-ial", IAL_ONLY);
      requireLockedPack(packs, courseId);
      const gate = await ai.check();
      if (!gate.ok) throw new ApiError(409, gate.code, gate.reason);
      return c.json(
        await draftExtraTime(ai.ctx, packs, gateway, courseId),
        202,
      );
    })
    .openapi(lock, async (c) => {
      const principal = c.get("principal" as never) as Principal;
      return c.json(
        await lockExtraTime(
          ai.ctx,
          principal,
          packs,
          c.req.valid("param").courseId,
        ),
        200,
      );
    });
}
