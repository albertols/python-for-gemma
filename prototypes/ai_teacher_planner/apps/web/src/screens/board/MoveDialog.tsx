import {
  type GroupId,
  type IsoDate,
  type LessonId,
  outOfOrder,
  outOfOrderAhead,
  type SlotKey,
} from "@planner/domain";
import {
  createContext,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  type MoveTargetData,
  useCourses,
  useMoveTargets,
  usePlanInputs,
  useTimetable,
} from "../../api/queries.ts";
import {
  ChangeFlowView,
  useChangeFlow,
} from "../../components/ChangePreviewPanel.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Loading } from "../../components/ui/states.tsx";
import { fullDay } from "../../lib/dates.ts";
import {
  groupByWeek,
  MOVE_LABEL,
  moveBody,
  moveStep,
  optionWords,
  outOfOrderAheadSentence,
  outOfOrderSentence,
} from "./move-model.ts";

/** A lesson on the board "Move to…" starts from. */
export interface MoveRequest {
  groupId: GroupId;
  /** The first lesson of a card; a merged pair moves as its first (`moveChange`). */
  lessonId: LessonId;
  /** The card's title, until the planner names the lesson. */
  title: string;
  /** Why it cannot move, as far as the board can tell without asking; null when it may. */
  unavailable: string | null;
  /** A drop chose this slot already: the dialog opens on its preview (when the planner still lets it be chosen). */
  toSlotKey?: SlotKey;
}

/** Where a lesson went, for the board to show it. */
export interface MovedLesson {
  groupId: GroupId;
  lessonId: LessonId;
  slotKey: SlotKey;
}

/**
 * How a lesson on the board opens "Move to…" for itself. The board provides
 * it, with today's date (for the menu's own checks); without it (Today, a
 * picture, a test) a lesson has no Move action.
 */
export const OpenMoveLesson = createContext<{
  today: IsoDate;
  open: (request: MoveRequest, returnTo: HTMLElement | null) => void;
} | null>(null);

/**
 * What a pointer drag knows, for the slots to show: the lesson being carried,
 * where the planner says it may go (its answer arrives a moment after the
 * pick-up), and today's date (history does not react).
 */
export const DragTargets = createContext<{
  lesson: { groupId: GroupId; lessonId: LessonId } | null;
  /** Null until the planner has answered. */
  targets: ReadonlyMap<SlotKey, MoveTargetData> | null;
  today: IsoDate;
} | null>(null);

const PLAIN = "rounded-md px-2 py-1";

/**
 * The slots a lesson can go to, as a listbox with a labelled group for each
 * week. The arrow keys move the active option, Enter or Space chooses it. A
 * slot that cannot take the lesson stays in the list with its reason, so the
 * keys and a reader both meet it.
 */
function TargetList({
  targets,
  onChoose,
}: {
  targets: readonly MoveTargetData[];
  onChoose: (target: MoveTargetData) => void;
}) {
  const ids = useId();
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      targets.findIndex((t) => t.allowed),
    ),
  );
  useEffect(() => {
    box.current?.focus();
  }, []);
  useEffect(() => {
    document
      .getElementById(`${ids}-${active}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active, ids]);
  const onKeyDown = (e: KeyboardEvent) => {
    const next = moveStep(active, e.key, targets.length);
    if (next !== null) {
      e.preventDefault();
      setActive(next);
      return;
    }
    const here = targets[active];
    if ((e.key === "Enter" || e.key === " ") && here) {
      e.preventDefault();
      if (here.allowed) onChoose(here);
    }
  };
  let index = 0;
  return (
    <div
      ref={box}
      role="listbox"
      tabIndex={0}
      aria-label="Where this lesson can go"
      aria-activedescendant={`${ids}-${active}`}
      onKeyDown={onKeyDown}
      className="max-h-[50vh] overflow-y-auto rounded-md border border-border p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      {groupByWeek(targets).map((week) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset is not allowed inside a listbox; the group is its labelled week
        <div key={week.label} role="group" aria-label={week.label}>
          <div aria-hidden="true" className="px-2 pt-2 text-sm font-semibold">
            {week.label}
          </div>
          {week.targets.map((t) => {
            const i = index++;
            const here = i === active;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox takes the keys (aria-activedescendant)
              <div
                key={t.slotKey}
                id={`${ids}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={here}
                aria-disabled={!t.allowed || undefined}
                aria-label={optionWords(t)}
                data-slot={t.slotKey}
                onClick={() => {
                  setActive(i);
                  if (t.allowed) onChoose(t);
                }}
                className={`${PLAIN} flex flex-wrap gap-x-3 ${t.allowed ? "cursor-pointer hover:bg-muted" : "text-muted-foreground"} ${here ? "bg-muted font-semibold outline-2 outline-foreground" : ""}`}
              >
                <span aria-hidden="true">
                  {fullDay(t.date)}, period {t.period}
                </span>
                <span aria-hidden="true">
                  {t.allowed
                    ? (t.holdsTitle ?? "free")
                    : `Not allowed: ${t.reason ?? ""}`}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** What choosing a slot would change, in the same dialog, and her one way to store it. */
function MovePreview({
  courseId,
  request,
  title,
  target,
  onBack,
  onCancel,
  onMoved,
}: {
  courseId: string;
  request: MoveRequest;
  title: string;
  target: MoveTargetData;
  onBack: () => void;
  onCancel: () => void;
  onMoved: (moved: MovedLesson) => void;
}) {
  const inputs = usePlanInputs(courseId, true);
  const courses = useCourses();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const change = inputs.data
    ? moveBody({
        courseId,
        groupId: request.groupId,
        lessonId: request.lessonId,
        toSlotKey: target.slotKey,
        pins: inputs.data.pins,
      })
    : null;
  const flow = useChangeFlow(change, () =>
    onMoved({
      groupId: request.groupId,
      lessonId: request.lessonId,
      slotKey: target.slotKey,
    }),
  );
  const candidate = flow.shown?.proposals.find(
    (p) => p.planId === courseId,
  )?.candidate;
  const itemTitle = new Map(
    (inputs.data?.items ?? []).map((i) => [i.id, i.title]),
  );
  const lates: string[] = [];
  if (candidate && inputs.data) {
    const { slots, items } = inputs.data;
    const name = (id: string) => itemTitle.get(id) ?? id;
    const find = (
      list: typeof outOfOrder,
      say: typeof outOfOrderSentence,
    ): void => {
      const sentence = say(
        title,
        list(candidate, slots, items, request.groupId, request.lessonId),
        name,
      );
      if (sentence) lates.push(sentence);
    };
    find(outOfOrder, outOfOrderSentence);
    find(outOfOrderAhead, outOfOrderAheadSentence);
  }
  return (
    <div className="space-y-3">
      <h3
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-none"
      >
        {`${title} to ${fullDay(target.date)}, period ${target.period}`}
      </h3>
      <Button type="button" onClick={onBack} disabled={flow.saving}>
        Choose another slot
      </Button>
      {lates.map((late) => (
        <p
          key={late}
          role="status"
          className="rounded-md border-l-4 border-foreground bg-muted p-3 font-medium"
        >
          {late}
        </p>
      ))}
      <ChangeFlowView
        flow={flow}
        idle="Working out what it would change..."
        titleOf={(planId) =>
          courses.data?.find((c) => c.id === planId)?.title ?? planId
        }
        onCancel={onCancel}
        decideLater={false}
      />
    </div>
  );
}

function MoveBody({
  request,
  onClose,
  onMoved,
}: {
  request: MoveRequest;
  onClose: () => void;
  onMoved: (moved: MovedLesson) => void;
}) {
  const timetable = useTimetable();
  const courseId =
    timetable.data?.groups.find((g) => g.id === request.groupId)?.courseId ??
    "";
  const asked = request.unavailable === null && courseId !== "";
  const targets = useMoveTargets(
    courseId,
    request.groupId,
    request.lessonId,
    asked,
  );
  // undefined: nothing chosen yet, so a drop's slot (if the planner allows it) is the choice
  const [picked, setPicked] = useState<MoveTargetData | null | undefined>(
    undefined,
  );
  const dropped = request.toSlotKey
    ? targets.data?.targets.find(
        (t) => t.slotKey === request.toSlotKey && t.allowed,
      )
    : undefined;
  const chosen = picked === undefined ? (dropped ?? null) : picked;
  const setChosen = setPicked;
  const close = (
    <Button type="button" onClick={onClose}>
      Close
    </Button>
  );
  const why = request.unavailable ?? targets.data?.reason ?? null;
  if (why !== null)
    return (
      <div className="space-y-3">
        <p>{why}</p>
        {close}
      </div>
    );
  if (targets.isError)
    return (
      <div className="space-y-3">
        <p role="alert" className="text-danger">
          {targets.error.message}
        </p>
        {close}
      </div>
    );
  if (!targets.data || timetable.isPending) return <Loading what="the slots" />;
  const title = targets.data.title;
  if (chosen)
    return (
      <MovePreview
        courseId={courseId}
        request={request}
        title={title}
        target={chosen}
        onBack={() => setChosen(null)}
        onCancel={onClose}
        onMoved={onMoved}
      />
    );
  return (
    <div className="space-y-3">
      <p>
        Choose a slot for <strong>{title}</strong>. Arrow keys move through the
        list, Enter chooses.
      </p>
      <TargetList targets={targets.data.targets} onChoose={setChosen} />
      {close}
    </div>
  );
}

/**
 * "Move to…": where one lesson of the board can go, then what choosing it
 * would change, in one dialog (the browser's own <dialog>, so Tab stays
 * inside, Escape closes it). A move is stored only through "Record and
 * apply": there is no "decide later" for it, because the one pin per slot
 * rule reads stored pins.
 */
export function MoveDialog({
  request,
  onClose,
  onMoved,
}: {
  request: MoveRequest | null;
  onClose: () => void;
  onMoved: (moved: MovedLesson) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = request !== null;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[90vh] w-[min(48rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
    >
      <h2 id={titleId} className="mb-4 text-xl font-semibold">
        {MOVE_LABEL}
      </h2>
      {request ? (
        <MoveBody
          key={`${request.groupId}:${request.lessonId}`}
          request={request}
          onClose={onClose}
          onMoved={onMoved}
        />
      ) : null}
    </dialog>
  );
}
