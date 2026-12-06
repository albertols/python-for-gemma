import { createRoute, z } from "@hono/zod-openapi";
import { fitFor } from "@planner/domain";
import type { AiState } from "../ai-state.ts";
import type { Config } from "../config.ts";
import { ApiError } from "../errors.ts";
import type { ResourceGateway } from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { todayOf } from "../today.ts";
import { continuesAfter } from "../usecases/course-end.ts";
import {
  buildFromPack,
  importScheme,
  importSources,
} from "../usecases/import-scheme.ts";
import {
  courseOrThrow,
  loadPlanInputs,
  requireLockedPack,
} from "../usecases/plan-inputs.ts";
import { loadPlanning } from "../usecases/planning.ts";
import { saveScheme, saveUnitTotals } from "../usecases/scheme.ts";
import { suggestCounts } from "../usecases/suggest-counts.ts";
import { guard } from "./require-access.ts";
import { createRouter } from "./router.ts";
import {
  aiRun,
  errorResponse,
  groupOverride,
  isoDate,
  sowItem,
} from "./schemas.ts";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const params = z.object({ courseId: z.string() });
const unitTotals = z.record(z.string(), z.number().int().min(1).max(999));
const fit = z.object({
  lessonsLeft: z.number().int(),
  fits: z.boolean(),
  over: z.number().int(),
  continuesAfter: z.boolean().openapi({
    description:
      "True when the course ends after the imported calendar's last day, so lessons that do not fit this school year continue next year",
  }),
});

const get = createRoute({
  method: "get",
  path: "/api/scheme/{courseId}",
  request: { params },
  responses: {
    200: {
      description:
        "The scheme, and per group whether it fits (fitFor): the lessons left and the slots left. Empty per group until the pack is locked",
      content: json(
        z.object({
          items: z.array(sowItem),
          overrides: z.array(groupOverride),
          totals: z.record(z.string(), fit),
          slotsLeft: z.record(z.string(), z.number().int()),
          unitTotals: unitTotals.openapi({
            description:
              "Her lessons per unit: the core topics' total under the pack unit id, the HL-only topics' total under the id with :hl (u1:hl); a total not set is absent",
          }),
        }),
      ),
    },
    404: errorResponse("There is no such course"),
  },
});
const put = createRoute({
  method: "put",
  path: "/api/scheme/{courseId}",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({
          items: z.array(sowItem),
          overrides: z.array(groupOverride),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description: "Stored",
      content: json(z.object({ ok: z.literal(true) })),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse("The pack is not locked yet"),
    422: errorResponse(
      "The items or the group counts make no sense, one sentence each",
    ),
  },
});

const importSourcesRoute = createRoute({
  method: "get",
  path: "/api/scheme/{courseId}/import-sources",
  request: { params },
  responses: {
    200: {
      description:
        "The planning sheets (.xlsx) and assessment schedules (.docx) she can import for this course, from its board's Planning folder",
      content: json(
        z.object({
          planning: z.array(z.string()),
          schedules: z.array(z.string()),
        }),
      ),
    },
    404: errorResponse("There is no such course"),
  },
});
const schemePreview = z.object({
  items: z.array(sowItem),
  findings: z.array(
    z.object({
      kind: z.string(),
      severity: z.enum(["error", "warning", "info"]),
      sheetRow: z.number().nullable(),
      date: isoDate.nullable(),
      message: z.string(),
    }),
  ),
  keptAssessments: z.number().int().nonnegative().openapi({
    description:
      "With no schedule chosen, how many of her stored assessments the items carry through unchanged",
  }),
  changes: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      change: z.enum(["added", "removed", "changed", "kept"]),
    }),
  ),
});

const importRoute = createRoute({
  method: "post",
  path: "/api/scheme/{courseId}/import",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({
          planningFile: z.string().min(1),
          scheduleFile: z.string().min(1).nullable(),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "A preview, nothing stored: the items the files make, what they raise, and what would change in the stored scheme",
      content: json(schemePreview),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse("The pack is not locked yet"),
    422: errorResponse(
      "The file is not one of the planning files, or cannot be read as one",
    ),
  },
});

const fromPackRoute = createRoute({
  method: "post",
  path: "/api/scheme/{courseId}/from-pack",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({
          unitOrder: z.array(z.string()).openapi({
            description:
              "The units whose core topics she teaches, in her order; the pack's order inside each",
          }),
          hlUnitOrder: z.array(z.string()).optional().openapi({
            description:
              "The units whose HL-only topics she teaches, in her order; by default unitOrder, then the other in-scope units",
          }),
        }),
      ),
      required: true,
    },
  },
  responses: {
    200: {
      description:
        "A preview, nothing stored: the scheme the locked pack gives, built over the stored one (her counts, tracks, order, prerequisites and dates kept), and what would change. She accepts it with PUT /api/scheme/{courseId}",
      content: json(schemePreview),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse("The pack is not locked yet"),
    422: errorResponse("A unit the pack does not have, or one named twice"),
  },
});

const unitTotalsRoute = createRoute({
  method: "put",
  path: "/api/scheme/{courseId}/unit-totals",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: { content: json(z.object({ unitTotals })), required: true },
  },
  responses: {
    200: {
      description:
        "Stored: her lessons per unit (core under the unit id, HL-only under the id with :hl), replacing the course's totals",
      content: json(z.object({ ok: z.literal(true) })),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse("The pack is not locked yet"),
    422: errorResponse(
      "A total that is not a whole number from 1 to 999, or a unit the pack does not have",
    ),
  },
});

const suggestRoute = createRoute({
  method: "post",
  path: "/api/scheme/{courseId}/suggest-counts",
  ...guard("scheme-of-work", "edit"),
  request: {
    params,
    body: {
      content: json(
        z.object({
          mode: z.enum(["differences", "split"]).optional().openapi({
            description:
              "differences (the default): change her counts only where they look wrong, keeping each unit's total. split: share the unit totals she typed across each unit's topics",
          }),
        }),
      ),
      required: false,
    },
  },
  responses: {
    202: {
      description:
        "The lesson-count job is queued. Each suggestion that differs from her number becomes an AI item she reviews; nothing in the scheme changes until she does",
      content: json(aiRun),
    },
    404: errorResponse("There is no such course"),
    409: errorResponse(
      "The pack is not locked yet, or the AI is switched off or not available, with why",
    ),
    422: errorResponse(
      "Split mode, and a unit of the scheme's topics has no total yet",
    ),
  },
});

export function schemeRoutes(deps: {
  ai: AiState;
  config: Config;
  gateway: ResourceGateway;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}) {
  const { ai, config, gateway, repos, packs, now } = deps;
  return createRouter()
    .openapi(get, (c) => {
      const { courseId } = c.req.valid("param");
      const course = courseOrThrow(repos, courseId);
      const days = loadPlanning(repos).days;
      const continues = continuesAfter(
        course.endsOn,
        days.reduce<string | null>(
          (last, d) => (last === null || d.date > last ? d.date : last),
          null,
        ),
      );
      const totals: Record<string, z.infer<typeof fit>> = {};
      const slotsLeft: Record<string, number> = {};
      if (packs.locked(courseId) !== null)
        for (const f of fitFor(
          loadPlanInputs(repos, packs, courseId, todayOf(config, now())),
        )) {
          totals[f.groupId] = {
            lessonsLeft: f.lessonsLeft,
            fits: f.fits,
            over: f.over,
            continuesAfter: continues,
          };
          slotsLeft[f.groupId] = f.slotsLeft;
        }
      return c.json(
        {
          items: repos.scheme.items(courseId),
          overrides: repos.scheme.overrides(courseId),
          totals,
          slotsLeft,
          unitTotals: repos.scheme.unitTotals(courseId),
        },
        200,
      );
    })
    .openapi(importSourcesRoute, async (c) => {
      const { courseId } = c.req.valid("param");
      return c.json(await importSources(gateway, repos, courseId), 200);
    })
    .openapi(importRoute, async (c) => {
      const { courseId } = c.req.valid("param");
      return c.json(
        await importScheme(
          { repos, packs, gateway },
          courseId,
          c.req.valid("json"),
          todayOf(config, now()),
        ),
        200,
      );
    })
    .openapi(fromPackRoute, (c) => {
      const { courseId } = c.req.valid("param");
      return c.json(
        buildFromPack({ repos, packs }, courseId, c.req.valid("json")),
        200,
      );
    })
    .openapi(unitTotalsRoute, (c) => {
      saveUnitTotals(
        repos,
        packs,
        c.req.valid("param").courseId,
        c.req.valid("json").unitTotals,
      );
      return c.json({ ok: true as const }, 200);
    })
    .openapi(suggestRoute, async (c) => {
      const { courseId } = c.req.valid("param");
      const { mode = "differences" } = c.req.valid("json");
      // the course and its locked pack are checked before the AI is
      courseOrThrow(repos, courseId);
      requireLockedPack(packs, courseId);
      const gate = await ai.check();
      if (!gate.ok) throw new ApiError(409, gate.code, gate.reason);
      return c.json(suggestCounts(ai.ctx, packs, courseId, mode), 202);
    })
    .openapi(put, (c) => {
      const { items, overrides } = c.req.valid("json");
      saveScheme(repos, packs, c.req.valid("param").courseId, items, overrides);
      return c.json({ ok: true as const }, 200);
    });
}
