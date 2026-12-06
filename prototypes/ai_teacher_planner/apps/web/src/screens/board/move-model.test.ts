import {
  EXTRA_CANNOT_BE_HOMEWORK,
  EXTRA_CANNOT_MERGE,
  EXTRA_CANNOT_MOVE,
  HISTORY_CANNOT_MOVE,
  HOMEWORK_CANNOT_MOVE,
  PINNED_FIRST,
  REVISION_BLOCK,
  SPLIT_FIRST,
} from "@planner/domain";
import { expect, test } from "vitest";
import type { CardModel } from "./board-plan.ts";
import {
  groupByWeek,
  HOMEWORK_NOT_IN_CLASS,
  lessonActions,
  moveBody,
  moveStep,
  optionWords,
  outOfOrderAheadSentence,
  outOfOrderSentence,
} from "./move-model.ts";

const card = (over: Partial<CardModel> = {}): CardModel => ({
  id: "13 1:ch4#1",
  slotKey: "13 1|2026-11-30|5",
  groupId: "13 1",
  lessonIds: ["ch4#1"],
  title: "Markets",
  sub: "1 of 4",
  state: "planned",
  kind: "teaching",
  pinned: false,
  assessment: null,
  provenance: { origin: "engine" } as CardModel["provenance"],
  ...over,
});
const TODAY = "2026-11-20";

test("a lesson ahead of today lists Move to… first, then merge, the two homework actions, then A lesson was lost…", () => {
  expect(lessonActions(card(), { date: "2026-11-30", today: TODAY })).toEqual([
    { id: "move", label: "Move to…", unavailable: null },
    { id: "merge", label: "Merge with the next lesson", unavailable: null },
    {
      id: "add-homework",
      label: "Add homework for after this lesson",
      unavailable: null,
    },
    {
      id: "homework",
      label: "Replace this lesson with homework",
      unavailable: null,
    },
    { id: "lost", label: "A lesson was lost…", unavailable: null },
  ]);
});

test("homework for after a lesson can be added to a past, pinned, merged, extra or spare lesson; not to one not taught in class", () => {
  const where = { date: "2026-11-16", today: TODAY };
  for (const c of [
    card({ state: "assumed" }),
    card({ state: "taught" }),
    card({ pinned: true }),
    card({ lessonIds: ["ch4#1", "ch4#2"] }),
    card({ extra: { n: 1, of: 2, reason: "x" } }),
  ])
    expect(why(lessonActions(c, where), "add-homework")).toBeNull();
  const spare = card({ kind: "flex", lessonIds: ["flex:13 1:cp#1"] });
  expect(why(lessonActions(spare, where), "add-homework")).toBeNull();
  expect(
    why(lessonActions({ ...spare, revision: true }, where), "add-homework"),
  ).toBeNull();
  expect(
    why(lessonActions(card({ state: "homework" }), where), "add-homework"),
  ).toBe(HOMEWORK_NOT_IN_CLASS);
  expect(
    why(lessonActions(card({ state: "declared" }), where), "add-homework"),
  ).toBe(HOMEWORK_NOT_IN_CLASS);
});

const ids = (actions: { id: string }[]) => actions.map((a) => a.id);
const why = (
  actions: { id: string; unavailable: string | null }[],
  id: string,
) => actions.find((a) => a.id === id)?.unavailable;

test("a merged pair offers Split merged lessons instead of merging, and cannot be set as homework until split", () => {
  const pair = lessonActions(card({ lessonIds: ["ch4#1", "ch4#2"] }), {
    date: "2026-11-30",
    today: TODAY,
  });
  expect(ids(pair)).toEqual([
    "move",
    "split",
    "add-homework",
    "homework",
    "lost",
  ]);
  expect(pair[1]).toEqual({
    id: "split",
    label: "Split merged lessons",
    unavailable: null,
  });
  expect(why(pair, "homework")).toBe(SPLIT_FIRST);
});

test("a pinned lesson offers Unpin, and is not merged or set as homework while it is pinned", () => {
  const pinned = lessonActions(card({ pinned: true }), {
    date: "2026-11-30",
    today: TODAY,
  });
  expect(ids(pinned)).toEqual([
    "move",
    "merge",
    "add-homework",
    "homework",
    "unpin",
    "lost",
  ]);
  expect(why(pinned, "unpin")).toBeNull();
  expect(why(pinned, "merge")).toBe(PINNED_FIRST);
  expect(why(pinned, "homework")).toBe(PINNED_FIRST);
});

test("an extra or past lesson lists merge and homework with the reason they cannot be done", () => {
  const extra = lessonActions(card({ extra: { n: 1, of: 2, reason: "x" } }), {
    date: "2026-11-30",
    today: TODAY,
  });
  expect(why(extra, "merge")).toBe(EXTRA_CANNOT_MERGE);
  expect(why(extra, "homework")).toBe(EXTRA_CANNOT_BE_HOMEWORK);
  const past = lessonActions(card({ state: "assumed" }), {
    date: "2026-11-16",
    today: TODAY,
  });
  expect(why(past, "merge")).toBe(HISTORY_CANNOT_MOVE);
  expect(why(past, "homework")).toBe(HISTORY_CANNOT_MOVE);
});

test("a spare lesson offers Rename or set a purpose instead of merge and homework; one of the revision block cannot be renamed", () => {
  const spare = card({
    kind: "flex",
    lessonIds: ["flex:13 1:cp:a-ch3#1"],
    title: "Spare lesson",
    sub: "",
  });
  const actions = lessonActions(spare, { date: "2026-12-04", today: TODAY });
  expect(actions).toEqual([
    { id: "move", label: "Move to…", unavailable: null },
    {
      id: "add-homework",
      label: "Add homework for after this lesson",
      unavailable: null,
    },
    { id: "spare", label: "Rename or set a purpose", unavailable: null },
    { id: "lost", label: "A lesson was lost…", unavailable: null },
  ]);
  expect(
    why(
      lessonActions(
        { ...spare, revision: true },
        { date: "2026-12-04", today: TODAY },
      ),
      "spare",
    ),
  ).toBe(REVISION_BLOCK);
});

test("Move to… is listed with its reason for a lesson that cannot move, and A lesson was lost… stays", () => {
  const past = lessonActions(card({ state: "assumed" }), {
    date: "2026-11-16",
    today: TODAY,
  });
  expect(past[0]).toEqual({
    id: "move",
    label: "Move to…",
    unavailable: HISTORY_CANNOT_MOVE,
  });
  expect(past.at(-1)?.id).toBe("lost");
  // a lesson still planned on a past day is history too
  expect(
    lessonActions(card(), { date: "2026-11-16", today: TODAY })[0]?.unavailable,
  ).toBe(HISTORY_CANNOT_MOVE);
  expect(
    lessonActions(card({ extra: { n: 1, of: 2, reason: "x" } }), {
      date: "2026-11-30",
      today: TODAY,
    })[0]?.unavailable,
  ).toBe(EXTRA_CANNOT_MOVE);
  expect(
    lessonActions(card({ state: "homework" }), {
      date: "2026-11-30",
      today: TODAY,
    })[0]?.unavailable,
  ).toBe(HOMEWORK_CANNOT_MOVE);
});

test("without the board's dialogs a lesson has no actions at all", () => {
  expect(
    lessonActions(
      card(),
      { date: "2026-11-30", today: TODAY },
      { move: false, lost: false, change: false },
    ),
  ).toEqual([]);
  // with Move to… and A lesson was lost… only (a screen with no change dialog)
  expect(
    ids(
      lessonActions(
        card(),
        { date: "2026-11-30", today: TODAY },
        { move: true, lost: true, change: false },
      ),
    ),
  ).toEqual(["move", "lost"]);
});

const target = (date: string, period: number, over = {}) => ({
  slotKey: `13 1|${date}|${period}`,
  date,
  period,
  holds: null,
  holdsTitle: null,
  allowed: true,
  reason: null,
  ...over,
});

test("targets are grouped by the week they fall in, in order, each week named by its Monday", () => {
  const groups = groupByWeek([
    target("2026-11-25", 2),
    target("2026-11-27", 6),
    target("2026-11-30", 5),
  ]);
  expect(groups.map((g) => [g.label, g.targets.length])).toEqual([
    ["Week beginning Monday 23 November", 2],
    ["Week beginning Monday 30 November", 1],
  ]);
});

test("an option says when, then what is there: free, a title, or why it is not allowed", () => {
  expect(optionWords(target("2026-11-30", 5))).toBe(
    "Monday 30 November, period 5: free",
  );
  expect(
    optionWords(
      target("2026-11-30", 5, { holds: "ch4#2", holdsTitle: "Markets 2 of 4" }),
    ),
  ).toBe("Monday 30 November, period 5: Markets 2 of 4");
  expect(
    optionWords(
      target("2026-11-27", 6, {
        allowed: false,
        reason: "An assessment is in this lesson",
      }),
    ),
  ).toBe(
    "Friday 27 November, period 6: not allowed. An assessment is in this lesson",
  );
});

test("the arrow keys move through the list and stop at its ends; Home and End jump", () => {
  expect(moveStep(0, "ArrowDown", 4)).toBe(1);
  expect(moveStep(3, "ArrowDown", 4)).toBe(3);
  expect(moveStep(0, "ArrowUp", 4)).toBe(0);
  expect(moveStep(2, "ArrowUp", 4)).toBe(1);
  expect(moveStep(2, "Home", 4)).toBe(0);
  expect(moveStep(1, "End", 4)).toBe(3);
  expect(moveStep(1, "x", 4)).toBeNull();
  expect(moveStep(0, "ArrowDown", 0)).toBeNull();
});

test("lessons now taught out of order are named by chapter, in the planner's words", () => {
  const item = (id: string) => (id === "m" ? "Markets" : "Supply");
  expect(outOfOrderSentence("Markets 3 of 4", [], item)).toBeNull();
  expect(
    outOfOrderSentence("Markets 3 of 4", ["s#3", "s#4", "m#1"], item),
  ).toBe(
    "Markets 3 of 4 will be taught before Supply, lessons 3 and 4; Markets, lesson 1, which come earlier in your scheme.",
  );
  expect(
    outOfOrderSentence("Markets 3 of 4", ["m#1", "m#2", "m#4"], item),
  ).toBe(
    "Markets 3 of 4 will be taught before Markets, lessons 1, 2 and 4, which come earlier in your scheme.",
  );
});

test("lessons a later move leaves ahead of it are named too", () => {
  const item = (id: string) => (id === "m" ? "Markets" : "Supply");
  expect(outOfOrderAheadSentence("Markets 3 of 4", [], item)).toBeNull();
  expect(outOfOrderAheadSentence("Markets 3 of 4", ["m#4"], item)).toBe(
    "Markets 3 of 4 will be taught after Markets, lesson 4, which comes later in your scheme.",
  );
});

test("a move is a decisions change with one pin named for the lesson, and removes the lesson's other pins", () => {
  expect(
    moveBody({
      courseId: "c",
      groupId: "13 1",
      lessonId: "ch4#1",
      toSlotKey: "13 1|2026-12-02|2",
      pins: [
        {
          id: "hl-slot:x",
          groupId: "13 1",
          lessonId: "ch4#1",
          kind: "slot",
          slotKey: "13 1|2026-12-01|2",
        },
      ],
    }),
  ).toEqual({
    kind: "decisions",
    courseId: "c",
    pins: [
      {
        id: "move:13 1:ch4#1",
        groupId: "13 1",
        lessonId: "ch4#1",
        kind: "slot",
        slotKey: "13 1|2026-12-02|2",
      },
    ],
    removePinIds: ["hl-slot:x"],
  });
});
