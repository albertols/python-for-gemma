import { describe, expect, test } from "vitest";
import { undatedBehind } from "./lessons.ts";
import { TEACHER } from "./provenance.ts";
import type { GroupOverride, SowItem } from "./scheme.ts";
import type { Group } from "./timetable.ts";

// M6 gate review (Important 2): an undated assessment is behind a group only
// when the group has taught a lesson after it, counting only items the group
// teaches on its own track, with lessons for it, and never a buffer.

const item = (
  id: string,
  order: number,
  over: Partial<SowItem> = {},
): SowItem => ({
  id,
  courseId: "c",
  order,
  kind: "teaching",
  title: id,
  lessons: 2,
  track: "core",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: null,
  provenance: TEACHER,
  ...over,
});
const undated = (id: string, order: number, track: "core" | "hl" = "core") =>
  item(id, order, {
    kind: "assessment",
    lessons: 0,
    track,
    assessment: {
      date: null,
      type: "Test",
      marks: 20,
      durationMinutes: 30,
      slotUse: "whole",
      status: "planned",
      covers: [],
    },
  });
const groups: Group[] = [
  {
    id: "S",
    yearGroup: 12,
    programme: "IB",
    courseId: "c",
    track: "core",
    colour: "g3",
  },
  {
    id: "H",
    yearGroup: 12,
    programme: "IB",
    courseId: "c",
    track: "hl",
    colour: "g2",
  },
];
/** k1, the assessment a, something at order 2.5, then k2: each group at its next item's first lesson. */
const behindWith = (
  between: SowItem,
  overrides: GroupOverride[] = [],
  a: SowItem = undated("a", 2),
) => {
  const items = [
    item("k1", 1),
    a,
    between,
    item("k2", 3),
    item("h2", 3, { track: "hl" }),
  ];
  const isBehind = undatedBehind(
    items,
    [
      { groupId: "S", nextLessonId: "k2#1", doneItemIds: [] },
      { groupId: "H", nextLessonId: "h2#1", doneItemIds: [] },
    ],
    groups,
    overrides,
  );
  return (groupId: string) => isBehind(a, groupId);
};

describe("undatedBehind counts only what the group teaches", () => {
  test("a teaching item of its own track between: behind (the control case)", () => {
    expect(behindWith(item("k1b", 2.5))("S")).toBe(true);
  });

  test("an item of the other track between does not count: still the next thing to do", () => {
    expect(behindWith(item("hx", 2.5, { track: "hl" }))("S")).toBe(false);
  });

  test("an item set to 0 lessons for the group between does not count", () => {
    expect(
      behindWith(item("k1b", 2.5), [
        { groupId: "S", itemId: "k1b", lessons: 0 },
      ])("S"),
    ).toBe(false);
  });

  test("a buffer between does not count: the plan may have dropped it", () => {
    expect(behindWith(item("buf", 2.5, { kind: "buffer" }))("S")).toBe(false);
  });

  test("an assessment of another track is never behind a group", () => {
    // a core assessment for the HL group, whose own item h2 comes later
    expect(behindWith(item("k1b", 2.5), [], undated("a", 2, "core"))("H")).toBe(
      false,
    );
    expect(
      behindWith(
        item("hx", 2.5, { track: "hl" }),
        [],
        undated("a", 2, "hl"),
      )("S"),
    ).toBe(false);
  });
});
