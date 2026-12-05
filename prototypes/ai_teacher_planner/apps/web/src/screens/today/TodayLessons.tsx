import { addDays, type Fortnight } from "@planner/domain";
import { useState } from "react";
import { Link } from "react-router";
import {
  type TodayData,
  useDayText,
  useEvents,
  useFortnights,
  useLessonNoteSummary,
  useTimetable,
} from "../../api/queries.ts";
import { GroupBadge } from "../../components/GroupBadge.tsx";
import { LessonGlance } from "../../components/LessonGlance.tsx";
import { LessonNotes } from "../../components/LessonNotes.tsx";
import { useStrandedSlots } from "../../components/PlanNotices.tsx";
import { Button } from "../../components/ui/button.tsx";
import { fullDayWithYear } from "../../lib/dates.ts";
import {
  extraWhy,
  NEEDS_DECISION,
  todayAssessmentWords,
} from "../../lib/plan-words.ts";
import { possibleOf } from "../../lib/possible.ts";
import { groupColour } from "../../theme/group-colours.ts";
import { whyNoLessons } from "./why-no-lessons.ts";

const startOf = (f: Fortnight) => f.w1 ?? f.w2 ?? "";

/** The board link for the fortnight holding a date; plain /board if it cannot be found. */
function boardLink(fortnights: Fortnight[] | undefined, date: string): string {
  const found = fortnights?.find(
    (f) => startOf(f) <= date && date <= addDays(f.w2 ?? f.w1 ?? "", 6),
  );
  return found ? `/board?w1=${startOf(found)}` : "/board";
}

function NextTeachingDay({ date }: { date: string }) {
  const fortnights = useFortnights();
  return (
    <p className="mt-2">
      Next teaching day:{" "}
      <Link
        className="underline underline-offset-2"
        to={boardLink(fortnights.data, date)}
      >
        {fullDayWithYear(date)}
      </Link>
    </p>
  );
}

/** A slot key has spaces and a bar in it; an id for aria-controls cannot. */
const notesId = (slotKey: string) =>
  `notes-${slotKey.replace(/[^A-Za-z0-9]/g, "-")}`;

const filesWords = (n: number) => (n === 1 ? "1 file" : `${n} files`);

/** "3 lessons today", with the cancelled ones counted apart. */
export function lessonsTodayWords(lessons: TodayData["lessons"]): string {
  const cancelled = lessons.filter((l) => l.slot.status === "cancelled").length;
  const held = lessons.length - cancelled;
  const base = held === 1 ? "1 lesson today" : `${held} lessons today`;
  return cancelled > 0 ? `${base}, ${cancelled} cancelled` : base;
}

/**
 * The button that opens the editor for a lesson's plan and files, and what is
 * already there ("plan, 2 files"). The plan and files themselves are on the
 * card. A spare lesson has no button: its id changes on every re-plan.
 */
function EditNotesToggle({
  groupId,
  period,
  count,
  open,
  controls,
  onToggle,
}: {
  groupId: string;
  period: number;
  count: { hasNote: boolean; materials: number } | undefined;
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  const has = [
    count?.hasNote ? "plan" : null,
    count?.materials ? filesWords(count.materials) : null,
  ].filter(Boolean);
  return (
    <Button
      type="button"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      aria-label={`Edit plan and materials for ${groupId}, period ${period}${has.length ? ` (${has.join(", ")})` : ""}`}
      onClick={onToggle}
    >
      Edit plan and materials
    </Button>
  );
}

/** Today's lessons as a timeline of cards, each in its group's colour and each with its plan and files. */
export function TodayLessons({ today }: { today: TodayData }) {
  const timetable = useTimetable();
  const events = useEvents();
  const possible = possibleOf(events.data, timetable.data?.groups);
  const colours = new Map(
    (timetable.data?.groups ?? []).map((g) => [g.id, g.colour] as const),
  );
  const text = useDayText(today.lessons.length === 0 ? today.date : null);
  const summary = useLessonNoteSummary();
  const counts = new Map(
    (summary.data?.items ?? []).map((i) => [
      `${i.groupId}\u0000${i.lessonId}`,
      i,
    ]),
  );
  const stranded = useStrandedSlots();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setOpened((now) => {
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  if (today.lessons.length === 0)
    return (
      <div className="rounded-lg border border-dashed border-border p-6">
        <h2 className="text-lg font-semibold">No lessons today</h2>
        <p className="mt-1 text-muted-foreground">
          {text.isPending ? "" : whyNoLessons(today, text.data ?? null)}
        </p>
        {today.nextTeachingDay ? (
          <NextTeachingDay date={today.nextTeachingDay} />
        ) : (
          <p className="mt-2 text-muted-foreground">
            There is no later teaching day in the calendar.
          </p>
        )}
      </div>
    );
  const allCancelled = today.lessons.every(
    (l) => l.slot.status === "cancelled",
  );
  return (
    <section aria-labelledby="today-lessons-title">
      <h2 id="today-lessons-title" className="mb-2 text-lg font-semibold">
        Lessons
      </h2>
      {allCancelled ? (
        <p className="mb-2">{whyNoLessons(today, null)}</p>
      ) : null}
      <ol
        aria-label="Today's lessons in period order"
        className="space-y-3"
        data-today-timeline
      >
        {today.lessons.map(({ slot, start, end, lesson, assessment }) => {
          const colour = colours.get(slot.groupId);
          const editable = lesson && lesson.kind !== "flex";
          const editing = editable && opened.has(slot.key);
          return (
            <li
              key={slot.key}
              data-today-lesson
              data-status={slot.status}
              className="rounded-lg border border-l-8 border-border bg-card p-3 sm:p-4"
              style={
                colour ? { borderLeftColor: groupColour(colour).bg } : undefined
              }
            >
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-semibold">
                  {start} to {end}
                </span>
                <span className="text-muted-foreground">
                  Period {slot.period}
                </span>
                <GroupBadge id={slot.groupId} colour={colour} />
                <span className="text-muted-foreground">
                  {slot.room ? `Room ${slot.room}` : "No room set"}
                </span>
                {slot.status === "open" ? null : (
                  <span className="text-sm text-muted-foreground">
                    {slot.status}
                    {slot.reasons.length
                      ? `: ${slot.reasons.map((r) => r.text).join(", ")}`
                      : ""}
                  </span>
                )}
                {possible(slot).map((t) => (
                  <span
                    key={t}
                    className="text-sm italic text-muted-foreground"
                  >
                    Possible disruption: {t}
                  </span>
                ))}
              </div>
              {lesson ? (
                <>
                  <p className="mt-2 text-lg font-semibold break-words">
                    {lesson.title}
                    {lesson.extra ? (
                      // an extra lesson says so, and why, in the words of the board's "Why is this here?"
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        {extraWhy(lesson.extra.reason)}
                      </span>
                    ) : null}
                    {assessment ? (
                      <span className="ml-2 rounded-full border border-border px-1.5 text-sm font-normal">
                        {todayAssessmentWords(assessment).chip}
                      </span>
                    ) : null}
                    {stranded.has(slot.key) ? (
                      <strong className="ml-2 rounded-sm border border-current px-1 text-sm font-semibold">
                        {NEEDS_DECISION}
                      </strong>
                    ) : null}
                  </p>
                  {slot.status === "cancelled" ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      not moved until you accept a new plan
                    </p>
                  ) : null}
                  {editable ? (
                    <>
                      {editing ? null : (
                        <LessonGlance
                          groupId={slot.groupId}
                          lessonIds={[lesson.lessonId]}
                          words={`${slot.groupId}, period ${slot.period}`}
                          textClass="text-sm leading-snug"
                        />
                      )}
                      <div className="mt-2">
                        <EditNotesToggle
                          groupId={slot.groupId}
                          period={slot.period}
                          count={counts.get(
                            `${slot.groupId}\u0000${lesson.lessonId}`,
                          )}
                          open={opened.has(slot.key)}
                          controls={notesId(slot.key)}
                          onToggle={() => toggle(slot.key)}
                        />
                      </div>
                      {editing ? (
                        <div id={notesId(slot.key)} className="mt-3">
                          <LessonNotes
                            groupId={slot.groupId}
                            lessonId={lesson.lessonId}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : assessment ? (
                // a whole-slot assessment fills the lesson, as on the board
                <p className="mt-2 text-lg font-semibold">
                  {todayAssessmentWords(assessment).whole}
                </p>
              ) : (
                <p className="mt-2 text-muted-foreground">No lesson planned</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
