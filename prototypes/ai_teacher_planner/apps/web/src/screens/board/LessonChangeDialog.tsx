import {
  type GroupId,
  homeworkChange,
  homeworkRefusal,
  type IsoDate,
  type LessonId,
  mergeChange,
  mergeNext,
  type PlanChange,
  type PlanSnapshot,
  type SlotKey,
  splitChange,
  unpinChange,
} from "@planner/domain";
import { createContext, useEffect, useId, useRef } from "react";
import {
  usePlanInputs,
  usePlanStatuses,
  useTimetable,
} from "../../api/queries.ts";
import { namesFrom } from "../../components/ProposalDiff.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Loading } from "../../components/ui/states.tsx";
import type { MovedLesson } from "./MoveDialog.tsx";
import {
  type ChangeActionId,
  HOMEWORK_LABEL,
  MERGE_LABEL,
  SPARE_LABEL,
  SPLIT_LABEL,
  UNPIN_LABEL,
} from "./move-model.ts";
import { PreviewedChange } from "./PreviewedChange.tsx";
import { SpareLessonEditor } from "./SpareLessonEditor.tsx";

/** One of a card's actions that is a plan change, for the change dialog. */
export interface LessonChangeRequest {
  action: ChangeActionId;
  groupId: GroupId;
  /** The card's lessons: one, or a merged pair (first lesson first). */
  lessonIds: LessonId[];
  slotKey: SlotKey;
  /** The card's title, until the planner names the lesson. */
  title: string;
  /** Why it cannot be done, as far as the board can tell; null when it may. */
  unavailable: string | null;
}

/**
 * How a lesson on the board opens one of its plan changes (merge, split,
 * homework, unpin, a spare lesson's words). The board provides it, with
 * today's date; without it (Today, a picture, a test) a card lists none.
 */
export const OpenLessonChange = createContext<{
  today: IsoDate;
  open: (request: LessonChangeRequest, returnTo: HTMLElement | null) => void;
} | null>(null);

const TITLE: Record<ChangeActionId, string> = {
  merge: MERGE_LABEL,
  split: SPLIT_LABEL,
  homework: HOMEWORK_LABEL,
  unpin: UNPIN_LABEL,
  spare: SPARE_LABEL,
};

/** Where the lesson is in a candidate plan, for the board to show and focus it; null when it has no slot there. */
export function whereIn(
  candidate: PlanSnapshot | undefined,
  groupId: GroupId,
  lessonId: LessonId,
): MovedLesson | null {
  const p = candidate?.placements.find(
    (x) => x.groupId === groupId && x.lessonId === lessonId && x.slotKey,
  );
  return p?.slotKey ? { groupId, lessonId, slotKey: p.slotKey } : null;
}

/** Why it cannot be done, and the way out. */
function Refused({ why, onClose }: { why: string; onClose: () => void }) {
  return (
    <div className="space-y-3">
      <p>{why}</p>
      <Button type="button" onClick={onClose}>
        Close
      </Button>
    </div>
  );
}

/** Merge, split, homework or unpin for one card: the planner's check on the plan she sees, then its preview. */
function CardChange({
  request,
  courseId,
  today,
  onClose,
  onDone,
}: {
  request: LessonChangeRequest;
  courseId: string;
  today: IsoDate;
  onClose: () => void;
  onDone: (where: MovedLesson | null) => void;
}) {
  const inputs = usePlanInputs(courseId, true);
  const [status] = usePlanStatuses([courseId]);
  const head = status?.data?.head?.snapshot as PlanSnapshot | undefined;
  const failed = inputs.error ?? status?.error;
  if (failed) return <Refused why={failed.message} onClose={onClose} />;
  if (!inputs.data || !status?.data) return <Loading what="the plan" />;
  if (!head)
    return <Refused why="This course has no plan yet." onClose={onClose} />;
  const { groupId } = request;
  const first = request.lessonIds[0] ?? "";
  const names = namesFrom(inputs.data.items, inputs.data.overrides);
  const name = (id: LessonId) => names.lesson(groupId, id);
  const plan = { head, slots: inputs.data.slots, today, groupId };
  let change: PlanChange;
  let heading: string;
  switch (request.action) {
    case "merge": {
      const next = mergeNext({
        ...plan,
        items: inputs.data.items,
        overrides: inputs.data.overrides,
        lessonId: first,
        titleOf: name,
      });
      if (!next.ok) return <Refused why={next.reason} onClose={onClose} />;
      change = mergeChange({ courseId, groupId, first, second: next.second });
      heading = `Merge ${name(first)} with ${name(next.second)}`;
      break;
    }
    case "split":
      change = splitChange({
        courseId,
        groupId,
        lessonIds: request.lessonIds,
        merges: inputs.data.merges,
      });
      if (change.kind === "decisions" && !change.removeMergeIds?.length)
        return (
          <Refused
            why="These lessons are not merged any more."
            onClose={onClose}
          />
        );
      heading = `Split ${request.lessonIds.map(name).join(" and ")}`;
      break;
    case "homework": {
      const why = homeworkRefusal({ ...plan, lessonId: first });
      if (why !== null) return <Refused why={why} onClose={onClose} />;
      change = homeworkChange({ courseId, groupId, lessonId: first });
      heading = `Set ${name(first)} as homework`;
      break;
    }
    default:
      change = unpinChange({
        courseId,
        groupId,
        lessonIds: request.lessonIds,
        pins: inputs.data.pins,
      });
      if (change.kind === "decisions" && !change.removePinIds?.length)
        return (
          <Refused
            why="This lesson has no pin of yours any more."
            onClose={onClose}
          />
        );
      heading = `Unpin ${request.lessonIds.map(name).join(" and ")}`;
  }
  return (
    <PreviewedChange
      courseId={courseId}
      heading={heading}
      change={change}
      onCancel={onClose}
      onStored={(candidate) => onDone(whereIn(candidate, groupId, first))}
    />
  );
}

/**
 * A card's plan change (Task 5.4), in the browser's own <dialog> (Tab stays
 * inside, Escape closes it): merge with the next lesson, split a merged pair,
 * set as homework, unpin, or a spare lesson's title and purpose. Each is a
 * preview she accepts; nothing is stored before "Record and apply".
 * `onDone` gets where the lesson is in the plan she accepted (null when it has
 * no slot there, as homework), so the board can focus it.
 */
export function LessonChangeDialog({
  request,
  today,
  onClose,
  onDone,
}: {
  request: LessonChangeRequest | null;
  today: IsoDate;
  onClose: () => void;
  onDone: (where: MovedLesson | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const timetable = useTimetable();
  const open = request !== null;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  const courseId =
    timetable.data?.groups.find((g) => g.id === request?.groupId)?.courseId ??
    "";
  const body = (r: LessonChangeRequest) => {
    if (r.unavailable !== null)
      return <Refused why={r.unavailable} onClose={onClose} />;
    if (courseId === "") return <Loading what="the class" />;
    if (r.action === "spare")
      return (
        <SpareLessonEditor
          courseId={courseId}
          slotKey={r.slotKey}
          onCancel={onClose}
          onStored={() =>
            onDone({
              groupId: r.groupId,
              lessonId: `flex:${r.slotKey}`,
              slotKey: r.slotKey,
            })
          }
        />
      );
    return (
      <CardChange
        request={r}
        courseId={courseId}
        today={today}
        onClose={onClose}
        onDone={onDone}
      />
    );
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[90vh] w-[min(48rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
    >
      <h2 id={titleId} className="mb-4 text-xl font-semibold">
        {request ? TITLE[request.action] : ""}
      </h2>
      {request ? (
        <div key={`${request.action}:${request.groupId}:${request.slotKey}`}>
          {body(request)}
        </div>
      ) : null}
    </dialog>
  );
}
