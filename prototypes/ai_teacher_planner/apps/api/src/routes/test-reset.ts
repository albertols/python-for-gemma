import { createRoute, z } from "@hono/zod-openapi";
import type { AiState } from "../ai-state.ts";
import type { Database } from "../db/connection.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { resetToSeed } from "../usecases/reset-to-seed.ts";
import { SEED_STATES } from "../usecases/seed-m2.ts";
import { createRouter } from "./router.ts";

/**
 * The body is optional and read by hand: the browser tests post no body, and an
 * empty body sent as JSON must still mean the default.
 */
const resetBody = z.object({ state: z.enum(SEED_STATES).optional() });

const reset = createRoute({
  method: "post",
  path: "/api/test/reset",
  description:
    'Body, optional: { state }, one of "m1b" (the default: no M2 data), "m2-draft-pack", "m2-no-positions", "m2-planned", "m2b-reports" (m2-planned, then the calendar gains her four Year 13 reports), "m2c-extra-time" (m2-planned; her extra-time settings are stored and there is no list), "m2c-list-locked" (m2c-extra-time, then the fake AI drafts the list, Markets and Prices, and it is locked as it came), "m3-short" (m2-planned, then ch3 has 8 lessons and a second plan is accepted on 20 Nov 2026: only 13 1 has a spare lesson before the ch3 assessment, so one lost 13 3 lesson there leaves it short), "m4-ib-pack" (m2-planned, then the synthetic pack is locked for ib-business, with no IB scheme: she builds it from the pack), "m4-hl-map" (m2-planned, then the synthetic pack is locked for ib-business with an IB scheme for the prerequisite map: core k1 to k3, HL h1, h2 and Paper 3 preparation, none needing anything yet), "m4-ib" (m2-planned, then the IB course for the HL helper: the IB pack locked, core k1 to k3, HL h1 needing k2, h2, Paper 3 preparation and h3 Exam skills, IB S at k1#1 and IB H at h1#1 on 20 Nov 2026, and a first plan accepted that day), "m6-igcse" (m2-planned, then the synthetic pack locked for igcse-business, the synthetic scheme, 11D at ch1#1 and a plan accepted on 20 Nov 2026: 11D is measured against the department\'s dates), "m6-assessment-past" (m2-planned, but a-ch2 is dated 13 Nov 2026 before the first plan, so on 20 Nov the check-in asks whether each Year 13 group sat it), "m6-coverage" (m6-assessment-past, then 13 1 has ch1 to ch4 declared done and sat a-ch2: its unit has ended, ch4\'s points were never assessed, ch1\'s were).',
  responses: {
    403: {
      description: "The x-planner-test header is missing",
      content: {
        "application/json": {
          schema: z.object({
            error: z.object({ code: z.string(), message: z.string() }),
          }),
        },
      },
    },
    422: {
      description: "There is no such state",
      content: {
        "application/json": {
          schema: z.object({
            error: z.object({ code: z.string(), message: z.string() }),
          }),
        },
      },
    },
    200: {
      description: "The database is empty and seeded again",
      content: {
        "application/json": { schema: z.object({ ok: z.literal(true) }) },
      },
    },
  },
});

const switchAi = createRoute({
  method: "post",
  path: "/api/test/ai",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({ mode: z.enum(["fake", "off", "signed-out"]) }),
        },
      },
      required: true,
    },
  },
  responses: {
    403: reset.responses[403],
    200: {
      description: "The running app's AI is switched",
      content: {
        "application/json": { schema: z.object({ ok: z.literal(true) }) },
      },
    },
  },
});

/** Mounted only when PLANNER_TEST_ROUTES=1, so the browser tests start every scenario from the seed. */
export function testRoutes(deps: {
  db: Database;
  repos: Repos;
  packs: PackStore;
  dataDir: string;
  now: () => Date;
  ai: Pick<AiState, "switchTo" | "restore">;
}) {
  // A custom header cannot be set by a cross-site form post.
  const refused = () => ({
    error: {
      code: "forbidden",
      message: "The test routes need the x-planner-test header.",
    },
  });
  return createRouter()
    .openapi(reset, async (c) => {
      if (c.req.header("x-planner-test") !== "1") return c.json(refused(), 403);
      const text = (await c.req.text()).trim();
      let body: unknown = {};
      try {
        if (text !== "") body = JSON.parse(text);
      } catch {
        body = null;
      }
      const parsed = resetBody.safeParse(body);
      if (!parsed.success)
        return c.json(
          {
            error: {
              code: "invalid-request",
              message: `state must be one of ${SEED_STATES.join(", ")}.`,
            },
          },
          422,
        );
      const { state } = parsed.data;
      await resetToSeed(
        deps.db,
        deps.repos,
        { packs: deps.packs, dataDir: deps.dataDir },
        deps.now,
        state ?? "m1b",
      );
      deps.ai.restore();
      return c.json({ ok: true as const }, 200);
    })
    .openapi(switchAi, (c) => {
      if (c.req.header("x-planner-test") !== "1") return c.json(refused(), 403);
      deps.ai.switchTo(c.req.valid("json").mode);
      return c.json({ ok: true as const }, 200);
    });
}
