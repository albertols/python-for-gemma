import { createRoute, z } from "@hono/zod-openapi";
import type { AssessmentRule } from "@planner/domain";
import type { Config } from "../config.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import {
  type AssessmentRuleView,
  assessmentRuleView,
  makeItMine,
  saveAssessmentRule,
  setDraftSkip,
} from "../usecases/assessment-rule.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import { errorResponse, sowItem } from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ courseId: z.string() });

const choice = z.enum(["class", "mocks", "nothing"]);
const ruleBody = z.object({
  enabled: z.boolean(),
  minDaysBefore: z.number().int(),
  maxDaysBefore: z.number().int(),
  usualMarks: z.number().int(),
  examPractice: z.boolean(),
  choices: z.record(z.string(), choice),
});
const rule = ruleBody.extend({ courseId: z.string() });
const view = z
  .custom<AssessmentRuleView>(() => true)
  .openapi({
    type: "object",
    description:
      "An AssessmentRuleView (apps/api usecases/assessment-rule.ts): the rule, whether it can be switched on, the report rows, what each report came to, the choices for reports gone from the calendar, the drafts a plan made today would hold, and her skips",
  });

const get = createRoute({
  method: "get",
  path: "/api/courses/{courseId}/assessment-rule",
  request: { params },
  responses: {
    200: {
      description:
        "Her rule and what it does today. A course with no stored rule gets the defaults, switched off, with no choices",
      content: json(view),
    },
    404: errorResponse("There is no such course"),
  },
});
const put = createRoute({
  method: "put",
  path: "/api/courses/{courseId}/assessment-rule",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: { content: json(ruleBody), required: true },
  },
  responses: {
    200: { description: "The stored rule", content: json(rule) },
    404: errorResponse("There is no such course"),
    422: errorResponse(
      "The numbers make no sense, or the rule is switched on for a board that is not IAL: one reason for each",
    ),
  },
});
const skip = createRoute({
  method: "put",
  path: "/api/courses/{courseId}/assessment-rule/skips",
  ...guard("lesson-plans", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({ reportKey: z.string().min(1), skipped: z.boolean() }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description: "Her skips: the reports she asked for no draft this time",
      content: json(z.object({ skips: z.array(z.string()) })),
    },
    404: errorResponse("There is no such course"),
    422: errorResponse("That is not one of the course's reports"),
  },
});

const makeMine = createRoute({
  method: "post",
  path: "/api/courses/{courseId}/assessment-rule/make-mine",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: {
      content: json(z.object({ reportKey: z.string().min(1) })),
      required: true,
    },
  },
  responses: {
    201: {
      description: "The drafted assessment saved as her own item",
      content: json(sowItem),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse(
      "No plan made today drafts an assessment for that report (no-draft), or she already has one (already-yours)",
    ),
    422: errorResponse("The scheme checks refused the item"),
  },
});

export function assessmentRuleRoutes(deps: {
  config: Config;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { config, repos, packs, now } = deps;
  return createRouter()
    .openapi(get, (c) =>
      c.json(
        assessmentRuleView(
          repos,
          packs,
          c.req.valid("param").courseId,
          todayOf(config, now()),
        ),
        200,
      ),
    )
    .openapi(put, (c) => {
      const saved: AssessmentRule = saveAssessmentRule(
        repos,
        c.req.valid("param").courseId,
        c.req.valid("json"),
      );
      return c.json(saved, 200);
    })
    .openapi(makeMine, (c) =>
      c.json(
        makeItMine(
          repos,
          packs,
          c.req.valid("param").courseId,
          c.req.valid("json").reportKey,
          todayOf(config, now()),
        ),
        201,
      ),
    )
    .openapi(skip, (c) => {
      const { reportKey, skipped } = c.req.valid("json");
      return c.json(
        {
          skips: setDraftSkip(
            repos,
            c.req.valid("param").courseId,
            reportKey,
            skipped,
            todayOf(config, now()),
          ),
        },
        200,
      );
    });
}
