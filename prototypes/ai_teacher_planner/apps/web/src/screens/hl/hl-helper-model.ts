import type { HlStatus, Runway, Teachable } from "@planner/domain";
import type {
  ChangeBody,
  FortnightLessonData,
  HlFlagData,
  HlTopicData,
  Paper3Data,
} from "../../api/queries.ts";
import { fullDay } from "../../lib/dates.ts";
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
