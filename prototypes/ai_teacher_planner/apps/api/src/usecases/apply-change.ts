import {
  CHANGE_LOG_NOTE,
  type ChangePlan,
  changeCorrections,
  changeLabel,
  changePinConflicts,
  freshOnHead,
  type IsoDate,
  type PlanChange,
  type PlanInputs,
  type PlanRevision,
  pinConflictReason,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type {
  Decisions,
  PackStore,
  Repos,
  RevisionDecisions,
  StoredDisruption,
} from "../repos/ports.ts";
import type { Principal } from "../routes/require-access.ts";
import { acceptPlan } from "./accept-plan.ts";
import { loadPlanInputs } from "./plan-inputs.ts";
import {
  decisionRefusalOf,
  headsToPlan,
  type ResolvedChange,
  requireChangeAccess,
  resolveChange,
} from "./preview-change.ts";

export interface ApplyChangeBody {
  change: PlanChange;
  /** "apply": store it and accept the listed proposals. "record-only": store it, accept nothing (decide later). */
  mode: "apply" | "record-only";
  accept: {
    planId: string;
    baseRevisionId: string | null;
    candidateKey: string;
  }[];
}

export interface ApplyChangeResult {
  /** The rows of a disruption it added; empty for any other change. */
  disruptions: StoredDisruption[];
  /** How many changes it made to the lesson log of past lessons (entries written, or the planner's entries deleted). */
  corrections: number;
  /** The plans whose proposal became the head, with the new revision. */
  accepted: { planId: string; revisionId: string }[];
}

/** Stores what the change stores. The only place a change writes the database. */
function storeChange(repos: Repos, r: ResolvedChange, now: Date): void {
  if (r.removeBatch !== null) repos.disruptions.removeBatch(r.removeBatch);
  if (r.addRows.length > 0) repos.disruptions.add(r.addRows);
  for (const k of r.classifications) repos.events.upsert(k, now.toISOString());
  if (r.timetable !== null) repos.timetable.saveVersion(r.timetable);
  if (r.terms !== null) repos.settings.saveTerms(r.terms);
  if (r.calendar !== null) repos.calendar.replaceCalendar(r.calendar);
  for (const [courseId, decisions] of r.decisions)
    for (const kind of Object.keys(decisions) as (keyof Decisions)[]) {
      const rows = decisions[kind];
      if (rows) repos.decisions.replace(courseId, kind, rows);
    }
}

/** For each course the change stores decisions for, its rows of each kind it replaces, before the change. */
function decisionsBefore(
  repos: Repos,
  r: ResolvedChange,
): Map<string, Partial<Decisions>> {
  const out = new Map<string, Partial<Decisions>>();
  for (const [courseId, decisions] of r.decisions) {
    const stored = repos.decisions.forCourse(courseId);
    const kinds = Object.keys(decisions) as (keyof Decisions)[];
    out.set(
      courseId,
      Object.fromEntries(
        kinds.map((k) => [k, stored[k]]),
      ) as Partial<Decisions>,
    );
  }
  return out;
}

/** The rows before beside the rows as stored, listed as the repository lists them so undo can compare. */
function withRowsAfter(
  repos: Repos,
  before: Map<string, Partial<Decisions>>,
): Map<string, RevisionDecisions> {
  const out = new Map<string, RevisionDecisions>();
  for (const [courseId, rows] of before) {
    const stored = repos.decisions.forCourse(courseId);
    const kinds = Object.keys(rows) as (keyof Decisions)[];
    out.set(
      courseId,
      Object.fromEntries(
        kinds.map((k) => [k, { before: rows[k], after: stored[k] }]),
      ) as RevisionDecisions,
    );
  }
  return out;
}

/**
 * Refuses (409 `pin-unavailable`, in both modes) a `decisions` change whose
 * own new pin the engine cannot honour on the plan as stored now: a pin
 * conflict naming one of its pins in the plan sequenced from the stored
 * inputs, the change included, on top of the head. Called once the change is
 * stored, inside the transaction, so the refusal stores nothing.
 */
function refuseUnhonouredPins(
  repos: Repos,
  packs: PackStore,
  change: PlanChange,
  before: readonly { head: PlanRevision; inputs: PlanInputs }[],
  today: IsoDate,
): void {
  if (change.kind !== "decisions" || !change.pins?.length) return;
  const plan = before.find((b) => b.head.planId === change.courseId);
  if (!plan) return;
  const candidate = freshOnHead(
    loadPlanInputs(repos, packs, change.courseId, today),
    plan.head.snapshot,
  );
  const [conflict] = changePinConflicts(
    change.pins.map((p) => p.id),
    candidate.conflicts,
  );
  if (conflict)
    throw new ApiError(409, "pin-unavailable", pinConflictReason(conflict));
}

/**
 * Records a change she previewed, in one transaction (spec 10.8): the fact or
 * decision is stored, with what it does to the log of past lessons (in both
 * modes: it is part of the fact; see `changeCorrections`). In "apply" mode each listed
 * proposal is then made again from the database and accepted as `acceptPlan`
 * does, keeping with each new revision the decision rows of its course that the
 * change replaced, so undo can put them back (`undoPlan`); if any is stale (the
 * head moved on, or the plan is no longer the one she saw), the answer is 409 and nothing is stored, not even the fact.
 * A `decisions` change whose new slot pin is refused (`decisionRefusalOf`, as the
 * preview refuses it) or not honoured is 409 `pin-unavailable`, in both modes.
 */
export function applyPlanChange(
  repos: Repos,
  packs: PackStore,
  principal: Principal,
  body: ApplyChangeBody,
  today: IsoDate,
  now: Date,
  newId: () => string = () => `r:${crypto.randomUUID()}`,
): ApplyChangeResult {
  return applyResolved(
    repos,
    packs,
    principal,
    body,
    () => resolveChange(repos, body.change, now, "save"),
    today,
    now,
    newId,
  );
}

/**
 * `applyPlanChange` with the change resolved by `resolve`, inside the
 * transaction (a re-import resolves to the import its use case read).
 */
export function applyResolved(
  repos: Repos,
  packs: PackStore,
  principal: Principal,
  body: ApplyChangeBody,
  resolve: () => ResolvedChange,
  today: IsoDate,
  now: Date,
  newId: () => string = () => `r:${crypto.randomUUID()}`,
): ApplyChangeResult {
  requireChangeAccess(principal, body.change);
  if (body.mode === "record-only" && body.accept.length > 0)
    throw new ApiError(
      422,
      "record-only-accepts-nothing",
      "Recording a change to decide later accepts no plan.",
    );
  return repos.transaction(() => {
    const resolved = resolve();
    const refused = decisionRefusalOf(repos, packs, body.change, today);
    if (refused !== null) throw new ApiError(409, "pin-unavailable", refused);
    const before = headsToPlan(repos, packs).map((head) => ({
      head,
      inputs: loadPlanInputs(repos, packs, head.planId, today),
    }));
    const replacing = decisionsBefore(repos, resolved);
    storeChange(repos, resolved, now);
    refuseUnhonouredPins(repos, packs, body.change, before, today);
    const replaced = withRowsAfter(repos, replacing);
    let corrections = 0;
    for (const { head, inputs } of before) {
      const plan: ChangePlan = {
        planId: head.planId,
        baseRevisionId: head.id,
        head: head.snapshot,
        inputsBefore: inputs,
        inputsAfter: loadPlanInputs(repos, packs, head.planId, today),
      };
      const entries = changeCorrections(plan);
      repos.facts.removeNoted(
        entries.filter((e) => e.outcome === "assumed"),
        CHANGE_LOG_NOTE,
      );
      repos.facts.append(
        entries.flatMap((e) =>
          e.outcome === "assumed" ? [] : [{ ...e, outcome: e.outcome }],
        ),
      );
      corrections += entries.length;
    }
    const label = changeLabel(body.change);
    const accepted = body.accept.map((a) => {
      const revision = acceptPlan(
        repos,
        packs,
        a.planId,
        today,
        { baseRevisionId: a.baseRevisionId, candidateKey: a.candidateKey },
        { id: newId(), createdAt: now.toISOString() },
        label,
        replaced.get(a.planId) ?? {},
      );
      return { planId: a.planId, revisionId: revision.id };
    });
    return { disruptions: resolved.addRows, corrections, accepted };
  });
}
