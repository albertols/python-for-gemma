import type { ExtraTimeRow, ExtraTimeSettings } from "@planner/domain";
import type { Database } from "../../db/connection.ts";
import type { ExtraTimeRepo } from "../ports.ts";

interface ListRecord {
  course_id: string;
  state: "draft" | "locked";
  item_id: string | null;
  rows: string;
  saved_at: string;
}

export function createExtraTimeRepo(db: Database): ExtraTimeRepo {
  return {
    settings(courseId) {
      const r = db
        .prepare(
          "select course_id, enabled, buffer from extra_time_settings where course_id = ?",
        )
        .get(courseId) as
        | { course_id: string; enabled: number; buffer: number }
        | undefined;
      if (!r) return null;
      return {
        courseId: r.course_id,
        enabled: r.enabled === 1,
        buffer: r.buffer,
      } satisfies ExtraTimeSettings;
    },
    saveSettings(s) {
      db.prepare(
        `insert into extra_time_settings (course_id, enabled, buffer) values (?, ?, ?)
         on conflict (course_id) do update set enabled = excluded.enabled, buffer = excluded.buffer`,
      ).run(s.courseId, s.enabled ? 1 : 0, s.buffer);
    },
    list(courseId, state) {
      const r = db
        .prepare(
          "select * from extra_time_lists where course_id = ? and state = ?",
        )
        .get(courseId, state) as ListRecord | undefined;
      if (!r) return null;
      return {
        courseId: r.course_id,
        state: r.state,
        itemId: r.item_id,
        rows: JSON.parse(r.rows) as ExtraTimeRow[],
        savedAt: r.saved_at,
      };
    },
    saveList(l) {
      db.prepare(
        `insert into extra_time_lists (course_id, state, item_id, rows, saved_at) values (?, ?, ?, ?, ?)
         on conflict (course_id, state) do update set item_id = excluded.item_id,
           rows = excluded.rows, saved_at = excluded.saved_at`,
      ).run(l.courseId, l.state, l.itemId, JSON.stringify(l.rows), l.savedAt);
    },
    dropList(courseId, state) {
      db.prepare(
        "delete from extra_time_lists where course_id = ? and state = ?",
      ).run(courseId, state);
    },
  };
}
