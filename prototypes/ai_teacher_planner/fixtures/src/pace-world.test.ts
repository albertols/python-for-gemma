import { expect, test } from "vitest";
import {
  ABSENCE,
  absence,
  paceWorld,
  shortWorld,
  withDisruptions,
} from "./pace-world.ts";

const open = (group: string, from: string, to: string) =>
  paceWorld()
    .slots.filter(
      (s) =>
        s.groupId === group &&
        s.status === "open" &&
        s.date >= from &&
        s.date <= to,
    )
    .map((s) => `${s.date.slice(5)} P${s.period}`);

test("the world is the three Year 13 groups on the seed timetable, with no disruptions", () => {
  const w = paceWorld();
  expect(w.groups.map((g) => g.id)).toEqual(["13 1", "13 3", "13 5"]);
  expect(w.today).toBe("2026-11-09");
  expect(w.exams).toEqual([]);
  expect(w.revisionWeeks).toBe(2);
  expect(w.previous).toBeNull();
  expect(w.slots.every((s) => s.status === "open")).toBe(true);
  expect(w.positions.map((p) => [p.groupId, p.nextLessonId])).toEqual([
    ["13 1", "c1#1"],
    ["13 3", "c1#1"],
    ["13 5", "c1#1"],
  ]);
});

test("the scheme is c1, c2, a1, c3, c4, in that order", () => {
  const w = paceWorld();
  expect(w.items.map((i) => [i.id, i.kind, i.lessons])).toEqual([
    ["c1", "teaching", 3],
    ["c2", "teaching", 3],
    ["a1", "assessment", 0],
    ["c3", "teaching", 4],
    ["c4", "teaching", 2],
  ]);
  expect(w.items[2]?.assessment).toMatchObject({
    date: "2026-11-27",
    slotUse: "whole",
  });
});

test("the open slots before each group's assessment match the plan's table", () => {
  expect(open("13 1", "2026-11-09", "2026-11-26")).toHaveLength(8);
  expect(open("13 3", "2026-11-09", "2026-12-01")).toHaveLength(10);
  expect(open("13 5", "2026-11-09", "2026-11-26")).toHaveLength(8);
  expect(
    open("13 3", "2026-11-09", "2026-11-30").map((s) => s.slice(0, 5)),
  ).toEqual([
    "11-10",
    "11-12",
    "11-12",
    "11-17",
    "11-19",
    "11-19",
    "11-24",
    "11-26",
    "11-26",
  ]);
});

test("the a1 slots are Fri P6, Tue P5 and Fri P4", () => {
  expect(open("13 1", "2026-11-27", "2026-11-27")).toEqual(["11-27 P6"]);
  expect(open("13 3", "2026-12-01", "2026-12-01")).toEqual(["12-01 P5"]);
  expect(open("13 5", "2026-11-27", "2026-11-27")).toEqual(["11-27 P4"]);
});

test("the slots after a1, to the end of T1b, number 10, 8 and 9 (8 December is a holiday)", () => {
  expect(open("13 1", "2026-11-28", "2026-12-22")).toHaveLength(10);
  expect(open("13 3", "2026-12-02", "2026-12-22")).toEqual([
    "12-03 P3",
    "12-03 P4",
    "12-10 P3",
    "12-10 P4",
    "12-15 P5",
    "12-17 P3",
    "12-17 P4",
    "12-22 P5",
  ]);
  expect(open("13 5", "2026-11-28", "2026-12-22")).toHaveLength(9);
  expect(paceWorld().slots.some((s) => s.date === "2026-12-08")).toBe(false);
});

test("the world has teaching blocks, and T1b ends on 22 December", () => {
  const b = paceWorld().blocks.find((x) => x.id === "T1b");
  expect(b?.to).toBe("2026-12-22");
});

test("shortWorld: a1 on 26 November, c1 at 4 lessons, and 8, 7 and 7 slots before each group's a1 slot", () => {
  const w = shortWorld();
  expect(w.items.find((i) => i.id === "c1")?.lessons).toBe(4);
  expect(w.items.find((i) => i.id === "a1")?.assessment?.date).toBe(
    "2026-11-26",
  );
  const before = (group: string, a1: string) =>
    w.slots.filter(
      (s) =>
        s.groupId === group &&
        s.date >= w.today &&
        `${s.date}|${s.period}` < a1,
    ).length;
  // the a1 slots are 13 1 27 Nov P6, 13 3 26 Nov P3 and 13 5 26 Nov P6
  expect([
    before("13 1", "2026-11-27|6"),
    before("13 3", "2026-11-26|3"),
    before("13 5", "2026-11-26|6"),
  ]).toEqual([8, 7, 7]);
});

test("the absence touches 13 1 once, 13 3 three times and 13 5 twice", () => {
  const w = withDisruptions(paceWorld(), [absence()]);
  expect(
    w.slots
      .filter((s) => s.status === "cover" && s.groupId.startsWith("13 "))
      .map((s) => s.key),
  ).toEqual([
    "13 5|2026-11-17|1",
    "13 3|2026-11-17|5",
    "13 1|2026-11-18|2",
    "13 3|2026-11-19|3",
    "13 3|2026-11-19|4",
    "13 5|2026-11-19|6",
  ]);
  expect(absence()).toEqual(ABSENCE);
  expect(absence()).not.toBe(ABSENCE);
});
