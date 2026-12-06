import { useId, useState } from "react";
import {
  type ContentFolderCourse,
  useAcceptContentFolderSuggestions,
  useContentFolderCourse,
  useCourses,
  useLinkContentFolder,
} from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { ErrorState, Loading } from "../../components/ui/states.tsx";

type Chapter = ContentFolderCourse["chapters"][number];

/** "4.1 Intro to Marketing", or the title alone when the number is part of it. */
const chapterWords = (c: Pick<Chapter, "number" | "title">) =>
  c.title.startsWith(c.number) ? c.title : `${c.number} ${c.title}`;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The first option: what the chapter gets with no link of hers. */
export function unlinkedWords(c: Chapter): string {
  if (c.linkedFolderIds.length === 0 && c.matchedBy === "number")
    return `By its number (${plural(c.files, "file")})`;
  return "No folder";
}

/** What the chapter is linked to now: one folder, two or more (Task B.6b), or none. */
export function linkedWords(c: Chapter, labelOf: (id: string) => string) {
  const labels = c.linkedFolderIds.map(labelOf);
  if (labels.length === 0)
    return `${chapterWords(c)} has no linked folder now.`;
  const last = labels.at(-1) ?? "";
  const list =
    labels.length === 1
      ? last
      : `${labels.slice(0, -1).join(", ")} and ${last}`;
  return `${chapterWords(c)} is linked to ${list}.`;
}

/** The select's value for a chapter linked to two or more folders. */
const SEVERAL = "several";

/** One sentence on how many chapters have files. */
export function summaryWords(view: ContentFolderCourse): string {
  if (view.pack === "none")
    return "Lock this course's curriculum pack first: its chapters are what folders are linked to.";
  if (view.folders.length === 0)
    return "No topic folders with PowerPoints were found for this course.";
  const withFiles = view.chapters.filter((c) => c.files > 0).length;
  const files = `${withFiles} of ${plural(view.chapters.length, "chapter")} ${withFiles === 1 ? "has" : "have"} files from your content folder.`;
  const suggested = view.chapters.reduce(
    (n, c) => n + c.suggestedFolderIds.length,
    0,
  );
  if (suggested === 0) return files;
  return `${files} ${plural(suggested, "suggested folder")} ${suggested === 1 ? "waits for you to accept it" : "wait for you to accept them"}.`;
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
  const accept = useAcceptContentFolderSuggestions(courseId);
  const [saved, setSaved] = useState<string | null>(null);
  if (view.error)
    return <ErrorState message="The content folders could not be loaded." />;
  if (!view.data) return <Loading what="the content folders" />;
  const data = view.data;
  const labelOf = (id: string) =>
    data.folders.find((f) => f.id === id)?.label ?? "";
  const suggested = data.chapters.filter(
    (c) => c.suggestedFolderIds.length > 0,
  );
  const suggestedFolders = suggested.reduce(
    (n, c) => n + c.suggestedFolderIds.length,
    0,
  );
  const busy = link.isPending || accept.isPending;
  /** Every suggestion of these chapters, or one folder of one chapter. */
  const acceptThese = (chapters: Chapter[], folderId?: string) => {
    setSaved(null);
    link.reset();
    const count = folderId
      ? 1
      : chapters.reduce((n, c) => n + c.suggestedFolderIds.length, 0);
    accept.mutate(
      {
        chapterIds: chapters.map((c) => c.id),
        ...(folderId ? { folderId } : {}),
      },
      {
        onSuccess: (after) => {
          const only = chapters.length === 1 ? chapters[0] : undefined;
          const now = after.chapters.find((c) => c.id === only?.id);
          setSaved(
            now
              ? linkedWords(now, labelOf)
              : `${plural(count, "suggested folder")} linked.`,
          );
        },
      },
    );
  };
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
            A folder you link wins over the one matched by its number, and
            replaces the chapter's other links. Its PowerPoints then show on
            every lesson of the chapter. A suggested folder has the chapter's
            number; nothing is linked until you accept it. When two folders have
            the chapter's number, both are suggested: accept one or both.
          </p>
          {suggestedFolders > 1 ? (
            <Button
              type="button"
              className="mt-2"
              disabled={busy}
              onClick={() => acceptThese(suggested)}
            >
              Accept all {suggestedFolders} suggested folders
              <span className="sr-only"> for {title}</span>
            </Button>
          ) : null}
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
                  value={
                    c.linkedFolderIds.length > 1
                      ? SEVERAL
                      : (c.linkedFolderIds[0] ?? "")
                  }
                  disabled={busy}
                  onChange={(e) => {
                    if (e.target.value === SEVERAL) return;
                    const folderId = e.target.value || null;
                    setSaved(null);
                    accept.reset();
                    link.mutate(
                      { chapterId: c.id, folderId },
                      {
                        onSuccess: (after) => {
                          const now = after.chapters.find((x) => x.id === c.id);
                          if (now) setSaved(linkedWords(now, labelOf));
                        },
                      },
                    );
                  }}
                >
                  <option value="">{unlinkedWords(c)}</option>
                  {c.linkedFolderIds.length > 1 ? (
                    <option value={SEVERAL}>
                      {plural(c.linkedFolderIds.length, "linked folder")}
                    </option>
                  ) : null}
                  {data.folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                {c.linkedFolderIds.length > 1 ? (
                  <p className="basis-full break-words text-sm">
                    <span className="font-semibold">Linked:</span>{" "}
                    {c.linkedFolderIds.map(labelOf).join("; ")}
                  </p>
                ) : null}
                {c.suggestedFolderIds.map((folderId) => (
                  <p
                    key={folderId}
                    className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      <span className="font-semibold">Suggested:</span>{" "}
                      {labelOf(folderId)}
                    </span>
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        acceptThese(
                          [c],
                          c.suggestedFolderIds.length > 1
                            ? folderId
                            : undefined,
                        )
                      }
                    >
                      Accept
                      <span className="sr-only">
                        {c.suggestedFolderIds.length > 1
                          ? ` ${labelOf(folderId)} for ${chapterWords(c)}`
                          : ` the suggested folder for ${chapterWords(c)}`}
                      </span>
                    </Button>
                  </p>
                ))}
                {c.suggestedFolderIds.length > 1 ? (
                  <p className="basis-full text-sm">
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() => acceptThese([c])}
                    >
                      {c.suggestedFolderIds.length === 2
                        ? "Accept both"
                        : `Accept all ${c.suggestedFolderIds.length}`}
                      <span className="sr-only">
                        {" "}
                        suggested folders for {chapterWords(c)}
                      </span>
                    </Button>
                  </p>
                ) : null}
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
          {accept.isError ? (
            <p role="alert" className="mt-2 text-danger">
              {accept.error.message}
            </p>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}

/**
 * Setup → Groups and courses: her topic PowerPoints. Each course's chapters
 * get the PowerPoints of their topic folders (matched by the sub-topic code it
 * starts with, or the folders she links here: one, or two with the chapter's
 * number). Only names are read; nothing is sent to Claude.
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
        The PowerPoints in each topic's folder or its PP folder show on every
        lesson of that chapter, marked "From your content folder". The planner
        reads only their names until you open one, and never sends them to
        Claude.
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
