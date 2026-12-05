import { expect, type Page } from "@playwright/test";
import { Then, When } from "../support/fixtures.ts";
import { openSetup, type SetupSection } from "../support/setup.ts";

/** Each section: its menu label, its page and the headings of its cards, in order. */
const SECTIONS: { label: string; slug: SetupSection; cards: string[] }[] = [
  { label: "Calendar", slug: "calendar", cards: ["School calendar", "Terms"] },
  {
    label: "Groups and courses",
    slug: "groups",
    cards: ["Where each group is", "Curriculum packs"],
  },
  {
    label: "Lessons that don't run",
    slug: "lessons-off",
    cards: [
      "Lessons you cancelled",
      "Calendar events that may affect your lessons",
    ],
  },
  { label: "Official exams", slug: "exams", cards: ["Official exams"] },
  { label: "Timetable", slug: "timetable", cards: ["Timetable"] },
];

const sectionOf = (label: string) => {
  const s = SECTIONS.find((x) => x.label === label);
  if (!s) throw new Error(`no Setup section "${label}"`);
  return s;
};
const menu = (page: Page) =>
  page.getByRole("navigation", { name: "Setup sections" });
const parts = (page: Page) =>
  page.getByRole("list", { name: "Parts of Setup" }).getByRole("listitem");
const part = (page: Page, label: string) =>
  parts(page).filter({
    has: page.getByRole("link", { name: label, exact: true }),
  });
const card = (page: Page, name: string) =>
  page.getByRole("heading", { level: 2, name, exact: true });

/** Its heading, its cards and none of the others', and the menu marking it current. */
async function expectSection(page: Page, label: string) {
  const here = sectionOf(label);
  await expect(page).toHaveURL(new RegExp(`/setup/${here.slug}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: `Setup: ${label}` }),
  ).toBeVisible();
  for (const name of here.cards) await expect(card(page, name)).toBeVisible();
  for (const other of SECTIONS)
    if (other !== here)
      for (const name of other.cards)
        if (!here.cards.includes(name))
          await expect(card(page, name)).toHaveCount(0);
  const current = menu(page).locator('[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveText(label);
}

When("I open the Setup overview", async ({ page }) => {
  await openSetup(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Setup", exact: true }),
  ).toBeVisible();
});

When(
  "I open the {string} section of Setup",
  async ({ page }, label: string) => {
    await openSetup(page, sectionOf(label).slug);
    await expectSection(page, label);
  },
);

Then("I see the five parts of Setup in order", async ({ page }) => {
  await expect(
    page.getByText("Everything the planner needs from you, in five parts."),
  ).toBeVisible();
  await expect(parts(page).getByRole("link")).toHaveText(
    SECTIONS.map((s) => s.label),
  );
  // every line has loaded, and none says it could not
  await expect(parts(page).getByText("Loading...")).toHaveCount(0);
  await expect(parts(page).getByText("Could not load this part")).toHaveCount(
    0,
  );
});

Then("the overview says what needs me in each part", async ({ page }) => {
  // The seed imports the calendar on the real clock, so only its date's shape is fixed.
  const calendar = part(page, "Calendar");
  await expect(calendar).toContainText(
    /Imported on \d+ \w+ \d{4}, \d\d:\d\d\. 6 warnings still to settle\./,
  );
  await expect(calendar).toContainText("Needs you: settle 6 warnings.");

  const groups = part(page, "Groups and courses");
  await expect(groups).toContainText(
    "IAL Business Unit 4: pack locked, every group has a position. IB Business Management: no pack yet. International GCSE Business: no pack yet.",
  );
  await expect(groups).toContainText("Nothing needs you here.");

  const off = part(page, "Lessons that don't run");
  await expect(off).toContainText(
    "You have not cancelled any lessons. 9 calendar events are not confirmed yet.",
  );
  await expect(off).toContainText("Needs you: confirm 9 calendar events.");

  const exams = part(page, "Official exams");
  await expect(exams).toContainText("3 official exams listed.");
  await expect(exams).toContainText("Nothing needs you here.");

  const timetable = part(page, "Timetable");
  await expect(timetable).toContainText("6 groups on it, from 31 August 2026.");
  await expect(timetable).toContainText("Nothing needs you here.");
});

When("I follow {string} from the overview", async ({ page }, label: string) => {
  await part(page, label)
    .getByRole("link", { name: label, exact: true })
    .click();
});

Then(
  "I am on the {string} section with its cards",
  async ({ page }, label: string) => expectSection(page, label),
);

Then(
  "each link in the Setup sections menu opens its section with its cards",
  async ({ page }) => {
    for (const s of [...SECTIONS].reverse()) {
      await menu(page)
        .getByRole("link", { name: s.label, exact: true })
        .click();
      await expectSection(page, s.label);
    }
    await menu(page).getByRole("link", { name: "Overview" }).click();
    await expect(page).toHaveURL(/\/setup$/);
    await expect(parts(page)).toHaveCount(5);
  },
);

Then(
  "I can reach the Setup sections menu with the Tab key",
  async ({ page }) => {
    await page.locator("body").focus();
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await menu(page)
        .locator(":focus")
        .count()
        .then((n) => n > 0);
    }
    expect(reached, "Tab never reached the Setup sections menu").toBe(true);
    // the first link of the menu takes the focus first, and Enter follows it
    await expect(
      menu(page).getByRole("link", { name: "Overview" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      menu(page).getByRole("link", { name: "Calendar", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expectSection(page, "Calendar");
  },
);
