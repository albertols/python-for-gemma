import {
  DECLARED_CANNOT_MOVE,
  EXTRA_CANNOT_MOVE,
  type FlexEdit,
  HISTORY_CANNOT_MOVE,
  HOMEWORK_CANNOT_MOVE,
  type IsoDate,
  type LessonId,
  mondayOf,
  moveChange,
  type Pin,
  parseLessonId,
} from "@planner/domain";
import type { ChangeBody, MoveTargetData } from "../../api/queries.ts";
import { fullDay } from "../../lib/dates.ts";
import type { CardModel } from "./board-plan.ts";

/** One thing she can do with a lesson on the board; the drawer (5.6) lists the same ones. */
export interface LessonAction {
  id: "move" | "lost";
  label: string;
  /** Why it cannot be done for this lesson; null when it can. */
  unavailable: string | null;
}

export const MOVE_LABEL = "Move to…";
export const LOST_LABEL = "A lesson was lost…";

/**
 * Why a card's lesson can never move, from what the board already knows.
 * The freeze horizon and the slot's own state are the planner's to say
 * (`canMove`), when the dialog asks.
 */
function moveRefusal(card: CardModel, date: IsoDate, today: IsoDate) {
  if (card.state === "homework") return HOMEWORK_CANNOT_MOVE;
  if (card.state === "declared") return DECLARED_CANNOT_MOVE;
  if (card.state !== "planned" || date < today) return HISTORY_CANNOT_MOVE;
  if (card.extra) return EXTRA_CANNOT_MOVE;
  return null;
}

/**
 * The actions of one lesson card, in menu order: the single model the board's
 * menu and the lesson drawer both list. `available` says which dialogs the
 * screen can open (Today, a picture and a test have neither).
 */
export function lessonActions(
  card: CardModel,
  where: { date: IsoDate; today: IsoDate },
  available: { move: boolean; lost: boolean } = { move: true, lost: true },
): LessonAction[] {
  const actions: LessonAction[] = [];
  if (available.move)
    actions.push({
      id: "move",
      label: MOVE_LABEL,
      unavailable: moveRefusal(card, where.date, where.today),
    });
  if (available.lost)
    actions.push({ id: "lost", label: LOST_LABEL, unavailable: null });
  return actions;
}

export interface WeekGroup {
  /** "Week beginning Monday 30 November". */
  label: string;
  targets: MoveTargetData[];
}

/** The targets grouped by the week they fall in, in the order given. */
export function groupByWeek(targets: readonly MoveTargetData[]): WeekGroup[] {
  const groups: (WeekGroup & { monday: IsoDate })[] = [];
  for (const t of targets) {
    const monday = mondayOf(t.date);
    const last = groups.at(-1);
    if (last?.monday === monday) last.targets.push(t);
    else
      groups.push({
        monday,
        label: `Week beginning ${fullDay(monday)}`,
        targets: [t],
      });
  }
  return groups;
}

/** What a reader hears for one option: when, then free, the lesson there, or why not. */
export function optionWords(t: MoveTargetData): string {
  const when = `${fullDay(t.date)}, period ${t.period}`;
  if (!t.allowed) return `${when}: not allowed. ${t.reason ?? ""}`.trim();
  return `${when}: ${t.holdsTitle ?? "free"}`;
}

/** Where a listbox's active option goes for a key; null when the key is not one of its own. */
export function moveStep(
  from: number,
  key: string,
  count: number,
): number | null {
  if (count === 0) return null;
  switch (key) {
    case "ArrowDown":
      return Math.min(from + 1, count - 1);
    case "ArrowUp":
      return Math.max(from - 1, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** "1 and 2", "1, 2 and 4". */
function numbers(ns: readonly number[]): string {
  const strs = ns.map(String);
  const last = strs.pop();
  return strs.length === 0 ? String(last) : `${strs.join(", ")} and ${last}`;
}

/**
 * The preview's sentence for lessons that end up out of order: the lesson she
 * moves, and the lessons before it in her scheme that now come after it, by
 * chapter. It is her choice, so the sentence only says it. Null when none.
 */
export function outOfOrderSentence(
  moved: string,
  lessonIds: readonly LessonId[],
  itemTitle: (itemId: string) => string,
): string | null {
  const byItem = new Map<string, { lessons: number[]; extras: number[] }>();
  for (const id of lessonIds) {
    const p = parseLessonId(id);
    if (p.kind !== "lesson" && p.kind !== "extra") continue;
    const entry = byItem.get(p.itemId) ?? { lessons: [], extras: [] };
    entry[p.kind === "lesson" ? "lessons" : "extras"].push(p.n);
    byItem.set(p.itemId, entry);
  }
  const parts = [...byItem].flatMap(([itemId, { lessons, extras }]) => {
    const title = itemTitle(itemId);
    const out: string[] = [];
    if (lessons.length > 0)
      out.push(
        `${title}, ${lessons.length === 1 ? "lesson" : "lessons"} ${numbers(lessons)}`,
      );
    if (extras.length > 0)
      out.push(
        `${title}, ${extras.length === 1 ? "extra lesson" : "extra lessons"} ${numbers(extras)}`,
      );
    return out;
  });
  if (parts.length === 0) return null;
  const many = lessonIds.length > 1;
  return `${moved} will be taught before ${parts.join("; ")}, which ${many ? "come" : "comes"} earlier in your scheme.`;
}

/**
 * Her move as the body the change routes take: the domain's `moveChange`,
 * which is always a `decisions` change. The routes' type is the JSON the
 * schema infers, which the domain's type is not assignable to.
 */
export function moveBody(args: {
  courseId: string;
  groupId: string;
  lessonId: LessonId;
  toSlotKey: string;
  pins: readonly Pin[];
  flexEdits: readonly FlexEdit[];
}): ChangeBody {
  return JSON.parse(JSON.stringify(moveChange(args))) as ChangeBody;
}
