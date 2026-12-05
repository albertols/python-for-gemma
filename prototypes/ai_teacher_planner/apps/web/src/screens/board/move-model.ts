import {
  DECLARED_CANNOT_MOVE,
  EXTRA_CANNOT_BE_HOMEWORK,
  EXTRA_CANNOT_MERGE,
  EXTRA_CANNOT_MOVE,
  HISTORY_CANNOT_MOVE,
  HOMEWORK_CANNOT_MOVE,
  type IsoDate,
  type LessonId,
  mondayOf,
  moveChange,
  PINNED_FIRST,
  type Pin,
  type PlanChange,
  parseLessonId,
  REVISION_BLOCK,
  SPLIT_FIRST,
} from "@planner/domain";
import type { ChangeBody, MoveTargetData } from "../../api/queries.ts";
import { ADD_HOMEWORK_LABEL } from "../../components/homework-model.ts";
import { fullDay } from "../../lib/dates.ts";
import type { CardModel } from "./board-plan.ts";

/** One thing she can do with a lesson on the board; the drawer (5.6) lists the same ones. */
export interface LessonAction {
  id:
    | "move"
    | "merge"
    | "split"
    | "add-homework"
    | "homework"
    | "unpin"
    | "spare"
    | "lost";
  label: string;
  /** Why it cannot be done for this lesson; null when it can. */
  unavailable: string | null;
}
/** The actions that are a plan change she previews in the lesson's change dialog (Task 5.4). */
export type ChangeActionId = Exclude<
  LessonAction["id"],
  "move" | "lost" | "add-homework"
>;

export const MOVE_LABEL = "Move to…";
export const LOST_LABEL = "A lesson was lost…";
export const MERGE_LABEL = "Merge with the next lesson";
export const SPLIT_LABEL = "Split merged lessons";
/** M3's homework mode: the lesson is taken out of class. Not the same as homework for after a lesson (`ADD_HOMEWORK_LABEL`). */
export const HOMEWORK_LABEL = "Replace this lesson with homework";
/** Why homework for after a lesson cannot go on a spare lesson (the API refuses it too). */
export const HOMEWORK_ON_SPARE =
  "Homework goes on a lesson from your scheme of work: a spare lesson can change when the plan changes.";
/** Why it cannot go on a lesson that is not taught in class. */
export const HOMEWORK_NOT_IN_CLASS =
  "Homework to check goes on a lesson you teach in class.";
export const UNPIN_LABEL = "Unpin";
export const SPARE_LABEL = "Rename or set a purpose";
/** The pins panel's way back from homework (the lesson has no card while it is homework). */
export const IN_CLASS_LABEL = "Teach it in class";

/** Why a card's lesson is behind her or not a planned lesson of hers, from what the board knows. */
function pastRefusal(card: CardModel, date: IsoDate, today: IsoDate) {
  if (card.state === "homework") return HOMEWORK_CANNOT_MOVE;
  if (card.state === "declared") return DECLARED_CANNOT_MOVE;
  if (card.state !== "planned" || date < today) return HISTORY_CANNOT_MOVE;
  return null;
}

/**
 * Why a card's lesson can never move, from what the board already knows.
 * The freeze horizon and the slot's own state are the planner's to say
 * (`canMove`), when the dialog asks.
 */
function moveRefusal(card: CardModel, date: IsoDate, today: IsoDate) {
  return (
    pastRefusal(card, date, today) ?? (card.extra ? EXTRA_CANNOT_MOVE : null)
  );
}

/**
 * The actions of one lesson card, in menu order: the single model the board's
 * menu and the lesson drawer both list. Move to…; then, for her own lesson,
 * merge with the next (or split a merged pair); "Add homework for after this
 * lesson" (a note she saves, B.4: listed with its reason on a spare lesson);
 * "Replace this lesson with homework" (a plan change); Unpin when
 * it is pinned; for a spare lesson, rename or set a purpose; and A lesson was
 * lost…. What the board cannot know (the freeze horizon, the next lesson) the
 * dialog asks the planner. `available` says which dialogs the screen can open
 * (Today, a picture and a test have none).
 */
export function lessonActions(
  card: CardModel,
  where: { date: IsoDate; today: IsoDate },
  available: {
    move: boolean;
    lost: boolean;
    change?: boolean;
    addHomework?: boolean;
  } = {
    move: true,
    lost: true,
    change: true,
    addHomework: true,
  },
): LessonAction[] {
  const { date, today } = where;
  const past = pastRefusal(card, date, today);
  const actions: LessonAction[] = [];
  if (available.move)
    actions.push({
      id: "move",
      label: MOVE_LABEL,
      unavailable: moveRefusal(card, date, today),
    });
  const spare = card.kind === "flex";
  const addHomework: LessonAction | null = available.addHomework
    ? {
        id: "add-homework",
        label: ADD_HOMEWORK_LABEL,
        unavailable: spare
          ? HOMEWORK_ON_SPARE
          : card.state === "homework" || card.state === "declared"
            ? HOMEWORK_NOT_IN_CLASS
            : null,
      }
    : null;
  if (available.change) {
    const pair = card.lessonIds.length > 1;
    if (!spare) {
      actions.push(
        pair
          ? { id: "split", label: SPLIT_LABEL, unavailable: past }
          : {
              id: "merge",
              label: MERGE_LABEL,
              unavailable:
                past ??
                (card.extra
                  ? EXTRA_CANNOT_MERGE
                  : card.pinned
                    ? PINNED_FIRST
                    : null),
            },
      );
      if (addHomework) actions.push(addHomework);
      actions.push({
        id: "homework",
        label: HOMEWORK_LABEL,
        unavailable:
          past ??
          (card.extra
            ? EXTRA_CANNOT_BE_HOMEWORK
            : pair
              ? SPLIT_FIRST
              : card.pinned
                ? PINNED_FIRST
                : null),
      });
    }
    if (card.pinned)
      actions.push({ id: "unpin", label: UNPIN_LABEL, unavailable: null });
    if (spare && addHomework) actions.push(addHomework);
    if (spare)
      actions.push({
        id: "spare",
        label: SPARE_LABEL,
        unavailable: past ?? (card.revision ? REVISION_BLOCK : null),
      });
  } else if (addHomework) actions.push(addHomework);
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
  return clashSentence(moved, lessonIds, itemTitle, "before", "earlier");
}

/**
 * The same for a lesson moved later: the lessons after it in her scheme that
 * now come before it. Null when none.
 */
export function outOfOrderAheadSentence(
  moved: string,
  lessonIds: readonly LessonId[],
  itemTitle: (itemId: string) => string,
): string | null {
  return clashSentence(moved, lessonIds, itemTitle, "after", "later");
}

function clashSentence(
  moved: string,
  lessonIds: readonly LessonId[],
  itemTitle: (itemId: string) => string,
  word: "before" | "after",
  inScheme: "earlier" | "later",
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
  return `${moved} will be taught ${word} ${parts.join("; ")}, which ${many ? "come" : "comes"} ${inScheme} in your scheme.`;
}

/**
 * A domain change as the body the change routes take. The routes' type is the
 * JSON the schema infers, which the domain's type is not assignable to.
 */
export function changeBody(change: PlanChange): ChangeBody {
  return JSON.parse(JSON.stringify(change)) as ChangeBody;
}

/** Her move as the body the change routes take: the domain's `moveChange`, which is always a `decisions` change. */
export function moveBody(args: {
  courseId: string;
  groupId: string;
  lessonId: LessonId;
  toSlotKey: string;
  pins: readonly Pin[];
}): ChangeBody {
  return changeBody(moveChange(args));
}
