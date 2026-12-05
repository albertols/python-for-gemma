import { useId, useState } from "react";
import {
  type ContentFolderCourse,
  useContentFolderCourse,
  useCourses,
  useLinkContentFolder,
} from "../../api/queries.ts";
import { ErrorState, Loading } from "../../components/ui/states.tsx";

type Chapter = ContentFolderCourse["chapters"][number];

/** "4.1 Intro to Marketing", or the title alone when the number is part of it. */
const chapterWords = (c: Pick<Chapter, "number" | "title">) =>
  c.title.startsWith(c.number) ? c.title : `${c.number} ${c.title}`;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The first option: what the chapter gets with no link of hers. */
export function unlinkedWords(c: Chapter): string {
  if (c.linkedFolderId === null && c.matchedBy === "number")
    return `By its number (${plural(c.files, "file")})`;
  return "No folder";
}

/** One sentence on how many chapters have files. */
export function summaryWords(view: ContentFolderCourse): string {
  if (view.pack === "none")
    return "Lock this course's curriculum pack first: its chapters are what folders are linked to.";
  if (view.folders.length === 0)
    return "No topic folders with PowerPoints were found for this course.";
  const withFiles = view.chapters.filter((c) => c.files > 0).length;
  return `${withFiles} of ${plural(view.chapters.length, "chapter")} ${withFiles === 1 ? "has" : "have"} files from your content folder.`;
}

function CourseFolders({
  courseId,
  title,
}: {
  courseId: string;
  title: string;
}) {
  const ids = useId();
  const view = useContentFolderCourse(courseId);
  const link = useLinkContentFolder(courseId);
  const [saved, setSaved] = useState<string | null>(null);
  if (view.error)
    return <ErrorState message="The content folders could not be loaded." />;
  if (!view.data) return <Loading what="the content folders" />;
  const data = view.data;
  const labelOf = (id: string) =>
    data.folders.find((f) => f.id === id)?.label ?? "";
  return (
    <section aria-labelledby={`${ids}-title`}>
      <h3 id={`${ids}-title`} className="font-semibold">
        {title}
      </h3>
      <p className="mt-1 text-muted-foreground">{summaryWords(data)}</p>
      {data.pack === "locked" && data.folders.length > 0 ? (
        <details className="mt-2">
          <summary className="cursor-pointer rounded-sm font-medium">
            Link a content folder to a chapter
            <span className="sr-only"> for {title}</span>
          </summary>
          <p className="mt-2 text-sm text-muted-foreground">
            A folder you link wins over the one matched by its number. Its
            PowerPoints then show on every lesson of the chapter.
          </p>
          <ul aria-labelledby={`${ids}-title`} className="mt-2 space-y-2">
            {data.chapters.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <label
                  htmlFor={`${ids}-${c.id}`}
                  className="min-w-0 flex-1 basis-56 break-words"
                >
                  {chapterWords(c)}
                </label>
                <select
                  id={`${ids}-${c.id}`}
                  className="min-w-0 max-w-full rounded-md border border-border bg-card px-2 py-1"
                  value={c.linkedFolderId ?? ""}
                  disabled={link.isPending}
                  onChange={(e) => {
                    const folderId = e.target.value || null;
                    setSaved(null);
                    link.mutate(
                      { chapterId: c.id, folderId },
                      {
                        onSuccess: () =>
                          setSaved(
                            folderId
                              ? `${chapterWords(c)} is linked to ${labelOf(folderId)}.`
                              : `${chapterWords(c)} has no linked folder now.`,
                          ),
                      },
                    );
                  }}
                >
                  <option value="">{unlinkedWords(c)}</option>
                  {data.folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                {c.linkMissing ? (
                  <p className="basis-full text-sm text-danger">
                    The folder you linked is not there any more.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          {saved ? (
            <p role="status" className="mt-2">
              {saved}
            </p>
          ) : null}
          {link.isError ? (
            <p role="alert" className="mt-2 text-danger">
              {link.error.message}
            </p>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}

/**
 * Setup → Groups and courses: her topic PowerPoints. Each course's chapters
 * get the PowerPoints of their topic folder (matched by the sub-topic code it
 * starts with, or the folder she links here). Only names are read; nothing is
 * sent to Claude.
 */
export function ContentFoldersCard() {
  const courses = useCourses();
  return (
    <section
      aria-labelledby="content-folders-title"
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 id="content-folders-title" className="text-lg font-semibold">
        Content folders
      </h2>
      <p className="mt-1 text-muted-foreground">
        The PowerPoints in each topic's PP folder show on every lesson of that
        chapter, marked "From your content folder". The planner reads only their
        names until you open one, and never sends them to Claude.
      </p>
      {courses.error ? (
        <ErrorState message="The courses could not be loaded." />
      ) : !courses.data ? (
        <Loading what="the courses" />
      ) : (
        <div className="mt-3 space-y-4">
          {courses.data.map((c) => (
            <CourseFolders key={c.id} courseId={c.id} title={c.title} />
          ))}
        </div>
      )}
    </section>
  );
}
