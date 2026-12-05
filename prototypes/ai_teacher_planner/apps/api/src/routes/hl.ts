import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { hlHelperFor } from "../usecases/hl-helper.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { errorResponse, hlHelperView } from "./schemas.ts";

const get = createRoute({
  method: "get",
  path: "/api/hl/{courseId}",
  ...guard("lesson-plans", "view"),
  request: { params: z.object({ courseId: z.string() }) },
  responses: {
    200: {
      description:
        "The HL helper on the plan sequenced from today's inputs on top of the head: each HL topic's status, what is teachable now, the next fortnight's runway and lessons with alternatives, the Paper 3 mock and the hl-prerequisite flags",
      content: { "application/json": { schema: hlHelperView } },
    },
    403: errorResponse("Not allowed to see lesson plans"),
    404: errorResponse(
      "There is no such course, or it has no HL group (or not exactly one core and one HL group)",
    ),
    409: errorResponse("There is no plan for this course yet"),
  },
});

export function hlRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  return createRouter().openapi(get, (c) =>
    c.json(
      hlHelperFor(
        repos,
        packs,
        c.req.valid("param").courseId,
        todayOf(config, now()),
      ),
      200,
    ),
  );
}
