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
import { Checks, isQuiet, QuietChecks } from "./Checks.tsx";
import { ComingUp } from "./ComingUp.tsx";
import type { FinishByProps } from "./FinishBy.tsx";
import { type CardOpen, FortnightCards } from "./FortnightCards.tsx";
import {
  alsoReady,
  finishByChange,
  lessonCards,
  slotPinsChange,
  unchooseChange,
} from "./hl-helper-model.ts";
import { StatusLine } from "./StatusLine.tsx";

export const NOT_REPLANNED_HL =
  "This reads today's plan, which includes changes you have not yet re-planned.";

/** What she has open: a choice for a slot, a choice taken back, or "Set a finish date" on a topic. */
type Open =
  | CardOpen
  | { kind: "finish"; itemId: string; lessonId: string; date: string };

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
  const [panel, setPanel] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const opener = useRef<HTMLElement | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const change: ChangeBody | null =
    open === null
      ? null
      : open.kind === "slot"
        ? slotPinsChange(courseId, data.hlGroupId, open.pins, open.replacing)
        : open.kind === "back"
          ? unchooseChange(courseId, open.pinIds)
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
    setPanel(null);
    setDone(outcomeSentence(mode, result));
    said.current?.focus();
  });
  const close = () => {
    setOpen(null);
    setPanel(null);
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
  const cards = lessonCards(data.nextFortnight, data.coreGroupId);
  const finish: FinishByProps = {
    open:
      open?.kind === "finish" ? { itemId: open.itemId, date: open.date } : null,
    onOpen: (topic, el) => {
      if (topic.lastLessonId === null) return;
      opener.current = el;
      setDone("");
      flow.reset();
      setPanel(null);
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
  };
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
      <StatusLine runway={data.runway} hlGroupId={data.hlGroupId} />
      <Checks data={data} finish={finish} />
      <FortnightCards
        cards={cards}
        hlGroupId={data.hlGroupId}
        panel={panel}
        open={open?.kind === "finish" ? null : open}
        onToggle={(slotKey, el) => {
          opener.current = el;
          setDone("");
          flow.reset();
          setOpen(null);
          setPanel((p) => (p === slotKey ? null : slotKey));
        }}
        onUse={(choice) => {
          setDone("");
          flow.reset();
          setOpen({ kind: "slot", ...choice });
        }}
        onBack={(slotKey) => {
          const pinIds =
            cards.find((c) => c.slotKey === slotKey)?.chosenPinIds ?? [];
          setDone("");
          flow.reset();
          setOpen({ kind: "back", slotKey, pinIds });
        }}
        preview={preview("Choose a topic to see what it would change.")}
        also={alsoReady(data.now?.teachable, cards)}
      />
      <ComingUp data={data} finish={finish} />
      {isQuiet(data) ? <QuietChecks /> : null}
    </div>
  );
}

/** Why there is no helper to show: no plan yet, no HL group, or an error. */
function NoHelper({ error, courseId }: { error: Error; courseId: string }) {
  if (error instanceof ApiError && error.status === 409)
    return (
      <EmptyState title="There is no plan yet">
        The HL helper reads the course's accepted plan. Make the plan on{" "}
        <Link to={`/scheme/${courseId}`} className="text-link underline">
          Scheme of work
        </Link>
        : it asks where each group is first if it needs to.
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
 * The runway as one line, what needs her attention (only when something
 * does), the next fortnight as lesson cards with "Change", and a timeline of
 * what unlocks later with "Set a finish date". Nothing is stored before she
 * applies a preview.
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
        <NoHelper error={helper.error} courseId={courseId} />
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
