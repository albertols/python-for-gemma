/**
 * The one file that knows the drag library (`@dnd-kit/react`, with its `dom`
 * package for the pointer sensor). The board speaks to it in lessons and slot
 * keys only, so a different library, or plain pointer events, could take its
 * place without the rest of the app changing. A test keeps every other file
 * from importing it.
 *
 * Pointer drag is her second way to move a lesson. "Move to…" by keyboard is
 * the first, so this adapter turns the keyboard sensor and the library's own
 * screen-reader plumbing off: no extra focus stops, no second keyboard
 * protocol on the same card.
 */
import {
  Accessibility,
  Feedback,
  PointerActivationConstraints,
  PointerSensor,
} from "@dnd-kit/dom";
import {
  DragDropProvider,
  useDraggable,
  useDragOperation,
  useDroppable,
} from "@dnd-kit/react";
import type { GroupId, LessonId, SlotKey } from "@planner/domain";
import { type ReactNode, type Ref, useRef } from "react";

/** The lesson a card stands for; a merged pair is its first lesson. */
export interface DraggedLesson {
  groupId: GroupId;
  lessonId: LessonId;
}

type AcceptsFn = (lesson: DraggedLesson) => boolean;

/** Only the pointer starts a drag. A mouse needs a few pixels of movement, so a click still clicks; a finger needs a short hold, so a swipe still scrolls. */
const pointer = PointerSensor.configure({
  activationConstraints: (event) =>
    event.pointerType === "touch"
      ? [new PointerActivationConstraints.Delay({ value: 250, tolerance: 5 })]
      : [new PointerActivationConstraints.Distance({ value: 6 })],
  // the card's buttons (its title, its menu) may start a drag too; moving is what starts it, not pressing
  preventActivation: () => false,
});

const lessonOf = (data: unknown): DraggedLesson | null => {
  const d = data as Partial<DraggedLesson> | null | undefined;
  return d?.groupId && d.lessonId
    ? { groupId: d.groupId, lessonId: d.lessonId }
    : null;
};

/** `data-dragging` on the page is what a browser test (and a stylesheet) can see. */
const markDragging = (on: boolean) => {
  if (on) document.body.dataset.dragging = "true";
  else delete document.body.dataset.dragging;
};

/**
 * Wraps the board. A drop on a slot that accepts the lesson calls `onDrop`;
 * a drop anywhere else, or Escape, does nothing. Nothing is applied here:
 * the caller opens its preview.
 */
export function DragBoard({
  onDrop,
  onDragChange,
  children,
}: {
  onDrop: (lesson: DraggedLesson, toSlotKey: SlotKey) => void;
  /** The lesson being dragged, or null when no drag is going on (the board asks the planner where it may go). */
  onDragChange?: (lesson: DraggedLesson | null) => void;
  children: ReactNode;
}) {
  return (
    <DragDropProvider
      sensors={[pointer]}
      plugins={(defaults) =>
        defaults
          .filter((p) => p !== Accessibility)
          // a drop only opens a preview: the card goes straight back, with no flight to its place
          .map((p) =>
            p === Feedback ? Feedback.configure({ dropAnimation: null }) : p,
          )
      }
      onDragStart={(event) => {
        markDragging(true);
        onDragChange?.(lessonOf(event.operation.source?.data));
      }}
      onDragEnd={(event) => {
        markDragging(false);
        onDragChange?.(null);
        if (event.canceled) return;
        const { source, target } = event.operation;
        const lesson = lessonOf(source?.data);
        const accepts = target?.data?.accepts as AcceptsFn | undefined;
        if (lesson && target && accepts?.(lesson))
          onDrop(lesson, String(target.id));
      }}
    >
      {children}
    </DragDropProvider>
  );
}

/** Makes a card pick-up-able (when `enabled`). `dragging` is true for the card being carried. */
export function useDragCard(
  lesson: DraggedLesson,
  enabled: boolean,
): { ref: Ref<HTMLElement>; dragging: boolean } {
  const { ref, isDragSource } = useDraggable({
    id: `${lesson.groupId}|${lesson.lessonId}`,
    data: { groupId: lesson.groupId, lessonId: lesson.lessonId },
    disabled: !enabled,
  });
  return { ref, dragging: isDragSource };
}

/**
 * Makes a slot a place a lesson may be dropped. `canDrop` says whether this
 * slot accepts the lesson now being dragged (false when none is); `over`
 * whether the pointer is on it, accepted or not, so a refused slot can say
 * why.
 */
export function useDropSlot(
  slotKey: SlotKey,
  accepts: AcceptsFn,
): { ref: Ref<HTMLElement>; over: boolean; canDrop: boolean } {
  // the library keeps the data it first saw; the latest `accepts` is read through this
  const latest = useRef(accepts);
  latest.current = accepts;
  const { ref, isDropTarget } = useDroppable({
    id: slotKey,
    data: { accepts: (lesson: DraggedLesson) => latest.current(lesson) },
  });
  const lesson = lessonOf(useDragOperation().source?.data);
  return {
    ref,
    over: isDropTarget,
    canDrop: lesson !== null && accepts(lesson),
  };
}
