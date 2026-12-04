// The browser steps of features/08-undo.feature (spec section 17, scenario 8).
import { expect } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";
import {
  boardCells,
  COURSE,
  cancelDay,
  PINNED_TODAY,
  planStatus,
  proposalDialog,
  resetTo,
  SEED_HEAD,
} from "../support/plan.ts";

/** The board as it was before the reflow was accepted. */
let before: string[] = [];
let reflowLabel = "";

Given("I accepted a reflow", async ({ page, request }) => {
  await resetTo(request, "m2-planned");
  // a fact: 13 1's lessons on Monday 23 November were cancelled
  await cancelDay(request, "13 1", "2026-11-23");
  await page.goto("/board");
  await expect(
    page.getByRole("region", { name: "The plan is out of date" }),
  ).toBeVisible();
  before = await boardCells(page);
  await page.getByRole("button", { name: "See what changes" }).click();
  const dialog = proposalDialog(page);
  await expect(dialog).toBeVisible();
  // The dialog opens before the proposal arrives and says "Proposal: a new
  // plan" until then, so wait for the proposal's own label rather than read
  // the heading once. A re-plan of an accepted plan is named after today,
  // the pinned 20 November (propose-plan.ts), never the machine's clock.
  reflowLabel = `Re-plan on ${PINNED_TODAY}`;
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(
    `Proposal: ${reflowLabel}`,
  );
  await dialog.getByRole("button", { name: "Accept" }).click();
  await expect(dialog).toBeHidden();
  // the result is said, and the keyboard lands on it rather than on the page
  const accepted = page
    .getByRole("status")
    .filter({ hasText: "Plan accepted." });
  await expect(accepted).toBeFocused();
  // the reflow moved lessons: the board is not as it was
  await expect.poll(() => boardCells(page)).not.toEqual(before);
  expect((await planStatus(request)).head?.label).toBe(reflowLabel);
});

When("I undo it", async ({ page }) => {
  await page.getByRole("button", { name: "Undo last change" }).click();
});

Then("the plan is exactly as before", async ({ page, request }) => {
  await expect.poll(() => boardCells(page)).toEqual(before);
  const status = await planStatus(request);
  expect(status.head?.id).toBe(SEED_HEAD);
  expect(status.canUndo).toBe(false);
  // the fact is kept: the lesson on the cancelled day is waiting again
  await expect(
    page.getByRole("region", { name: "The plan is out of date" }),
  ).toBeVisible();
});

Then(
  "the reflow is still in the history so I can see what was undone",
  async ({ page }) => {
    const line = page.getByRole("status").filter({ hasText: "Undid" });
    await expect(line).toHaveText(
      `Undid: ${reflowLabel}. It stays in the plan's history; the choices it stored are taken back, and cancelled lessons and what you logged are kept.`,
    );
    await expect(line).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Undo last change" }),
    ).toHaveCount(0);
  },
);

// ---- M4 fixes, Task F.4: undo takes back the decisions the change stored ----

/** 13 3's ch4#2 taught in the slot of ch3#4 (26 November, period 3), as "Teach instead" stores it. */
const pin = (id: string, lessonId: string, slotKey: string) => ({
  kind: "decisions",
  courseId: COURSE,
  pins: [{ id, groupId: "13 3", lessonId, kind: "slot", slotKey }],
});

Given(
  "I accepted a choice that pins a lesson to a slot",
  async ({ page, request }) => {
    await resetTo(request, "m2-planned");
    const change = pin("p1", "ch4#2", "13 3|2026-11-26|3");
    const preview = await request.post("/api/changes/preview", {
      data: change,
    });
    expect(preview.ok()).toBe(true);
    const { proposals } = (await preview.json()) as {
      proposals: {
        planId: string;
        baseRevisionId: string | null;
        candidateKey: string;
      }[];
    };
    const applied = await request.post("/api/changes/apply", {
      data: {
        change,
        mode: "apply",
        accept: proposals.map((p) => ({
          planId: p.planId,
          baseRevisionId: p.baseRevisionId,
          candidateKey: p.candidateKey,
        })),
      },
    });
    expect(applied.ok()).toBe(true);
    reflowLabel = "Plan decisions";
    expect((await planStatus(request)).head?.label).toBe(reflowLabel);
    await page.goto("/board");
    await expect(
      page.getByRole("button", { name: "Undo last change" }),
    ).toBeVisible();
  },
);

Given("I recorded another pin to decide later", async ({ page, request }) => {
  const res = await request.post("/api/changes/apply", {
    data: {
      change: pin("p2", "ch4#1", "13 3|2026-12-10|3"),
      mode: "record-only",
      accept: [],
    },
  });
  expect(res.ok()).toBe(true);
  await page.reload();
});

Then(
  "the pin is gone and the plan is up to date",
  async ({ page, request }) => {
    const line = page.getByRole("status").filter({ hasText: "Undid" });
    await expect(line).toHaveText(
      `Undid: ${reflowLabel}. It stays in the plan's history; the choices it stored are taken back, and cancelled lessons and what you logged are kept.`,
    );
    await expect(line).toBeFocused();
    const status = await planStatus(request);
    expect(status.head?.id).toBe(SEED_HEAD);
    expect(status.upToDate).toBe(true);
    const inputs = (await (
      await request.get(`/api/plans/${COURSE}/inputs`)
    ).json()) as { pins: unknown[] };
    expect(inputs.pins).toEqual([]);
    await expect(
      page.getByRole("region", { name: "The plan is out of date" }),
    ).toHaveCount(0);
  },
);

Then(
  "the board says undo would lose the later pin, and nothing was undone",
  async ({ page, request }) => {
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("13 3 ch4#1");
    await expect(alert).toContainText(
      "change it back first, or keep this plan",
    );
    expect((await planStatus(request)).head?.label).toBe(reflowLabel);
    await expect(
      page.getByRole("button", { name: "Undo last change" }),
    ).toBeVisible();
  },
);
