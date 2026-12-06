import type { ParityReport } from "@planner/domain";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import {
  type GroupPositionData,
  type ParityData,
  useCourses,
  useParity,
} from "../../api/queries.ts";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { fullDay } from "../../lib/dates.ts";
import { tracksSentence } from "../hl/hl-helper-model.ts";
import { CatchUpOptions } from "./CatchUpOptions.tsx";
import {
  gapSentence,
  jitterSentence,
  lessonsWord,
  type OpenCell,
  ParityTable,
} from "./ParityTable.tsx";

export const NOT_REPLANNED =
  "This counts the lessons you have not yet re-planned";
export const COVER_WORK = "The class covered these with cover work.";
/** Said above a report for a group alone on its plan (11D, spec 10.6). */
export const AGAINST_DEPARTMENT =
  "Compared with the department's assessment dates.";

/** What a report is measured against, in words; null for groups compared with each other. */
export function measuredAgainst(report: ParityReport): string | null {
  return report.against === "department" ? AGAINST_DEPARTMENT : null;
}

/** "13 1: 8 lessons delivered; next is Markets 2 of 4, Friday 20 November, period 6". */
function positionSentence(p: GroupPositionData): string {
  const done = `${p.groupId}: ${lessonsWord(p.delivered)} delivered`;
  if (p.slotKey === null || p.nextLessonId === null)
    return `${done}; no lesson left to teach in the plan`;
  const [, date = "", period = ""] = p.slotKey.split("|");
  return `${done}; next is ${p.lessonName ?? p.itemTitle ?? p.nextLessonId}, ${fullDay(date)}, period ${period}`;
}

/** "13 1, 13 3 and 13 5". */
const listed = (ids: readonly string[]) =>
  ids.length < 2
    ? (ids[0] ?? "")
    : `${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}`;

/**
 * Where each group is today on the plan parity counts on (made today on top
 * of the head, so a lesson waiting to be re-planned is never named), the gap
 * only when it is more than the timetable explains, and the jitter line. It
 * comes in the same answer as the table, so it is never shown half-loaded.
 * A group measured against the department has no other group: no gap and no
 * jitter line.
 */
export function WhereToday({
  positions,
  gap,
  jitter,
  against = "groups",
}: {
  positions: readonly GroupPositionData[];
  gap: ParityReport["gapToday"];
  jitter: number;
  against?: ParityReport["against"];
}) {
  const alone = against === "department" ? positions[0]?.groupId : undefined;
  const title =
    alone === undefined
      ? "Where each group is today"
      : `Where ${alone} is today`;
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-lg font-semibold">{title}</h3>
      <ul className="list-disc pl-5">
        {positions.map((p) => (
          <li key={p.groupId}>{positionSentence(p)}</li>
        ))}
      </ul>
      {against === "department" ? null : (
        <>
          <p className="font-medium">{gapSentence(gap)}</p>
          <p className="text-muted-foreground">{jitterSentence(jitter)}.</p>
        </>
      )}
    </section>
  );
}

/** Teacher-led lessons missed, per group and unit. */
export function TeacherLedMissed({
  missed,
}: {
  missed: ParityReport["teacherLedMissed"];
}) {
  return (
    <section aria-label="Teacher-led lessons missed" className="space-y-2">
      <h3 className="text-lg font-semibold">Teacher-led lessons missed</h3>
      {missed.length === 0 ? (
        <p>No teacher-led lessons were missed.</p>
      ) : (
        <>
          <ul className="list-disc pl-5">
            {missed.map((m) => (
              <li key={`${m.groupId}|${m.unit}`}>
                {`${m.groupId}, ${m.unit}: ${lessonsWord(m.lessons)}`}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">{COVER_WORK}</p>
        </>
      )}
    </section>
  );
}

function Reports({
  courseId,
  courseTitle,
  data,
  tracks,
}: {
  courseId: string;
  courseTitle: string;
  data: ParityData;
  /** Said when the course's groups follow different tracks (IB S and IB H); null otherwise. */
  tracks: string | null;
}) {
  const [open, setOpen] = useState<OpenCell | null>(null);
  const [done, setDone] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  const said = useRef<HTMLParagraphElement>(null);

  if (data.revisionId === null)
    return (
      <EmptyState title="There is no plan yet">
        Parity compares the groups of an accepted plan. Tell the planner where
        each group is in{" "}
        <Link to="/setup/groups" className="text-link underline">
          Setup: Groups and courses
        </Link>{" "}
        and accept a plan first.
      </EmptyState>
    );
  if (data.reports.length === 0 && tracks !== null)
    return <EmptyState title="Nothing to compare">{tracks}</EmptyState>;
  if (data.reports.length === 0)
    return (
      <EmptyState title="Only one group follows this plan">
        Parity compares groups that share a plan, so there is nothing to compare
        here.
      </EmptyState>
    );
  return (
    <div className="space-y-8">
      {data.upToDate ? null : (
        <p className="rounded-md border-l-4 border-border bg-muted p-3 font-medium">
          {NOT_REPLANNED}.
        </p>
      )}
      <p ref={said} role="status" tabIndex={-1} className="font-medium">
        {done}
      </p>
      {data.reports.map((report) => {
        const cp =
          open === null
            ? undefined
            : report.checkpoints.find(
                (c) => c.checkpoint.id === open.checkpointId,
              )?.checkpoint;
        const here =
          cp !== undefined && report.groupIds.includes(open?.groupId ?? "");
        return (
          <section
            key={report.groupIds.join("|")}
            aria-label={listed(report.groupIds)}
            className="space-y-6"
          >
            <h2 className="text-xl font-semibold">{listed(report.groupIds)}</h2>
            {measuredAgainst(report) === null ? null : (
              <p className="font-medium">{measuredAgainst(report)}</p>
            )}
            <WhereToday
              positions={data.positions.filter((p) =>
                report.groupIds.includes(p.groupId),
              )}
              gap={report.gapToday}
              jitter={report.jitter}
              against={report.against}
            />
            <ParityTable
              report={report}
              open={open}
              onSeeOptions={(cell, button) => {
                opener.current = button;
                setDone("");
                setOpen(cell);
              }}
            />
            {here && open && cp ? (
              <CatchUpOptions
                courseId={courseId}
                courseTitle={courseTitle}
                groupId={open.groupId}
                checkpoint={cp}
                onStored={(text) => {
                  setOpen(null);
                  setDone(text);
                  said.current?.focus();
                }}
                onClose={() => {
                  setOpen(null);
                  opener.current?.focus();
                }}
              />
            ) : null}
            <TeacherLedMissed missed={report.teacherLedMissed} />
          </section>
        );
      })}
    </div>
  );
}

/**
 * Parity for one course's plan (spec 10.7): for each set of groups that share
 * it, where each group is today and the gap, the slack before each checkpoint
 * in words, the teacher-led lessons missed, and catch-up options for a group
 * that is short, each previewed before anything is stored. 11D, alone on the
 * IGCSE plan, is compared with the department's assessment dates instead
 * (spec 10.6): one column, one row per dated assessment.
 */
export function ParityScreen() {
  const { courseId = "" } = useParams();
  const courses = useCourses();
  const parity = useParity(courseId);
  const course = courses.data?.find((c) => c.id === courseId);
  const title = course?.title ?? courseId;
  return (
    <section aria-labelledby="parity-title" className="space-y-6">
      <h1 id="parity-title" className="text-2xl font-semibold">
        Parity: {title}
      </h1>
      <p className="text-muted-foreground">
        Slack is how many spare lessons a group has before a checkpoint, or how
        many lessons it is short.
      </p>
      {parity.error ? (
        <ErrorState
          message={`Parity could not be worked out: ${parity.error.message}`}
        />
      ) : !parity.data ? (
        <Loading what="parity" />
      ) : (
        <Reports
          courseId={courseId}
          courseTitle={title}
          data={parity.data}
          tracks={course ? tracksSentence(course.groups) : null}
        />
      )}
    </section>
  );
}

/** /parity: the courses, each with a link to its parity when it has a plan. */
export function ParityCourses() {
  const courses = useCourses();
  return (
    <section aria-labelledby="parity-courses-title">
      <h1 id="parity-courses-title" className="text-2xl font-semibold">
        Parity
      </h1>
      {courses.error ? (
        <div className="mt-6">
          <ErrorState message="The courses could not be loaded." />
        </div>
      ) : !courses.data ? (
        <div className="mt-6">
          <Loading what="the courses" />
        </div>
      ) : (
        <ul className="mt-6 space-y-2">
          {courses.data.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1"
            >
              <span className="font-medium">{c.title}</span>
              {c.hasPlan ? (
                <Link to={`/parity/${c.id}`} className="text-link underline">
                  Open parity
                  <span className="sr-only"> for {c.title}</span>
                </Link>
              ) : (
                <span className="text-muted-foreground">No plan yet.</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
