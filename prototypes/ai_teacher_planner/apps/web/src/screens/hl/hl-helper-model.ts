import type { HlStatus, Runway, Teachable } from "@planner/domain";
import type {
  ChangeBody,
  FortnightLessonData,
  HlFlagData,
  HlTopicData,
  Paper3Data,
} from "../../api/queries.ts";
import { fullDay, shortDate } from "../../lib/dates.ts";
import { lessonsWord } from "../parity/ParityTable.tsx";

/** Said beside an HL spare lesson the plan made because no HL topic could be taught there. */
export const NOTHING_READY = "Nothing is ready to teach in this lesson yet";

/** "9 December". */
const dayMonth = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

const and = (parts: readonly string[]) =>
  parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/**
 * The runway in words (the icon only helps the eye): "Next fortnight: 4 IB H
 * lessons, 6 lessons ready." When short: "… Only 2 lessons are ready for 4
 * slots."
 */
export function runwaySentence(
  runway: Runway | null,
  hlGroupId: string,
): { enough: boolean; text: string } {
  if (runway === null)
    return {
      enough: true,
      text: "There is no fortnight left in the school year.",
    };
  const n = runway.hlSlots;
  const slots = `Next fortnight: ${n} ${hlGroupId} lesson${n === 1 ? "" : "s"}`;
  const m = runway.eligibleLessons;
  if (runway.enough)
    return { enough: true, text: `${slots}, ${lessonsWord(m)} ready.` };
  const ready =
    m === 0
      ? "No lessons are"
      : m === 1
        ? "Only 1 lesson is"
        : `Only ${m} lessons are`;
  return {
    enough: false,
    text: `${slots}. ${ready} ready for ${n} slot${n === 1 ? "" : "s"}.`,
  };
}

/** "Unlocks Monday 14 December, after IB S finishes k2 on 9 December". */
export function unlockSentence(
  status: Pick<HlStatus, "unlocksOn" | "waitingFor">,
  titles: Readonly<Record<string, string>>,
  coreGroupId: string,
): string {
  const when = status.unlocksOn
    ? `Unlocks ${fullDay(status.unlocksOn)}`
    : "Unlocks later";
  const waits = status.waitingFor.map(
    (w) =>
      `${titles[w.itemId] ?? w.itemId}${w.finishesOn ? ` on ${dayMonth(w.finishesOn)}` : ""}`,
  );
  return waits.length === 0
    ? when
    : `${when}, after ${coreGroupId} finishes ${and(waits)}`;
}

/** "Monday 30 November, period 1". */
export function slotWhen(slotKey: string): string {
  const [, date = "", period = ""] = slotKey.split("|");
  return `${fullDay(date)}, period ${period}`;
}

/** "h1 1 of 2", or "Paper 3 preparation — extra lesson 1". */
export function lessonName(
  lessonId: string,
  topics: readonly HlTopicData[],
  titles: Readonly<Record<string, string>>,
): string {
  const extra = lessonId.startsWith("x:");
  const id = extra ? lessonId.slice(2) : lessonId;
  const at = id.lastIndexOf("#");
  const itemId = at > 0 ? id.slice(0, at) : id;
  const n = at > 0 ? id.slice(at + 1) : "";
  const title = titles[itemId] ?? itemId;
  if (extra) return `${title} — extra lesson ${n}`;
  const last = topics.find((t) => t.itemId === itemId)?.lastLessonId;
  const of = last ? last.slice(last.lastIndexOf("#") + 1) : null;
  return of ? `${title} ${n} of ${of}` : `${title} ${n}`;
}

/** A topic in the slot menu: a ready one with its lessons left and reasons, a not-ready one with its first reason. */
export function choiceLabel(c: {
  title: string;
  lessonsLeft: number;
  why: readonly string[];
  ready: boolean;
}): string {
  return c.ready
    ? `${c.title} (${lessonsWord(c.lessonsLeft)} left): ${c.why.join("; ")}`
    : `${c.title}: ${c.why[0] ?? "Not ready yet"}`;
}

/** "Paper 3 mock: Monday 21 December. 8 IB H lessons before it." */
export function paper3Sentence(paper3: Paper3Data, hlGroupId: string): string {
  if (paper3 === null)
    return "There is no HL assessment in the scheme yet, so no Paper 3 mock to count down to.";
  const when = paper3.date ? fullDay(paper3.date) : "no date yet";
  const before =
    paper3.slotsBefore === null
      ? ""
      : ` ${paper3.slotsBefore} ${hlGroupId} lesson${paper3.slotsBefore === 1 ? "" : "s"} before it.`;
  return `${paper3.title}: ${when}.${before}`;
}

/** "h1 1 of 2 on Monday 30 November, period 1 needs k2 first, which IB S finishes on 9 December." */
export function flagSentence(
  flag: HlFlagData,
  topics: readonly HlTopicData[],
  titles: Readonly<Record<string, string>>,
  coreGroupId: string,
): string {
  const lesson = lessonName(flag.lessonId, topics, titles);
  const where = flag.slotKey ? ` on ${slotWhen(flag.slotKey)}` : "";
  const prerequisite =
    titles[flag.prerequisiteItemId] ?? flag.prerequisiteItemId;
  const when = flag.finishesOn
    ? `which ${coreGroupId} finishes on ${dayMonth(flag.finishesOn)}`
    : "which is not in the plan";
  return `${lesson}${where} needs ${prerequisite} first, ${when}.`;
}

/** What could be taught in a flagged lesson's slot instead. */
export function insteadSentence(instead: readonly Teachable[]): string {
  return instead.length === 0
    ? "Nothing else is ready to teach there."
    : `Ready to teach there instead: ${instead.map((t) => t.title).join(", ")}.`;
}

/** A spare lesson where no HL topic is ready: the plan made it because nothing was eligible. */
export function nothingReady(
  lesson: Pick<FortnightLessonData, "spare" | "alternatives">,
): boolean {
  return lesson.spare && lesson.alternatives.length === 0;
}

/** Choosing a topic for a slot: a slot pin, one per slot, so choosing again replaces it. */
export function slotPinChange(
  courseId: string,
  hlGroupId: string,
  slotKey: string,
  lessonId: string,
): ChangeBody {
  return {
    kind: "decisions",
    courseId,
    pins: [
      {
        id: `hl-slot:${slotKey}`,
        groupId: hlGroupId,
        lessonId,
        kind: "slot",
        slotKey,
      },
    ],
  };
}

/** "Finish by…": a not-after pin on the topic's last lesson, one per topic. */
export function finishByChange(
  courseId: string,
  hlGroupId: string,
  itemId: string,
  lastLessonId: string,
  date: string,
): ChangeBody {
  return {
    kind: "decisions",
    courseId,
    pins: [
      {
        id: `hl-finish:${hlGroupId}:${itemId}`,
        groupId: hlGroupId,
        lessonId: lastLessonId,
        kind: "not-after",
        date,
      },
    ],
  };
}

/**
 * Parity for a course whose groups follow different tracks (IB S core, IB H
 * HL): there is nothing to compare. Null when every group shares one track.
 */
export function tracksSentence(
  groups: readonly { id: string; track: "core" | "hl" }[],
): string | null {
  const core = groups.filter((g) => g.track === "core").map((g) => g.id);
  const hl = groups.filter((g) => g.track === "hl").map((g) => g.id);
  if (core.length === 0 || hl.length === 0) return null;
  return `${and([...core, ...hl])} are different tracks, so there is nothing to compare.`;
}

// ---- the simpler HL helper (Task H.2) ----

/** Said once, in place of three empty headings, when nothing needs her attention. */
export const NOTHING_TO_CHECK =
  "Nothing blocked, nothing planned before what it needs.";

/** A topic she can choose for a card's slot, as the API gives it. */
export type ReadyChoice = FortnightLessonData["alternatives"][number];

/** One lesson card of the next fortnight: a lesson, or a double of one topic. */
export interface LessonCard {
  /** The first slot's key: names the card. */
  slotKey: string;
  /** Every slot of the card, in period order (two for a double). */
  slotKeys: string[];
  /** The ids of the pins that hold her choice on the card's slots, whoever made them, sorted: taking it back removes them. */
  chosenPinIds: string[];
  date: string;
  week: "W1" | "W2";
  periods: number[];
  /** The topic's title, "Spare lesson", or an assessment's title. */
  topic: string;
  /** "1 of 4", "1–2 of 4" or "extra lesson 1"; null for spare lessons and assessments. */
  progress: string | null;
  /** The item planned here; null for a spare lesson or an assessment. */
  plannedItemId: string | null;
  spare: boolean;
  nothingReady: boolean;
  /** The slot holds her choice. */
  chosen: boolean;
  /** One line on why the planned topic is ready; null when there is none to give. */
  reason: string | null;
  /** What else could go here now: the API's alternatives, minus the planned topic. */
  ready: ReadyChoice[];
}

/** "Period 1" or "Periods 1–2". */
export function periodsWord(periods: readonly number[]): string {
  const first = periods[0];
  const last = periods[periods.length - 1];
  return periods.length > 1 ? `Periods ${first}–${last}` : `Period ${first}`;
}

/** "Needs nothing from IB S", or "IB S has taught Growth and evolution". */
export function reasonLine(
  why: readonly string[],
  coreGroupId: string,
): string | null {
  const taught: string[] = [];
  const other: string[] = [];
  for (const w of why) {
    if (w === "No prerequisites") continue;
    const m = new RegExp(`^Needs (.+), which ${coreGroupId} has taught$`).exec(
      w,
    );
    if (m?.[1]) taught.push(m[1]);
    else other.push(w);
  }
  const parts = [
    ...(taught.length > 0 ? [`${coreGroupId} has taught ${and(taught)}`] : []),
    ...other,
  ];
  if (parts.length > 0) return parts.join("; ");
  return why.length > 0 ? `Needs nothing from ${coreGroupId}` : null;
}

/** The item a planned lesson belongs to ("p3#2" → "p3"); null for a spare lesson or nothing. */
const itemOf = (lessonId: string | null) =>
  lessonId === null || lessonId.startsWith("flex:")
    ? null
    : lessonId.replace(/^x:/, "").replace(/#\d+$/, "");

/** "Paper 3 preparation 2 of 4" → its topic, its number and the count. */
function splitTitle(title: string) {
  const m = /^(.*) (\d+) of (\d+)$/.exec(title);
  if (m) return { topic: m[1] ?? title, n: Number(m[2]), of: Number(m[3]) };
  const x = /^(.*) — extra lesson (\d+)$/.exec(title);
  if (x) return { topic: x[1] ?? title, n: Number(x[2]), of: null };
  return { topic: title, n: null, of: null };
}

function cardOf(lessons: readonly FortnightLessonData[], coreGroupId: string) {
  const [first] = lessons;
  if (!first) throw new Error("a card needs a lesson");
  const planned = itemOf(first.lessonId);
  const parts = lessons.map((l) => splitTitle(l.title));
  const ns = parts.map((p) => p.n);
  const of = parts[0]?.of ?? null;
  const range =
    ns.length > 1 && ns[0] !== null && ns[ns.length - 1] !== null
      ? `${ns[0]}–${ns[ns.length - 1]}`
      : String(ns[0]);
  const progress = first.spare
    ? null
    : ns[0] === null || ns[0] === undefined
      ? null
      : of === null
        ? `extra lesson${ns.length > 1 ? "s" : ""} ${range}`
        : `${range} of ${of}`;
  const ready = first.alternatives.filter(
    (t) => t.itemId !== planned && t.pinLessonId !== null,
  );
  const plannedWhy = first.alternatives.find((t) => t.itemId === planned)?.why;
  return {
    slotKey: first.slot.key,
    slotKeys: lessons.map((l) => l.slot.key),
    chosenPinIds: [...new Set(lessons.flatMap((l) => l.chosenPinIds))].sort(),
    date: first.slot.date,
    week: first.slot.weekLabel,
    periods: lessons.map((l) => l.slot.period),
    topic: first.spare ? "Spare lesson" : (parts[0]?.topic ?? first.title),
    progress,
    plannedItemId: planned,
    spare: first.spare,
    nothingReady: nothingReady(first),
    chosen: lessons.some((l) => l.chosen),
    reason: plannedWhy ? reasonLine(plannedWhy, coreGroupId) : null,
    ready,
  } satisfies LessonCard;
}

/**
 * The next fortnight as cards, in date order. A double (two periods on one
 * day) of one topic, or two spare lessons, is one card; a double holding two
 * different topics stays two cards so neither is hidden.
 */
export function lessonCards(
  lessons: readonly FortnightLessonData[],
  coreGroupId: string,
): LessonCard[] {
  const cards: LessonCard[] = [];
  for (let i = 0; i < lessons.length; i++) {
    const a = lessons[i];
    if (!a) continue;
    const b = lessons[i + 1];
    const joined =
      b !== undefined &&
      a.slot.doubleWith === b.slot.key &&
      a.slot.date === b.slot.date &&
      a.spare === b.spare &&
      (a.spare || itemOf(a.lessonId) === itemOf(b.lessonId)) &&
      (a.spare || itemOf(a.lessonId) !== null);
    cards.push(cardOf(joined ? [a, b] : [a], coreGroupId));
    if (joined) i++;
  }
  return cards;
}

/** The other topics teachable now, as chips, leaving out those a card already plans. */
export function alsoReady(
  teachable: readonly Teachable[] | undefined,
  cards: readonly LessonCard[],
): { itemId: string; text: string }[] {
  const planned = new Set(cards.map((c) => c.plannedItemId));
  return (teachable ?? [])
    .filter((t) => !planned.has(t.itemId))
    .map((t) => ({
      itemId: t.itemId,
      text: `${t.title} · ${lessonsWord(t.lessonsLeft)} left`,
    }));
}

/** Taking her choice back: removes the pins the helper lists on the card's slots (the helper's or her move), adds none. */
export function unchooseChange(
  courseId: string,
  pinIds: readonly string[],
): ChangeBody {
  return { kind: "decisions", courseId, removePinIds: [...pinIds] };
}

/**
 * The slots a choice on a card pins: the first period gets the topic's next
 * lesson (`lessonId`), a second period the lesson after it. With only one
 * lesson left, the second period is left as planned.
 */
export function doublePins(
  slotKeys: readonly string[],
  lessonId: string,
  lessonsLeft: number,
): { slotKey: string; lessonId: string }[] {
  const [first, second] = slotKeys;
  if (first === undefined) return [];
  const pins = [{ slotKey: first, lessonId }];
  const at = lessonId.lastIndexOf("#");
  if (second !== undefined && lessonsLeft >= 2 && at > 0)
    pins.push({
      slotKey: second,
      lessonId: `${lessonId.slice(0, at)}#${Number(lessonId.slice(at + 1)) + 1}`,
    });
  return pins;
}

/**
 * Choosing a topic for one or two slots: a slot pin each, one per slot, so
 * choosing again replaces it. `replacing` are the pins on the card's slots
 * (the card's `chosenPinIds`): any not re-sent here is removed, so a choice
 * over her move on the board replaces it instead of being refused.
 */
export function slotPinsChange(
  courseId: string,
  hlGroupId: string,
  pins: readonly { slotKey: string; lessonId: string }[],
  replacing: readonly string[] = [],
): ChangeBody {
  const ids = new Set(pins.map((p) => `hl-slot:${p.slotKey}`));
  const removePinIds = replacing.filter((id) => !ids.has(id));
  return {
    kind: "decisions",
    courseId,
    pins: pins.map((p) => ({
      id: `hl-slot:${p.slotKey}`,
      groupId: hlGroupId,
      lessonId: p.lessonId,
      kind: "slot" as const,
      slotKey: p.slotKey,
    })),
    ...(removePinIds.length > 0 ? { removePinIds } : {}),
  };
}

/** "after IB S finishes Marketing planning (4 Feb)". */
export function afterSentence(
  waitingFor: HlStatus["waitingFor"],
  titles: Readonly<Record<string, string>>,
  coreGroupId: string,
): string {
  const waits = waitingFor.map(
    (w) =>
      `${titles[w.itemId] ?? w.itemId} (${w.finishesOn ? shortDate(w.finishesOn) : "not in the plan"})`,
  );
  return waits.length === 0
    ? ""
    : `after ${coreGroupId} finishes ${and(waits)}`;
}

export interface TimelineRow {
  itemId: string;
  title: string;
  after: string;
}
export interface TimelineDate {
  /** "8 Feb", or "No date yet". */
  pill: string;
  rows: TimelineRow[];
}
export interface TimelineMonth {
  /** "February", "January 2027" when the year differs from the first month's, or "Later". */
  month: string;
  dates: TimelineDate[];
}

const monthOf = (iso: string, withYear: boolean) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

/** What unlocks later, by month, one date pill for topics that unlock the same day. */
export function comingUp(
  statuses: readonly HlStatus[],
  titles: Readonly<Record<string, string>>,
  coreGroupId: string,
): TimelineMonth[] {
  const unlocks = statuses
    .filter((s) => s.status === "unlocks")
    .map((s, order) => ({ s, order }))
    .sort((a, b) =>
      a.s.unlocksOn === b.s.unlocksOn
        ? a.order - b.order
        : a.s.unlocksOn === null
          ? 1
          : b.s.unlocksOn === null
            ? -1
            : a.s.unlocksOn < b.s.unlocksOn
              ? -1
              : 1,
    )
    .map((x) => x.s);
  const firstYear = unlocks.find((s) => s.unlocksOn)?.unlocksOn?.slice(0, 4);
  const months: TimelineMonth[] = [];
  const dateGroups = new Map<string, TimelineDate>();
  for (const s of unlocks) {
    const on = s.unlocksOn;
    const month = on ? monthOf(on, on.slice(0, 4) !== firstYear) : "Later";
    let group = months.find((m) => m.month === month);
    if (!group) {
      group = { month, dates: [] };
      months.push(group);
    }
    const dateKey = `${month}|${on ?? ""}`;
    let date = dateGroups.get(dateKey);
    if (!date) {
      date = { pill: on ? shortDate(on) : "No date yet", rows: [] };
      dateGroups.set(dateKey, date);
      group.dates.push(date);
    }
    date.rows.push({
      itemId: s.itemId,
      title: titles[s.itemId] ?? s.itemId,
      after: afterSentence(s.waitingFor, titles, coreGroupId),
    });
  }
  return months;
}

/** True when blocked topics, the Paper 3 mock and the flags are all empty. */
export function checksQuiet(c: {
  blocked: number;
  paper3: Paper3Data;
  flags: number;
}): boolean {
  return c.blocked === 0 && c.paper3 === null && c.flags === 0;
}
