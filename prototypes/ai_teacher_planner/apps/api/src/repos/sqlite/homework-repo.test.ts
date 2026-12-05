import type { Homework } from "@planner/domain";
import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

const hw = (id: string, over: Partial<Homework> = {}): Homework => ({
  id,
  courseId: "ial-business-u4",
  groupId: "13 1",
  lessonId: "ch3#2",
  setInSlotKey: "13 1|2026-11-23|5",
  text: "Read pages 40 to 42",
  due: { kind: "next-lesson" },
  checkedAt: null,
  createdAt: "2026-11-20T09:00:00.000Z",
  ...over,
});

test("homework comes back as stored, oldest first, then by id, with either kind of due", () => {
  const { homework } = createRepos(migratedDb());
  expect(homework.list()).toEqual([]);
  const later = hw("a", { createdAt: "2026-11-20T10:00:00.000Z" });
  homework.insert(later);
  homework.insert(hw("c", { due: { kind: "date", date: "2026-11-27" } }));
  homework.insert(hw("b", { text: "<b>markup</b> & 'quotes'" }));
  expect(homework.list()).toEqual([
    hw("b", { text: "<b>markup</b> & 'quotes'" }),
    hw("c", { due: { kind: "date", date: "2026-11-27" } }),
    later,
  ]);
});

test("checked and not checked yet: the time is stored and cleared; an unknown id gives null", () => {
  const { homework } = createRepos(migratedDb());
  homework.insert(hw("a"));
  const at = "2026-11-24T08:30:00.000Z";
  expect(homework.setChecked("a", at)).toEqual(hw("a", { checkedAt: at }));
  expect(homework.setChecked("a", null)).toEqual(hw("a"));
  expect(homework.setChecked("nope", at)).toBeNull();
});

test("remove says whether there was one", () => {
  const { homework } = createRepos(migratedDb());
  homework.insert(hw("a"));
  expect(homework.remove("a")).toBe(true);
  expect(homework.remove("a")).toBe(false);
  expect(homework.list()).toEqual([]);
});

test("the table refuses a date due without a date", () => {
  const db = migratedDb();
  expect(() =>
    db
      .prepare(
        `insert into homework (id, course_id, group_id, lesson_id, set_in_slot_key, text, due_kind, due_date, checked_at, created_at)
         values ('x', 'c', 'g', 'l', 'g|2026-11-23|5', 't', 'date', null, null, 'now')`,
      )
      .run(),
  ).toThrow();
});
