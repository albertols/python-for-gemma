import { expect, test } from "vitest";
import { splitIsValid } from "./split-unit-totals.ts";

// u1 holds a, b and c; u2 holds d; "x" is in no unit
const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "x" }];
const UNIT: Record<string, string> = { a: "u1", b: "u1", c: "u1", d: "u2" };
const unitOf = (itemId: string) => UNIT[itemId] ?? "none";
const s = (itemId: string, lessons: number) => ({ itemId, lessons });

const good = [s("a", 4), s("b", 3), s("c", 3)];
const over = [s("a", 4), s("b", 4), s("c", 3)];

test("a split that adds up is valid", () =>
  expect(splitIsValid(good, items, { u1: 10 }, unitOf)).toEqual([]));

test("a split that is one lesson over its unit total is refused, naming the unit and both numbers", () =>
  expect(splitIsValid(over, items, { u1: 10 }, unitOf)[0]).toMatch(
    /u1.*11.*10/,
  ));

test("a split that is short is refused with both numbers", () =>
  expect(
    splitIsValid([s("a", 4), s("b", 3), s("c", 2)], items, { u1: 10 }, unitOf),
  ).toEqual(["The lessons for unit u1 add up to 9, not its total of 10."]));

test("a topic left at 0 is refused, by name", () =>
  expect(
    splitIsValid([s("a", 7), s("b", 3), s("c", 0)], items, { u1: 10 }, unitOf),
  ).toEqual(['"c" in unit u1 was given no lessons.']));

test("a topic of the unit with no suggestion is refused, and so the unit does not add up", () =>
  expect(
    splitIsValid([s("a", 7), s("b", 3)], items, { u1: 10 }, unitOf),
  ).toEqual(['"c" in unit u1 was given no number of lessons.']));

test("each unit is checked on its own; only the first mention of a topic counts", () => {
  expect(
    splitIsValid(
      [...good, s("a", 9), s("d", 5)],
      items,
      { u1: 10, u2: 5 },
      unitOf,
    ),
  ).toEqual([]);
  expect(
    splitIsValid([...good, s("d", 6)], items, { u1: 10, u2: 5 }, unitOf),
  ).toEqual(["The lessons for unit u2 add up to 6, not its total of 5."]);
});

test("topics in no unit, and suggestions for items that do not exist, are not part of any total", () =>
  expect(
    splitIsValid(
      [...good, s("x", 3), s("ghost", 2)],
      items,
      { u1: 10 },
      unitOf,
    ),
  ).toEqual([]));
