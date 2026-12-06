import { createRoute, z } from "@hono/zod-openapi";
import type { AiState } from "../ai-state.ts";
import { ApiError } from "../errors.ts";
import type { Repos } from "../repos/ports.ts";
import {
  listEvents,
  listStale,
  removeClassification,
  saveClassification,
} from "../usecases/calendar-events.ts";
import {
  NOTHING_TO_ASK,
  openCandidates,
  suggestEventClassifications,
} from "../usecases/classify-events.ts";
import { loadPlanning } from "../usecases/planning.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  aiRun,
  errorResponse,
  eventCandidate,
  eventClassification,
  eventClassificationInput,
  isoDate,
} from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ id: z.string() });

/** Claude's suggestion, an AI item she reviews; the newest for the event, left out once she rejects it. */
const eventSuggestion = z.object({
  itemId: z.string(),
  runId: z.string(),
  review: z.enum(["suggested", "accepted", "edited"]),
  suggestion: z.enum(["cancels", "no-effect", "unsure"]),
  category: eventCandidate.shape.presort.shape.category,
  reason: z.string(),
});

const list = createRoute({
  method: "get",
  path: "/api/events",
  responses: {
    200: {
      description:
        "Each calendar event she could confirm, with its pre-sort (a suggestion only), her confirmations and the lessons it would hit",
      content: json(
        z.array(
          eventCandidate.extend({
            classifications: z.array(eventClassification),
            lessons: z.number(),
            suggestion: eventSuggestion.nullable(),
          }),
        ),
      ),
    },
  },
});
const suggest = createRoute({
  method: "post",
  path: "/api/events/suggest",
  ...guard("report-calendar", "edit"),
  responses: {
    202: {
      description:
        "The event-suggestion job is queued for the events marked not sure that she has not confirmed. Each suggestion becomes an AI item she reviews; nothing is confirmed or cancelled",
      content: json(aiRun),
    },
    409: errorResponse(
      "Nothing marked not sure is left to ask about, or the AI is switched off or not available, with why",
    ),
  },
});
const stale = createRoute({
  method: "get",
  path: "/api/events/stale",
  responses: {
    200: {
      description:
        "Confirmations the calendar no longer matches: the wording changed, or a date went",
      content: json(
        z.array(
          z.object({
            classification: eventClassification,
            candidateGone: z.boolean(),
            missingDates: z.array(isoDate),
          }),
        ),
      ),
    },
  },
});
const put = createRoute({
  method: "put",
  path: "/api/events/classifications/{id}",
  ...guard("report-calendar", "edit"),
  request: {
    params,
    body: { content: json(eventClassificationInput), required: true },
  },
  responses: {
    200: {
      description: "The stored confirmation",
      content: json(eventClassification),
    },
    409: errorResponse(
      "Another confirmation of this event covers one of the dates",
    ),
    422: errorResponse(
      "The event, dates, groups, periods or end date make no sense",
    ),
  },
});
const remove = createRoute({
  method: "delete",
  path: "/api/events/classifications/{id}",
  ...guard("report-calendar", "edit"),
  request: { params },
  responses: {
    200: {
      description: "Undone",
      content: json(z.object({ ok: z.literal(true) })),
    },
    404: errorResponse("There is no such confirmation"),
  },
});

export function eventRoutes(deps: {
  ai: AiState;
  repos: Repos;
  now: () => Date;
}) {
  const { ai, repos, now } = deps;
  return createRouter()
    .openapi(list, (c) => c.json(listEvents(repos), 200))
    .openapi(suggest, async (c) => {
      // what there is to ask is checked before the AI is
      const { candidates, classifications } = loadPlanning(repos);
      if (openCandidates(candidates, classifications).length === 0)
        throw new ApiError(409, "nothing-to-ask", NOTHING_TO_ASK);
      const gate = await ai.check();
      if (!gate.ok) throw new ApiError(409, gate.code, gate.reason);
      return c.json(suggestEventClassifications(ai.ctx), 202);
    })
    .openapi(stale, (c) => c.json(listStale(repos), 200))
    .openapi(put, (c) =>
      c.json(
        saveClassification(
          repos,
          c.req.valid("param").id,
          c.req.valid("json"),
          now(),
        ),
        200,
      ),
    )
    .openapi(remove, (c) => {
      removeClassification(repos, c.req.valid("param").id);
      return c.json({ ok: true as const }, 200);
    });
}
