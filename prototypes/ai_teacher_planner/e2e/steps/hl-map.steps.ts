import { expect, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "../support/axe.ts";
import { Given, Then, When } from "../support/fixtures.ts";
import { openSetup } from "../support/setup.ts";

const TEST = { "x-planner-test": "1" };
const IB = "ib-business";
const H1 = "Invented chapter 6";
const H2 = "Invented HL extension";
const P3 = "Paper 3 preparation";
/** The fake map's reasons (fixtures/src/fake-ai.ts). */
const REASONS: Record<string, string> = {
  [H1]: "This topic is worked from the content of k2, so k2 comes first.",
  [H2]: "This topic can be taught on its own, without any core topic first.",
  [P3]: "Paper 3 preparation practises exam skills and needs no core topic first.",
};

const topics = (page: Page) => page.getByRole("list", { name: "HL topics" });
const topic = (page: Page, title: string) =>
  topics(page).getByRole("listitem", { name: title, exact: true });

Given(
  "the IB scheme has no prerequisite map yet and I open the map from Setup",
  async ({ request, page }) => {
    const reset = await request.post("/api/test/reset", {
      headers: TEST,
      data: { state: "m4-hl-map" },
    });
    expect(reset.ok()).toBe(true);
    await openSetup(page, "groups");
    await page
      .getByRole("link", {
        name: "Prerequisite map for IB Business Management",
      })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "HL prerequisite map: IB Business Management",
      }),
    ).toBeVisible();
    await expect(topics(page).getByRole("listitem")).toHaveCount(3);
  },
);

When("I ask for a prerequisite map", async ({ page }) => {
  await page.getByRole("button", { name: "Ask Claude for a map" }).click();
  await expect(
    topics(page).getByRole("img", { name: "AI suggestion, not reviewed" }),
  ).toHaveCount(3);
});

Then(
  "each HL topic shows what it needs, a reason, and the AI badge",
  async ({ page }) => {
    for (const [title, needs] of [
      [H1, "Claude suggests: needs Invented chapter 2 first."],
      [H2, "Claude suggests: needs nothing first."],
      [P3, "Claude suggests: needs nothing first."],
    ] as const) {
      const row = topic(page, title);
      await expect(row).toContainText(needs);
      await expect(row).toContainText(REASONS[title] as string);
      await expect(
        row.getByRole("img", { name: "AI suggestion, not reviewed" }),
      ).toBeVisible();
      // nothing is stored before she reviews it
      await expect(row).toContainText("Needs nothing first.");
    }
    // the map cannot be locked while a suggestion waits
    await expect(
      page.getByRole("button", { name: "Lock the map", exact: true }),
    ).toBeDisabled();
    await expect(page.getByText("3 are waiting")).toBeVisible();
  },
);

When("I accept one, edit one and reject one", async ({ page }) => {
  await topic(page, H1).getByRole("button", { name: "Reject" }).click();
  await expect(
    topic(page, H1).getByRole("button", { name: "Reject" }),
  ).toHaveCount(0);

  const h2 = topic(page, H2);
  await h2.getByRole("button", { name: "Edit" }).click();
  await h2
    .getByRole("group", { name: `${H2}: needs first` })
    .getByRole("checkbox", { name: "Invented chapter 1" })
    .check();
  await h2.getByRole("button", { name: "Save the edit" }).click();
  await expect(h2.getByRole("button", { name: "Edit" })).toHaveCount(0);

  await topic(page, P3).getByRole("button", { name: "Accept" }).click();
  await expect(
    topic(page, P3).getByRole("button", { name: "Accept" }),
  ).toHaveCount(0);
});

Then(
  "each shows its own mark, and the rejected topic has no prerequisites",
  async ({ page }) => {
    for (const [title, mark, needs] of [
      [H1, "AI suggestion, rejected", "Needs nothing first."],
      [H2, "AI suggestion, edited by you", "Needs Invented chapter 1 first."],
      [P3, "AI suggestion, accepted", "Needs nothing first."],
    ] as const) {
      const row = topic(page, title);
      await expect(row.getByRole("img", { name: mark })).toBeVisible();
      await expect(row).toContainText(needs);
    }
  },
);

const lockButton = (page: Page) =>
  page.getByRole("button", { name: "Lock the map", exact: true });
const NEW_TOPIC = "A late HL topic";

Then(
  "the rejected topic is not reviewed yet, so the map cannot be locked",
  async ({ page }) => {
    await expect(topic(page, H1)).toContainText("Not reviewed yet");
    await expect(lockButton(page)).toBeDisabled();
    await expect(page.getByText("1 is waiting")).toBeVisible();
  },
);

When(
  /^I press "Needs nothing first" for the (rejected|new) topic$/,
  async ({ page }, which: string) => {
    await topic(page, which === "new" ? NEW_TOPIC : H1)
      .getByRole("button", { name: /^Needs nothing first/ })
      .click();
  },
);

When(
  'I reach "Needs nothing first" for the new topic with the keyboard and press Enter',
  async ({ page }) => {
    const row = topic(page, NEW_TOPIC);
    const pick = row.getByRole("button", { name: /^Pick prerequisites/ });
    const nothing = row.getByRole("button", { name: /^Needs nothing first/ });
    await pick.focus();
    await page.keyboard.press("Tab");
    await expect(nothing).toBeFocused();
    await page.keyboard.press("Enter");
  },
);

Then(
  "focus is on the new topic and the screen says it was saved",
  async ({ page }) => {
    await expect(
      topic(page, NEW_TOPIC).getByRole("heading", { name: NEW_TOPIC }),
    ).toBeFocused();
    await expect(page.getByRole("status")).toContainText(
      `Saved: ${NEW_TOPIC} needs nothing first.`,
    );
  },
);

Then("the map can be locked", async ({ page }) => {
  await expect(lockButton(page)).toBeEnabled();
});

Given("a new HL topic is added to the scheme", async ({ request, page }) => {
  const scheme = (await (await request.get(`/api/scheme/${IB}`)).json()) as {
    items: Record<string, unknown>[];
    overrides: unknown[];
  };
  const h2 = scheme.items.find((i) => i.id === "h2");
  expect(h2).toBeDefined();
  const saved = await request.put(`/api/scheme/${IB}`, {
    data: {
      items: [
        ...scheme.items,
        { ...h2, id: "h9", title: NEW_TOPIC, prerequisites: [] },
      ],
      overrides: scheme.overrides,
    },
  });
  expect(saved.ok()).toBe(true);
  await page.reload();
  await expect(topics(page).getByRole("listitem")).toHaveCount(4);
});

Then(
  'the new topic says "Not reviewed yet" and the map cannot be locked',
  async ({ page }) => {
    const row = topic(page, NEW_TOPIC);
    await expect(row).toContainText("Not reviewed yet");
    await expect(
      row.getByRole("button", { name: /^Pick prerequisites/ }),
    ).toBeVisible();
    await expect(lockButton(page)).toBeDisabled();
    await expect(page.getByText("1 is waiting")).toBeVisible();
  },
);

Given("every suggestion is reviewed", async ({ request, page }) => {
  const asked = await request.post(`/api/hl-map/${IB}/propose`);
  expect(asked.status()).toBe(202);
  const { id } = (await asked.json()) as { id: string };
  await expect
    .poll(
      async () =>
        (
          (await (await request.get(`/api/ai/jobs/${id}`)).json()) as {
            status: string;
          }
        ).status,
    )
    .toBe("done");
  const map = (await (await request.get(`/api/hl-map/${IB}`)).json()) as {
    topics: { suggestion: { id: string } }[];
  };
  for (const t of map.topics) {
    const reviewed = await request.post(
      `/api/ai/items/${t.suggestion.id}/review`,
      { data: { state: "accepted" } },
    );
    expect(reviewed.ok()).toBe(true);
  }
  await page.reload();
  await expect(
    topic(page, H1).getByRole("img", { name: "AI suggestion, accepted" }),
  ).toBeVisible();
});

When("I lock the map", async ({ page }) => {
  await page.getByRole("button", { name: "Lock the map", exact: true }).click();
});

Then("the map is read-only and says when it was locked", async ({ page }) => {
  await expect(
    page.getByText(/^Locked on \w{3} \d{1,2} \w{3} \d{4}$/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Unlock the map" }),
  ).toBeVisible();
  for (const name of ["Ask Claude for a map", "Lock the map"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  // only the "who made this" details stay open to her
  for (const name of [/^Change/, "Accept", "Edit", "Reject"])
    await expect(topics(page).getByRole("button", { name })).toHaveCount(0);
  await expect(topic(page, H1)).toContainText(
    "Needs Invented chapter 2 first.",
  );
});

When("I ask to unlock the map", async ({ page }) => {
  await page.getByRole("button", { name: "Unlock the map" }).click();
  await expect(
    page.getByRole("dialog", { name: "Unlock the map?" }),
  ).toBeVisible();
});

Then(
  "I am asked to confirm first, and nothing changes until I do",
  async ({ page }) => {
    const dialog = page.getByRole("dialog", { name: "Unlock the map?" });
    await expect(dialog).toContainText(
      "The plan keeps using the prerequisites",
    );
    await expect(
      dialog.getByRole("button", { name: "Keep it locked" }),
    ).toBeVisible();
    await expect(page.getByText(/^Locked on /)).toBeVisible();
  },
);

Then(
  "the unlock dialog has no serious accessibility violations",
  async ({ page }) => {
    await expect(
      page.getByRole("dialog", { name: "Unlock the map?" }),
    ).toBeVisible();
    await expectNoSeriousViolations(page);
  },
);

When("I confirm the unlock", async ({ page }) => {
  const dialog = page.getByRole("dialog", { name: "Unlock the map?" });
  await dialog.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(dialog).toBeHidden();
});

Then("the map can be changed again", async ({ page }) => {
  await expect(page.getByText(/^Locked on /)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Lock the map", exact: true }),
  ).toBeVisible();
  await expect(
    topic(page, H1).getByRole("button", { name: `Change what ${H1} needs` }),
  ).toBeVisible();
});
