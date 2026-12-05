import type { PlanChange, PlanSnapshot } from "@planner/domain";
import { type ReactNode, useEffect, useRef } from "react";
import {
  type ChangeBody,
  type PlanProposal,
  useCourses,
} from "../../api/queries.ts";
import {
  ChangeFlowView,
  useChangeFlow,
} from "../../components/ChangePreviewPanel.tsx";
import { changeBody } from "./move-model.ts";

/** Said when a change moves no lesson: her rename of a spare lesson, say (it still reserves its slot). */
export const NO_LESSON_MOVES = "No lesson moves.";

/** Whether a preview moves no lesson at all: no plan changes, or none with a change listed. */
export function movesNothing(proposals: readonly PlanProposal[]): boolean {
  return proposals.every((p) => p.diff.entries.length === 0);
}

/**
 * One change she previews and stores, under its heading: the preview (with
 * "No lesson moves." when it moves none) and "Record and apply" only, as for
 * a move (the one pin per slot rule reads stored decisions). `onStored` gets
 * the candidate of the change's own course, when it re-planned it.
 */
export function PreviewedChange({
  courseId,
  heading,
  change,
  onCancel,
  onStored,
  before,
}: {
  courseId: string;
  heading: string;
  change: PlanChange;
  onCancel: () => void;
  onStored: (candidate: PlanSnapshot | undefined) => void;
  /** Shown above the preview: a way back to the previous step. */
  before?: ReactNode;
}) {
  const courses = useCourses();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const body: ChangeBody = changeBody(change);
  const flow = useChangeFlow(body, () =>
    onStored(
      flow.preview?.proposals.find((p) => p.planId === courseId)?.candidate,
    ),
  );
  const still = flow.preview ? movesNothing(flow.preview.proposals) : false;
  return (
    <div className="space-y-3">
      <h3
        ref={title}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-none"
      >
        {heading}
      </h3>
      {before}
      {still ? (
        <p
          role="status"
          className="rounded-md border-l-4 border-foreground bg-muted p-3 font-medium"
        >
          {NO_LESSON_MOVES}
        </p>
      ) : null}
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
