import type { Database } from "../../db/connection.ts";
import type { SittingRepo, StoredSitting } from "../ports.ts";

interface Row {
  course_id: string;
  item_id: string;
  group_id: string;
  sat: number;
  recorded_on: string;
}

const toSitting = (r: Row): StoredSitting => ({
  courseId: r.course_id,
  itemId: r.item_id,
  groupId: r.group_id,
  sat: r.sat === 1,
  recordedOn: r.recorded_on,
});

export function createSittingRepo(db: Database): SittingRepo {
  const put = db.prepare(
    `insert into assessment_sittings (course_id, item_id, group_id, sat, recorded_on) values (?, ?, ?, ?, ?)
     on conflict (course_id, item_id, group_id) do update set sat = excluded.sat, recorded_on = excluded.recorded_on`,
  );
  return {
    list(courseId) {
      const rows = (
        courseId === undefined
          ? db
              .prepare(
                "select * from assessment_sittings order by course_id, item_id, group_id",
              )
              .all()
          : db
              .prepare(
                "select * from assessment_sittings where course_id = ? order by item_id, group_id",
              )
              .all(courseId)
      ) as Row[];
      return rows.map(toSitting);
    },
    set(courseId, itemId, groupId, sat, recordedOn) {
      put.run(courseId, itemId, groupId, sat ? 1 : 0, recordedOn);
    },
  };
}
