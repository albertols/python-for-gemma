import { type Group, reportsFor } from "@planner/domain";
import { useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.ts";
import {
  useAssessments,
  useCourses,
  useRecordCheckIn,
  useRecordSitting,
  useTerms,
  useToday,
} from "../../api/queries.ts";
import { ErrorState, Loading } from "../../components/ui/states.tsx";
import { AssessmentTable, type TableGroup } from "./AssessmentTable.tsx";
import type { AssessmentEntryData, SittingBox } from "./assessments-model.ts";
import { ReportsPanel } from "./ReportsPanel.tsx";
import { WarningsPanel } from "./WarningsPanel.tsx";

/** Said when a course's plan is behind the lessons: the dates are where a re-plan would put them. */
export const NOT_REPLANNED =
  "This counts the lessons you have not yet re-planned.";

/**
 * Every group's assessments on one screen (spec scenario 11, Task 6.6): a row
 * for each week, a column for each group, the warnings as sentences, and the
 * report dates and parents' evenings. "Sat" on a past assessment stores
 * whether the group sat it; nothing in the plan moves.
 */
export function AssessmentsScreen() {
  const assessments = useAssessments();
  const courses = useCourses();
  const terms = useTerms();
  const today = useToday();
  const sitting = useRecordSitting();
  const checkIn = useRecordCheckIn();
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");

  const answer = (e: AssessmentEntryData, box: SittingBox, sat: boolean) => {
    setSaid("");
    setProblem("");
    const done = () =>
      setSaid(`Saved: ${e.groupId} ${sat ? "sat" : "did not sit"} ${e.title}.`);
    const failed = (err: unknown) =>
      setProblem(
        err instanceof ApiError
          ? err.message
          : "That could not be saved. Try again.",
      );
    if (box.kind === "sitting")
      sitting.mutate(
        { courseId: e.courseId, itemId: e.itemId, groupId: e.groupId, sat },
        { onSuccess: done, onError: failed },
      );
    else if (box.kind === "check-in" && sat)
      checkIn.mutate(
        {
          entries: [
            {
              groupId: e.groupId,
              lessonId: e.itemId,
              outcome: "taught",
              note: null,
            },
          ],
        },
        { onSuccess: done, onError: failed },
      );
  };

  const err = assessments.error ?? courses.error ?? terms.error ?? today.error;
  const data = assessments.data;
  const loaded = data && courses.data && terms.data && today.data;
  const groups: TableGroup[] = !data
    ? []
    : data.courses.flatMap((c) =>
        c.groupIds.map((id) => ({
          id,
          colour: courses.data
            ?.find((x) => x.id === c.courseId)
            ?.groups.find((g) => g.id === id)?.colour,
          courseTitle: c.title,
          hasPlan: c.hasPlan,
        })),
      );
  const titleOf = (groupId: string, itemId: string) =>
    data?.entries.find((e) => e.groupId === groupId && e.itemId === itemId)
      ?.title ?? itemId;
  const mine = (courses.data ?? []).flatMap((c) => c.groups) as Group[];
  const old = data?.courses.filter((c) => c.hasPlan && !c.upToDate) ?? [];
  return (
    <section aria-labelledby="assessments-title" className="space-y-6">
      <h1 id="assessments-title" className="text-2xl font-semibold">
        Assessments
      </h1>
      <p className="text-muted-foreground">
        Every group's assessments by week, with the warnings you plan by, and
        the report dates. See{" "}
        <Link to="/coverage" className="text-link underline">
          Coverage
        </Link>{" "}
        for what each assessment covers.
      </p>
      {err ? (
        <ErrorState
          message={`The assessments could not be loaded: ${err.message}`}
        />
      ) : !loaded ? (
        <Loading what="the assessments" />
      ) : (
        <>
          <div aria-live="polite" className="min-h-6">
            {said ? <p role="status">{said}</p> : null}
            {problem ? (
              <p role="alert" className="font-medium text-danger">
                {problem}
              </p>
            ) : null}
          </div>
          {old.length === 0 ? null : (
            <p className="rounded-md border-l-4 border-border bg-muted p-3">
              {old.map((c) => c.title).join(" and ")}: {NOT_REPLANNED} Dates are
              where a re-plan would put them.
            </p>
          )}
          <WarningsPanel data={data} names={{ titleOf }} />
          <AssessmentTable
            data={data}
            groups={groups}
            terms={terms.data}
            today={today.data.date}
            busy={sitting.isPending || checkIn.isPending}
            onAnswer={answer}
          />
          <ReportsPanel
            windows={reportsFor(data.reportWindows, mine)}
            evenings={data.parentsEvenings.filter(
              (e) =>
                e.yearGroup === null ||
                mine.some((g) => g.yearGroup === e.yearGroup),
            )}
            today={today.data.date}
          />
        </>
      )}
    </section>
  );
}
