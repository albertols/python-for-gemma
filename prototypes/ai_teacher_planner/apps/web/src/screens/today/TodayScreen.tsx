import { useRef, useState } from "react";
import { Link } from "react-router";
import {
  useLastDaysBeforeBreaks,
  useRemovedLessonNotes,
  useToday,
} from "../../api/queries.ts";
import { LessonNotes } from "../../components/LessonNotes.tsx";
import { PlanArea } from "../../components/PlanNotices.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { fullDayWithYear } from "../../lib/dates.ts";
import { CancelLessonsDialog } from "./CancelLessonsDialog.tsx";
import { CheckHomework } from "./CheckHomework.tsx";
import { CheckIn } from "./CheckIn.tsx";
import { RemindersList } from "./RemindersList.tsx";
import { lessonsTodayWords, TodayLessons } from "./TodayLessons.tsx";
import { TodoNotes } from "./TodoNotes.tsx";

/** Notes and files for lessons taken out of the scheme: kept, and listed here so they are not lost. */
function RemovedNotes() {
  const removed = useRemovedLessonNotes();
  const items = removed.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="removed-notes-title" className="mt-8">
      <h2 id="removed-notes-title" className="mb-2 text-lg font-semibold">
        Notes for lessons no longer in the plan
      </h2>
      <ul className="space-y-4">
        {items.map((n) => (
          <li
            key={`${n.groupId}/${n.lessonId}`}
            className="rounded-lg border border-border p-3"
          >
            <h3 className="font-semibold">
              {n.groupId}: {n.title}
              {n.groupMissing ? " (class no longer in the timetable)" : ""}
            </h3>
            {n.groupMissing ? (
              <LessonNotes
                groupId={n.groupId}
                lessonId={n.lessonId}
                readOnlyNote={{ text: n.text, materials: n.materials }}
              />
            ) : (
              <LessonNotes groupId={n.groupId} lessonId={n.lessonId} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The button that opens "A lesson was lost", and the sentence that says what it stored. */
function CancelLessons({ today }: { today: string }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Button
        ref={button}
        type="button"
        onClick={() => {
          setDone(null);
          setOpen(true);
        }}
      >
        Lessons were cancelled
      </Button>
      {done ? <span role="status">{done}</span> : null}
      <CancelLessonsDialog
        open={open}
        today={today}
        onClose={() => {
          setOpen(false);
          button.current?.focus();
        }}
        onDone={(text) => {
          setDone(text);
          setOpen(false);
          button.current?.focus();
        }}
      />
    </div>
  );
}

export function TodayScreen() {
  const today = useToday();
  const lastDays = useLastDaysBeforeBreaks();
  if (today.isPending) return <Loading what="today" />;
  if (today.isError) return <ErrorState message={today.error.message} />;
  const data = today.data;

  if (data.kind === "no-calendar")
    return (
      <section aria-labelledby="today-title">
        <h1 id="today-title" className="text-2xl font-semibold">
          {fullDayWithYear(data.date)}
        </h1>
        <div className="mt-6">
          <EmptyState title="The planner has no school calendar yet">
            Import it once and Today, the board and the slot audit fill in.
          </EmptyState>
          <Link
            to="/setup/calendar"
            className="mt-4 inline-flex rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Import the school calendar
          </Link>
        </div>
      </section>
    );

  return (
    <section aria-labelledby="today-title">
      <header>
        <h1 id="today-title" className="text-2xl font-semibold">
          {fullDayWithYear(data.date)}
        </h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg">
          {data.weekLabel ? (
            <span className="rounded-full border border-border px-3 font-medium">
              Week {data.weekLabel.slice(1)}
            </span>
          ) : null}
          <span>{lessonsTodayWords(data.lessons)}</span>
        </p>
        {lastDays.data?.has(data.date) ? (
          <p className="mt-1">Last day before the holiday</p>
        ) : null}
        {lastDays.isError ? (
          <p className="mt-1 text-sm text-muted-foreground">
            The last days before holidays could not be loaded.
          </p>
        ) : null}
      </header>
      <CancelLessons today={data.date} />
      <div className="mt-4">
        <PlanArea />
      </div>
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-8">
          <CheckHomework />
          <TodayLessons today={data} />
          <CheckIn />
          <RemovedNotes />
        </div>
        <aside aria-label="Reminders and notes" className="min-w-0 space-y-8">
          <section aria-labelledby="coming-up-title">
            <RemindersList reminders={data.reminders} />
          </section>
          <TodoNotes today={data.date} />
        </aside>
      </div>
    </section>
  );
}
