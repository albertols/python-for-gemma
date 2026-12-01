import { isIsoDate } from "@planner/domain";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.ts";
import {
  type ChangeBody,
  type HlHelperData,
  useCourses,
  useHlHelper,
} from "../../api/queries.ts";
import {
  ChangeFlowView,
  outcomeSentence,
  useChangeFlow,
} from "../../components/ChangePreviewPanel.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { FortnightFill, type SlotChoice } from "./FortnightFill.tsx";
import {
  finishByChange,
  flagSentence,
  insteadSentence,
  slotPinChange,
} from "./hl-helper-model.ts";
import { Paper3Card, RunwayCard } from "./RunwayCard.tsx";
import { TeachableList } from "./TeachableList.tsx";

export const NOT_REPLANNED_HL =
  "This reads today's plan, which includes changes you have not yet re-planned.";

/** What she has open: a topic chosen for a slot, or "Finish by…" on a topic. */
type Open =
  | ({ kind: "slot" } & SlotChoice)
  | { kind: "finish"; itemId: string; lessonId: string; date: string };

/** The hl-prerequisite flags on today's plan, each with what could be taught in that lesson instead. */
function Flags({ data }: { data: HlHelperData }) {
  return (
    <section aria-label="Flags" className="space-y-2">
      <h2 className="text-xl font-semibold">Flags</h2>
      {data.conflicts.length === 0 ? (
        <p>No lesson is planned before what it needs.</p>
      ) : (
        <ul className="space-y-2">
          {data.conflicts.map((f) => (
            <li
              key={`${f.lessonId}|${f.prerequisiteItemId}`}
              className="rounded-md border-l-4 border-danger bg-muted p-3"
            >
              <p className="font-medium">
                {flagSentence(f, data.topics, data.titles, data.coreGroupId)}
              </p>
              <p className="mt-1">{insteadSentence(f.instead)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Helper({
  courseId,
  courseTitle,
  data,
}: {
  courseId: string;
  courseTitle: string;
  data: HlHelperData;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState("");
  const opener = useRef<HTMLElement | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const change: ChangeBody | null =
    open === null
      ? null
      : open.kind === "slot"
        ? slotPinChange(courseId, data.hlGroupId, open.slotKey, open.lessonId)
        : isIsoDate(open.date)
          ? finishByChange(
              courseId,
              data.hlGroupId,
              open.itemId,
              open.lessonId,
              open.date,
            )
          : null;
  const flow = useChangeFlow(change, (mode, result) => {
    setOpen(null);
    setDone(outcomeSentence(mode, result));
    said.current?.focus();
  });
  const close = () => {
    setOpen(null);
    flow.reset();
    opener.current?.focus();
  };
  const preview = (idle: string) => (
    <ChangeFlowView
      flow={flow}
      decideLater={false}
      idle={idle}
      titleOf={() => courseTitle}
      onCancel={close}
    />
  );
  return (
    <div className="space-y-8">
      {data.upToDate ? null : (
        <p className="rounded-md border-l-4 border-border bg-muted p-3 font-medium">
          {NOT_REPLANNED_HL}
        </p>
      )}
      <p ref={said} role="status" tabIndex={-1} className="font-medium">
        {done}
      </p>
      <RunwayCard runway={data.runway} hlGroupId={data.hlGroupId} />
      <TeachableList
        data={data}
        finish={{
          open:
            open?.kind === "finish"
              ? { itemId: open.itemId, date: open.date }
              : null,
          onOpen: (topic, el) => {
            if (topic.lastLessonId === null) return;
            opener.current = el;
            setDone("");
            flow.reset();
            setOpen({
              kind: "finish",
              itemId: topic.itemId,
              lessonId: topic.lastLessonId,
              date: topic.finishBy ?? "",
            });
          },
          onDate: (date) =>
            setOpen((o) => (o?.kind === "finish" ? { ...o, date } : o)),
          preview: preview("Choose a date to see what it would change."),
        }}
      />
      <FortnightFill
        lessons={data.nextFortnight}
        hlGroupId={data.hlGroupId}
        chosen={open?.kind === "slot" ? open : null}
        onChoose={(choice, el) => {
          opener.current = el;
          setDone("");
          flow.reset();
          setOpen({ kind: "slot", ...choice });
        }}
        preview={preview("Choose a topic to see what it would change.")}
      />
      <Paper3Card paper3={data.paper3} hlGroupId={data.hlGroupId} />
      <Flags data={data} />
    </div>
  );
}

/** Why there is no helper to show: no plan yet, no HL group, or an error. */
function NoHelper({ error }: { error: Error }) {
  if (error instanceof ApiError && error.status === 409)
    return (
      <EmptyState title="There is no plan yet">
        The HL helper reads the course's accepted plan. Tell the planner where
        each group is in{" "}
        <Link to="/setup/groups" className="text-link underline">
          Setup: Groups and courses
        </Link>{" "}
        and accept a plan first.
      </EmptyState>
    );
  if (error instanceof ApiError && error.status === 404)
    return <EmptyState title="No HL helper here">{error.message}</EmptyState>;
  return (
    <ErrorState
      message={`The HL helper could not be worked out: ${error.message}`}
    />
  );
}

/**
 * The HL helper for one course (spec 10.10): "What can I teach IB H next?"
 * The runway for the next fortnight, what is teachable now and why, what
 * unlocks later and when, what is blocked, the next fortnight's lessons with
 * alternatives (choosing one previews a slot pin), "Finish by…" deadlines,
 * the Paper 3 mock and the flags. Nothing is stored before she applies a
 * preview.
 */
export function HlHelperScreen() {
  const { courseId = "" } = useParams();
  const courses = useCourses();
  const helper = useHlHelper(courseId);
  const title = courses.data?.find((c) => c.id === courseId)?.title ?? courseId;
  return (
    <section aria-labelledby="hl-title" className="space-y-6">
      <h1 id="hl-title" className="text-2xl font-semibold">
        HL helper: {title}
      </h1>
      <p className="text-muted-foreground">
        What can be taught in the HL lessons next, read from today's plan.
      </p>
      {helper.error ? (
        <NoHelper error={helper.error} />
      ) : !helper.data ? (
        <Loading what="the HL helper" />
      ) : (
        <Helper courseId={courseId} courseTitle={title} data={helper.data} />
      )}
    </section>
  );
}

/** /hl: the courses with an HL group, each with a link to its helper when it has a plan. */
export function HlCourses() {
  const courses = useCourses();
  const withHl = courses.data?.filter((c) =>
    c.groups.some((g) => g.track === "hl"),
  );
  return (
    <section aria-labelledby="hl-courses-title">
      <h1 id="hl-courses-title" className="text-2xl font-semibold">
        HL helper
      </h1>
      <div className="mt-6">
        {courses.error ? (
          <ErrorState message="The courses could not be loaded." />
        ) : !withHl ? (
          <Loading what="the courses" />
        ) : withHl.length === 0 ? (
          <EmptyState title="No course has an HL group">
            The HL helper is for a course taught to a core group and an HL
            group.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {withHl.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-1"
              >
                <span className="font-medium">{c.title}</span>
                {c.hasPlan ? (
                  <Link to={`/hl/${c.id}`} className="text-link underline">
                    Open the HL helper
                    <span className="sr-only"> for {c.title}</span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">No plan yet.</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
