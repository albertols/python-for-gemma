import type {
  CourseId,
  DraftState,
  GroupId,
  IsoDate,
  Lesson,
  LessonId,
  PlacementState,
  Provenance,
  ReportKey,
  SlotKey,
  SlotStatus,
} from "@planner/domain";
import type {
  AssessmentView,
  DeclaredView,
  PlacementView,
} from "../../api/queries.ts";
import {
  DRAFT_LABEL,
  EXTRA_MARK,
  extraWhy,
  NEEDS_DECISION,
  PURPOSE_LABEL,
  SPARE_WORD,
  STATE_LABEL,
} from "../../lib/plan-words.ts";

/** One card on the board: the lesson (or merged pair) in a slot, or an assessment that fills it. */
export interface CardModel {
  /** Which card this is: its lessons, or the assessment filling the slot. Two slots holding the same card are one lesson. */
  id: string;
  slotKey: SlotKey;
  groupId: GroupId;
  lessonIds: LessonId[];
  /** "Markets", "Spare lesson" or "Revision and exam practice" (or her own title for it), or the assessment's title. */
  title: string;
  /**
   * "2 of 4"; for a spare lesson, what the title does not already say: "Spare
   * lesson" (or "Revision and exam practice") when she renamed it, and its purpose.
   */
  sub: string;
  /** A lesson of the revision block: it is named "Revision and exam practice", not "Spare lesson". */
  revision?: boolean;
  state: PlacementState;
  kind: Lesson["kind"] | "assessment";
  pinned: boolean;
  /** An in-lesson assessment is a chip on the lesson; a whole-slot one is its own card. */
  assessment: { title: string; slotUse: "whole" | "in-lesson" } | null;
  provenance: Provenance;
  /** How many files are attached to its lessons: the paper clip's number. */
  clips?: number;
  /** M3: the lesson's slot was cancelled, given cover or taken away after the plan was accepted, and she has not decided yet. */
  stranded?: boolean;
  /** Set when the card holds an extra lesson (M2c): its number among the chapter's extras, how many there are, and why. */
  extra?: { n: number; of: number; reason: string };
  /** Set when the card holds an assessment drafted from her rule (a lesson's card when the draft is a chip on it). */
  rule?: {
    courseId: CourseId;
    reportKey: ReportKey;
    reason: string;
    notice: string | null;
    /** The titles of the lessons it covers. */
    covers: string[];
    /** The draft's own state: she can answer it only while it is planned. */
    state: DraftState;
  };
}

/** What a drafted assessment's state says, as a reader hears it. */
const DRAFT_STATE_WORDS: Partial<Record<PlacementState, string>> = {
  assumed: "assumed sat",
  taught: "sat as planned",
  skipped: "not sat",
};

/**
 * "2 of 4", "2 and 3 of 3", or "4 of 4 and 1 of 3" when the pair spans two
 * items; an extra lesson says so: "3 of 3 · extra".
 */
function subOf(lessons: readonly PlacementView[]): string {
  const mark = (v: PlacementView) => (v.extra ? ` · ${EXTRA_MARK}` : "");
  const part = (v: PlacementView) =>
    (v.of === null ? `lesson ${v.index}` : `${v.index} of ${v.of}`) + mark(v);
  const [first, second] = lessons;
  if (!first) return "";
  if (!second) return part(first);
  // two of her lessons, or two extras, of one item read "2 and 3 of 3"; one of each says both
  if (
    first.itemId === second.itemId &&
    first.of !== null &&
    Boolean(first.extra) === Boolean(second.extra)
  )
    return `${first.index} and ${second.index} of ${first.of}${mark(first)}`;
  return `${part(first)} and ${part(second)}`;
}

function lessonCard(slotKey: SlotKey, here: PlacementView[]): CardModel {
  // the lesson a pair is merged into comes first
  const ordered = [...here].sort(
    (a, b) =>
      Number(a.mergedInto !== null) - Number(b.mergedInto !== null) ||
      (a.index ?? 0) - (b.index ?? 0),
  );
  const first = ordered[0] as PlacementView;
  const spare = first.kind === "flex";
  // block membership is the engine's; her purpose is shown, never used to decide it
  const revision = spare && first.inRevisionBlock;
  const word = revision ? PURPOSE_LABEL.revision : SPARE_WORD;
  const purpose = first.purpose ? PURPOSE_LABEL[first.purpose] : null;
  const titles = [...new Set(ordered.map((v) => v.title))];
  const extra = ordered.find((v) => v.extra)?.extra;
  return {
    id: `${first.groupId}:${ordered.map((v) => v.lessonId).join("+")}`,
    slotKey,
    groupId: first.groupId,
    lessonIds: ordered.map((v) => v.lessonId),
    title: titles.join(" and "),
    sub: spare
      ? [first.title === word ? null : word, purpose === word ? null : purpose]
          .filter(Boolean)
          .join(" · ")
      : subOf(ordered),
    ...(revision ? { revision } : {}),
    state: first.state,
    kind: first.kind === "assessment" ? "teaching" : first.kind,
    pinned: ordered.some((v) => v.pinned),
    assessment: null,
    provenance: first.provenance,
    ...(extra ? { extra } : {}),
  };
}

/**
 * The board's cards by slot, from GET /api/placements. A merged pair is one
 * card; an in-lesson assessment is a chip on the card of its lesson; a
 * whole-slot assessment is a card of its own. A lesson card on one of the
 * `stranded` slots (the plans' `stranded` lessons) needs a decision.
 */
export function cardsFor(
  placements: readonly PlacementView[],
  assessments: readonly AssessmentView[],
  stranded: ReadonlySet<SlotKey> = new Set(),
): Map<SlotKey, CardModel> {
  const bySlot = new Map<SlotKey, PlacementView[]>();
  for (const p of placements) {
    if (p.slotKey === null) continue;
    const list = bySlot.get(p.slotKey) ?? [];
    list.push(p);
    bySlot.set(p.slotKey, list);
  }
  const cards = new Map<SlotKey, CardModel>();
  for (const [slotKey, here] of bySlot) {
    const card = lessonCard(slotKey, here);
    cards.set(
      slotKey,
      stranded.has(slotKey) ? { ...card, stranded: true } : card,
    );
  }
  for (const a of assessments) {
    const chip = { title: a.title, slotUse: a.slotUse };
    const rule = a.draft
      ? {
          courseId: a.courseId,
          reportKey: a.draft.reportKey,
          reason: a.draft.reason,
          notice: a.draft.notice,
          covers: a.draft.covers,
          state: a.draft.state,
        }
      : null;
    const lesson = cards.get(a.slotKey);
    if (lesson && a.slotUse === "in-lesson") {
      cards.set(a.slotKey, {
        ...lesson,
        assessment: chip,
        ...(rule ? { rule } : {}),
      });
      continue;
    }
    cards.set(a.slotKey, {
      id: `${a.groupId}:assessment:${a.itemId}`,
      slotKey: a.slotKey,
      groupId: a.groupId,
      lessonIds: [],
      title: a.title,
      sub: rule
        ? DRAFT_LABEL
        : a.slotUse === "whole"
          ? "Assessment, whole lesson"
          : "Assessment",
      state: a.draft?.state ?? "planned",
      kind: "assessment",
      pinned: false,
      assessment: chip,
      provenance: a.provenance,
      ...(rule ? { rule } : {}),
    });
  }
  return cards;
}

/**
 * The cards with their paper-clip counts: the files attached to each of a
 * card's lessons, added up. `counts` is keyed by group and lesson id.
 */
export function withClips(
  cards: ReadonlyMap<SlotKey, CardModel>,
  counts: ReadonlyMap<string, number>,
): Map<SlotKey, CardModel> {
  const out = new Map<SlotKey, CardModel>();
  for (const [slotKey, card] of cards) {
    const clips = card.lessonIds.reduce(
      (n, id) => n + (counts.get(clipKey(card.groupId, id)) ?? 0),
      0,
    );
    out.set(slotKey, clips > 0 ? { ...card, clips } : card);
  }
  return out;
}

/** The key `withClips` reads: a lesson of one group. */
export const clipKey = (groupId: string, lessonId: string) =>
  `${groupId}\u0000${lessonId}`;

/** Two periods hold the same card: one lesson across both, or nothing in either. */
export function sameCard(a: CardModel | null, b: CardModel | null): boolean {
  if (a === null || b === null) return a === b;
  return a.id === b.id;
}

/**
 * The declared band's face: one topic by its title, several led by the most
 * recent with a count of the rest ("Trade (and 4 earlier topics)"), so a
 * cut-off face never reads as the first topic of the year. The full list is
 * the cell's description.
 */
export function declaredBand(topics: readonly string[]): string {
  const last = topics.at(-1);
  if (last === undefined) return "";
  const earlier = topics.length - 1;
  return earlier === 0
    ? last
    : `${last} (and ${earlier} earlier ${earlier === 1 ? "topic" : "topics"})`;
}

/** Each group's declared topics and the day the band ends, for BoardOptions. */
export function declaredFor(
  bands: readonly DeclaredView[],
): Map<GroupId, { before: IsoDate; topics: string[] }> {
  return new Map(
    bands.map((b) => [b.groupId, { before: b.before, topics: b.topics }]),
  );
}

/** What a stranded lesson waits for, by what happened to its slot. */
const WAITING: Partial<Record<SlotStatus, string>> = {
  cancelled: "not moved until you accept a new plan",
  cover: "choose what the class did in the cover lesson",
};

/**
 * The lesson a cell holds, in words, for its aria-describedby: "Markets, 2 of
 * 4, planned". A lesson whose slot was cancelled after the plan was accepted
 * says it has not moved yet; one that needs a decision says so, and what it
 * waits for.
 */
export function describeCard(card: CardModel, status: SlotStatus): string {
  const what = [card.title, card.sub].filter(Boolean).join(", ");
  if (card.stranded) {
    const waiting = WAITING[status];
    return `${what}, ${status === "open" ? "" : `${status}, `}${NEEDS_DECISION}${waiting ? `: ${waiting}` : ""}`;
  }
  const reason =
    card.rule && card.kind === "assessment"
      ? card.rule.reason
      : card.extra
        ? extraWhy(card.extra.reason)
        : "";
  if (status === "cancelled")
    return `${what}, cancelled, not moved until you accept a new plan`;
  const parts = [what];
  if (reason) parts.push(reason);
  if (card.kind !== "assessment")
    parts.push(STATE_LABEL[card.state].toLowerCase());
  else if (card.rule && card.state !== "planned")
    parts.push(DRAFT_STATE_WORDS[card.state] ?? card.state);
  if (card.assessment && card.kind !== "assessment")
    parts.push(
      card.rule
        ? `with ${card.assessment.title} in the lesson, ${DRAFT_LABEL}: ${card.rule.reason}`
        : `with ${card.assessment.title} in the lesson`,
    );
  if (card.pinned) parts.push("pinned by you");
  if (card.clips)
    parts.push(
      `${card.clips === 1 ? "1 file" : `${card.clips} files`} attached`,
    );
  return parts.join(", ");
}
