import { isDeepStrictEqual } from "node:util";
import { type CourseId, type PlanChain, redo, undo } from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { Decisions, Repos, RevisionDecisions } from "../repos/ports.ts";
import { courseOrThrow } from "./plan-inputs.ts";
import { DECISION_KEY } from "./preview-change.ts";

/** How she would name one decision of each kind, and which one it is. */
const KIND_NAME: { [K in keyof Decisions]: string } = {
  pins: "pin",
  merges: "merged lessons",
  flexEdits: "spare lesson",
  coverChoices: "cover choice",
  homework: "homework",
  holds: "hold",
};
const ROW_NAME: {
  [K in keyof Decisions]: (row: Decisions[K][number]) => string;
} = {
  pins: (r) => `${r.groupId} ${r.lessonId}`,
  merges: (r) => `${r.groupId} ${r.first} and ${r.second}`,
  flexEdits: (r) => r.slotKey,
  coverChoices: (r) => r.slotKey,
  homework: (r) => `${r.groupId} ${r.lessonId}`,
  holds: (r) => `from ${r.firstDeferredLessonId}`,
};

/**
 * Revisions stored before migration 0016 keep no record of what their change
 * replaced, only their label. These are the labels, exactly as they were
 * written into her database then, of the changes that may store a course's
 * decisions: a decisions change, cover choices, an absence or a cancellation
 * (which carries cover choices). They are historical data: never derive them
 * from `changeLabel`, whose wording may change while the stored rows do not.
 * Any other pre-0016 revision (a re-plan, a confirmation, a timetable, terms,
 * re-import or removal) stored no course decision.
 */
const PRE_0016_DECISION_LABELS: readonly string[] = [
  "Plan decisions",
  "Cover choices",
];
const PRE_0016_DECISION_PREFIXES: readonly string[] = [
  "Absent ",
  "Lessons cancelled ",
];
const mayHaveStoredDecisions = (label: string) =>
  PRE_0016_DECISION_LABELS.includes(label) ||
  PRE_0016_DECISION_PREFIXES.some((p) => label.startsWith(p));

/** "pin p2", for each row of `kind` that differs between the two lists. */
function differing<K extends keyof Decisions>(
  kind: K,
  now: Decisions[K],
  then: Decisions[K],
): string[] {
  const key = DECISION_KEY[kind] as (row: Decisions[K][number]) => string;
  const name = ROW_NAME[kind] as (row: Decisions[K][number]) => string;
  const a = new Map(now.map((r) => [key(r), r]));
  const b = new Map(then.map((r) => [key(r), r]));
  const out: string[] = [];
  for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const row = a.get(k) ?? b.get(k);
    if (!isDeepStrictEqual(a.get(k), b.get(k)) && row !== undefined)
      out.push(`${KIND_NAME[kind]} ${name(row)}`);
  }
  return out;
}

/**
 * The head goes back to its parent, and the course's decision rows that the
 * head's change replaced (pins, merges, homework, holds, cover choices) are
 * put back as they were (M4 fixes, F.4). Facts stay: a disruption, the
 * calendar and the log are never touched, so lessons on a lost slot show as
 * stranded again (spec 10.8); school-wide rows (confirmed events, timetable,
 * terms) stay too, since other plans were accepted with them. The undone
 * revision is kept. All in one transaction; refused with nothing stored when
 * `baseRevisionId` is no longer the head, when a restored row changed after
 * the change (undo would lose a later choice), or when the head was stored
 * before migration 0016 by a change that may have stored decisions. Returns
 * how many decision rows it put back (0 for a plain re-plan).
 */
export function undoPlan(
  repos: Repos,
  courseId: CourseId,
  baseRevisionId: string,
): number {
  courseOrThrow(repos, courseId);
  return repos.transaction(() => {
    const head = repos.plans.head(courseId);
    if (head !== null && head.id !== baseRevisionId)
      throw new ApiError(
        409,
        "stale-undo",
        "The plan changed since you looked at it, so nothing was undone. Look at the plan again.",
      );
    const chain: PlanChain = {
      planId: courseId,
      headId: head?.id ?? null,
      revisions: head ? { [head.id]: head } : {},
    };
    const out = undo(chain);
    if (head === null || !out.ok || out.chain.headId === null)
      throw new ApiError(
        409,
        "nothing-to-undo",
        "There is no earlier plan to go back to.",
      );
    const replaced: RevisionDecisions | null =
      repos.plans.decisionsOf(head.id) ??
      (mayHaveStoredDecisions(head.label) ? null : {});
    if (replaced === null)
      throw new ApiError(
        409,
        "undo-unknown",
        `"${head.label}" was accepted before the planner kept what a change replaced, so undo cannot put its choices back. Change those choices where you made them instead.`,
      );
    const stored = repos.decisions.forCourse(courseId);
    const kinds = Object.keys(replaced) as (keyof Decisions)[];
    const changed = kinds.flatMap((kind) =>
      differing(kind, stored[kind], replaced[kind]?.after ?? []),
    );
    if (changed.length > 0)
      throw new ApiError(
        409,
        "decisions-changed",
        `You changed ${changed.join(", ")} after "${head.label}", so undo would lose it: change it back first, or keep this plan.`,
        changed,
      );
    let restored = 0;
    for (const kind of kinds) {
      const before = replaced[kind]?.before ?? [];
      restored += differing(kind, before, replaced[kind]?.after ?? []).length;
      repos.decisions.replace(courseId, kind, before);
    }
    repos.plans.setHead(courseId, out.chain.headId, head.id);
    return restored;
  });
}

/**
 * Redo (M6b, Task R.1): the head goes forward again to `revisionId`, a change
 * she undid, and the course's decision rows that change stored are put back
 * as it left them. Only the change she undid last: the head must still be
 * that revision's parent, and the revision the one the plan stored when she
 * undid it (`plans.redo_id`, the one the status offers). Any new head or a
 * redo clears it, so once a newer plan was accepted, even one undone too, or
 * for a change undone before migration 0023, it is refused (409 `stale-redo`)
 * with nothing stored, and so is a redo that would wipe a decision changed after the undo
 * (409 `decisions-changed`, naming each), the same rule as undo. A revision
 * stored before migration 0016 by a change that may have stored decisions is
 * refused too (`undo-unknown`). Returns how many decision rows it put back.
 */
export function redoPlan(
  repos: Repos,
  courseId: CourseId,
  revisionId: string,
): number {
  courseOrThrow(repos, courseId);
  return repos.transaction(() => {
    const revision = repos.plans.get(revisionId);
    if (revision === null || revision.planId !== courseId)
      throw new ApiError(
        409,
        "nothing-to-redo",
        "There is no undone change to redo.",
      );
    const head = repos.plans.head(courseId);
    const chain: PlanChain = {
      planId: courseId,
      headId: head?.id ?? null,
      revisions: {
        [revision.id]: revision,
        ...(head ? { [head.id]: head } : {}),
      },
    };
    const out = redo(chain, revision.id);
    // only the change undone last, which the plan stores when she undoes it: an
    // older one, or one undone before the Redo button, is never offered
    if (!out.ok || repos.plans.redoOffer(courseId)?.id !== revision.id)
      throw new ApiError(
        409,
        "stale-redo",
        `"${revision.label}" cannot be redone, because the plan has changed since you undid it.`,
      );
    const replaced: RevisionDecisions | null =
      repos.plans.decisionsOf(revision.id) ??
      (mayHaveStoredDecisions(revision.label) ? null : {});
    if (replaced === null)
      throw new ApiError(
        409,
        "undo-unknown",
        `"${revision.label}" was accepted before the planner kept what a change replaced, so redo cannot put its choices back. Change those choices where you made them instead.`,
      );
    const stored = repos.decisions.forCourse(courseId);
    const kinds = Object.keys(replaced) as (keyof Decisions)[];
    // undo left each kind as it was before the change: anything else was changed since
    const changed = kinds.flatMap((kind) =>
      differing(kind, stored[kind], replaced[kind]?.before ?? []),
    );
    if (changed.length > 0)
      throw new ApiError(
        409,
        "decisions-changed",
        `You changed ${changed.join(", ")} after undoing "${revision.label}", so redo would lose it: change it back first, or keep this plan.`,
        changed,
      );
    let restored = 0;
    for (const kind of kinds) {
      const after = replaced[kind]?.after ?? [];
      restored += differing(kind, after, replaced[kind]?.before ?? []).length;
      repos.decisions.replace(courseId, kind, after);
    }
    repos.plans.setHead(courseId, revision.id, null);
    return restored;
  });
}
