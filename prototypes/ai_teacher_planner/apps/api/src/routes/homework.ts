import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import {
  addHomework,
  checkHomework,
  listHomework,
  removeHomework,
} from "../usecases/homework.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  errorResponse,
  homeworkInput,
  homeworkPatch,
  homeworkView,
} from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ id: z.string() });

const list = createRoute({
  method: "get",
  path: "/api/homework",
  ...guard("lesson-plans", "view"),
  responses: {
    200: {
      description:
        "Every homework she set, oldest first, each with the lesson it was set in, the one lesson she checks it in (the group's next lesson she teaches after it, or the first on or after its date: cancelled, cover and holiday days skipped) and its status today",
      content: json(z.object({ items: z.array(homeworkView) })),
    },
  },
});
const create = createRoute({
  method: "post",
  path: "/api/homework",
  ...guard("lesson-plans", "edit"),
  request: { body: { content: json(homeworkInput), required: true } },
  responses: {
    201: { description: "The stored homework", content: json(homeworkView) },
    404: errorResponse("There is no such group"),
    422: errorResponse(
      "The text is empty or over 200 characters, the id is not a lesson's, the slot is not one of the group's lessons, or the date is wrong",
    ),
  },
});
const patch = createRoute({
  method: "patch",
  path: "/api/homework/{id}",
  ...guard("lesson-plans", "edit"),
  request: { params, body: { content: json(homeworkPatch), required: true } },
  responses: {
    200: {
      description: "Checked (the time is stored) or not checked yet",
      content: json(homeworkView),
    },
    404: errorResponse("There is no such homework"),
  },
});
const remove = createRoute({
  method: "delete",
  path: "/api/homework/{id}",
  ...guard("lesson-plans", "edit"),
  request: { params },
  responses: {
    200: {
      description: "Removed",
      content: json(z.object({ ok: z.literal(true) })),
    },
    404: errorResponse("There is no such homework"),
  },
});

/** Homework reminders (M5b): notes she saves, never a plan change, never sent to a model, not exported. */
export function homeworkRoutes(deps: {
  config: Config;
  repos: Repos;
  now: () => Date;
}) {
  const { config, repos, now } = deps;
  const today = () => todayOf(config, now());
  return createRouter()
    .openapi(list, (c) => c.json({ items: listHomework(repos, today()) }, 200))
    .openapi(create, (c) =>
      c.json(addHomework(repos, c.req.valid("json"), now(), today()), 201),
    )
    .openapi(patch, (c) =>
      c.json(
        checkHomework(
          repos,
          c.req.valid("param").id,
          c.req.valid("json").checked,
          now(),
          today(),
        ),
        200,
      ),
    )
    .openapi(remove, (c) => {
      removeHomework(repos, c.req.valid("param").id);
      return c.json({ ok: true as const }, 200);
    });
}
