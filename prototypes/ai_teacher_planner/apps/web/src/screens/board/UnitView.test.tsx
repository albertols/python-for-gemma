import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { UnitPanel } from "./UnitView.tsx";

const colours = new Map([["13 1", "g1"]]);
const render = (
  items: Parameters<typeof UnitPanel>[0]["data"]["items"],
  groups: ReadonlySet<string> | null = null,
) =>
  renderToStaticMarkup(
    <UnitPanel
      courseTitle="IAL Business Unit 4"
      data={{ items }}
      groups={groups}
      colours={colours}
    />,
  );

test("a course with no chapters says so in a sentence, with no table", () => {
  const html = render([]);
  expect(html).toContain("This course has no chapters in its plan yet.");
  expect(html).not.toContain("<table");
});

test("a filter that hides every group says so, with no table", () => {
  const html = render(
    [
      {
        itemId: "c1",
        title: "Demand",
        order: 1,
        kind: "teaching",
        spans: [
          {
            groupId: "13 1",
            from: "2026-11-09",
            to: "2026-11-11",
            lessons: 2,
            delivered: 0,
            declared: false,
            basis: [],
          },
        ],
      },
    ],
    new Set(["11D"]),
  );
  expect(html).toContain("None of the groups you chose teach this course.");
  expect(html).not.toContain("<table");
});

test("a chapter shows its dates and how much is taught", () => {
  const html = render([
    {
      itemId: "c1",
      title: "Demand",
      order: 1,
      kind: "teaching",
      spans: [
        {
          groupId: "13 1",
          from: "2026-11-09",
          to: "2026-11-11",
          lessons: 2,
          delivered: 1,
          declared: false,
          basis: ["assumed"],
        },
      ],
    },
  ]);
  expect(html).toContain("9 Nov to 11 Nov");
  expect(html).toContain("1 of 2 taught");
});
