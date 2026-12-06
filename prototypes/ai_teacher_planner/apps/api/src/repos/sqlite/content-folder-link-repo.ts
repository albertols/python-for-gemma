import type { Database } from "../../db/connection.ts";
import type { ContentFolderLink, ContentFolderLinkRepo } from "../ports.ts";

interface Record_ {
  course_id: string;
  chapter_id: string;
  folder_path: string;
  linked_at: string;
}

const toLink = (r: Record_): ContentFolderLink => ({
  courseId: r.course_id,
  chapterId: r.chapter_id,
  folderPath: r.folder_path,
  linkedAt: r.linked_at,
});

export function createContentFolderLinkRepo(
  db: Database,
): ContentFolderLinkRepo {
  const add = db.prepare(
    `insert into content_folder_links (course_id, chapter_id, folder_path, linked_at) values (?, ?, ?, ?)
     on conflict (course_id, chapter_id, folder_path) do nothing`,
  );
  return {
    list(courseId) {
      return (
        db
          .prepare(
            "select * from content_folder_links where course_id = ? order by chapter_id, folder_path",
          )
          .all(courseId) as Record_[]
      ).map(toLink);
    },
    set(courseId, chapterId, folderPath, linkedAt) {
      db.transaction(() => {
        db.prepare(
          "delete from content_folder_links where course_id = ? and chapter_id = ?",
        ).run(courseId, chapterId);
        add.run(courseId, chapterId, folderPath, linkedAt);
      })();
    },
    add(courseId, chapterId, folderPath, linkedAt) {
      add.run(courseId, chapterId, folderPath, linkedAt);
    },
    remove(courseId, chapterId) {
      return (
        db
          .prepare(
            "delete from content_folder_links where course_id = ? and chapter_id = ?",
          )
          .run(courseId, chapterId).changes > 0
      );
    },
  };
}
