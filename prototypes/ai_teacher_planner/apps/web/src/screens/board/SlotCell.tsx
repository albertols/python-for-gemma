import { weekdayOf } from "@planner/domain";
import { type KeyboardEvent, type MouseEvent, useContext, useId } from "react";
import { LessonCard, stateOutline } from "../../components/LessonCard.tsx";
import { fullDay } from "../../lib/dates.ts";
import { NEEDS_DECISION } from "../../lib/plan-words.ts";
import { groupColour } from "../../theme/group-colours.ts";
import {
  type LostLessonPrefill,
  OpenLostLesson,
} from "../today/CancelLessonsDialog.tsx";
import type { BoardCell } from "./board-model.ts";
import { declaredBand, describeCard } from "./board-plan.ts";
import { LessonMenu } from "./LessonMenu.tsx";
import { OpenMoveLesson } from "./MoveDialog.tsx";
import { lessonActions } from "./move-model.ts";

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

/**
 * One period of one day: the group and room, and the lesson the plan puts
 * there. The cell's accessible name stays the slot's ("13 1, Friday 8 January,
 * period 6, room 206"); the lesson is its description.
 */
export function SlotCell({
  cell,
  colour,
  reason,
}: {
  cell: BoardCell;
  /** The group's colour token (g1 to g6), when the cell is a lesson. */
  colour: string | null;
  /** Why the day is not a school day, shown once in the cell that spans the day. */
  reason: string | null;
}) {
  const when = `${fullDay(cell.date)}, period ${cell.period}`;
  const descriptionId = useId();
  const openLost = useContext(OpenLostLesson);
  const openMove = useContext(OpenMoveLesson);
  const common = {
    "data-kind": cell.kind,
    "data-date": cell.date,
    "data-period": cell.period,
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
    // the one model the menu lists (and the lesson drawer will): Move to… and A lesson was lost…
    const actions =
      card !== null && card.kind !== "assessment"
        ? lessonActions(
            card,
            { date: cell.date, today: openMove?.today ?? cell.date },
            { move: openMove !== null, lost: openLost !== null },
          )
        : [];
    const menu = actions.length > 0;
    /** Enter on the title: the lesson drawer's job (5.6); until it exists the title opens the lesson's menu. */
    const openMenu = (e: MouseEvent<HTMLButtonElement>) =>
      e.currentTarget
        .closest("td")
        ?.querySelector<HTMLElement>("[data-lesson-menu] button")
        ?.click();
    const choose = (id: "move" | "lost", returnTo: HTMLElement | null) => {
      if (id === "lost" && openLost)
        openLost(prefillOf({ ...cell, groupId: slot.groupId }), returnTo);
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
        onKeyDown={menu ? onKeyDown : undefined}
        rowSpan={cell.joinsNext ? 2 : 1}
        aria-label={`${slot.groupId}, ${when}${slot.room ? `, room ${slot.room}` : ""}${double}${status}${possible ? `, ${possible}` : ""}`}
        aria-describedby={description ? descriptionId : undefined}
        className={`${base.replace("overflow-hidden", clip)} align-top ${cell.joinsNext ? "border-b-0" : ""}`}
        style={look}
      >
        {menu ? (
          <LessonMenu
            name={`${slot.groupId}, ${when}`}
            onLeft={weekdayOf(cell.date) >= 4}
            actions={actions}
            onChoose={choose}
          />
        ) : null}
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
            onOpen={menu ? openMenu : undefined}
          />
        ) : declared ? (
          <span aria-hidden="true" className="block text-[11px] leading-tight">
            <span className="block font-semibold italic">Declared:</span>
            <span className="block truncate" title={declared.join(", ")}>
              {declaredBand(declared)}
            </span>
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
