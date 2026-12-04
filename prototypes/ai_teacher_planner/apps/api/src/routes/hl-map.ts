import { createRoute, z } from "@hono/zod-openapi";
import type { AiState } from "../ai-state.ts";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import {
  checkMappable,
  type HlMapView,
  hlMapView,
  lockHlMap,
  proposeHlMap,
  saveHlPrerequisites,
  unlockHlMap,
} from "../usecases/hl-map.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { aiRun, errorResponse } from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ courseId: z.string() });
const itemParams = params.extend({ itemId: z.string() });

const view = z
  .custom<HlMapView>(() => true)
  .openapi({
    type: "object",
    description:
      "An HlMapView (apps/api usecases/hl-map.ts): the HL topics in her order, each with its code, prerequisites, who set them and its newest suggestion; the core topics a prerequisite may name; when the map was locked; how many suggestions wait",
  });

const get = createRoute({
  method: "get",
  path: "/api/hl-map/{courseId}",
  request: { params },
  responses: {
    200: {
      description:
        "The prerequisite map: each HL topic with what it needs first and any suggestion. A course with no HL topic has an empty list",
      content: json(view),
    },
    404: errorResponse("There is no such course"),
  },
});
const propose = createRoute({
  method: "post",
  path: "/api/hl-map/{courseId}/propose",
  ...guard("scheme-of-work", "edit"),
  request: { params },
  responses: {
    202: {
      description:
        "The map job is queued (skill planner-hl-prerequisites; the model gets each topic's id, code and title only). Each HL topic's suggestion becomes an AI item she reviews; nothing in the scheme changes until she does",
      content: json(aiRun),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse(
      "The map is locked (map-locked), or the AI is switched off or not available, with why",
    ),
    422: errorResponse("The scheme has no HL topic (no-hl-topics)"),
  },
});
const put = createRoute({
  method: "put",
  path: "/api/hl-map/{courseId}/{itemId}",
  ...guard("scheme-of-work", "edit"),
  request: {
    params: itemParams,
    body: {
      content: json(
        z.object({
          prerequisites: z.array(z.string().min(1)).openapi({
            description: "The core topics this HL topic needs first, by id",
          }),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description: "Stored as hers; the map as it is now",
      content: json(view),
    },
    404: errorResponse("There is no such course, or no such topic in it"),
    409: errorResponse("The map is locked (map-locked)"),
    422: errorResponse(
      "The topic is not an HL topic, or a prerequisite is not a core topic, or they would make a loop: one sentence each",
    ),
  },
});
const lock = createRoute({
  method: "post",
  path: "/api/hl-map/{courseId}/lock",
  ...guard("scheme-of-work", "edit"),
  request: { params },
  responses: {
    200: { description: "The map, locked", content: json(view) },
    404: errorResponse("There is no such course"),
    409: errorResponse(
      "A topic is not reviewed yet, or a suggestion still waits for her review (unreviewed); the message names the topics",
    ),
  },
});
const unlock = createRoute({
  method: "post",
  path: "/api/hl-map/{courseId}/unlock",
  ...guard("scheme-of-work", "edit"),
  request: { params },
  responses: {
    200: { description: "The map, open to edits again", content: json(view) },
    404: errorResponse("There is no such course"),
  },
});

export function hlMapRoutes(deps: {
  ai: AiState;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { ai, repos, packs, now } = deps;
  const viewOf = (courseId: string) => hlMapView(repos, packs, courseId);
  return createRouter()
    .openapi(get, (c) => c.json(viewOf(c.req.valid("param").courseId), 200))
    .openapi(propose, async (c) => {
      const { courseId } = c.req.valid("param");
      // the course, the lock and the HL topics are checked before the AI is
      checkMappable(repos, courseId);
      const gate = await ai.check();
      if (!gate.ok) throw new ApiError(409, gate.code, gate.reason);
      return c.json(proposeHlMap(ai.ctx, packs, courseId), 202);
    })
    .openapi(put, (c) => {
      const { courseId, itemId } = c.req.valid("param");
      saveHlPrerequisites(
        repos,
        courseId,
        itemId,
        c.req.valid("json").prerequisites,
      );
      return c.json(viewOf(courseId), 200);
    })
    .openapi(lock, (c) => {
      const { courseId } = c.req.valid("param");
      lockHlMap(repos, courseId, now());
      return c.json(viewOf(courseId), 200);
    })
    .openapi(unlock, (c) => {
      const { courseId } = c.req.valid("param");
      unlockHlMap(repos, courseId);
      return c.json(viewOf(courseId), 200);
    });
}
