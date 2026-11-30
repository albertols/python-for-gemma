import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { parityFor } from "../usecases/parity.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { errorResponse, parityView } from "./schemas.ts";

const get = createRoute({
  method: "get",
  path: "/api/parity/{courseId}",
  ...guard("parity-and-coverage", "view"),
  request: { params: z.object({ courseId: z.string() }) },
  responses: {
    200: {
      description:
        "Parity for each pace set of two or more groups, on the plan sequenced from today's inputs on top of the head. upToDate false: it counts lessons not yet re-planned. No plan: no reports",
      content: { "application/json": { schema: parityView } },
    },
    403: errorResponse("Not allowed to see parity and coverage"),
    404: errorResponse("There is no such course"),
  },
});

export function parityRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  return createRouter().openapi(get, (c) =>
    c.json(
      parityFor(
        repos,
        packs,
        c.req.valid("param").courseId,
        todayOf(config, now()),
      ),
      200,
    ),
  );
}
