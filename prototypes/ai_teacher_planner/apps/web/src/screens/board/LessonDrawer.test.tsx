import { ENGINE } from "@planner/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ExplainData } from "../../api/queries.ts";
import type { CardModel } from "./board-plan.ts";
import { DrawerFacts, type DrawerRequest } from "./LessonDrawer.tsx";
import { lessonActions } from "./move-model.ts";

const card: CardModel = {
  id: "13 1:ch4#1",
  slotKey: "13 1|2026-11-30|5",
  groupId: "13 1",
  lessonIds: ["ch4#1"],
  title: "Prices",
  sub: "1 of 2",
  state: "planned",
  kind: "teaching",
  pinned: false,
  assessment: { title: "Quiz 4", slotUse: "in-lesson" },
  provenance: ENGINE,
};
const request = (c: CardModel = card): DrawerRequest => ({
  card: c,
  groupId: "13 1",
  date: "2026-11-30",
  period: 5,
  room: "206",
  doubleWith: null,
  actions: lessonActions(c, { date: "2026-11-30", today: "2026-11-20" }),
  choose: () => {},
});
const data: ExplainData = {
  explanation: {
    rule: "scheme-order",
    sentence:
      "This is the next lesson in your scheme of work, in this group's next free lesson.",
    inputs: [
      {
        label: "Date",
        value: "Monday 30 November 2026, Week 1 (from the school calendar)",
      },
      { label: "Timetable", value: "13 1, period 5, room 206" },
      {
        label: "Scheme of work",
        value: "Prices, lesson 1 of 2: topic 4 of 8 in your scheme of work",
      },
    ],
  },
  state: "planned",
  specPoints: [{ code: "4.3.1", title: "Price elasticity" }],
  log: [],
  notes: { groupId: "13 1", lessonId: "ch4#1", text: "", materials: [] },
};
const render = (
  props: Partial<Parameters<typeof DrawerFacts>[0]> = {},
): string =>
  renderToStaticMarkup(
    <DrawerFacts
      request={request()}
      data={data}
      error={null}
      onAction={() => {}}
      whyOpen
      {...props}
    />,
  );

test("the drawer says where and when the lesson is, and its state", () => {
  const html = render();
  expect(html).toContain("13 1");
  expect(html).toContain("Monday 30 November 2026");
  expect(html).toContain(">5<");
  expect(html).toContain("206");
  expect(html).toContain("Planned");
});

test("it lists the specification points with their codes", () => {
  const html = render();
  expect(html).toContain("Specification points");
  expect(html).toContain("4.3.1");
  expect(html).toContain("Price elasticity");
});

test("Why is this here? gives the reason and what it rests on", () => {
  const html = render();
  expect(html).toContain("Why is this here?");
  // the markup escapes the apostrophe in "group's"
  expect(html).toContain(data.explanation.sentence.replace("'", "&#x27;"));
  expect(html).toContain("Week 1 (from the school calendar)");
});

test("an assessment in the lesson is named", () =>
  expect(render()).toContain("Quiz 4"));

test("the history says what she recorded, or that nothing is recorded", () => {
  expect(render()).toContain("Nothing is recorded for this lesson yet.");
  const html = render({
    data: {
      ...data,
      state: "taught",
      log: [
        {
          outcome: "taught",
          recordedOn: "2026-11-30",
          slotKey: card.slotKey,
          note: "Ran short",
        },
      ],
    },
  });
  expect(html).toContain("Taught, recorded on 30 November 2026");
  expect(html).toContain("Ran short");
});

test("the menu's actions are buttons, from the same model, an unavailable one with its reason", () => {
  const html = render({
    request: request({ ...card, pinned: true }),
  });
  for (const label of [
    "Move to…",
    "Merge with the next lesson",
    "Add homework for after this lesson",
    "Replace this lesson with homework",
    "Unpin",
    "A lesson was lost…",
  ])
    expect(html).toContain(`>${label}</button>`);
  expect(html).toMatch(/aria-disabled="true"[^>]*>Merge with the next lesson/);
});

test("a spare lesson has no specification points section", () => {
  const spare: CardModel = {
    ...card,
    lessonIds: ["flex:13 1:cp:a1#1"],
    title: "Spare lesson",
    sub: "",
    kind: "flex",
    assessment: null,
  };
  const html = render({
    request: request(spare),
    data: { ...data, specPoints: [], notes: null },
  });
  expect(html).not.toContain("Specification points");
  expect(html).toContain("Rename or set a purpose");
});

test("while the planner answers, the drawer says so; a failure is an alert", () => {
  expect(render({ data: undefined })).toContain(
    "Loading why this lesson is here...",
  );
  expect(render({ data: undefined, error: "Not found" })).toContain(
    'role="alert"',
  );
});

test("her plan and files come first, then why the lesson is here, then the actions", () => {
  const html = render({
    plan: <section>PLAN-AND-MATERIALS</section>,
  });
  const at = (s: string) => html.indexOf(s);
  expect(at("PLAN-AND-MATERIALS")).toBeGreaterThan(at("Room"));
  expect(at("PLAN-AND-MATERIALS")).toBeLessThan(at("Why is this here?"));
  expect(at("Why is this here?")).toBeLessThan(at("Specification points"));
  expect(at("Specification points")).toBeLessThan(at("History"));
  expect(at("History")).toBeLessThan(at("Actions"));
});
