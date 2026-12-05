import { useState } from "react";
import {
  type ContentFileData,
  type MaterialData,
  useContentFolderLessons,
  useLessonNotesAll,
} from "../api/queries.ts";
import { ContentFileList, contentFilesFor } from "./ContentFolderFiles.tsx";

/** How much of a plan a card shows before "Show all": a few lines, and never a wall of one long line. */
export const PREVIEW_LINES = 3;
const PREVIEW_CHARACTERS = 160;
/** How many files a card names before "Show all". */
export const PREVIEW_FILES = 3;
const SMALL_TEXT = "text-[11px] leading-tight";

/** The first lines of a plan, and whether there is more of it. */
export function planPreview(text: string): { shown: string; more: boolean } {
  const lines = text.split("\n");
  let shown = lines.slice(0, PREVIEW_LINES).join("\n");
  let more = lines.length > PREVIEW_LINES;
  if (shown.length > PREVIEW_CHARACTERS) {
    shown = `${shown.slice(0, PREVIEW_CHARACTERS).trimEnd()}…`;
    more = true;
  }
  return { shown, more };
}

export interface GlanceNote {
  lessonId: string;
  text: string;
  materials: MaterialData[];
}

/** "Lesson 2" for `ch3#2`: what tells the two lessons of a merged card apart. */
const lessonWord = (lessonId: string): string => {
  const n = lessonId.split("#")[1];
  return n && /^\d+$/.test(n) ? `Lesson ${n}` : "This lesson";
};

/**
 * What a card shows of a lesson's plan and files: the first lines of the plan
 * (all of it after "Show all") and the file names as links that download them.
 * It draws in the card's own colours, so the card's contrast is kept; a file's
 * name is her own text, only ever a text node. Editing stays in the drawer.
 * The files of her content folder for the lesson's topic follow, marked
 * "From your content folder", once for the card.
 */
export function GlanceBody({
  notes,
  contentFiles = [],
  open,
  onToggle,
  words,
  textClass = SMALL_TEXT,
}: {
  notes: readonly GlanceNote[];
  /** Her content-folder files for the card's lessons (Task B.6). */
  contentFiles?: readonly ContentFileData[];
  open: boolean;
  onToggle: () => void;
  /** The card's own words, so "Show all" says which card it is for. */
  words: string;
  /** The text size; the board's cards are small, Today's are not. */
  textClass?: string | undefined;
}) {
  const several = notes.length > 1;
  const empty =
    contentFiles.length === 0 &&
    notes.every((n) => n.text === "" && n.materials.length === 0);
  const more =
    contentFiles.length > PREVIEW_FILES ||
    notes.some(
      (n) => planPreview(n.text).more || n.materials.length > PREVIEW_FILES,
    );
  if (empty)
    return (
      <p className={`mt-1 ${textClass}`} data-glance>
        No plan or files yet.
      </p>
    );
  return (
    <div className={`mt-1 space-y-1 ${textClass}`} data-glance>
      {notes.map((n) => {
        const { shown } = planPreview(n.text);
        const files = open ? n.materials : n.materials.slice(0, PREVIEW_FILES);
        return (
          <div key={n.lessonId}>
            {several ? (
              <p className="font-semibold">{lessonWord(n.lessonId)}</p>
            ) : null}
            {n.text ? (
              <p className="whitespace-pre-wrap break-words" data-glance-plan>
                {open ? n.text : shown}
              </p>
            ) : null}
            {files.length > 0 ? (
              <ul aria-label="Files" className="mt-0.5 space-y-0.5">
                {files.map((m) => (
                  <li key={m.id} className="break-all">
                    <a
                      className="underline underline-offset-2"
                      href={`/api/materials/${m.id}`}
                      download
                    >
                      {m.name}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
      <ContentFileList
        files={open ? contentFiles : contentFiles.slice(0, PREVIEW_FILES)}
      />
      {more ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="rounded-sm font-semibold underline underline-offset-2"
        >
          {open ? "Show less" : "Show all"}
          <span className="sr-only"> of the plan and files for {words}</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * A lesson card's plan and files, read from the one batched read the board
 * shares. Used by the opened card on the board and by each card of the Day view
 * (and, from Task B.3's reuse, Today).
 */
export function LessonGlance({
  groupId,
  lessonIds,
  words,
  textClass,
}: {
  groupId: string;
  lessonIds: readonly string[];
  words: string;
  textClass?: string | undefined;
}) {
  const all = useLessonNotesAll();
  // the content folder never holds the plan up: its files join when they come
  const content = useContentFolderLessons();
  const [open, setOpen] = useState(false);
  if (all.isPending)
    return (
      <p className="mt-1 text-[11px] leading-tight" role="status">
        Loading the plan...
      </p>
    );
  if (all.isError)
    return (
      <p className="mt-1 text-[11px] leading-tight" role="alert">
        {all.error.message}
      </p>
    );
  const notes = lessonIds.map(
    (lessonId): GlanceNote =>
      all.data.items.find(
        (i) => i.groupId === groupId && i.lessonId === lessonId,
      ) ?? { lessonId, text: "", materials: [] },
  );
  return (
    <GlanceBody
      notes={notes}
      contentFiles={
        content.data
          ? contentFilesFor(content.data.items, groupId, lessonIds)
          : []
      }
      open={open}
      onToggle={() => setOpen((o) => !o)}
      words={words}
      textClass={textClass}
    />
  );
}
