import { weekdayOf } from "@planner/domain";
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useContext,
  useId,
} from "react";
import {
  HomeworkAtSlot,
  HomeworkCheck,
} from "../../components/HomeworkCheck.tsx";
import { LessonCard, stateOutline } from "../../components/LessonCard.tsx";
import { LessonGlance } from "../../components/LessonGlance.tsx";
import { fullDay } from "../../lib/dates.ts";
import { NEEDS_DECISION } from "../../lib/plan-words.ts";
import { groupColour } from "../../theme/group-colours.ts";
import {
  type LostLessonPrefill,
  OpenLostLesson,
} from "../today/CancelLessonsDialog.tsx";
import { OpenAddHomework } from "./AddHomeworkDialog.tsx";
import type { BoardCell } from "./board-model.ts";
import { declaredBand, describeCard } from "./board-plan.ts";
import { useDragCard, useDropSlot } from "./dnd-adapter.tsx";
import { OpenLessonChange } from "./LessonChangeDialog.tsx";
import {
  type DrawerRequest,
  drawerTitle,
  OpenLessonDrawer,
} from "./LessonDrawer.tsx";
import { LessonMenu } from "./LessonMenu.tsx";
import { expansionKey, LessonExpansion } from "./lesson-expansion.ts";
import { DragTargets, OpenMoveLesson } from "./MoveDialog.tsx";
import { type LessonAction, lessonActions } from "./move-model.ts";

const PERIODS_PER_DAY = 6;

/** What "A lesson was lost" starts from for a lesson's cell: its group, its day, and its periods (both, when the cell spans a double). */
export function prefillOf(
  cell: Pick<BoardCell, "date" | "period" | "doublePartner" | "joinsNext"> & {
    groupId: string;
  },
): LostLessonPrefill {
  const periods =
    cell.joinsNext && cell.doublePartner !== null
      ? [cell.period, cell.doublePartner].sort((a, b) => a - b)
      : [cell.period];
  return { groupId: cell.groupId, date: cell.date, periods };
}

const base = "border border-border overflow-hidden p-1 text-sm";

/** The words a slot shows while a lesson is carried over it and it can take it. */
export const CAN_GO_HERE = "Can go here";

/**
 * How a slot of the dragged lesson's group looks while it is carried: one that
 * can take it is outlined (and says "Can go here"); one that cannot is greyed (dimmed).
 * Dimming is never the only sign: the refused slot says why when the pointer
 * is on it.
 */
function dropLook(canDrop: boolean, over: boolean, bar: string): CSSProperties {
  if (canDrop)
    return {
      outline: `${over ? 5 : 3}px solid currentColor`,
      outlineOffset: "-3px",
    };
  // plain and muted, like a declared band: the group's colour stays as a bar, the words keep their contrast
  return {
    background: "var(--muted)",
    color: "var(--foreground)",
    borderLeft: `6px solid ${bar}`,
    ...(over
      ? { outline: "2px dashed currentColor", outlineOffset: "-2px" }
      : {}),
  };
}

/**
 * What a card is picked up by: the group line, the lesson and its marks (the
 * menu stays outside, so it is not part of the picture that follows the
 * pointer). The wrapper has the cell's own colours so the carried card looks
 * like the card. A card that cannot be picked up says why when the pointer
 * rests on it.
 */
function DragCard({
  lesson,
  enabled,
  why,
  look,
  children,
}: {
  lesson: { groupId: string; lessonId: string } | null;
  enabled: boolean;
  why: string | null;
  look: { background?: string; color?: string };
  children: ReactNode;
}) {
  const { ref, dragging } = useDragCard(
    lesson ?? { groupId: "", lessonId: "" },
    enabled && lesson !== null,
  );
  return (
    <div
      ref={ref as (el: HTMLDivElement | null) => void}
      data-drag-card
      data-dragging={dragging || undefined}
      title={why ?? undefined}
      style={{
        ...look,
        cursor: enabled ? "grab" : undefined,
        boxShadow: dragging ? "0 4px 12px rgb(0 0 0 / 0.4)" : undefined,
      }}
    >
      {children}
    </div>
  );
}

/**
 * One period of one day: the group and room, and the lesson the plan puts
 * there. The cell's accessible name stays the slot's ("13 1, Friday 8 January,
 * period 6, room 206"); the lesson is its description.
 */
export function SlotCell({
  cell,
  colour,
  reason,
  onOpenDay,
  showPlan = false,
}: {
  cell: BoardCell;
  /** The group's colour token (g1 to g6), when the cell is a lesson. */
  colour: string | null;
  /** Why the day is not a school day, shown once in the cell that spans the day. */
  reason: string | null;
  /** A double-click on the cell itself (not on a button in it) opens its day. */
  onOpenDay?: ((date: string) => void) | undefined;
  /** The Day view: each lesson shows its plan and files at once, so its title opens the drawer instead of opening the card. */
  showPlan?: boolean;
}) {
  const when = `${fullDay(cell.date)}, period ${cell.period}`;
  const descriptionId = useId();
  const openLost = useContext(OpenLostLesson);
  const openMove = useContext(OpenMoveLesson);
  const openChange = useContext(OpenLessonChange);
  const openDrawer = useContext(OpenLessonDrawer);
  const openAddHomework = useContext(OpenAddHomework);
  const homeworkAt = useContext(HomeworkAtSlot);
  const expansion = useContext(LessonExpansion);
  // a lesson being dragged: this slot may take it, refuse it (with the planner's reason), or not react at all
  const drag = useContext(DragTargets);
  const slotKey = `${cell.slot?.groupId ?? ""}|${cell.date}|${cell.period}`;
  const carried = drag?.lesson ?? null;
  const reacts =
    drag !== null &&
    carried !== null &&
    cell.kind === "lesson" &&
    cell.slot?.groupId === carried.groupId &&
    cell.date >= drag.today;
  const target = drag?.targets?.get(slotKey) ?? null;
  const drop = useDropSlot(
    slotKey,
    (lesson) =>
      cell.slot?.groupId === lesson.groupId &&
      cell.date >= (drag?.today ?? "") &&
      target?.allowed === true,
  );
  const common = {
    "data-kind": cell.kind,
    // the second press of a double-click would pick a word and paint the page blue
    onMouseDown: onOpenDay
      ? (e: MouseEvent<HTMLTableCellElement>) => {
          if (e.detail < 2) return;
          const hit = e.target as HTMLElement;
          if (
            hit.closest('button, a, input, select, textarea, [role="dialog"]')
          )
            return;
          e.preventDefault();
        }
      : undefined,
    "data-date": cell.date,
    "data-period": cell.period,
    onDoubleClick: onOpenDay
      ? (e: MouseEvent<HTMLTableCellElement>) => {
          const hit = e.target as HTMLElement;
          if (
            hit.closest('button, a, input, select, textarea, [role="dialog"]')
          )
            return;
          onOpenDay(cell.date);
        }
      : undefined,
  };
  if (cell.kind === "lesson" && cell.slot) {
    const { slot } = cell;
    const { bg, fg } = groupColour(colour ?? "g1");
    const why = slot.reasons.map((r) => r.text).join("; ");
    const status =
      slot.status === "open" ? "" : `, ${slot.status}${why ? `: ${why}` : ""}`;
    const possible = cell.possible
      .map((t) => `Possible disruption: ${t}`)
      .join("; ");
    const double = cell.doublePartner
      ? `, double with period ${cell.doublePartner}`
      : "";
    const cancelled = slot.status === "cancelled";
    const { card, declared } = cell;
    // A cancelled lesson is muted and striped, with the group's colour kept as a left bar.
    // A declared band is muted and plain: the past at topic level, not lessons.
    const look = cancelled
      ? {
          background:
            "repeating-linear-gradient(135deg, var(--muted) 0 8px, var(--card) 8px 16px)",
          color: "var(--foreground)",
          borderLeft: `6px solid ${bg}`,
        }
      : declared
        ? {
            background: "var(--muted)",
            color: "var(--foreground)",
            borderLeft: `6px solid ${bg}`,
          }
        : {
            background: bg,
            color: fg,
            ...(card ? stateOutline(card.state) : {}),
          };
    const description = card
      ? describeCard(card, slot.status)
      : declared
        ? `Declared: ${declared.join(", ")}`
        : null;
    // the one model the menu and the lesson drawer list: Move to…, the plan changes of Task 5.4, A lesson was lost…
    const actions =
      card !== null && card.kind !== "assessment"
        ? lessonActions(
            card,
            {
              date: cell.date,
              today: openMove?.today ?? openChange?.today ?? cell.date,
            },
            {
              move: openMove !== null,
              lost: openLost !== null,
              change: openChange !== null,
              addHomework: openAddHomework !== null,
            },
          )
        : [];
    // an assessment card has the menu too: "Open the lesson", and no "Move to…" (the scheme sets its place)
    const menu = actions.length > 0 || card?.kind === "assessment";
    // a planned lesson of the plan can be picked up when "Move to…" would be offered for it
    const moveAction = actions.find((a) => a.id === "move");
    const carriable =
      moveAction !== undefined &&
      moveAction.unavailable === null &&
      !cancelled &&
      card !== null;
    const choose = (id: LessonAction["id"], returnTo: HTMLElement | null) => {
      if (id === "lost" && openLost)
        openLost(prefillOf({ ...cell, groupId: slot.groupId }), returnTo);
      if (id === "add-homework" && openAddHomework && card)
        openAddHomework.open(
          {
            groupId: slot.groupId,
            lessonId: card.lessonIds[0] ?? "",
            slotKey,
            title: card.extra ? card.title : drawerTitle(card),
            date: cell.date,
          },
          returnTo,
        );
      if (
        id !== "lost" &&
        id !== "move" &&
        id !== "add-homework" &&
        openChange &&
        card
      )
        openChange.open(
          {
            action: id,
            groupId: slot.groupId,
            lessonIds: card.lessonIds,
            slotKey,
            title: card.title,
            unavailable: actions.find((a) => a.id === id)?.unavailable ?? null,
          },
          returnTo,
        );
      if (id === "move" && openMove && card)
        openMove.open(
          {
            groupId: slot.groupId,
            // a merged pair moves as its first lesson
            lessonId: card.lessonIds[0] ?? "",
            title: card.title,
            unavailable:
              actions.find((a) => a.id === "move")?.unavailable ?? null,
          },
          returnTo,
        );
    };
    // the lesson drawer for this card: Enter on its title, or "Open the lesson" in its menu
    const drawer: DrawerRequest | null =
      card && menu
        ? {
            card,
            groupId: slot.groupId,
            date: cell.date,
            period: cell.period,
            room: slot.room,
            doubleWith: cell.doublePartner,
            actions,
            choose,
          }
        : null;
    const openThis =
      openDrawer && drawer
        ? (returnTo: HTMLElement | null) => openDrawer.open(drawer, returnTo)
        : undefined;
    // a lesson from the scheme can be opened in place to show her plan and files; a spare lesson or an assessment has none
    const glanceable =
      card !== null && card.kind !== "flex" && card.kind !== "assessment";
    const key = card ? expansionKey(slot.groupId, card.id) : "";
    const canExpand = glanceable && !showPlan && expansion !== null;
    const expanded = canExpand && expansion?.expanded === key;
    // M on a focus stop of the card (its title, its menu button, a spare lesson's own button) opens Move to…
    const onKeyDown = (e: KeyboardEvent<HTMLTableCellElement>) => {
      if (e.key.toLowerCase() !== "m" || e.ctrlKey || e.metaKey || e.altKey)
        return;
      const target = e.target as HTMLElement;
      if (target.closest('[role="dialog"]') || !target.matches("button"))
        return;
      if (!actions.some((a) => a.id === "move")) return;
      e.preventDefault();
      choose("move", target);
    };
    // homework she checks in this lesson: at the top of the card, in this one lesson only (B.4)
    const toCheck = homeworkAt?.get(slotKey) ?? [];
    // a panel (a spare lesson's, a draft's, an extra lesson's, the lesson menu) must not be cut off by the cell
    const clip =
      menu || card?.kind === "flex" || card?.rule || card?.extra
        ? ""
        : "overflow-hidden";
    return (
      <td
        {...common}
        data-status={slot.status}
        data-state={card?.state}
        data-group={slot.groupId}
        data-lessons={card?.lessonIds.join(" ")}
        data-can-drop={carried ? String(drop.canDrop) : undefined}
        ref={drop.ref as Ref<HTMLTableCellElement>}
        onKeyDown={menu ? onKeyDown : undefined}
        rowSpan={cell.joinsNext ? 2 : 1}
        aria-label={`${slot.groupId}, ${when}${slot.room ? `, room ${slot.room}` : ""}${double}${status}${possible ? `, ${possible}` : ""}`}
        aria-describedby={description ? descriptionId : undefined}
        className={`${base.replace("overflow-hidden", clip)} align-top ${cell.joinsNext ? "border-b-0" : ""}`}
        style={{
          ...look,
          ...(reacts ? dropLook(drop.canDrop, drop.over, bg) : {}),
        }}
      >
        {menu ? (
          <LessonMenu
            name={`${slot.groupId}, ${when}`}
            onLeft={weekdayOf(cell.date) >= 4}
            actions={actions}
            onChoose={choose}
            onOpen={openThis}
          />
        ) : null}
        {toCheck.map((h) => (
          <HomeworkCheck
            key={h.id}
            item={h}
            compact
            // the reminder goes: the focus goes to the card's title (or its menu)
            onChecked={(_, from) =>
              from
                .closest("td")
                ?.querySelector<HTMLElement>(
                  "[data-title-stop], button[aria-expanded]",
                )
                ?.focus()
            }
          />
        ))}
        <DragCard
          lesson={
            card && carriable
              ? { groupId: slot.groupId, lessonId: card.lessonIds[0] ?? "" }
              : null
          }
          enabled={carriable}
          why={moveAction?.unavailable ?? null}
          look={cancelled || declared ? {} : { background: bg, color: fg }}
        >
          <span aria-hidden="true" className="flex items-baseline gap-1">
            <span className="font-semibold">{slot.groupId}</span>
            {slot.room ? <span className="text-xs">{slot.room}</span> : null}
          </span>
          {description ? (
            <span id={descriptionId} hidden>
              {description}
            </span>
          ) : null}
          {card ? (
            <LessonCard
              card={card}
              status={slot.status}
              popoverOnLeft={weekdayOf(cell.date) >= 4}
              expanded={canExpand ? expanded : undefined}
              onOpen={
                canExpand
                  ? () => expansion?.toggle(key)
                  : openThis
                    ? (e: MouseEvent<HTMLButtonElement>) =>
                        openThis(e.currentTarget)
                    : undefined
              }
            />
          ) : declared ? (
            <span
              aria-hidden="true"
              className="block text-[11px] leading-tight"
            >
              <span className="block font-semibold italic">Declared:</span>
              <span className="block truncate" title={declared.join(", ")}>
                {declaredBand(declared)}
              </span>
            </span>
          ) : null}
        </DragCard>
        {card && glanceable && (expanded || showPlan) ? (
          <div data-lesson-glance>
            <LessonGlance
              groupId={slot.groupId}
              lessonIds={card.lessonIds}
              words={card.extra ? card.title : drawerTitle(card)}
            />
            {expanded && openThis ? (
              <button
                type="button"
                onClick={(e) =>
                  openThis(
                    e.currentTarget
                      .closest("td")
                      ?.querySelector<HTMLElement>("[data-title-stop]") ??
                      e.currentTarget,
                  )
                }
                className="mt-1 block rounded-sm text-[11px] font-semibold underline underline-offset-2"
              >
                More…
                <span className="sr-only"> and open the lesson</span>
              </button>
            ) : null}
          </div>
        ) : null}
        {reacts && drop.canDrop ? (
          <strong
            aria-hidden="true"
            data-drop-hint
            className="mt-0.5 block text-xs font-semibold"
          >
            {CAN_GO_HERE}
          </strong>
        ) : reacts && drop.over ? (
          <span
            aria-hidden="true"
            data-drop-hint
            className="mt-0.5 block text-xs font-semibold"
          >
            {target?.reason ??
              (drag?.targets
                ? "This lesson cannot go here."
                : "Checking where this lesson can go...")}
          </span>
        ) : null}
        {card?.stranded ? (
          // the words are in the description; drawn, they carry the meaning without colour
          <strong
            aria-hidden="true"
            data-stranded
            className="mt-0.5 block rounded-sm border border-current px-1 text-xs font-semibold"
          >
            {NEEDS_DECISION}
          </strong>
        ) : null}
        {slot.status === "open" ? null : (
          <span aria-hidden="true" className="block text-xs italic">
            {cancelled ? (
              <strong className="font-semibold not-italic uppercase">
                Cancelled
              </strong>
            ) : (
              slot.status
            )}
            {why ? `: ${why}` : ""}
          </span>
        )}
        {cell.possible.map((t) => (
          <span
            key={t}
            aria-hidden="true"
            className="block text-xs italic"
            data-possible
          >
            Possible disruption: {t}
          </span>
        ))}
      </td>
    );
  }
  if (cell.kind === "duty")
    return (
      <td
        {...common}
        aria-label={`Duty ${cell.label}, ${when}`}
        className={`${base} align-top bg-muted text-muted-foreground`}
      >
        <span aria-hidden="true" className="text-xs">
          Duty {cell.label}
        </span>
      </td>
    );
  if (cell.kind === "no-school")
    return (
      <td
        {...common}
        rowSpan={PERIODS_PER_DAY}
        className={`${base} bg-muted text-center align-middle text-muted-foreground`}
      >
        {reason ? <span className="text-xs">{reason}</span> : null}
      </td>
    );
  return <td {...common} className={`${base} align-top bg-card`} />;
}
