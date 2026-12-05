import { SPREAD_ROWS, spreadWorld } from "@planner/fixtures";
import { expect, test } from "vitest";
import {
  type ExtraTimeRow,
  extraReason,
  listIssues,
  MAX_BUFFER,
  MAX_LIST_ROWS,
  MAX_REASON_CHARACTERS,
  sourceNotChecked,
} from "./extra-time.ts";
import { TEACHER } from "./provenance.ts";
import type { SowItem } from "./scheme.ts";

const items = spreadWorld().items;
const rowOf = (itemId: string): ExtraTimeRow => {
  const row = SPREAD_ROWS.find((r) => r.itemId === itemId);
  if (!row) throw new Error(`no row for ${itemId}`);
  return row;
};

const reasonOf = (itemId: string, n: number) => {
  const r = rowOf(itemId).reasons[n];
  if (!r) throw new Error(`no reason ${n} for ${itemId}`);
  return r;
};

test("the limits: a buffer of 20, 15 rows, 200 characters a reason", () =>
  expect([MAX_BUFFER, MAX_LIST_ROWS, MAX_REASON_CHARACTERS]).toEqual([
    20, 15, 200,
  ]));

test("extraReason joins the reasons; her note, or 'your choice', when there are none", () => {
  expect(extraReason(rowOf("c29"))).toBe(
    "applies an invented matrix; set in most invented past papers",
  );
  expect(extraReason(rowOf("c28"))).toBe("applies two invented models");
  expect(extraReason({ reasons: [], note: "my weakest topic" })).toBe(
    "my weakest topic",
  );
  expect(extraReason({ reasons: [], note: "  " })).toBe("your choice");
  expect(extraReason({ reasons: [], note: null })).toBe("your choice");
});

test("an often-examined reason whose sources were not opened is 'source not checked'", () => {
  expect(sourceNotChecked(reasonOf("c30", 0))).toBe(true);
  // one opened source is enough
  expect(sourceNotChecked(reasonOf("c29", 1))).toBe(false);
  // other kinds need no source
  expect(sourceNotChecked(reasonOf("c29", 0))).toBe(false);
  expect(
    sourceNotChecked({ kind: "often-examined", text: "x", sources: [] }),
  ).toBe(true);
});

test("SPREAD_ROWS on spreadWorld's scheme has no issues", () =>
  expect(listIssues(SPREAD_ROWS, items)).toEqual([]));

test("every listIssues sentence", () => {
  const c28 = rowOf("c28");
  const extraItems: SowItem[] = [
    ...items,
    {
      ...(items.find((i) => i.id === "c31") as SowItem),
      id: "b1",
      kind: "buffer",
    },
    {
      ...(items.find((i) => i.id === "c31") as SowItem),
      id: "h1",
      track: "hl",
    },
  ];
  const rows: ExtraTimeRow[] = [
    { ...c28, itemId: "c99" },
    { ...c28, itemId: "a30" },
    c28,
    { ...c28, priority: 4 as unknown as 1 },
    { ...c28, cap: 3 as unknown as 1 },
    {
      ...c28,
      reasons: [
        { kind: "applies-models", text: "x".repeat(201), sources: [] },
        { kind: "applies-models", text: "y".repeat(250), sources: [] },
      ],
    },
    { ...c28, reasons: [] },
    { ...c28, itemId: "b1" },
    { ...c28, itemId: "h1" },
  ];
  expect(listIssues(rows, extraItems)).toEqual([
    '"c99" is not a chapter of this scheme.',
    '"a30" is an assessment, not a chapter.',
    '"c28" is listed twice.',
    '"c28": the priority is 1, 2 or 3.',
    '"c28": 1 or 2 extra lessons.',
    '"c28": a reason is at most 200 characters.',
    '"c28": a chapter Claude suggested needs a reason.',
    '"b1" is a buffer item, not a chapter.',
    '"h1" is not on the core track: the list holds core chapters only.',
  ]);
});

test("a reason of exactly 200 characters is fine, and a row she added may have none", () =>
  expect(
    listIssues(
      [
        {
          ...rowOf("c28"),
          reasons: [
            { kind: "applies-models", text: "x".repeat(200), sources: [] },
          ],
        },
        { ...rowOf("c29"), reasons: [], note: null, provenance: TEACHER },
      ],
      items,
    ),
  ).toEqual([]));

test("The list holds at most 15 chapters.", () => {
  const many: SowItem[] = Array.from({ length: 16 }, (_, n) => ({
    ...(items.find((i) => i.id === "c31") as SowItem),
    id: `t${n}`,
    order: 100 + n,
  }));
  const rows = many.map((i) => ({ ...rowOf("c28"), itemId: i.id }));
  expect(listIssues(rows.slice(0, 15), many)).toEqual([]);
  expect(listIssues(rows, many)).toEqual([
    "The list holds at most 15 chapters.",
  ]);
});
