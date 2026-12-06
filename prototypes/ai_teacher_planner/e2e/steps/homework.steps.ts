// The browser steps of features/m5b-homework.feature (M5b Task B.4): homework
// added after a lesson, reminded on Today and at the top of the lesson she
// checks it in, checked, and undone. Today is Friday 20 November 2026.
import { expect, type Locator, type Page } from "@playwright/test";
import { Given, Then, When } from "../support/fixtures.ts";
import { resetTo } from "../support/plan.ts";

const MONTHS: Record<string, string> = { November: "11", December: "12" };

/** "Friday 20 November" as the cell's date. */
const isoOf = (day: string): string => {
  const [, d = "", month = ""] = day.split(" ");
  return `2026-${MONTHS[month]}-${d.padStart(2, "0")}`;
};
const cellAt = (
  page: Page,
  day: string,
  period: number,
  group = "13 1",
): Locator =>
  page.locator(
    `td[data-group="${group}"][data-date="${isoOf(day)}"][data-period="${period}"]`,
  );
const reminders = (within: Page | Locator, text: string): Locator =>
  within.locator("[data-homework-reminder]").filter({ hasText: text });
const homeworkDialog = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Add homework for after this lesson" });
const lessonDrawer = (page: Page): Locator =>
  page.getByRole("dialog", { name: /^Markets · 2 of 4/ });
const checkSection = (page: Page): Locator =>
  page.getByRole("region", { name: "Check homework" });
const press = async (page: Page, target: Locator) => {
  await target.focus();
  await page.keyboard.press("Enter");
};

Given("the plan of 20 November with no homework", async ({ request }) => {
  await resetTo(request, "m2-planned");
  const res = await request.get("/api/homework");
  expect(res.ok()).toBe(true);
  expect(((await res.json()) as { items: unknown[] }).items).toEqual([]);
});

When(
  /^I open the menu of (13 \d)'s lesson on (\w+ \d+ \w+), period (\d)$/,
  async ({ page }, group: string, day: string, period: string) => {
    const menu = cellAt(page, day, Number(period), group).getByRole("button", {
      name: "Lesson menu",
    });
    await press(page, menu);
    await expect(
      page.getByRole("dialog", { name: /^Lesson menu, 13 \d/ }),
    ).toBeVisible();
  },
);

Then(
  "the menu offers {string} and {string}",
  async ({ page }, add: string, replace: string) => {
    const panel = page.getByRole("dialog", { name: /^Lesson menu, 13 1/ });
    await expect(panel.getByRole("button", { name: add })).toBeVisible();
    await expect(panel.getByRole("button", { name: replace })).toBeVisible();
  },
);

/** Fills the open dialog and saves it. */
async function save(page: Page, text: string, date: string | null) {
  const dialog = homeworkDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("No student names.");
  await dialog.getByLabel("What is the homework?").fill(text);
  if (date) {
    await dialog.getByRole("radio", { name: "On a date" }).check();
    await dialog.getByLabel("Due date").fill(date);
  } else
    await expect(
      dialog.getByRole("radio", { name: /^Next lesson with 13 \d$/ }),
    ).toBeChecked();
  await dialog.getByRole("button", { name: "Save homework" }).click();
  await expect(dialog).toBeHidden();
}

When(
  "I choose {string} and save {string} due next lesson",
  async ({ page }, action: string, text: string) => {
    const panel = page.getByRole("dialog", { name: /^Lesson menu, 13 \d/ });
    await press(page, panel.getByRole("button", { name: action }));
    await save(page, text, null);
  },
);

When(
  /^I open the drawer of 13 1's lesson on (\w+ \d+ \w+), period (\d)(?: and choose "([^"]+)")?$/,
  async ({ page }, day: string, period: string, action?: string) => {
    const cell = cellAt(page, day, Number(period));
    await press(page, cell.getByRole("button", { name: "Lesson menu" }));
    await press(
      page,
      page
        .getByRole("dialog", { name: /^Lesson menu, 13 1/ })
        .getByRole("button", { name: "Open the lesson" }),
    );
    await expect(lessonDrawer(page)).toBeVisible();
    if (action)
      await press(
        page,
        lessonDrawer(page).getByRole("button", { name: action }),
      );
  },
);

When(
  "I save {string} due on {word}",
  async ({ page }, text: string, date: string) => {
    await save(page, text, date);
  },
);

Then("the board confirms {string}", async ({ page }, words: string) => {
  await expect(
    page.getByRole("status").filter({ hasText: words }),
  ).toBeVisible();
});

Then(
  /^13 1's lesson on (\w+ \d+ \w+), period (\d) shows "Check homework: 13 1, (.+)" at the top$/,
  async ({ page }, day: string, period: string, text: string) => {
    const cell = cellAt(page, day, Number(period));
    const reminder = cell.locator("[data-homework-reminder]");
    await expect(reminder).toHaveText(
      new RegExp(`^Check homework: 13 1, ${text}Checked`),
    );
    // at the top: before the card's group line and lesson
    const above = await reminder.evaluate((el) => {
      const card = el.parentElement?.querySelector("[data-drag-card]");
      return card
        ? (el.compareDocumentPosition(card) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
            0
        : false;
    });
    expect(above).toBe(true);
    (page as Page & { reminderText?: string }).reminderText = text;
  },
);

const lastText = (page: Page) =>
  (page as Page & { reminderText?: string }).reminderText ?? "";

Then("no other lesson shows that reminder", async ({ page }) => {
  await expect(reminders(page, lastText(page))).toHaveCount(1);
});

Then("no lesson shows that reminder", async ({ page }) => {
  await expect(reminders(page, lastText(page))).toHaveCount(0);
});

When("I go to Today", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "20 November 2026",
  );
});

Then(
  /^Today lists "Check homework: 13 1, (.+)"$/,
  async ({ page }, text: string) => {
    (page as Page & { reminderText?: string }).reminderText = text;
    await expect(reminders(checkSection(page), text)).toHaveCount(1);
    await expect(checkSection(page)).toContainText(
      `Check homework: 13 1, ${text}`,
    );
  },
);

When('I choose "Checked" on that reminder on Today', async ({ page }) => {
  await press(
    page,
    checkSection(page).getByRole("button", {
      name: `Checked, homework: 13 1, ${lastText(page)}`,
    }),
  );
});

Then(
  'Today no longer lists it and offers "Not checked yet" with the focus on it',
  async ({ page }) => {
    await expect(
      checkSection(page).locator("[data-homework-reminder]"),
    ).toHaveCount(0);
    await expect(checkSection(page)).toContainText(
      "No homework to check today.",
    );
    const undo = checkSection(page).getByRole("button", {
      name: `Not checked yet, homework: ${lastText(page)}`,
    });
    await expect(undo).toBeFocused();
  },
);

When('I choose "Not checked yet" on Today', async ({ page }) => {
  await press(
    page,
    checkSection(page).getByRole("button", { name: /^Not checked yet/ }),
  );
});

When('I choose "Checked" on that reminder on the card', async ({ page }) => {
  await press(
    page,
    page.getByRole("button", {
      name: `Checked, homework: 13 1, ${lastText(page)}`,
    }),
  );
});

Then(
  /^the drawer lists "(.+)" as set in this lesson and checked$/,
  async ({ page }, text: string) => {
    const section = lessonDrawer(page).getByRole("region", {
      name: "Homework",
    });
    const set = section.getByRole("list", { name: "Set in this lesson" });
    await expect(set).toContainText(text);
    await expect(set).toContainText("Checked");
    await expect(
      set.getByRole("button", { name: `Not checked yet, homework: ${text}` }),
    ).toBeVisible();
  },
);

When('I choose "Not checked yet" in the drawer', async ({ page }) => {
  await press(
    page,
    lessonDrawer(page).getByRole("button", { name: /^Not checked yet/ }),
  );
});

Then(
  /^the drawer lists "(.+)" as not checked yet$/,
  async ({ page }, text: string) => {
    const set = lessonDrawer(page)
      .getByRole("region", { name: "Homework" })
      .getByRole("list", { name: "Set in this lesson" });
    await expect(set).toContainText("Check it on Monday 23 November");
    await expect(
      set.getByRole("button", { name: `Checked, homework: ${text}` }),
    ).toBeVisible();
  },
);

Then(
  /^the reminder "(.+)" is at the top of (13 \d)'s next lesson after (\w+ \d+ \w+), and on no other card$/,
  async ({ page, request }, text: string, group: string, day: string) => {
    const res = await request.get("/api/homework");
    const [h] = (
      (await res.json()) as {
        items: {
          setIn: { date: string };
          checkIn: { slotKey: string; date: string };
        }[];
      }
    ).items;
    // kept by the spare lesson's slot; checked in a later day's lesson of the group
    expect(h?.setIn.date).toBe(isoOf(day));
    expect((h?.checkIn.date ?? "") > isoOf(day)).toBe(true);
    const [, date = "", period = ""] = (h?.checkIn.slotKey ?? "").split("|");
    await page.goto(`/board?w1=${date}`);
    const cell = page.locator(
      `td[data-group="${group}"][data-date="${date}"][data-period="${period}"]`,
    );
    await expect(cell.locator("[data-homework-reminder]")).toHaveText(
      new RegExp(`^Check homework: ${group}, ${text}Checked`),
    );
    await expect(reminders(page, text)).toHaveCount(1);
  },
);

Then(
  "the reminder does not overlap the lesson menu button, in either theme",
  async ({ page }) => {
    for (const _theme of ["first", "other"]) {
      const reminder = page.locator("[data-homework-reminder]").first();
      const cell = page.locator("td").filter({ has: reminder });
      const menu = cell.getByRole("button", { name: "Lesson menu" });
      const a = await reminder.boundingBox();
      const b = await menu.boundingBox();
      expect(a && b).toBeTruthy();
      if (a && b) expect(a.y).toBeGreaterThanOrEqual(b.y + b.height - 0.5);
      const toLight = page.getByRole("button", {
        name: "Switch to light theme",
      });
      const other = (await toLight.count()) > 0 ? "light" : "dark";
      await page
        .getByRole("button", { name: `Switch to ${other} theme` })
        .click();
    }
  },
);
