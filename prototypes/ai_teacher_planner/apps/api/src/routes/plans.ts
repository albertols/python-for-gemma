import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { acceptPlan } from "../usecases/accept-plan.ts";
import { moveTargetsFor } from "../usecases/move-targets.ts";
import { placementsIn } from "../usecases/placements.ts";
import { courseOrThrow, loadPlanInputs } from "../usecases/plan-inputs.ts";

import { savePositions } from "../usecases/positions.ts";
import { planStatus, proposePlan } from "../usecases/propose-plan.ts";
import { undoPlan } from "../usecases/undo-plan.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  assessmentView,
  declaredView,
  errorResponse,
  isoDate,
  placementView,
  planInputs,
  planStatus as planStatusSchema,
  position,
  proposal,
} from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ courseId: z.string() });
const noCourse = errorResponse("There is no such course");

const status = createRoute({
  method: "get",
  path: "/api/plans/{courseId}",
  request: { params },
  responses: {
    200: {
      description:
        "The accepted plan, whether undo can go back, and whether it is still up to date",
      content: json(planStatusSchema),
    },
    404: noCourse,
  },
});
const inputs = createRoute({
  method: "get",
  path: "/api/plans/{courseId}/inputs",
  request: { params },
  responses: {
    200: {
      description: "The engine's inputs for today",
      content: json(planInputs),
    },
    404: noCourse,
    409: errorResponse("The pack is not locked yet"),
  },
});
const proposals = createRoute({
  method: "post",
  path: "/api/plans/{courseId}/proposals",
  ...guard("lesson-plans", "edit"),
  request: { params },
  responses: {
    200: {
      description: "A proposal from what is stored now. Nothing is stored",
      content: json(proposal),
    },
    404: noCourse,
    409: errorResponse("The pack is not locked yet"),
    422: errorResponse("A group has no position yet"),
  },
});
const accept = createRoute({
  method: "post",
  path: "/api/plans/{courseId}/accept",
  ...guard("lesson-plans", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({
          baseRevisionId: z.string().nullable(),
          candidateKey: z.string().min(1),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: { description: "The new head", content: json(planStatusSchema) },
    404: noCourse,
    409: errorResponse(
      "stale-proposal: the head or the plan changed after the preview; nothing is stored",
    ),
    422: errorResponse("A group has no position yet"),
  },
});
const undo = createRoute({
  method: "post",
  path: "/api/plans/{courseId}/undo",
  ...guard("lesson-plans", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({
          /** The head she sees: undo takes back that revision only. */
          baseRevisionId: z.string().min(1),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "`restored`: how many of the course's decision rows were put back (0 for a plain re-plan). The head is its parent again, and the course's decisions (pins, merges, homework, holds, cover choices) are as they were before the change that made the head. Facts (disruptions, the calendar, the log) and school-wide rows (confirmed events, timetable, terms) stay",
      content: json(planStatusSchema.extend({ restored: z.number().int() })),
    },
    404: noCourse,
    409: errorResponse(
      "nothing-to-undo (a first plan); stale-undo (the head is no longer baseRevisionId); decisions-changed (a decision the change stored was changed since; `issues` names each); undo-unknown (a revision stored before migration 0016 by a change that may have stored decisions). Nothing is stored",
    ),
  },
});
const getPositions = createRoute({
  method: "get",
  path: "/api/positions/{courseId}",
  request: { params },
  responses: {
    200: {
      description: "Where each group is, by group",
      content: json(z.array(position)),
    },
    404: noCourse,
  },
});
const putPositions = createRoute({
  method: "put",
  path: "/api/positions/{courseId}",
  ...guard("lesson-plans", "edit"),
  request: {
    params,
    body: {
      content: json(z.object({ positions: z.array(position) })),
      required: true,
    },
  },
  responses: {
    200: { description: "Stored", content: json(z.array(position)) },
    404: noCourse,
    422: errorResponse(
      "A lesson or item that is not in the group's scheme, with the ids near it",
    ),
  },
});
const placements = createRoute({
  method: "get",
  path: "/api/placements",
  request: { query: z.object({ from: isoDate, to: isoDate }) },
  responses: {
    200: {
      description:
        "Every plan's head in the days from `from` to `to`: lessons with title, kind and provenance, and assessments, in slot order. The state shown is her logged outcome, else the stored history state, else assumed for a planned lesson before today; a past spare lesson she did not edit is left out. `declared` lists, for every group, the topics its position declares as taught before the day she gave it",
      content: json(
        z.object({
          placements: z.array(placementView),
          assessments: z.array(assessmentView),
          declared: z.array(declaredView),
        }),
      ),
    },
  },
});

const moveTargetsRoute = createRoute({
  method: "get",
  path: "/api/plans/{courseId}/move-targets",
  ...guard("lesson-plans", "view"),
  request: {
    params,
    query: z.object({
      groupId: z.string().min(1),
      lessonId: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description:
        "Where one lesson of a group can go: the group's slots from today in slot order (each period of a double on its own), each with what is there now (`holds`, `holdsTitle`) and whether the lesson can go there, with the reason when it cannot. `movable` false says why the lesson cannot move at all, and every target then repeats it. A merged second lesson answers for its first. Reads only",
      content: json(
        z.object({
          lessonId: z.string(),
          title: z.string(),
          movable: z.boolean(),
          reason: z.string().nullable(),
          targets: z.array(
            z.object({
              slotKey: z.string(),
              date: isoDate,
              period: z.number().int(),
              holds: z.string().nullable(),
              holdsTitle: z.string().nullable(),
              allowed: z.boolean(),
              reason: z.string().nullable(),
            }),
          ),
        }),
      ),
    },
    404: errorResponse("There is no such course, plan or group"),
  },
});

export function planRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  const today = () => todayOf(config, now());
  const statusOf = (courseId: string) =>
    planStatus(repos, packs, courseId, today());
  return createRouter()
    .openapi(status, (c) =>
      c.json(statusOf(c.req.valid("param").courseId), 200),
    )
    .openapi(inputs, (c) =>
      c.json(
        loadPlanInputs(repos, packs, c.req.valid("param").courseId, today()),
        200,
      ),
    )
    .openapi(proposals, (c) =>
      c.json(
        proposePlan(repos, packs, c.req.valid("param").courseId, today()),
        200,
      ),
    )
    .openapi(accept, (c) => {
      const { courseId } = c.req.valid("param");
      acceptPlan(repos, packs, courseId, today(), c.req.valid("json"), {
        id: `r:${crypto.randomUUID()}`,
        createdAt: now().toISOString(),
      });
      return c.json(statusOf(courseId), 200);
    })
    .openapi(undo, (c) => {
      const { courseId } = c.req.valid("param");
      const restored = undoPlan(
        repos,
        courseId,
        c.req.valid("json").baseRevisionId,
      );
      return c.json({ ...statusOf(courseId), restored }, 200);
    })
    .openapi(getPositions, (c) => {
      const { courseId } = c.req.valid("param");
      courseOrThrow(repos, courseId);
      return c.json(repos.facts.positions(courseId), 200);
    })
    .openapi(putPositions, (c) => {
      const { courseId } = c.req.valid("param");
      savePositions(repos, courseId, c.req.valid("json").positions);
      return c.json(repos.facts.positions(courseId), 200);
    })
    .openapi(moveTargetsRoute, (c) => {
      const { courseId } = c.req.valid("param");
      const { groupId, lessonId } = c.req.valid("query");
      return c.json(
        moveTargetsFor(repos, packs, courseId, groupId, lessonId, today()),
        200,
      );
    })
    .openapi(placements, (c) => {
      const { from, to } = c.req.valid("query");
      return c.json(placementsIn(repos, from, to, today()), 200);
    });
}
