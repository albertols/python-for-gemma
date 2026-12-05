import type { Homework } from "@planner/domain";
import type { Database } from "../../db/connection.ts";
import type { HomeworkRepo } from "../ports.ts";

interface Record_ {
  id: string;
  course_id: string;
  group_id: string;
  lesson_id: string;
  set_in_slot_key: string;
  text: string;
  due_kind: "next-lesson" | "date";
  due_date: string | null;
  checked_at: string | null;
  created_at: string;
}

const toHomework = (r: Record_): Homework => ({
  id: r.id,
  courseId: r.course_id,
  groupId: r.group_id,
  lessonId: r.lesson_id,
  setInSlotKey: r.set_in_slot_key,
  text: r.text,
  due:
    r.due_kind === "date" && r.due_date !== null
      ? { kind: "date", date: r.due_date }
      : { kind: "next-lesson" },
  checkedAt: r.checked_at,
  createdAt: r.created_at,
});

export function createHomeworkRepo(db: Database): HomeworkRepo {
  const get = (id: string) => {
    const r = db.prepare("select * from homework where id = ?").get(id) as
      | Record_
      | undefined;
    return r ? toHomework(r) : null;
  };
  return {
    list() {
      return (
        db
          .prepare("select * from homework order by created_at, id")
          .all() as Record_[]
      ).map(toHomework);
    },
    get,
    insert(h) {
      db.prepare(
        `insert into homework (id, course_id, group_id, lesson_id, set_in_slot_key, text, due_kind, due_date, checked_at, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        h.id,
        h.courseId,
        h.groupId,
        h.lessonId,
        h.setInSlotKey,
        h.text,
        h.due.kind,
        h.due.kind === "date" ? h.due.date : null,
        h.checkedAt,
        h.createdAt,
      );
    },
    setChecked(id, checkedAt) {
      db.prepare("update homework set checked_at = ? where id = ?").run(
        checkedAt,
        id,
      );
      return get(id);
    },
    remove(id) {
      return (
        db.prepare("delete from homework where id = ?").run(id).changes > 0
      );
    },
  };
}
