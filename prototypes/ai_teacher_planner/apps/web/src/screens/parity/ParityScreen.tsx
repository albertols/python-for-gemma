import {
  type LessonId,
  type ParityReport,
  type Placement,
  parseLessonId,
  type SlotKey,
} from "@planner/domain";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import {
  type ParityData,
  useConfig,
  useCourses,
  useParity,
  usePlanStatuses,
  useScheme,
} from "../../api/queries.ts";
import { type LessonNames, namesFrom } from "../../components/ProposalDiff.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { fullDay } from "../../lib/dates.ts";
import { CatchUpOptions } from "./CatchUpOptions.tsx";
import {
  gapSentence,
  jitterSentence,
  type OpenCell,
  ParityTable,
} from "./ParityTable.tsx";

export const NOT_REPLANNED =
  "This counts the lessons you have not yet re-planned";
export const COVER_WORK = "The class covered these with cover work.";

/** What a placement needs to say which lesson comes next (the API's placements, or the engine's). */
type PlannedLesson = Pick<
  Placement,
  "groupId" | "lessonId" | "slotKey" | "state" | "mergedInto"
>;

const slotDate = (key: SlotKey) => key.split("|")[1] ?? "";
const slotPeriod = (key: SlotKey) => Number(key.split("|")[2] ?? 0);

/** Each group's next lesson in the plan, from today on: a lesson or an extra, never a spare lesson. */
export function nextLessons(
  placements: readonly PlannedLesson[],
  groupIds: readonly string[],
  today: string,
): Map<string, { lessonId: LessonId; slotKey: SlotKey }> {
  const out = new Map<string, { lessonId: LessonId; slotKey: SlotKey }>();
  const ahead = placements
    .filter(
      (p): p is PlannedLesson & { slotKey: SlotKey } =>
        p.slotKey !== null &&
        p.state === "planned" &&
        p.mergedInto === null &&
        slotDate(p.slotKey) >= today &&
        ["lesson", "extra"].includes(parseLessonId(p.lessonId).kind),
    )
    .sort(
      (a, b) =>
        slotDate(a.slotKey).localeCompare(slotDate(b.slotKey)) ||
        slotPeriod(a.slotKey) - slotPeriod(b.slotKey),
    );
  for (const g of groupIds) {
    const next = ahead.find((p) => p.groupId === g);
    if (next) out.set(g, { lessonId: next.lessonId, slotKey: next.slotKey });
  }
  return out;
}

/** "13 1, 13 3 and 13 5". */
const listed = (ids: readonly string[]) =>
  ids.length < 2
    ? (ids[0] ?? "")
    : `${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}`;

/** Where each group is today, the gap in lessons, and the line that explains jitter. */
function Today({
  report,
  placements,
  names,
  today,
}: {
  report: ParityReport;
  placements: readonly PlannedLesson[];
  names: LessonNames;
  today: string;
}) {
  const next = nextLessons(placements, report.groupIds, today);
  return (
    <section aria-label="Where each group is today" className="space-y-2">
      <h3 className="text-lg font-semibold">Where each group is today</h3>
      <ul className="list-disc pl-5">
        {report.groupIds.map((g) => {
          const n = next.get(g);
          return (
            <li key={g}>
              {n
                ? `${g}: next is ${names.lesson(g, n.lessonId)}, ${fullDay(slotDate(n.slotKey))}, period ${slotPeriod(n.slotKey)}`
                : `${g}: no lesson left to teach in the plan`}
            </li>
          );
        })}
      </ul>
      <p className="font-medium">{gapSentence(report.gapToday)}</p>
      <p className="text-muted-foreground">{jitterSentence(report.jitter)}.</p>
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
                {`${m.groupId}, ${m.unit}: ${m.lessons === 1 ? "1 lesson" : `${m.lessons} lessons`}`}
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
}: {
  courseId: string;
  courseTitle: string;
  data: ParityData;
}) {
  const config = useConfig();
  const [status] = usePlanStatuses([courseId]);
  const scheme = useScheme(courseId, true);
  const names = namesFrom(
    scheme.data?.items ?? [],
    scheme.data?.overrides ?? [],
  );
  const placements = status?.data?.head?.snapshot.placements ?? [];
  const today = config.data?.today ?? "";
  const [open, setOpen] = useState<OpenCell | null>(null);
  const [done, setDone] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  const said = useRef<HTMLParagraphElement>(null);

  if (data.revisionId === null)
    return (
      <EmptyState title="There is no plan yet">
        Parity compares the groups of an accepted plan. Tell the planner where
        each group is in Setup and accept a plan first.
      </EmptyState>
    );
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
            <Today
              report={report}
              placements={placements}
              names={names}
              today={today}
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
 * that is short, each previewed before anything is stored.
 */
export function ParityScreen() {
  const { courseId = "" } = useParams();
  const courses = useCourses();
  const parity = useParity(courseId);
  const title = courses.data?.find((c) => c.id === courseId)?.title ?? courseId;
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
        <Reports courseId={courseId} courseTitle={title} data={parity.data} />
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
