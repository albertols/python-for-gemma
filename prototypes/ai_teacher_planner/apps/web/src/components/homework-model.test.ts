import { expect, test } from "vitest";
import type { HomeworkData } from "../api/queries.ts";
import {
  checkWords,
  dueWords,
  homeworkByCheckSlot,
  homeworkOfCard,
  toCheckToday,
} from "./homework-model.ts";

const hw = (id: string, over: Partial<HomeworkData> = {}): HomeworkData => ({
  id,
  courseId: "ial-business-u4",
  groupId: "13 1",
  lessonId: "ch3#3",
  setInSlotKey: "13 1|2026-11-23|5",
  text: "Read pages 40 to 42",
  due: { kind: "next-lesson" },
  checkedAt: null,
  createdAt: `2026-11-20T09:00:0${id.length}.000Z`,
  setIn: { slotKey: "13 1|2026-11-23|5", date: "2026-11-23" },
  checkIn: { slotKey: "13 1|2026-11-25|2", date: "2026-11-25" },
  status: "upcoming",
  ...over,
});

test("the reminder's words: Check homework, the group, her text", () => {
  expect(checkWords(hw("a"))).toBe("Check homework: 13 1, Read pages 40 to 42");
});

test("when, in words, for each status", () => {
  expect(dueWords(hw("a"))).toBe("Check it on Wednesday 25 November");
  expect(dueWords(hw("a", { status: "due" }))).toBe("Due today");
  expect(dueWords(hw("a", { status: "overdue" }))).toBe(
    "Was due Wednesday 25 November",
  );
  expect(dueWords(hw("a", { status: "no-lesson", checkIn: null }))).toBe(
    "No lesson with 13 1 to check it in",
  );
  expect(dueWords(hw("a", { status: "checked" }))).toBe("Checked");
});

test("on the board: unchecked homework at the one lesson she checks it in; checked or unplaced homework nowhere", () => {
  const map = homeworkByCheckSlot([
    hw("a"),
    hw("b", { status: "checked", checkedAt: "x" }),
    hw("c", { status: "no-lesson", checkIn: null }),
    hw("dd", { status: "due" }),
  ]);
  expect([...map.keys()]).toEqual(["13 1|2026-11-25|2"]);
  expect(map.get("13 1|2026-11-25|2")?.map((h) => h.id)).toEqual(["a", "dd"]);
});

test("Today lists due, overdue and lessonless homework, each once, oldest due day first", () => {
  const list = toCheckToday([
    hw("upcoming"),
    hw("due", { status: "due" }),
    hw("over", {
      status: "overdue",
      checkIn: { slotKey: "13 1|2026-11-23|5", date: "2026-11-23" },
    }),
    hw("none", { status: "no-lesson", checkIn: null }),
    hw("done", { status: "checked", checkedAt: "x" }),
  ]);
  expect(list.map((h) => h.id)).toEqual(["over", "due", "none"]);
});

test("a card's homework: what was set on it, and what she checks in it, checked ones included for Not checked yet", () => {
  const items = [
    hw("set"),
    // the same lesson, set on its "(continued)" card the next day: not this card's
    hw("set-on-continued", {
      setIn: { slotKey: "13 1|2026-11-24|1", date: "2026-11-24" },
    }),
    // a spare lesson's homework, kept by its slot
    hw("spare", { lessonId: "flex:13 1:a#1" }),
    hw("check", {
      lessonId: "ch3#1",
      setIn: { slotKey: "13 1|2026-11-18|2", date: "2026-11-18" },
      checkIn: { slotKey: "13 1|2026-11-23|5", date: "2026-11-23" },
      status: "checked",
      checkedAt: "x",
    }),
    hw("other", { groupId: "13 3" }),
  ];
  expect(
    homeworkOfCard(items, {
      groupId: "13 1",
      lessonIds: ["ch3#3"],
      slotKey: "13 1|2026-11-23|5",
    }),
  ).toEqual({ setHere: [items[0], items[2]], checkHere: [items[3]] });
});
