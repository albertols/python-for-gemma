import {
  type AffectedLesson,
  type CorrectionEntry,
  changePinConflicts,
} from "@planner/domain";
import { useId } from "react";
import { ApiError } from "../api/client.ts";
import {
  type ApplyChangeResult,
  type ChangeBody,
  type ChangePreviewData,
  useApplyChange,
  useChangePreview,
  useSchemes,
} from "../api/queries.ts";
import { fullDay } from "../lib/dates.ts";
import { type LessonNames, namesFrom, ProposalDiff } from "./ProposalDiff.tsx";
import { Button } from "./ui/button.tsx";

export const STALE_CHANGE =
  "A plan changed while this was open. Nothing was stored.";

/** Said in place of a plan's diff until its lessons can be named. */
export const NAMES_LOADING = "Loading the lesson names...";

/** Said when a pin of the change cannot be honoured (the conflict is listed above): it cannot be stored. */
export const PIN_BLOCKED =
  "A lesson you placed cannot go there, as the conflict above says, so this cannot be recorded. Cancel and choose another lesson.";

/** The ids of the pins a change adds (a `decisions` change's pins); none for any other change. */
export function pinIdsOf(
  change: {
    kind: string;
    pins?: readonly { id: string }[] | undefined;
  } | null,
): string[] {
  return change?.kind === "decisions"
    ? (change.pins ?? []).map((p) => p.id)
    : [];
}

/** The planner's own words for a refusal, or that it could not be reached. */
function messageOf(error: unknown): string {
  if (error instanceof ApiError)
    return [error.message, ...error.issues].join(" ");
  return "The planner could not be reached.";
}

/** One plan's proposal she accepts, as the store sends it back. */
export interface AcceptedProposal {
  planId: string;
  baseRevisionId: string | null;
  candidateKey: string;
}

/** Where a change flow's preview comes from: a query of either preview route. */
export interface PreviewSource {
  data: ChangePreviewData | undefined;
  isPlaceholderData: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => unknown;
}

/** Where a change flow stores: a mutation of either apply route. */
export interface StoreSink {
  isPending: boolean;
  error: unknown;
  reset: () => void;
  store: (mode: "apply" | "record-only", accept: AcceptedProposal[]) => void;
}

/**
 * The flow from preview to store, whichever routes it uses (a plan change,
 * or a calendar re-import). `active`: there is a change to preview. "apply"
 * accepts every proposal of the preview, "record-only" none. A refusal
 * because a plan changed meanwhile is `stale`; `recompute` asks for the new
 * preview. `blocked`: a proposal has a conflict naming one of `pinIds` (the
 * pins the change adds), which the planner would refuse to store (409
 * `pin-unavailable`), so neither way to record it is offered.
 */
export function changeFlowOf(
  active: boolean,
  preview: PreviewSource,
  sink: StoreSink,
  pinIds: readonly string[] = [],
) {
  const stale =
    sink.error instanceof ApiError && sink.error.code === "stale-proposal";
  const blocked =
    active &&
    (preview.data?.proposals ?? []).some(
      (p) => changePinConflicts(pinIds, p.conflicts).length > 0,
    );
  const failure = preview.error ?? (stale ? null : sink.error);
  return {
    /** There is a change to preview: she has filled in enough. */
    active,
    /** The preview for the change as it stands, once it has come back. */
    preview: active && !preview.isPlaceholderData ? preview.data : undefined,
    /** The last preview, kept on screen while a newer one is on its way. */
    shown: active ? preview.data : undefined,
    busy: preview.isFetching || preview.isPlaceholderData,
    saving: sink.isPending,
    stale,
    blocked,
    error: failure ? messageOf(failure) : null,
    reset: () => sink.reset(),
    recompute: () => {
      sink.reset();
      void preview.refetch();
    },
    store(mode: "apply" | "record-only") {
      const data = preview.data;
      if (!active || !data || preview.isPlaceholderData) return;
      sink.store(
        mode,
        mode === "apply"
          ? data.proposals.map((p) => ({
              planId: p.planId,
              baseRevisionId: p.baseRevisionId,
              candidateKey: p.candidateKey,
            }))
          : [],
      );
    },
  };
}

/**
 * A plan change from preview to store: the preview of `change` (null while
 * she is still filling it in), and `store`, which sends exactly what she saw.
 * `stored` is the change as it is stored when it differs from the previewed
 * one only in words that change no plan (a disruption's reason, left out of
 * the preview so typing it does not re-plan).
 */
export function useChangeFlow(
  change: ChangeBody | null,
  onStored: (mode: "apply" | "record-only", result: ApplyChangeResult) => void,
  stored: ChangeBody | null = change,
): ChangeFlow {
  const preview = useChangePreview(change);
  const apply = useApplyChange();
  return changeFlowOf(
    change !== null,
    preview,
    {
      isPending: apply.isPending,
      error: apply.error,
      reset: () => apply.reset(),
      store: (mode, accept) => {
        if (stored === null) return;
        apply.mutate(
          { change: stored, mode, accept },
          { onSuccess: (result) => onStored(mode, result) },
        );
      },
    },
    pinIdsOf(stored),
  );
}

export type ChangeFlow = ReturnType<typeof changeFlowOf>;

/** What a store did to the plans, said after it: never "updated" when nothing was accepted. */
export function outcomeSentence(
  mode: "apply" | "record-only",
  result: Pick<ApplyChangeResult, "accepted">,
): string {
  if (mode === "record-only")
    return "No plan is changed yet: the plan's notice lists the lessons that need a decision.";
  return result.accepted.length > 0
    ? "The plan is updated."
    : "No plan needed to change.";
}

/**
 * A change flow on screen: the preview with its three ways out once it is
 * there; until then what it waits for (`idle` before there is a change, then
 * "Working out…", or why the preview was refused) and a Cancel button.
 */
export function ChangeFlowView({
  flow,
  onCancel,
  titleOf,
  disabled = false,
  idle,
  decideLater = true,
}: {
  flow: ChangeFlow;
  onCancel: () => void;
  titleOf?: (planId: string) => string;
  disabled?: boolean;
  /** Said while there is no change yet. */
  idle: string;
  /** False where the change is itself the decision (a catch-up option): no "Record, decide later". */
  decideLater?: boolean;
}) {
  const shown = flow.shown;
  return (
    <div className="space-y-3">
      {!flow.active ? (
        <p className="text-muted-foreground">{idle}</p>
      ) : shown ? (
        <ChangePreviewPanel
          preview={shown}
          {...(titleOf ? { titleOf } : {})}
          busy={flow.busy}
          saving={flow.saving}
          disabled={disabled}
          blocked={flow.blocked}
          stale={flow.stale}
          error={flow.error}
          onRecompute={flow.recompute}
          onApply={() => flow.store("apply")}
          onRecordOnly={() => flow.store("record-only")}
          decideLater={decideLater}
          onCancel={onCancel}
        />
      ) : flow.error ? (
        <p role="alert" className="text-danger">
          {flow.error}
        </p>
      ) : (
        <p className="text-muted-foreground">
          Working out what it would change...
        </p>
      )}
      {flow.active && shown ? null : (
        <Button type="button" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </div>
  );
}

/** "Thursday 26 November, period 3". */
function whenOf(slotKey: string): string {
  const [, date = "", period = ""] = slotKey.split("|");
  return `${fullDay(date)}, period ${period}`;
}

/** One lesson the change hits, with its topic: "13 3, Thursday 26 November, period 3: Markets". */
export function hitSentence(a: AffectedLesson): string {
  const what =
    a.kind === "draft"
      ? `${a.itemTitle} (a drafted assessment: it moves to another lesson)`
      : a.itemTitle;
  return `${a.groupId}, ${whenOf(a.slotKey)}: ${what}`;
}

const OUTCOME_WORDS: Record<CorrectionEntry["outcome"], string> = {
  cover: "logged as cover",
  skipped: "logged as not taught",
  assumed: "assumed taught again",
};

/** A past lesson the change corrects in the log: "13 3, Tuesday 17 November, period 5: logged as cover". */
function correctionSentence(c: CorrectionEntry): string {
  return `${c.groupId}, ${whenOf(c.slotKey)}: ${OUTCOME_WORDS[c.outcome]}`;
}

/**
 * What a change would do, before anything is stored, and the three ways out
 * (two where the change is itself the decision, `decideLater` false):
 * "Record and apply" (the fact or decision, and every proposal shown here),
 * "Record, decide later" (the fact or decision only: the lessons it hits wait,
 * marked "Needs a decision") and "Cancel" (nothing). It shows, in this order,
 * the lessons hit with their topics, the teacher-led lessons lost per group,
 * past lessons it corrects in the log, and one diff per plan it changes.
 * Used by "A lesson was lost" and by every later screen that previews a
 * change (calendar events, catch-up options).
 */
export function ChangePreviewPanel({
  preview,
  onApply,
  onRecordOnly,
  onCancel,
  titleOf = (planId) => planId,
  busy = false,
  saving = false,
  disabled = false,
  blocked = false,
  stale = false,
  error = null,
  onRecompute,
  decideLater = true,
}: {
  preview: ChangePreviewData;
  onApply: () => void;
  onRecordOnly: () => void;
  onCancel: () => void;
  /** The plan's name, from its course. */
  titleOf?: (planId: string) => string;
  /** A newer preview is on its way: what is shown may not be what would be stored. */
  busy?: boolean;
  /** The store is on its way: the panel stays until the planner answers, so its result is never lost. */
  saving?: boolean;
  /** The change cannot be stored as it stands (nothing chosen yet, nothing hit). */
  disabled?: boolean;
  /** A pin of the change cannot be honoured (`changeFlowOf`): it cannot be stored, and the panel says why. */
  blocked?: boolean;
  /** The store was refused: a plan changed after this preview. */
  stale?: boolean;
  /** Why the store was refused, other than staleness. */
  error?: string | null;
  onRecompute?: () => void;
  /** False where the change is itself the decision (a catch-up option): only "Record and apply" and "Cancel". */
  decideLater?: boolean;
}) {
  const ids = useId();
  const planIds = preview.proposals.map((p) => p.planId);
  const schemes = useSchemes(planIds);
  const names = new Map<string, LessonNames>(
    planIds.map((id, i) => {
      const data = schemes[i]?.data;
      return [id, namesFrom(data?.items ?? [], data?.overrides ?? [])];
    }),
  );
  // never a raw lesson id on screen: the diff waits for the names (a failed scheme leaves the ids)
  const namesLoading = schemes.some((q) => q.isPending);
  const lost = Object.entries(preview.teacherLedLost).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const off = busy || saving || namesLoading;
  return (
    <section aria-labelledby={`${ids}-title`} className="space-y-4">
      <h3 id={`${ids}-title`} className="text-lg font-semibold">
        What it would change
      </h3>
      <p className="text-muted-foreground">
        Nothing is stored until you choose.
      </p>

      <section aria-label="Lessons hit">
        <h4 className="font-semibold">Lessons hit</h4>
        {preview.affected.length === 0 ? (
          <p>No lesson in your plans is hit.</p>
        ) : (
          <ul className="list-disc pl-5">
            {preview.affected.map((a) => (
              <li key={`${a.slotKey}-${a.lessonId}`}>{hitSentence(a)}</li>
            ))}
          </ul>
        )}
      </section>

      {lost.length > 0 ? (
        <section aria-label="Teacher-led lessons lost">
          <h4 className="font-semibold">Teacher-led lessons lost</h4>
          <ul className="list-disc pl-5">
            {lost.map(([groupId, n]) => (
              <li key={groupId}>{`${groupId}: ${n}`}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {preview.corrections > 0 ? (
        <section aria-label="Past lessons corrected">
          <p className="font-medium">
            {`It also corrects ${preview.corrections === 1 ? "1 past lesson" : `${preview.corrections} past lessons`} in the lesson log.`}
          </p>
          {preview.logChanges.length > 0 ? (
            <ul className="list-disc pl-5">
              {preview.logChanges.map((c) => (
                <li key={`${c.slotKey}-${c.lessonId}`}>
                  {correctionSentence(c)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {preview.proposals.length === 0 ? (
        <p>No plan changes.</p>
      ) : (
        preview.proposals.map((p) => (
          <section
            key={p.planId}
            aria-label={`Changes to ${titleOf(p.planId)}`}
            className="rounded-md border border-border p-3"
          >
            <h4 className="mb-2 font-semibold">
              Changes to {titleOf(p.planId)}
            </h4>
            {namesLoading ? (
              <p role="status" className="text-muted-foreground">
                {NAMES_LOADING}
              </p>
            ) : (
              <ProposalDiff
                proposal={p}
                names={names.get(p.planId) ?? namesFrom([], [])}
              />
            )}
          </section>
        ))
      )}

      {stale ? (
        <div className="rounded-md border-l-4 border-danger bg-muted p-3">
          <p role="alert" className="font-medium">
            {STALE_CHANGE}
          </p>
          {onRecompute ? (
            <Button
              type="button"
              className="mt-2"
              disabled={off}
              onClick={onRecompute}
            >
              Show the new preview
            </Button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      ) : null}
      {blocked ? (
        <p className="rounded-md border-l-4 border-danger bg-muted p-3 font-medium">
          {PIN_BLOCKED}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="primary"
          disabled={off || disabled || stale || blocked}
          onClick={onApply}
        >
          Record and apply
        </Button>
        {decideLater ? (
          <Button
            type="button"
            disabled={off || disabled || stale || blocked}
            onClick={onRecordOnly}
          >
            Record, decide later
          </Button>
        ) : null}
        <Button type="button" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
