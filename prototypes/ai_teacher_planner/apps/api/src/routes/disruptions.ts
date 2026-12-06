import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { applyPlanChange } from "../usecases/apply-change.ts";
import { previewDisruption, storedBatch } from "../usecases/disruptions.ts";
import { guard, type Principal } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  disruptionInput,
  errorResponse,
  isoDate,
  period,
  storedDisruption,
} from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const body = { content: json(disruptionInput), required: true } as const;

const list = createRoute({
  method: "get",
  path: "/api/disruptions",
  responses: {
    200: {
      description:
        "Every lesson cancellation and absence she entered, by first day then id",
      content: json(z.array(storedDisruption)),
    },
  },
});
const preview = createRoute({
  method: "post",
  path: "/api/disruptions/preview",
  ...guard("report-calendar", "edit"),
  request: { body },
  responses: {
    200: {
      description:
        "The lessons that would be cancelled, or put under cover for an absence. Nothing is stored",
      content: json(
        z.object({
          hits: z.array(
            z.object({ groupId: z.string(), date: isoDate, period }),
          ),
        }),
      ),
    },
    422: errorResponse("The scope, dates or periods make no sense"),
  },
});
const create = createRoute({
  method: "post",
  path: "/api/disruptions",
  ...guard("report-calendar", "edit"),
  request: { body },
  responses: {
    201: {
      description: "The stored rows, one per group for a group cancellation",
      content: json(z.array(storedDisruption)),
    },
    422: errorResponse(
      "A backwards range, a bad reason, or no lesson in the dates",
    ),
  },
});
const remove = createRoute({
  method: "delete",
  path: "/api/disruptions/batch/{batchId}",
  ...guard("report-calendar", "edit"),
  request: { params: z.object({ batchId: z.string() }) },
  responses: {
    200: {
      description: "How many rows were removed",
      content: json(z.object({ removed: z.number() })),
    },
    404: errorResponse("There is no such cancellation"),
  },
});

/**
 * The direct saves, with no preview: "record, decide later". They go through
 * the change's own apply in record-only mode, so a past date leaves the same
 * lesson log as `POST /api/changes/apply` would, and a plan never moves.
 */
export function disruptionRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  const record = (
    principal: Principal,
    change:
      | { kind: "add-disruption"; input: z.infer<typeof disruptionInput> }
      | { kind: "remove-disruption"; batchId: string },
  ) => {
    const at = now();
    return applyPlanChange(
      repos,
      packs,
      principal,
      {
        change:
          change.kind === "add-disruption"
            ? { ...change, coverChoices: [] }
            : change,
        mode: "record-only",
        accept: [],
      },
      todayOf(config, at),
      at,
    );
  };
  const principalOf = (c: { get: (key: never) => unknown }) =>
    c.get("principal" as never) as Principal;
  return createRouter()
    .openapi(list, (c) => c.json(repos.disruptions.list(), 200))
    .openapi(preview, (c) =>
      c.json({ hits: previewDisruption(repos, c.req.valid("json")) }, 200),
    )
    .openapi(create, (c) =>
      c.json(
        record(principalOf(c), {
          kind: "add-disruption",
          input: c.req.valid("json"),
        }).disruptions,
        201,
      ),
    )
    .openapi(remove, (c) => {
      const { batchId } = c.req.valid("param");
      const removed = storedBatch(repos, batchId).length;
      record(principalOf(c), { kind: "remove-disruption", batchId });
      return c.json({ removed }, 200);
    });
}
