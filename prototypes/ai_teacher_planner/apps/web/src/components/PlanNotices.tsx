import type { SlotKey } from "@planner/domain";
import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router";
import {
  type CourseRow,
  type PlanStatusData,
  useBoardSlots,
  useCourses,
  usePlanStatuses,
  usePositions,
  useUndoPlan,
} from "../api/queries.ts";
import { NEEDS_DECISION } from "../lib/plan-words.ts";
import { CoverChoicesDialog } from "./CoverChoices.tsx";
import { ProposeButton } from "./ProposalDialog.tsx";
import { Button } from "./ui/button.tsx";

export const ACCEPTED = "Plan accepted.";
/** Why a plan is out of date, in words that fit an absence or a cancellation as well as the calendar or the scheme. */
export const OUT_OF_DATE =
  "something changed after this plan was accepted (the calendar or the timetable, a cancellation or your absence, the scheme or where the groups are). Nothing moves until you accept a new plan.";
export const STATUS_FAILED = "Could not load the plan status.";
/** What an undo did: the choices it put back are named only when there were some (a re-plan stores none). */
export const undone = (label: string, restored: number) =>
  restored === 0
    ? `Undid: ${label}. It stays in the plan's history; cancelled lessons and what you logged are kept.`
    : `Undid: ${label}. It stays in the plan's history; ${restored === 1 ? "the choice it stored is" : `the ${restored} choices it stored are`} taken back, and cancelled lessons and what you logged are kept.`;

export const NO_PLAN_TITLE = "No plan yet";
export const SAY_WHERE = "Say where each group is first";

/** What a course without a plan needs next: her positions, or the first plan itself. */
export function noPlanKind(
  groups: readonly { id: string }[],
  positions: readonly { groupId: string }[],
): "positions" | "make" {
  return groups.every((g) => positions.some((p) => p.groupId === g.id))
    ? "make"
    : "positions";
}

/**
 * A line that says what just happened and takes the focus, so the keyboard
 * lands on the result even when the button that did it has gone.
 */
export function useAnnounce(): {
  ref: RefObject<HTMLParagraphElement | null>;
  text: string | null;
  say: (text: string, opts?: { focus?: boolean }) => void;
} {
  const ref = useRef<HTMLParagraphElement>(null);
  const [said, setSaid] = useState<{
    text: string;
    focus: boolean;
    n: number;
  } | null>(null);
  useEffect(() => {
    if (said?.focus) ref.current?.focus();
  }, [said]);
  const say = useCallback(
    (text: string, opts: { focus?: boolean } = {}) =>
      setSaid((s) => ({ text, focus: opts.focus ?? true, n: (s?.n ?? 0) + 1 })),
    [],
  );
  return { ref, text: said?.text ?? null, say };
}

/**
 * The status line itself. It is always in the page (a live region announces
 * only what changes inside it); it is a status only while it says something,
 * so a page with nothing to say has no empty status.
 */
export function StatusLine({
  announce,
  fallback = null,
  className = "",
}: {
  announce: {
    ref: RefObject<HTMLParagraphElement | null>;
    text: string | null;
  };
  /** Said when nothing has happened yet, such as a status that could not be loaded. */
  fallback?: string | null;
  className?: string;
}) {
  const text = announce.text ?? fallback;
  return (
    <p
      ref={announce.ref}
      tabIndex={-1}
      aria-live="polite"
      role={text ? "status" : undefined}
      className={`rounded-sm focus:outline-2 focus:outline-offset-2 focus:outline-foreground ${className}`}
    >
      {text}
    </p>
  );
}

/** Each course that has an accepted plan, with its status once loaded, and whether any status failed to load. */
export function usePlans(only?: string): {
  plans: { course: CourseRow; status: PlanStatusData | undefined }[];
  failed: boolean;
} {
  const courses = useCourses();
  const withPlan = (courses.data ?? []).filter(
    (c) => c.hasPlan && (only === undefined || c.id === only),
  );
  const statuses = usePlanStatuses(withPlan.map((c) => c.id));
  return {
    plans: withPlan.map((course, i) => ({ course, status: statuses[i]?.data })),
    failed: courses.isError || statuses.some((s) => s.isError),
  };
}

/** "5 lessons are marked Needs a decision." */
export const strandedSentence = (n: number) =>
  n === 1
    ? `1 lesson is marked ${NEEDS_DECISION}.`
    : `${n} lessons are marked ${NEEDS_DECISION}.`;

/** The slots of every plan's stranded lessons: the board marks their cards. */
export function strandedSlotsOf(
  statuses: readonly (Pick<PlanStatusData, "stranded"> | undefined)[],
): Set<SlotKey> {
  return new Set(
    statuses.flatMap((s) =>
      (s?.stranded ?? []).flatMap((p) =>
        p.slotKey === null ? [] : [p.slotKey],
      ),
    ),
  );
}

/** The slots of the lessons that need a decision, in every plan; the same set until they change. */
export function useStrandedSlots(): ReadonlySet<SlotKey> {
  const { plans } = usePlans();
  const keys = [...strandedSlotsOf(plans.map((p) => p.status))]
    .sort()
    .join("\n");
  return useMemo(() => new Set(keys === "" ? [] : keys.split("\n")), [keys]);
}

/** The stranded lessons that sit on cover slots: her cover choices decide them. */
function useOnCover(stranded: PlanStatusData["stranded"]) {
  const dates = stranded
    .flatMap((p) => (p.slotKey === null ? [] : [p.slotKey.split("|")[1] ?? ""]))
    .sort();
  const slots = useBoardSlots(dates[0] ?? null, dates.at(-1) ?? null);
  const cover = new Set(
    (slots.data ?? []).filter((s) => s.status === "cover").map((s) => s.key),
  );
  return stranded.filter((p) => p.slotKey !== null && cover.has(p.slotKey));
}

/** "1 lesson no longer has a lesson slot." */
const withoutSlotSentence = (n: number) =>
  n === 1
    ? "1 lesson no longer has a lesson slot."
    : `${n} lessons no longer have a lesson slot.`;

/** The button that reopens her cover choices for the lessons that had cover, and the dialog it opens. */
function ChooseCover({
  course,
  status,
  lessons,
  onDone,
}: {
  course: CourseRow;
  status: PlanStatusData;
  lessons: PlanStatusData["stranded"];
  onDone: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={button} type="button" onClick={() => setOpen(true)}>
        Choose what each class did
      </Button>
      {open ? (
        <CoverChoicesDialog
          course={course}
          status={status}
          lessons={lessons}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
          onDone={(text) => {
            setOpen(false);
            onDone(text);
          }}
        />
      ) : null}
    </>
  );
}

function OutOfDate({
  course,
  status,
  onAccepted,
  onDone,
}: {
  course: CourseRow;
  status: PlanStatusData;
  onAccepted: (label: string) => void;
  /** After her cover choices are stored, with what to say. */
  onDone: (text: string) => void;
}) {
  const id = useId();
  /** Head lessons and assessments whose slot is gone: they have no cell on the board. */
  const withoutSlot = status.withoutSlot.length;
  const stranded = status.stranded;
  const onCover = useOnCover(stranded);
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-l-4 border-border border-l-danger bg-card p-4"
    >
      <h2 id={id} className="text-lg font-semibold">
        The plan is out of date
      </h2>
      <p className="mt-1">
        {course.title}: {OUT_OF_DATE}
      </p>
      {stranded.length > 0 ? (
        <p className="mt-1 font-medium">{strandedSentence(stranded.length)}</p>
      ) : null}
      {withoutSlot > 0 ? (
        <p className="mt-1 font-medium">{withoutSlotSentence(withoutSlot)}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-3">
        <ProposeButton courseId={course.id} onAccepted={onAccepted}>
          See what changes
        </ProposeButton>
        {onCover.length > 0 ? (
          <ChooseCover
            course={course}
            status={status}
            lessons={onCover}
            onDone={onDone}
          />
        ) : null}
      </div>
    </section>
  );
}

/** A course with no accepted plan: the first plan is made here once her positions are saved. */
function NoPlan({
  course,
  onAccepted,
}: {
  course: CourseRow;
  onAccepted: (label: string) => void;
}) {
  const id = useId();
  const positions = usePositions(course.id, true);
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-l-4 border-border bg-card p-4"
    >
      <h2 id={id} className="text-lg font-semibold">
        {NO_PLAN_TITLE}
      </h2>
      {positions.data === undefined ? (
        <p className="mt-1 text-muted-foreground">
          {positions.isError
            ? "The positions could not be loaded."
            : "Looking for the positions..."}
        </p>
      ) : noPlanKind(course.groups, positions.data) === "make" ? (
        <>
          <p className="mt-1">
            {course.title} has no accepted plan. The planner will propose one
            from where each group is; nothing changes until you accept it.
          </p>
          <div className="mt-3">
            <ProposeButton courseId={course.id} onAccepted={onAccepted}>
              Make the plan
            </ProposeButton>
          </div>
        </>
      ) : (
        <p className="mt-1">
          <Link to="/setup/groups" className="text-link underline">
            {SAY_WHERE}
          </Link>
          , then come back here to make the plan.
        </p>
      )}
    </section>
  );
}

function UndoButton({
  course,
  headId,
  label,
  onUndone,
}: {
  course: CourseRow;
  /** The head she sees: undo takes back that revision only. */
  headId: string;
  /** The head's label: what undo takes back. */
  label: string;
  onUndone: (label: string, restored: number) => void;
}) {
  const undo = useUndoPlan(course.id);
  return (
    <>
      <Button
        type="button"
        disabled={undo.isPending}
        onClick={() =>
          undo.mutate(headId, {
            onSuccess: (data) => onUndone(label, data.restored),
          })
        }
      >
        Undo last change
        {/* a reader hears which plan it takes back */}
        <span className="sr-only"> to {course.title}</span>
      </Button>
      {undo.error ? (
        <p role="alert" className="text-danger">
          {undo.error.message}
        </p>
      ) : null}
    </>
  );
}

/**
 * Where a screen shows its plans' state: "Undo last change" (the board),
 * "The plan is out of date" with "See what changes" for each course a new plan
 * would change, how many of its lessons need a decision and, for those that
 * had cover, "Choose what each class did", and one status line that says what an accept or an undo did
 * and takes the focus, since the button that did it is gone by then. If a
 * plan's status cannot be loaded, the line says so instead of showing nothing.
 */
export function PlanArea({
  only,
  withUndo = false,
}: {
  /** One course only (the scheme screen); every course when absent. */
  only?: string;
  withUndo?: boolean;
}) {
  const announce = useAnnounce();
  const courses = useCourses();
  const { plans, failed } = usePlans(only);
  const stale = plans.filter((p) => p.status?.head && !p.status.upToDate);
  // only the scheme screen (one course) says "No plan yet"; the board and Today stay quiet
  const planless =
    only === undefined
      ? []
      : (courses.data ?? []).filter((c) => c.id === only && !c.hasPlan);
  const undoable = plans.filter((p) => p.status?.canUndo && p.status.head);
  const accepted = () => announce.say(ACCEPTED);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {withUndo
          ? undoable.map((p) =>
              p.status?.head ? (
                <UndoButton
                  key={p.course.id}
                  course={p.course}
                  headId={p.status.head.id}
                  label={p.status.head.label}
                  onUndone={(label, restored) =>
                    announce.say(undone(label, restored))
                  }
                />
              ) : null,
            )
          : null}
        <StatusLine
          announce={announce}
          fallback={failed ? STATUS_FAILED : null}
          className={failed && !announce.text ? "text-danger" : ""}
        />
      </div>
      {planless.map((c) => (
        <NoPlan key={c.id} course={c} onAccepted={accepted} />
      ))}
      {stale.map((p) =>
        p.status ? (
          <OutOfDate
            key={p.course.id}
            course={p.course}
            status={p.status}
            onAccepted={accepted}
            onDone={(text) => announce.say(text)}
          />
        ) : null,
      )}
    </div>
  );
}
