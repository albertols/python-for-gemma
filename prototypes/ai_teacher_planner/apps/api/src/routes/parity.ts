import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { catchUpFor, parityFor } from "../usecases/parity.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { catchUpView, errorResponse, parityView } from "./schemas.ts";

const get = createRoute({
  method: "get",
  path: "/api/parity/{courseId}",
  ...guard("parity-and-coverage", "view"),
  request: { params: z.object({ courseId: z.string() }) },
  responses: {
    200: {
      description:
        "Parity for each pace set of two or more groups, on the plan sequenced from today's inputs on top of the head; an IGCSE course (one group) is measured against the department's dated assessments instead (against: department). upToDate false: it counts lessons not yet re-planned. No plan: no reports",
      content: { "application/json": { schema: parityView } },
    },
    403: errorResponse("Not allowed to see parity and coverage"),
    404: errorResponse("There is no such course"),
  },
});

const options = createRoute({
  method: "get",
  path: "/api/parity/{courseId}/options",
  ...guard("parity-and-coverage", "view"),
  request: {
    params: z.object({ courseId: z.string() }),
    query: z.object({
      groupId: z.string().min(1),
      checkpointId: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description:
        "The catch-up options for one group at one checkpoint, on the plan sequenced from today's inputs on top of the head. Each option with a change has its proposal and candidateKey: choosing it is POST /api/changes/apply. No plan: no options",
      content: { "application/json": { schema: catchUpView } },
    },
    403: errorResponse("Not allowed to see parity and coverage"),
    404: errorResponse(
      "There is no such course, or the plan has no such group or checkpoint",
    ),
  },
});

export function parityRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  return createRouter()
    .openapi(get, (c) =>
      c.json(
        parityFor(
          repos,
          packs,
          c.req.valid("param").courseId,
          todayOf(config, now()),
        ),
        200,
      ),
    )
    .openapi(options, (c) => {
      const { groupId, checkpointId } = c.req.valid("query");
      return c.json(
        catchUpFor(
          repos,
          packs,
          c.req.valid("param").courseId,
          groupId,
          checkpointId,
          todayOf(config, now()),
        ),
        200,
      );
    });
}
