import { parseLessonId } from "@planner/domain";
import {
  type ContentFileData,
  type ContentFolderLessons,
  useContentFolderLessons,
} from "../api/queries.ts";
import { sizeWords } from "./MaterialsList.tsx";

/** How her content-folder files are marked, apart from the files she attached herself. */
export const CONTENT_FOLDER_LABEL = "From your content folder";

/**
 * The content-folder files of a card's lessons (one, or a merged pair): the
 * files of each lesson's scheme item for that group, each once. A spare lesson,
 * a draft or an exam has none.
 */
export function contentFilesFor(
  items: ContentFolderLessons["items"],
  groupId: string,
  lessonIds: readonly string[],
): ContentFileData[] {
  const seen = new Set<string>();
  const out: ContentFileData[] = [];
  for (const lessonId of lessonIds) {
    const parsed = parseLessonId(lessonId);
    if (parsed.kind !== "lesson" && parsed.kind !== "extra") continue;
    const item = items.find(
      (i) => i.groupId === groupId && i.itemId === parsed.itemId,
    );
    for (const f of item?.files ?? [])
      if (!seen.has(f.id)) {
        seen.add(f.id);
        out.push(f);
      }
  }
  return out;
}

/** A small folder outline, so the mark is not colour alone. Decorative: the label says it. */
function FolderMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="inline-block h-[1em] w-[1em] shrink-0 align-[-0.125em]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M1.5 4.5v8h13v-6.5h-7l-1.5-1.5h-4.5z" />
    </svg>
  );
}

/**
 * Her content-folder files as Open links, under "From your content folder".
 * A name comes from her folder, so it is only ever a text node. Open downloads
 * the file through the planner, so it opens in PowerPoint on her Mac.
 */
export function ContentFileList({
  files,
  showSize = false,
  className = "",
}: {
  files: readonly ContentFileData[];
  /** The drawer shows each size; a card does not. */
  showSize?: boolean;
  className?: string;
}) {
  if (files.length === 0) return null;
  return (
    <div className={className} data-content-folder>
      <p className="font-semibold">
        <FolderMark /> {CONTENT_FOLDER_LABEL}
      </p>
      <ul aria-label={CONTENT_FOLDER_LABEL} className="mt-0.5 space-y-0.5">
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-2">
            <a
              className="break-all underline underline-offset-2"
              href={`/api/content-folder/files/${f.id}`}
              download
            >
              {f.name}
            </a>
            {showSize ? (
              <span className="text-sm text-muted-foreground">
                {sizeWords(f.size)}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The drawer's list: the content-folder files of one lesson, read from the board's one shared read. */
export function ContentFolderFiles({
  groupId,
  lessonIds,
}: {
  groupId: string;
  lessonIds: readonly string[];
}) {
  const lessons = useContentFolderLessons();
  if (!lessons.data) return null;
  return (
    <ContentFileList
      files={contentFilesFor(lessons.data.items, groupId, lessonIds)}
      showSize
      className="mt-3"
    />
  );
}
