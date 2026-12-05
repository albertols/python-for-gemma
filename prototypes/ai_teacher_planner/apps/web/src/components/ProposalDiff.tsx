import {
  belowBufferSentence,
  type Checkpoint,
  type Conflict,
  extraNote,
  extraTotals,
  type GroupId,
  type GroupOverride,
  heldBackSentence,
  type LessonId,
  lessonsFor,
  neverPlaced,
  type PlanDiff,
  type PlanDiffEntry,
  type PlanMetrics,
  type PlanSnapshot,
  type Proposal,
  parseLessonId,
  reportNameOf,
  type SlotKey,
  type SowItem,
  type SpreadSummary,
  shortReportName,
  spreadOf,
} from "@planner/domain";
import { useId } from "react";
import { fullDay, longDate } from "../lib/dates.ts";
import { PURPOSE_LABEL, STATE_LABEL } from "../lib/plan-words.ts";

/** How the dialog names lessons and items: "Markets 3 of 4", "20 mark". */
export interface LessonNames {
  lesson(groupId: GroupId, lessonId: LessonId): string;
  item(itemId: string): string;
  /** How many lessons of its own the item has for the group (her scheme's count, extras left out); null when the item is not in the scheme. */
  own(groupId: GroupId, itemId: string): number | null;
  /** A lesson id whose item is in the scheme but whose number is past its end: "Markets lesson 5, but Markets has 4 lessons". Null otherwise. */
  pastTheEnd(groupId: GroupId, lessonId: LessonId): string | null;
  /** The item is an assessment with a date of its own. */
  dated(itemId: string): boolean;
}

/** Names from the course's scheme; an id the scheme no longer has is shown as it is. */
export function namesFrom(
  items: readonly SowItem[],
  overrides: readonly GroupOverride[],
): LessonNames {
  const byId = new Map(items.map((i) => [i.id, i]));
  return {
    lesson(groupId, lessonId) {
      const id = parseLessonId(lessonId);
      if (id.kind === "spare") return "Spare lesson";
      const item = id.kind === "other" ? undefined : byId.get(id.itemId);
      if (!item || id.kind === "other") return lessonId;
      // an extra lesson is told apart by its words; its "of" comes from the plan (`withExtraNames`)
      if (id.kind === "extra") return `${item.title} — extra lesson ${id.n}`;
      return `${item.title} ${id.n} of ${lessonsFor(item, overrides, groupId)}`;
    },
    item: (itemId) => byId.get(itemId)?.title ?? itemId,
    own(groupId, itemId) {
      const item = byId.get(itemId);
      return item ? lessonsFor(item, overrides, groupId) : null;
    },
    pastTheEnd(groupId, lessonId) {
      // only her own lessons can be past the end: an extra lesson never is
      const id = parseLessonId(lessonId);
      if (id.kind !== "lesson") return null;
      const item = byId.get(id.itemId);
      if (!item || item.kind === "assessment") return null;
      const of = lessonsFor(item, overrides, groupId);
      if (id.n <= of) return null;
      return `${item.title} lesson ${id.n}, but ${item.title} has ${of} ${of === 1 ? "lesson" : "lessons"}`;
    },
    dated: (itemId) => byId.get(itemId)?.assessment?.date != null,
  };
}

/**
 * The names, with the lessons of the plan's revision block (the engine's
 * `Placement.purpose`) called "Revision and exam practice" instead of
 * "Spare lesson".
 */
export function withRevisionNames(
  names: LessonNames,
  plan: Pick<PlanSnapshot, "placements">,
): LessonNames {
  const revision = new Set(
    plan.placements
      .filter((p) => p.purpose === "revision")
      .map((p) => `${p.groupId}\u0000${p.lessonId}`),
  );
  return {
    ...names,
    lesson: (groupId, lessonId) =>
      revision.has(`${groupId}\u0000${lessonId}`)
        ? PURPOSE_LABEL.revision
        : names.lesson(groupId, lessonId),
  };
}

/**
 * The names, with an extra lesson's "of" and her own lessons' totals taken from
 * the plan's extras: "Prices — extra lesson 1 of 1", and "Prices 1 of 3" for an
 * item of 2 lessons and 1 extra, as the board says them.
 */
export function withExtraNames(
  names: LessonNames,
  plan: Pick<PlanSnapshot, "placements" | "spread">,
): LessonNames {
  const totals = extraTotals(plan);
  return {
    ...names,
    lesson(groupId, lessonId) {
      const base = names.lesson(groupId, lessonId);
      const id = parseLessonId(lessonId);
      // a lesson the scheme no longer has, or one with no extras, keeps its name
      if (base === lessonId || (id.kind !== "lesson" && id.kind !== "extra"))
        return base;
      if (id.kind === "extra")
        return `${names.item(id.itemId)} — extra lesson ${id.n} of ${extraNote(totals, id.itemId, id.n).of}`;
      const own = names.own(groupId, id.itemId) ?? 0;
      const more = own > 0 ? (totals.get(id.itemId)?.count ?? 0) : 0;
      return more === 0
        ? base
        : `${names.item(id.itemId)} ${id.n} of ${own + more}`;
    },
  };
}

/** "Monday 23 November, period 5". */
function whenOf(slotKey: SlotKey | null): string {
  if (slotKey === null) return "does not fit";
  const [, date = "", period = ""] = slotKey.split("|");
  return `${fullDay(date)}, period ${period}`;
}

const FROZEN_LESSON =
  "This lesson is in the next two teaching days, so it stays where it is.";
const FROZEN_ASSESSMENT =
  "This assessment is in the next two teaching days, so it stays where it is.";

/** A lesson the scheme does not have, named by its item when the item is there. */
function unknownLesson(
  groupId: GroupId,
  lessonId: LessonId,
  names: LessonNames,
): string {
  return (
    names.pastTheEnd(groupId, lessonId) ??
    `"${lessonId}", which is not in the scheme`
  );
}

/** One plain sentence for a conflict, naming the group and the lesson or assessment. */
export function conflictSentence(c: Conflict, names: LessonNames): string {
  switch (c.kind) {
    case "assessment-no-slot":
      // an undated assessment is dated today in the conflict: that is not its date
      return `${c.groupId}: there is no lesson left for "${names.item(c.itemId)}"${names.dated(c.itemId) ? ` on ${longDate(c.date)}` : ""}.`;
    case "position-unknown":
      return `${c.groupId}: the position names ${unknownLesson(c.groupId, c.lessonId, names)}, so nothing is planned for this group.`;
    case "pin-lesson-unknown":
      return `${c.groupId}: a pin names ${unknownLesson(c.groupId, c.lessonId, names)}, so the pin is not used.`;
    case "pin-frozen":
      return `${c.groupId}, ${names.lesson(c.groupId, c.lessonId)}: ${FROZEN_LESSON}`;
    case "anchor-frozen":
      return `${c.groupId}, ${names.item(c.itemId)}: ${FROZEN_ASSESSMENT}`;
    case "pin-slot-unavailable":
      return `${c.groupId}: ${names.lesson(c.groupId, c.lessonId)} is pinned to ${whenOf(c.slotKey)}, which has no lesson now.`;
    case "swap-unavailable":
      return `${c.groupId}: ${names.lesson(c.groupId, c.lessonId)} cannot be taught in the cover lesson on ${whenOf(c.slotKey)}, because it is already taught, in the next two teaching days or not in the scheme. The lesson planned there stays, with cover.`;
    case "homework-unavailable":
      return c.reason === "frozen"
        ? `${c.groupId}, ${names.lesson(c.groupId, c.lessonId)}: This lesson is in today or the next teaching day, so it stays where it is and is not set as homework.`
        : `${c.groupId}: homework names ${unknownLesson(c.groupId, c.lessonId, names)}, so nothing is set as homework.`;
    case "hold-lesson-unknown":
      return `A hold names "${c.lessonId}", which is not in the scheme, so no lesson is held back.`;
    case "not-after-missed":
      return `${c.groupId}: ${names.lesson(c.groupId, c.lessonId)} should be taught by ${longDate(c.date)} but ${c.plannedDate ? `is planned for ${longDate(c.plannedDate)}` : "does not fit in the plan"}.`;
    case "hl-prerequisite":
      return `${c.groupId}: ${names.lesson(c.groupId, c.lessonId)} needs "${names.item(c.prerequisiteItemId)}" first, which ${c.finishesOn ? `finishes on ${longDate(c.finishesOn)}` : "is not planned yet"}.`;
    case "draft-no-lesson":
      // her own item linked to a report: the report may be past or undated, so no period is named
      if (!c.itemId.startsWith("draft:"))
        return `${c.groupId}: no lesson to put "${names.item(c.itemId)}" in for ${shortReportName(reportNameOf(c.reportKey))}, so it is not placed.`;
      return `${c.groupId}: no lesson in ${shortReportName(reportNameOf(c.reportKey))}'s period for its assessment, so nothing is drafted.`;
    case "report-gone":
      return `${c.groupId}: "${names.item(c.itemId)}" is linked to ${reportNameOf(c.reportKey)}, which the calendar no longer has. Give it a date or link it again.`;
  }
}

export interface SummaryRow {
  label: string;
  values: Record<GroupId, string>;
}

/**
 * The name of the row of lessons that are never placed. They are not placed
 * at all: they do not fit before the plan's revision block, or before its
 * official exam when it has no block (spec 10.6).
 */
export function unplacedLabel(checkpoints: readonly Checkpoint[]): string {
  if (checkpoints.some((c) => c.kind === "revision"))
    return "Lessons that do not fit before revision";
  if (checkpoints.some((c) => c.kind === "exam"))
    return "Lessons that do not fit before the exam";
  return "Lessons that do not fit";
}

/**
 * The before-and-after summary, one row per measure and one value per group:
 * "12 → 13" when it changes, "13" when it does not (or on a first plan).
 * `checkpoints` are the candidate's: they name the row of lessons that do not fit.
 */
export function summaryRows(
  before: PlanMetrics | null,
  after: PlanMetrics,
  checkpoints: readonly Checkpoint[] = [],
): SummaryRow[] {
  const groups = Object.keys(after.perGroup).sort();
  type M = PlanMetrics["perGroup"][string];
  const row = (label: string, show: (m: M) => string): SummaryRow => {
    const values: Record<GroupId, string> = {};
    for (const g of groups) {
      const now = after.perGroup[g] as M;
      const was = before?.perGroup[g];
      const a = show(now);
      const b = was ? show(was) : a;
      values[g] = a === b ? a : `${b} → ${a}`;
    }
    return { label, values };
  };
  return [
    row("Lessons placed", (m) => String(m.placed)),
    row("Spare lessons", (m) => String(m.spare)),
    row(PURPOSE_LABEL.revision, (m) => String(m.revision)),
    row(unplacedLabel(checkpoints), (m) => String(m.overflow)),
    row("Last content lesson", (m) =>
      m.lastContentDate ? longDate(m.lastContentDate) : "None",
    ),
    row("Official exam", (m) =>
      m.officialExam
        ? `${m.officialExam.code} on ${longDate(m.officialExam.date)}`
        : "None",
    ),
  ];
}

/**
 * The lessons hit by a change (a cancelled slot, or a slot that is gone),
 * across all groups and in the engine's order; then every other change by
 * group, in group order.
 */
export function changesByGroup(diff: PlanDiff): {
  hit: PlanDiffEntry[];
  byGroup: { groupId: GroupId; entries: PlanDiffEntry[] }[];
} {
  const rest = diff.entries.filter((e) => !e.hitByDisruption);
  const groups = [...new Set(rest.map((e) => e.groupId))].sort();
  return {
    hit: diff.entries.filter((e) => e.hitByDisruption),
    byGroup: groups.map((groupId) => ({
      groupId,
      entries: rest.filter((e) => e.groupId === groupId),
    })),
  };
}

/** "Chapter 33 to Chapter 36 (4 topics)": the covers of a draft, as the scheme screen says them. */
function coversWords(ids: readonly string[], names: LessonNames): string {
  const titles = ids.map((id) => names.item(id));
  if (titles.length === 0) return "nothing yet";
  if (titles.length === 1) return titles[0] as string;
  if (titles.length === 2) return `${titles[0]} and ${titles[1]}`;
  return `${titles[0]} to ${titles.at(-1)} (${titles.length} topics)`;
}

/** A draft's change in a line: "Assessment for Report 4: new, Friday 5 March, period 6: 7 days before Report 4 (12 Mar)". */
function draftSentence(
  e: PlanDiffEntry & { draft: NonNullable<PlanDiffEntry["draft"]> },
  names: LessonNames,
): string {
  const { title, reason, replacedBy, covers } = e.draft;
  const cause = e.slotGone
    ? "its lesson slot no longer exists"
    : e.hitByDisruption
      ? "its lesson was cancelled"
      : null;
  if (replacedBy !== null) return `${title}: now yours`;
  if (covers) return `${title}: now covers ${coversWords(covers.after, names)}`;
  switch (e.change) {
    case "added":
      return `${title}: new, ${whenOf(e.to)}: ${reason}`;
    case "removed":
      return cause
        ? `${title}: ${cause}, so it is no longer drafted`
        : `${title}: no longer drafted`;
    default:
      return `${title}: ${cause ? `${cause}, so it ` : ""}moved, ${whenOf(e.from)} → ${whenOf(e.to)}`;
  }
}

/**
 * An extra lesson's change, from the entry's own words so a removed extra is
 * named as the old plan had it: "Prices — extra lesson 1 of 1: new, Friday 4
 * December, period 6: set in most past papers", "…: moved, A → B", "…: removed".
 */
function extraSentence(
  e: PlanDiffEntry,
  extra: NonNullable<PlanDiffEntry["extra"]>,
  hit: string,
  names: LessonNames,
): string {
  const x = parseLessonId(e.lessonId);
  const title = names.item(x.kind === "extra" ? x.itemId : e.lessonId);
  const what = `${title} — extra lesson ${extra.n} of ${extra.of}: ${hit}`;
  switch (e.change) {
    case "cover-work":
      return `${what}${whenOf(e.from)}, now taught as cover work`;
    case "added":
      return `${what}new, ${whenOf(e.to)}: ${extra.reason}`;
    case "removed":
      return `${what}removed`;
    case "state":
      return `${what}${whenOf(e.to ?? e.from)}, ${e.fromState ? STATE_LABEL[e.fromState] : "none"} → ${e.toState ? STATE_LABEL[e.toState] : "none"}`;
    case "correction":
      if (e.toState === "half")
        return `${what}half done on ${whenOf(e.from)}, carries on ${whenOf(e.to)}`;
      if (e.toState !== "skipped")
        return `${what}${whenOf(e.from)}, ${e.fromState ? STATE_LABEL[e.fromState] : "none"} → ${e.toState ? STATE_LABEL[e.toState] : "none"}`;
      return `${what}did not happen on ${whenOf(e.from)}, now ${whenOf(e.to)}`;
    default:
      return `${what}moved, ${whenOf(e.from)} → ${whenOf(e.to)}`;
  }
}

/** What her absence did to a lesson that lost a cover slot, by her choice for the slot. */
const COVER_HIT: Record<NonNullable<PlanDiffEntry["cover"]>, string> = {
  lost: "marked lost while you were away. ",
  swap: "moved to make room for the lesson swapped in. ",
  kept: "its lesson had cover, and the plan moves it on. ",
};

/** Why a lesson lost its slot: the slot is gone, it was cancelled, or she was absent. */
function hitWords(e: PlanDiffEntry): string {
  if (e.slotGone) return "its lesson slot no longer exists. ";
  if (!e.hitByDisruption) return "";
  return e.cover ? COVER_HIT[e.cover] : "its lesson was cancelled. ";
}

/** One change with its old and new date: "Markets 3 of 4: Monday 23 November, period 5 → Wednesday 25 November, period 2". */
export function changeSentence(e: PlanDiffEntry, names: LessonNames): string {
  if (e.draft) return draftSentence({ ...e, draft: e.draft }, names);
  const hit = hitWords(e);
  if (e.extra) return extraSentence(e, e.extra, hit, names);
  const what = `${names.lesson(e.groupId, e.lessonId)}: ${hit}`;
  switch (e.change) {
    case "cover-work":
      return `${what}${whenOf(e.from)}, now taught as cover work`;
    case "added":
      return `${what}new, ${whenOf(e.to)}`;
    case "state":
      return `${what}${whenOf(e.to ?? e.from)}, ${e.fromState ? STATE_LABEL[e.fromState] : "none"} → ${e.toState ? STATE_LABEL[e.toState] : "none"}`;
    case "correction":
      // an earlier answer she changed ("it was skipped" is now "taught")
      if (e.toState === "half")
        return `${what}half done on ${whenOf(e.from)}, carries on ${whenOf(e.to)}`;
      if (e.toState !== "skipped")
        return `${what}${whenOf(e.from)}, ${e.fromState ? STATE_LABEL[e.fromState] : "none"} → ${e.toState ? STATE_LABEL[e.toState] : "none"}`;
      return `${what}did not happen on ${whenOf(e.from)}, now ${whenOf(e.to)}`;
    default:
      return `${what}${whenOf(e.from)} → ${whenOf(e.to)}`;
  }
}

/**
 * What the spread held back and which groups it left below her buffer, as the
 * scheme screen says them: one sentence each, held-back extras first.
 */
export function heldBackLines(
  s: SpreadSummary | null,
  names: LessonNames,
): string[] {
  if (s === null) return [];
  return [
    ...s.heldBack.map((h) => heldBackSentence(h, names.item(h.itemId))),
    ...s.belowBuffer.map((b) => belowBufferSentence(b, s.buffer)),
  ];
}

/** Shown in full; longer lists keep the rest folded away. */
const SHOWN = 10;

/** What a proposal would do: the summary per group, the conflicts, and every change. */
export function ProposalDiff({
  proposal,
  names,
}: {
  proposal: Proposal;
  names: LessonNames;
}) {
  const ids = useId();
  const checkpoints = proposal.candidate.checkpoints;
  const rows = summaryRows(proposal.before, proposal.after, checkpoints);
  const named = withExtraNames(
    withRevisionNames(names, proposal.candidate),
    proposal.candidate,
  );
  const extraLines = heldBackLines(spreadOf(proposal.candidate), named);
  const never = neverPlaced(proposal.candidate);
  const unplaced = Object.keys(never)
    .sort()
    .map((g) => ({ groupId: g, lessonIds: never[g] ?? [] }));
  const unplacedTitle = unplacedLabel(checkpoints);
  const groups = Object.keys(proposal.after.perGroup).sort();
  const { hit, byGroup } = changesByGroup(proposal.diff);
  const changes = new Map(byGroup.map((g) => [g.groupId, g.entries]));
  const hitGroups = new Set(hit.map((e) => e.groupId));
  const sentence = (e: PlanDiffEntry) => changeSentence(e, named);
  return (
    <div className="space-y-5">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="mb-1 text-left font-semibold">
          Before and after, by group
        </caption>
        <thead>
          <tr className="border-b border-border">
            <td />
            {groups.map((g) => (
              <th key={g} scope="col" className="py-1 pr-3">
                {g}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-border">
              <th scope="row" className="py-1 pr-3 font-normal">
                {r.label}
              </th>
              {groups.map((g) => (
                <td key={g} className="py-1 pr-3">
                  {r.values[g]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {unplaced.length > 0 ? (
        <section aria-label={unplacedTitle}>
          <h3 className="font-semibold">{unplacedTitle}</h3>
          <ul className="list-disc pl-5">
            {unplaced.map((u) => (
              <li key={u.groupId}>
                {`${u.groupId}: ${u.lessonIds.map((id) => named.lesson(u.groupId, id)).join(", ")}`}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby={`${ids}-conflicts`}>
        <h3 id={`${ids}-conflicts`} className="font-semibold">
          Conflicts
        </h3>
        {proposal.conflicts.length === 0 ? (
          <p>No conflicts.</p>
        ) : (
          <ul className="list-disc pl-5">
            {proposal.conflicts.map((c, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two conflicts can read the same, and the list is never reordered
              <li key={`${n}-${c.kind}`}>{conflictSentence(c, named)}</li>
            ))}
          </ul>
        )}
      </section>

      {extraLines.length > 0 ? (
        <section aria-labelledby={`${ids}-extra`}>
          <h3 id={`${ids}-extra`} className="font-semibold">
            Extra lessons
          </h3>
          <ul className="list-disc pl-5">
            {extraLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby={`${ids}-changes`}>
        <h3 id={`${ids}-changes`} className="font-semibold">
          Changes
        </h3>
        {hit.length > 0 ? (
          <section
            aria-label="Lessons that lost their slot"
            className="mt-2 rounded-md border-l-4 border-danger bg-muted p-2"
          >
            <h4 className="font-medium">Lessons that lost their slot</h4>
            <ul className="list-disc pl-5">
              {hit.map((e) => (
                <li key={`${e.groupId}-${e.lessonId}-${e.change}`}>
                  {`${e.groupId}, ${sentence(e)}`}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {groups.map((g) => {
          const mine = changes.get(g) ?? [];
          return (
            <section key={g} aria-label={`Changes for ${g}`} className="mt-2">
              <h4 className="font-medium">{g}</h4>
              {mine.length === 0 ? (
                <p className="text-muted-foreground">
                  {hitGroups.has(g)
                    ? `Nothing else moves for ${g}.`
                    : `Nothing moves for ${g}.`}
                </p>
              ) : (
                <>
                  <ul className="list-disc pl-5">
                    {mine.slice(0, SHOWN).map((e) => (
                      <li key={`${e.lessonId}-${e.change}`}>{sentence(e)}</li>
                    ))}
                  </ul>
                  {mine.length > SHOWN ? (
                    <details className="pl-5">
                      <summary>And {mine.length - SHOWN} more</summary>
                      <ul className="list-disc pl-5">
                        {mine.slice(SHOWN).map((e) => (
                          <li key={`${e.lessonId}-${e.change}`}>
                            {sentence(e)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </>
              )}
            </section>
          );
        })}
      </section>
    </div>
  );
}
