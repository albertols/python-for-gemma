import type { ExtraReason, SpreadSummary } from "@planner/domain";
import { expect, test } from "vitest";
import {
  EXTRA_NOT_IN_TOTALS,
  type ExtraTimeRowView,
  lockedOnText,
  REASON_LABEL,
  reasonLine,
  rowLine,
  sourceLabel,
  spreadLine,
  unlistedItems,
} from "./extra-time-model.ts";

const labels = new Map([
  ["c27", "C27"],
  ["c28", "C28"],
  ["c29", "C29"],
  ["c30", "C30"],
  ["c31", "C31"],
  ["c32", "C32"],
  ["c33", "C33"],
  ["c34", "C34"],
]);
const given = (itemId: string, extras: number) => ({
  itemId,
  extras,
  kept: false,
  reason: "an invented reason",
});
const herSummary: SpreadSummary = {
  buffer: 2,
  budget: 8,
  given: [
    given("c28", 2),
    given("c29", 2),
    given("c30", 1),
    given("c32", 1),
    given("c33", 1),
    given("c34", 1),
  ],
  heldBack: [],
  belowBuffer: [],
};

const reason: ExtraReason = {
  kind: "applies-models",
  text: "applies an invented pricing model to a case",
  sources: [],
};
const ch3Row: ExtraTimeRowView = {
  itemId: "ch3",
  title: "Markets",
  label: "C3",
  priority: 1,
  cap: 2,
  reasons: [reason],
  note: null,
  provenance: { origin: "teacher", ai: null },
};

test("her line, in scheme order", () =>
  expect(spreadLine(herSummary, labels, true)).toBe(
    "Spare lessons used for extra time: 8 (C28 +2, C29 +2, C30 +1, C32 +1, C33 +1, C34 +1). Kept as buffer: 2 per group.",
  ));

test("none given, switched off, and no place to see it", () => {
  expect(spreadLine({ ...herSummary, given: [] }, labels, true)).toBe(
    "No spare lessons are used for extra time. Kept as buffer: 2 per group.",
  );
  expect(spreadLine(null, labels, false)).toBe("Extra time is switched off.");
  expect(spreadLine(herSummary, labels, false)).toBe(
    "Extra time is switched off.",
  );
  expect(spreadLine(null, labels, true)).toBe(
    "Say where each group is to see the spread.",
  );
});

test("an item with no label is named by its id, and a kept extra counts", () => {
  const s: SpreadSummary = {
    ...herSummary,
    given: [{ ...given("x", 1), kept: true }],
  };
  expect(spreadLine(s, new Map(), true)).toBe(
    "Spare lessons used for extra time: 1 (x +1). Kept as buffer: 2 per group.",
  );
});

test("a row, a reason and a source", () => {
  expect(rowLine(ch3Row)).toBe(
    "C3 · Markets · priority 1 · up to 2 extra lessons",
  );
  expect(reasonLine(ch3Row.reasons[0] as ExtraReason)).toBe(
    "Applies models: applies an invented pricing model to a case",
  );
  expect(
    sourceLabel({
      url: "https://example.org/invented-topic-list",
      title: "Invented topic list",
      opened: false,
    }),
  ).toBe("Invented topic list (source not checked)");
});

test("one extra lesson is singular, and an item with no chapter shows its title once", () => {
  expect(rowLine({ ...ch3Row, priority: 2, cap: 1 })).toBe(
    "C3 · Markets · priority 2 · up to 1 extra lesson",
  );
  expect(rowLine({ ...ch3Row, label: "Markets" })).toBe(
    "Markets · priority 1 · up to 2 extra lessons",
  );
});

test("an opened source has no mark, and one with no title shows its host", () => {
  expect(
    sourceLabel({
      url: "https://example.org/a",
      title: "Invented examiners' report",
      opened: true,
    }),
  ).toBe("Invented examiners' report");
  expect(
    sourceLabel({ url: "https://example.org/a/b", title: null, opened: true }),
  ).toBe("example.org");
  expect(
    sourceLabel({ url: "https://example.org/a/b", title: null, opened: false }),
  ).toBe("example.org (source not checked)");
});

test("every reason kind has words", () =>
  expect(REASON_LABEL).toEqual({
    "applies-models": "Applies models",
    "often-examined": "Often examined",
    "broad-content": "Broad content",
  }));

test("the date she locked on", () => {
  expect(lockedOnText("2026-11-30T09:15:00.000Z", "Europe/London")).toBe(
    "Locked on Mon 30 Nov 2026",
  );
  // late in the evening UTC is already the next day in a zone ahead of it
  expect(lockedOnText("2026-11-30T23:30:00.000Z", "Asia/Tokyo")).toBe(
    "Locked on Tue 1 Dec 2026",
  );
});

test("the chapters she can still add: teaching, core, not listed, in scheme order", () => {
  const items = [
    {
      id: "a",
      title: "One",
      kind: "teaching",
      track: "core",
      packRefs: ["p1"],
    },
    { id: "b", title: "Two", kind: "teaching", track: "core", packRefs: [] },
    { id: "c", title: "Test", kind: "assessment", track: "core", packRefs: [] },
    { id: "d", title: "Extra", kind: "teaching", track: "hl", packRefs: [] },
    { id: "e", title: "Listed", kind: "teaching", track: "core", packRefs: [] },
    { id: "f", title: "Break", kind: "buffer", track: "core", packRefs: [] },
  ];
  const chapters = new Map([["p1", "1"]]);
  expect(unlistedItems(items, ["e"], chapters)).toEqual([
    { id: "a", label: "C1 · One" },
    { id: "b", label: "Two" },
  ]);
});

test("the sentence that tells the totals apart from the plan", () =>
  expect(EXTRA_NOT_IN_TOTALS).toBe(
    "Extra lessons come out of your spare lessons, so the totals above do not count them. If an extra lesson would run late, the proposal tells you; it is not shown above as 'do not fit'.",
  ));
