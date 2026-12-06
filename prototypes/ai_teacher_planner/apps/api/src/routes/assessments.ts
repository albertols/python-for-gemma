import { createRoute, z } from "@hono/zod-openapi";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import {
  assessmentCalendar,
  recordSitting,
} from "../usecases/assessment-calendar.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { assessmentCalendarView, errorResponse, sitting } from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});

const list = createRoute({
  method: "get",
  path: "/api/assessments",
  ...guard("assessment-calendar", "view"),
  responses: {
    200: {
      description:
        "The assessment calendar (Task 6.4): one entry per assessment per group, hers and the drafts from her rule, dated by the group's own slot on the plan a re-plan would give today (else her date), with whether it was sat (her answer first, then the schedule, then the slot: assumed once it has passed). Warnings for the groups of planned courses: two in one week, a date in a mock week or on an official exam, fewer than two in a term not yet ended (a mock week counts one; term 3 is not checked for Years 11 and 13), no date, no slot. Each course says whether it has a plan (\"No plan yet\") and whether the plan is up to date. The report windows and parents' evenings come with it",
      content: json(assessmentCalendarView),
    },
    403: errorResponse("Not allowed to see the assessment calendar"),
  },
});

const put = createRoute({
  method: "put",
  path: "/api/assessments/{courseId}/{itemId}/groups/{groupId}",
  ...guard("assessment-calendar", "edit"),
  request: {
    params: z.object({
      courseId: z.string(),
      itemId: z.string(),
      groupId: z.string(),
    }),
    body: {
      content: json(z.object({ sat: z.boolean() })),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "Stored: whether the group sat one of her assessments (a fact; the plan does not change). A new answer replaces the old one",
      content: json(sitting),
    },
    403: errorResponse("Not allowed to edit the assessment calendar"),
    404: errorResponse(
      "There is no such course, the group is not one of its groups, or the item is not one of her assessments for that group",
    ),
    409: errorResponse(
      "not-sat-yet: the group's slot for it (else her date) is today or later, or it has no date",
    ),
  },
});

export function assessmentRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  const today = () => todayOf(config, now());
  return createRouter()
    .openapi(list, (c) =>
      c.json(assessmentCalendar(repos, packs, today()), 200),
    )
    .openapi(put, (c) => {
      const { courseId, itemId, groupId } = c.req.valid("param");
      return c.json(
        recordSitting(
          repos,
          packs,
          courseId,
          itemId,
          groupId,
          c.req.valid("json").sat,
          today(),
        ),
        200,
      );
    });
}
