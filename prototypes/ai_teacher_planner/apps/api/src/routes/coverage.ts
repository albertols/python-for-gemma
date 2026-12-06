import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { coverageFor } from "../usecases/coverage.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { coverageView, errorResponse } from "./schemas.ts";

const get = createRoute({
  method: "get",
  path: "/api/coverage/{courseId}",
  ...guard("parity-and-coverage", "view"),
  request: {
    params: z.object({ courseId: z.string() }),
    query: z.object({ groupId: z.string().min(1) }),
  },
  responses: {
    200: {
      description:
        "Coverage of the course's locked pack for one group (spec 10.11): each spec point's state (out of scope, unmapped, not in the scheme, not started, partly, taught), its linked and delivered items, how they were delivered, the sat assessments that cover it (confirmed or assumed) and the taught-never-assessed flag at unit end. Read from the head the board shows and the lesson log. An HL group's core points read the core group's lessons. A note says when the pack has changes she has not locked",
      content: { "application/json": { schema: coverageView } },
    },
    403: errorResponse("Not allowed to see parity and coverage"),
    404: errorResponse(
      "There is no such course, the group is not one of its groups, or the course has no plan",
    ),
    409: errorResponse(
      "The course's pack is not locked (pack-not-locked, with a link to the pack review)",
    ),
  },
});

export function coverageRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  return createRouter().openapi(get, async (c) =>
    c.json(
      await coverageFor(
        repos,
        packs,
        c.req.valid("param").courseId,
        c.req.valid("query").groupId,
        todayOf(config, now()),
      ),
      200,
    ),
  );
}
