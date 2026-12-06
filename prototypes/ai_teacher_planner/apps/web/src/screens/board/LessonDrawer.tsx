import type { GroupId, IsoDate } from "@planner/domain";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from "react";
import {
  type ExplainData,
  useConfig,
  useExplain,
  usePlanInputs,
  useTimetable,
} from "../../api/queries.ts";
import { AiBadge } from "../../components/AiBadge.tsx";
import { LessonNotes } from "../../components/LessonNotes.tsx";
import { namesFrom } from "../../components/ProposalDiff.tsx";
import { ProvenancePopover } from "../../components/ProvenancePopover.tsx";
import { Button } from "../../components/ui/button.tsx";
import { layers } from "../../components/ui/layers.ts";
import { WhyPopover } from "../../components/WhyPopover.tsx";
import { fullDayWithYear, longDate } from "../../lib/dates.ts";
import { STATE_LABEL } from "../../lib/plan-words.ts";
import { DrawerAssessment } from "./AssessmentFacts.tsx";
import type { CardModel } from "./board-plan.ts";
import { DrawerHomework } from "./DrawerHomework.tsx";
import type { LessonAction } from "./move-model.ts";

/** One lesson card opened in the drawer: the card, where it is, and the actions its menu lists (`lessonActions`). */
export interface DrawerRequest {
  card: CardModel;
  groupId: GroupId;
  date: IsoDate;
  period: number;
  room: string | null;
  /** The other period of a double, when the card spans one. */
  doubleWith: number | null;
  actions: readonly LessonAction[];
  /** What the card's menu does for an action; the drawer hands over the place the focus goes back to. */
  choose: (id: LessonAction["id"], returnTo: HTMLElement | null) => void;
}

/**
 * How a lesson card opens the drawer: Enter on its title, or "Open the
 * lesson" in its menu. The board provides it; without it (Today, a picture,
 * a test) a card's title opens nothing.
 */
export const OpenLessonDrawer = createContext<{
  open: (request: DrawerRequest, returnTo: HTMLElement | null) => void;
} | null>(null);

/** The menu's item that opens the drawer. */
export const OPEN_LESSON_LABEL = "Open the lesson";

/** "Prices · 1 of 2", "Spare lesson", "Mock feedback · Spare lesson": the card's own words. */
export function drawerTitle(card: CardModel): string {
  if (card.kind === "assessment") return card.title;
  return [card.title, card.sub].filter(Boolean).join(" · ");
}

/**
 * What the drawer says about the lesson, below its title: where and when, its
 * state as the board shows it, an assessment in the lesson, "Why is this
 * here?", the specification points it covers with their codes, what she
 * recorded for it, and the menu's actions as buttons.
 */
export function DrawerFacts({
  request,
  data,
  error,
  onAction,
  whyOpen = false,
  plan = null,
  homework = null,
  assessment = null,
}: {
  request: DrawerRequest;
  data: ExplainData | undefined;
  error: string | null;
  onAction: (id: LessonAction["id"]) => void;
  /** Opens "Why is this here?" at the start (for a picture or a test). */
  whyOpen?: boolean;
  /** Her plan for the lesson and its files: right under the details, before "Why is this here?". */
  plan?: ReactNode;
  /** The homework set in the lesson and to check in it (B.4): after her plan. */
  homework?: ReactNode;
  /** An assessment card's own facts: right under the details. */
  assessment?: ReactNode;
}) {
  const ids = useId();
  const { card } = request;
  const spare = card.kind === "flex";
  const state = data?.state ?? card.state;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Group</dt>
        <dd>{request.groupId}</dd>
        <dt className="text-muted-foreground">Date</dt>
        <dd>{fullDayWithYear(request.date)}</dd>
        <dt className="text-muted-foreground">Period</dt>
        <dd>
          {request.period}
          {request.doubleWith !== null
            ? `, double with period ${request.doubleWith}`
            : ""}
        </dd>
        <dt className="text-muted-foreground">Room</dt>
        <dd>{request.room ?? "None given"}</dd>
        <dt className="text-muted-foreground">State</dt>
        <dd>{STATE_LABEL[state]}</dd>
        {card.assessment && card.kind !== "assessment" ? (
          <>
            <dt className="text-muted-foreground">Assessment</dt>
            <dd>
              {card.assessment.title}
              {card.assessment.slotUse === "whole"
                ? ", the whole lesson"
                : ", in the lesson"}
            </dd>
          </>
        ) : null}
      </dl>
      {assessment}
      {plan}
      {homework}
      {card.kind === "assessment" ? null : data ? (
        <WhyPopover explanation={data.explanation} defaultOpen={whyOpen} />
      ) : error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : (
        <p role="status" className="text-muted-foreground">
          Loading why this lesson is here...
        </p>
      )}
      {spare || !data ? null : (
        <section aria-labelledby={`${ids}-spec`}>
          <h3 id={`${ids}-spec`} className="font-semibold">
            Specification points
          </h3>
          {data.specPoints.length === 0 ? (
            <p className="mt-1 text-muted-foreground">
              No specification points are linked to this chapter.
            </p>
          ) : (
            <ul className="mt-1 space-y-1">
              {data.specPoints.map((p) => (
                <li key={p.code}>
                  <span className="font-mono font-semibold">{p.code}</span>{" "}
                  {p.title}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {data ? (
        <section aria-labelledby={`${ids}-log`}>
          <h3 id={`${ids}-log`} className="font-semibold">
            History
          </h3>
          {data.log.length === 0 ? (
            <p className="mt-1 text-muted-foreground">
              Nothing is recorded for this lesson yet.
            </p>
          ) : (
            <ul className="mt-1 space-y-1">
              {data.log.map((e, n) => (
                // the log only grows, so its order is its identity here
                // biome-ignore lint/suspicious/noArrayIndexKey: entries have no id of their own
                <li key={n}>
                  {`${STATE_LABEL[e.outcome]}, recorded on ${longDate(e.recordedOn)}`}
                  {e.note ? (
                    <span className="block break-words text-muted-foreground">
                      {e.note}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {request.actions.length > 0 ? (
        <section aria-labelledby={`${ids}-actions`}>
          <h3 id={`${ids}-actions`} className="font-semibold">
            Actions
          </h3>
          <div className="mt-1 flex flex-col gap-2">
            {request.actions.map((action) => (
              <div key={action.id}>
                <Button
                  type="button"
                  className="w-full aria-disabled:opacity-60"
                  aria-disabled={action.unavailable !== null || undefined}
                  aria-describedby={
                    action.unavailable !== null
                      ? `${ids}-${action.id}`
                      : undefined
                  }
                  onClick={() => {
                    if (action.unavailable === null) onAction(action.id);
                  }}
                >
                  {action.label}
                </Button>
                {action.unavailable !== null ? (
                  <p id={`${ids}-${action.id}`} className="mt-1 text-xs">
                    {action.unavailable}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * The lesson drawer (spec 10.10, M5 Task 5.6): a modal panel at the side of
 * the board for one card. Escape (once any panel inside it is closed) or
 * Close shuts it, and the board puts the focus back on the card. An action
 * closes it and opens that action's own dialog, as the menu does. Her plan and
 * files for a content lesson are here too (`LessonNotes`), and the provenance
 * of anything the AI made.
 */
export function LessonDrawer({
  request,
  onClose,
  onAction,
}: {
  request: DrawerRequest | null;
  /** She closed it: the board puts the focus back on the card. */
  onClose: () => void;
  onAction: (id: LessonAction["id"]) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const config = useConfig();
  const timetable = useTimetable();
  const open = request !== null;
  // closed because the board took the request away (an action): not hers to hand the focus back
  const quiet = useRef(false);
  const layer = useRef<symbol | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      layer.current = layers.open();
    }
    if (!open && dialog.open) {
      quiet.current = true;
      dialog.close();
    }
  }, [open]);
  useEffect(
    () => () => {
      if (layer.current) layers.close(layer.current);
    },
    [],
  );
  const courseId =
    timetable.data?.groups.find((g) => g.id === request?.groupId)?.courseId ??
    "";
  const card = request?.card ?? null;
  const lessonId = card?.lessonIds[0] ?? null;
  const explain = useExplain(
    courseId,
    request && lessonId
      ? { groupId: request.groupId, lessonId, slotKey: request.card.slotKey }
      : null,
  );
  // Escape belongs to a panel opened inside the drawer first ("Why is this here?"), then to the drawer
  const onKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (layer.current && layers.isTop(layer.current)) ref.current?.close();
  };
  const ai = card?.provenance.origin === "ai" ? card.provenance : null;
  // a merged pair has a plan for each of its lessons, each under its own name
  const pair = (card?.lessonIds.length ?? 0) > 1;
  const inputs = usePlanInputs(courseId, pair && courseId !== "");
  const nameOf = (id: string) =>
    inputs.data && request
      ? namesFrom(inputs.data.items, inputs.data.overrides).lesson(
          request.groupId,
          id,
        )
      : "This lesson";
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onCancel={(e) => e.preventDefault()}
      onClose={() => {
        if (layer.current) {
          layers.close(layer.current);
          layer.current = null;
        }
        if (quiet.current) {
          quiet.current = false;
          return;
        }
        onClose();
      }}
      className="my-0 mr-0 ml-auto h-dvh max-h-none w-[min(30rem,100vw)] max-w-none overflow-y-auto border-l border-border bg-card p-4 text-sm text-card-foreground shadow-xl backdrop:bg-black/50"
    >
      {request && card ? (
        <div key={`${request.groupId}:${card.slotKey}`}>
          <div className="mb-3 flex items-start justify-between gap-2">
            <h2 id={titleId} className="text-lg font-semibold">
              {drawerTitle(card)}
            </h2>
            <Button type="button" onClick={() => ref.current?.close()}>
              Close
            </Button>
          </div>
          {ai?.ai ? (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <AiBadge review={ai.ai.review} />
              <ProvenancePopover
                provenance={ai}
                timeZone={config.data?.timeZone ?? "UTC"}
              />
            </div>
          ) : null}
          <DrawerFacts
            request={request}
            data={explain.data}
            error={explain.error?.message ?? null}
            onAction={onAction}
            assessment={
              card.kind === "assessment" ? (
                <DrawerAssessment card={card} />
              ) : null
            }
            homework={
              card.kind === "assessment" ? null : (
                <DrawerHomework
                  groupId={request.groupId}
                  lessonIds={card.lessonIds}
                  slotKey={card.slotKey}
                />
              )
            }
            plan={
              card.kind === "flex" || card.kind === "assessment"
                ? null
                : card.lessonIds.map((id) => (
                    <div key={id}>
                      {card.lessonIds.length > 1 ? (
                        <h3 className="mb-1 font-semibold">{nameOf(id)}</h3>
                      ) : null}
                      <LessonNotes groupId={request.groupId} lessonId={id} />
                    </div>
                  ))
            }
          />
        </div>
      ) : null}
    </dialog>
  );
}
