import { ibWorld, paceWorld, ruleWorld, spreadWorld } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { realInputsKey } from "./drafts.ts";
import { draftsOf, type PlanInputs, type PlanSnapshot } from "./plan.ts";
import { partRuns, shardedBy } from "./prop-shards.ts";
import {
  acceptProposal,
  freshOnHead,
  headSnapshot,
  isUpToDate,
  type PlanChain,
  propose,
  snapshotKey,
  undo,
} from "./revisions.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";

const shardedTest = shardedBy(test);

const base = paceWorld();
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** Vitest's own deep equality, as a yes or no. */
const isDeepStrictEqual = (a: unknown, b: unknown): boolean => {
  try {
    expect(a).toStrictEqual(b);
    return true;
  } catch {
    return false;
  }
};
const run = { numRuns: 25 };
/**
 * By hand: `PLANNER_STRESS=<name>:<runs>:<seed>` runs the property of that
 * name with that many runs from that seed (the default otherwise).
 */
const stress = (
  name: string,
  usual: { numRuns: number },
): { numRuns: number; seed?: number } => {
  const [which, runs, seed] = (process.env.PLANNER_STRESS ?? "").split(":");
  return which === name && runs
    ? { numRuns: Number(runs), ...(seed ? { seed: Number(seed) } : {}) }
    : usual;
};
/** A property's time limit: a minute, or an hour for a run by hand. */
const limit = process.env.PLANNER_STRESS ? 3_600_000 : 60_000;
/** ruleWorld's Report 4 (due 12 Mar 2027), for a quiz linked to it. */
const REPORT_4 = Object.keys(ruleWorld().drafting?.rule.choices ?? {}).find(
  (k) => k.endsWith("Report 4: Long"),
) as NonNullable<NonNullable<SowItem["assessment"]>["forReport"]>;
const cancelled = (keys: string[], today: string): PlanInputs => ({
  ...base,
  today,
  slots: base.slots.map((s) =>
    keys.includes(s.key) ? { ...s, status: "cancelled" as const } : s,
  ),
});
const open = base.slots.filter(
  (s) => s.date >= "2026-11-12" && s.date < "2026-12-23",
);
const TODAYS = ["2026-11-09", "2026-11-16", "2026-11-23", "2026-12-01"];

/** A world: some cancelled slots and a today. */
const worlds = fc
  .record({
    cut: fc.array(fc.nat(open.length - 1), { maxLength: 6 }),
    today: fc.constantFrom(...TODAYS),
  })
  .map(({ cut, today }) =>
    cancelled(
      cut.map((i) => open[i]?.key ?? ""),
      today,
    ),
  );

/** A chain built by accepting a proposal for each world in turn. */
function build(inputs: PlanInputs[]): PlanChain {
  let chain: PlanChain = { planId: "p", headId: null, revisions: {} };
  inputs.forEach((w, i) => {
    const head = headSnapshot(chain);
    const p = propose({
      planId: "p",
      baseRevisionId: chain.headId,
      head,
      inputs: w,
      label: `change ${i}`,
    });
    const out = acceptProposal(chain, p, {
      id: `r${i}`,
      createdAt: "2026-11-09T09:00:00Z",
    });
    if (!out.ok) throw new Error("refused");
    chain = out.chain;
  });
  return chain;
}

describe("revision properties", () => {
  test("undo of an accept restores the head exactly and keeps every revision", () =>
    fc.assert(
      fc.property(
        fc.array(worlds, { minLength: 1, maxLength: 2 }),
        worlds,
        (before, next) => {
          const chain = build(before);
          const p = propose({
            planId: "p",
            baseRevisionId: chain.headId,
            head: headSnapshot(chain),
            inputs: next,
            label: "next",
          });
          const accepted = acceptProposal(chain, p, {
            id: "new",
            createdAt: "x",
          });
          if (!accepted.ok) throw new Error("refused");
          const undone = undo(accepted.chain);
          if (!undone.ok) throw new Error("nothing to undo");
          expect(headSnapshot(undone.chain)).toEqual(headSnapshot(chain));
          expect(undone.chain.headId).toBe(chain.headId);
          expect(Object.keys(undone.chain.revisions)).toEqual([
            ...Object.keys(chain.revisions),
            "new",
          ]);
        },
      ),
      run,
    ));

  test("a proposal for the first plan is undoable only after a second", () =>
    fc.assert(
      fc.property(worlds, (w) => {
        const chain = build([w]);
        expect(undo(chain)).toEqual({ ok: false, reason: "nothing-to-undo" });
      }),
      run,
    ));

  const pool: PlanSnapshot[] = [
    sequence(base),
    sequence(cancelled([open[3]?.key ?? ""], "2026-11-09")),
    sequence(cancelled([open[7]?.key ?? ""], "2026-11-16")),
  ];
  const variant = fc
    .record({
      from: fc.nat(pool.length - 1),
      edit: fc.constantFrom(
        "none",
        "state",
        "slot",
        "today",
        "drop",
        "reorder",
      ),
      at: fc.nat(40),
    })
    .map(({ from, edit, at }): PlanSnapshot => {
      const s = copy(pool[from] as PlanSnapshot);
      const p = s.placements[at % s.placements.length];
      if (edit === "state" && p)
        p.state = p.state === "planned" ? "taught" : "planned";
      if (edit === "slot" && p) p.slotKey = `${p.slotKey}x`;
      if (edit === "today") s.today = "2026-11-10";
      if (edit === "drop") s.placements.splice(at % s.placements.length, 1);
      if (edit === "reorder") s.placements.reverse();
      return s;
    });

  test("snapshotKey is equal exactly when snapshots are deep-equal", () =>
    fc.assert(
      fc.property(variant, variant, (a, b) => {
        expect(snapshotKey(a) === snapshotKey(b)).toBe(isDeepStrictEqual(a, b));
        expect(snapshotKey(a)).toBe(snapshotKey(copy(a)));
      }),
      { numRuns: 100 },
    ));

  /**
   * Cases for the passing of time: paceWorld, ibWorld, ruleWorld (drafting
   * on, four reports) or spreadWorld (ruleWorld with a locked "Needs more
   * time" list, M2c), with no planned dated assessment (one past its date is a
   * conflict until she says it was sat), other lesson counts, maybe one more
   * item (c5) so content runs into the spring reports, an undated assessment
   * after one item, some slots cancelled before the plan is made, other
   * revision weeks, an official exam (paceWorld; ruleWorld has its own), the
   * plan accepted on one of a few days, some later days, and maybe one lesson
   * of one group set as homework. In ruleWorld and spreadWorld the quiz may be
   * linked to Report 4 (`link`); spreadWorld runs with a buffer of 0 to 3.
   * `noop` is an edit that changes no plan (a note, a title, an AI review
   * state), made on the later days. `change` re-accepts the plan on
   * one of the later days (`at`), after a real change or none: a slot of ours
   * cancelled ahead, or one more lesson of an item.
   */
  const timeCases = fc.record({
    base: fc.constantFrom(
      "pace" as const,
      "ib" as const,
      "rule" as const,
      "spread" as const,
    ),
    homework: fc.option(fc.record({ group: fc.nat(5), item: fc.nat(10) })),
    buffer: fc.nat(3),
    more: fc.nat(20),
    counts: fc.array(fc.integer({ min: 1, max: 6 }), {
      minLength: 6,
      maxLength: 6,
    }),
    quiz: fc.option(
      fc.record({
        after: fc.nat(5),
        slotUse: fc.constantFrom("whole" as const, "in-lesson" as const),
        link: fc.boolean(),
      }),
    ),
    /** An edit that changes no plan, made after the plan is accepted (Task 4.2b). */
    noop: fc.constantFrom(
      "none" as const,
      "rowNote" as const,
      "review" as const,
      "itemTitle" as const,
      "itemNote" as const,
    ),
    change: fc.option(
      fc.record({
        at: fc.nat(10_000),
        kind: fc.constantFrom(
          "none" as const,
          "cancel" as const,
          "count" as const,
        ),
        pick: fc.nat(10_000),
      }),
    ),
    cut: fc.array(fc.nat(10_000), { maxLength: 8 }),
    revisionWeeks: fc.nat(3),
    exam: fc.option(fc.constantFrom("2027-05-12", "2027-06-08")),
    start: fc.constantFrom(
      "2026-11-09",
      "2026-11-23",
      "2026-12-07",
      "2027-01-11",
    ),
    days: fc.array(fc.nat(10_000), { minLength: 1, maxLength: 6 }),
  });
  type TimeCase = typeof timeCases extends fc.Arbitrary<infer T> ? T : never;

  /** The world of a case, and the later days it is checked on. */
  function timeWorld(c: TimeCase): { world: PlanInputs; later: string[] } {
    const w =
      c.base === "ib"
        ? ibWorld()
        : c.base === "rule"
          ? ruleWorld()
          : c.base === "spread"
            ? spreadWorld({ a30: null, buffer: c.buffer })
            : paceWorld();
    const drafting = c.base === "rule" || c.base === "spread";
    const teaching = w.items
      .filter((i) => i.kind !== "assessment")
      .map((i, n) => ({ ...i, lessons: c.counts[n % c.counts.length] ?? 1 }));
    const last = teaching.at(-1);
    if (c.more > 0 && last)
      teaching.push({ ...last, id: "c5", title: "c5", lessons: c.more });
    // her sat assessments stay (ruleWorld's a1); a planned dated one goes
    const items = [
      ...w.items
        .filter(
          (i) =>
            i.kind === "assessment" &&
            !(i.assessment?.date != null && i.assessment.status === "planned"),
        )
        .map((i) => ({ ...i, order: 0 })),
      ...teaching,
    ];
    const after = c.quiz && teaching[c.quiz.after % teaching.length];
    if (c.quiz && after)
      items.splice(items.indexOf(after) + 1, 0, {
        ...after,
        id: "q1",
        kind: "assessment",
        lessons: 0,
        title: "q1",
        assessment: {
          date: null,
          type: "Quiz",
          marks: 10,
          durationMinutes: 15,
          slotUse: c.quiz.slotUse,
          status: "planned",
          covers: [after.id],
          ...(c.quiz.link && drafting ? { forReport: REPORT_4 } : {}),
        },
      });
    const ours = new Set(w.groups.map((g) => g.id));
    const mine = w.slots.filter((s) => ours.has(s.groupId));
    const cut = new Set(c.cut.map((i) => mine[i % mine.length]?.key));
    const world: PlanInputs = {
      ...w,
      // the later of the two dates (ibWorld starts on 23 Nov)
      today: [w.today, c.start].sort().at(-1) ?? w.today,
      items: items.map((i, n) => ({ ...i, order: n + 1 })),
      slots: w.slots.map((s) =>
        cut.has(s.key) ? { ...s, status: "cancelled" as const } : s,
      ),
      revisionWeeks: c.revisionWeeks,
      homework: c.homework
        ? [
            {
              groupId: w.groups[c.homework.group % w.groups.length]?.id ?? "",
              lessonId: `${teaching[c.homework.item % teaching.length]?.id}#1`,
            },
          ]
        : [],
      exams: drafting
        ? w.exams
        : c.exam && c.base === "pace"
          ? [
              {
                id: "x1",
                code: "WBS14 01",
                title: "Unit 4",
                date: c.exam,
                session: "morning",
                durationMinutes: 120,
                groupIds: [...ours],
                source: null,
              },
            ]
          : [],
    };
    const later = [...new Set(world.slots.map((s) => s.date))]
      .filter((d) => d > world.today)
      .sort();
    return {
      world,
      later: [...new Set(c.days.map((i) => later[i % later.length] ?? ""))],
    };
  }

  /** The world after a real change made on `today` (or none). */
  function changed(
    world: PlanInputs,
    change: NonNullable<TimeCase["change"]>,
    today: string,
  ): PlanInputs {
    const w = { ...world, today };
    if (change.kind === "cancel") {
      const ours = new Set(w.groups.map((g) => g.id));
      const ahead = w.slots.filter(
        (s) => ours.has(s.groupId) && s.date > today && s.status === "open",
      );
      const key = ahead[change.pick % Math.max(ahead.length, 1)]?.key;
      return {
        ...w,
        slots: w.slots.map((s) =>
          s.key === key ? { ...s, status: "cancelled" as const } : s,
        ),
      };
    }
    if (change.kind === "count") {
      const teaching = w.items.filter((i) => i.kind !== "assessment");
      const id = teaching[change.pick % teaching.length]?.id;
      return {
        ...w,
        items: w.items.map((i) =>
          i.id === id ? { ...i, lessons: i.lessons + 1 } : i,
        ),
      };
    }
    return w;
  }

  /** Her edit that changes no plan: a note, a title, or an AI review state. */
  function noopEdit(w: PlanInputs, kind: TimeCase["noop"]): PlanInputs {
    const row = w.spread?.rows[0];
    if ((kind === "rowNote" || kind === "review") && w.spread && row) {
      const edited =
        kind === "rowNote"
          ? { ...row, note: `${row.note ?? ""} (edited)` }
          : {
              ...row,
              provenance: row.provenance.ai
                ? {
                    ...row.provenance,
                    ai: {
                      ...row.provenance.ai,
                      review:
                        row.provenance.ai.review === "edited"
                          ? ("accepted" as const)
                          : ("edited" as const),
                    },
                  }
                : { ...row.provenance, origin: "import" as const },
            };
      return {
        ...w,
        spread: { ...w.spread, rows: [edited, ...w.spread.rows.slice(1)] },
      };
    }
    if (kind === "none") return w;
    const first = w.items.find((i) => i.kind === "teaching");
    return {
      ...w,
      items: w.items.map((i) =>
        i !== first
          ? i
          : kind === "itemTitle"
            ? { ...i, title: `${i.title} (renamed)` }
            : { ...i, note: `${i.note ?? ""} (edited)` },
      ),
    };
  }

  const upToDateOn = (world: PlanInputs, head: PlanSnapshot, today: string) => {
    const w = { ...world, today };
    return isUpToDate({
      head,
      fresh: freshOnHead(w, head),
      slots: w.slots,
      flexEdits: w.flexEdits,
    });
  };

  test(
    "nothing changed: the accepted plan is up to date on every later day, also after re-accepting it for a change",
    () =>
      fc.assert(
        fc.property(timeCases, (c) => {
          const { world, later } = timeWorld(c);
          const first = sequence(world);
          const edited = noopEdit(world, c.noop);
          for (const today of later)
            expect({
              today,
              upToDate: upToDateOn(edited, first, today),
            }).toEqual({
              today,
              upToDate: true,
            });
          if (!c.change) return;
          // she accepts a new plan on a later day, as acceptProposal stores it
          const days = [...new Set(world.slots.map((s) => s.date))]
            .filter((d) => d > world.today)
            .sort();
          const at = days[c.change.at % days.length];
          if (at === undefined) return;
          const next = changed(world, c.change, at);
          const head = copy(freshOnHead(next, first));
          const nextEdited = noopEdit(next, c.noop);
          for (const today of later.filter((d) => d > at))
            expect({
              at,
              today,
              upToDate: upToDateOn(nextEdited, head, today),
            }).toEqual({ at, today, upToDate: true });
        }),
        stress("time", run),
      ),
    limit,
  );

  /** A case of the property, checked on every later day (and after its change). */
  const staleDays = (c: TimeCase): string[] => {
    const { world } = timeWorld(c);
    const first = sequence(world);
    const days = [...new Set(world.slots.map((s) => s.date))]
      .filter((d) => d > world.today)
      .sort();
    return days.filter((d) => !upToDateOn(world, first, d));
  };

  // Task 4.2b review, Important 1: the one-step matching re-run stored a head
  // whose report match rested on other extras than the ones it holds.
  test("counterexample CE1 (run 2619): the head keeps its report match on 9 Dec", () => {
    const c: TimeCase = {
      base: "spread",
      homework: { group: 0, item: 7 },
      buffer: 2,
      more: 0,
      counts: [1, 6, 5, 4, 3, 6],
      quiz: { after: 5, slotUse: "whole", link: false },
      noop: "none",
      change: null,
      cut: [],
      revisionWeeks: 2,
      exam: null,
      start: "2026-12-07",
      days: [0],
    };
    const { world } = timeWorld(c);
    const head = sequence(world);
    const fresh = freshOnHead({ ...world, today: "2026-12-09" }, head);
    expect(draftsOf(fresh).map((d) => [d.groupId, d.slotKey])).toEqual(
      draftsOf(head).map((d) => [d.groupId, d.slotKey]),
    );
    expect(head.reportMatch).toEqual(fresh.reportMatch);
    expect(staleDays(c)).toEqual([]);
  });

  test("counterexample CE2 (run 2783, seed 245425172): the head's Report 4 drafts stay on 3 Mar", () => {
    const c: TimeCase = {
      base: "spread",
      homework: null,
      buffer: 0,
      more: 13,
      counts: [1, 3, 6, 2, 1, 4],
      quiz: { after: 5, slotUse: "whole", link: false },
      noop: "none",
      change: null,
      cut: [6532],
      revisionWeeks: 0,
      exam: null,
      start: "2027-01-11",
      days: [4756, 0],
    };
    const { world } = timeWorld(c);
    const head = sequence(world);
    const fresh = freshOnHead({ ...world, today: "2027-03-03" }, head);
    expect(draftsOf(fresh).map((d) => [d.groupId, d.slotKey, d.state])).toEqual(
      draftsOf(head).map((d) => [
        d.groupId,
        d.slotKey,
        d.slotKey.split("|")[1] === undefined ||
        (d.slotKey.split("|")[1] ?? "") >= "2027-03-03"
          ? d.state
          : "assumed",
      ]),
    );
    expect(staleDays(c)).toEqual([]);
  });

  test("counterexample CE3 (seed 2002, run 756): the head's held-back entries stand while nothing changed", () => {
    const c: TimeCase = {
      base: "spread",
      homework: null,
      buffer: 0,
      more: 7,
      counts: [1, 2, 1, 6, 1, 1],
      quiz: { after: 5, slotUse: "whole", link: true },
      noop: "none",
      change: null,
      cut: [2035],
      revisionWeeks: 3,
      exam: null,
      start: "2027-01-11",
      days: [0],
    };
    expect(staleDays(c)).toEqual([]);
  });

  test("seed 4004: an undated assessment without a lesson does not make the plan stale each day", () => {
    // pace world; re-accepted on 12 Jan after one more lesson of c1, and then
    // 13 3's undated q1 has no lesson: its conflict is dated the plan's day
    const c: TimeCase = {
      base: "pace",
      homework: null,
      buffer: 0,
      more: 17,
      counts: [3, 5, 6, 2, 1, 1],
      quiz: { after: 4, slotUse: "whole", link: false },
      noop: "none",
      change: { at: 0, kind: "count", pick: 0 },
      cut: [9397, 6837],
      revisionWeeks: 3,
      exam: "2027-05-12",
      start: "2027-01-11",
      days: [1],
    };
    const { world } = timeWorld(c);
    const days = [...new Set(world.slots.map((s) => s.date))]
      .filter((d) => d > world.today)
      .sort();
    const at = days[0] as string;
    expect(at).toBe("2027-01-12");
    const next = changed(
      world,
      c.change as NonNullable<TimeCase["change"]>,
      at,
    );
    const head = copy(freshOnHead(next, sequence(world)));
    const noSlot = (s: PlanSnapshot) =>
      s.conflicts.filter(
        (x) => x.kind === "assessment-no-slot" && x.itemId === "q1",
      );
    expect(noSlot(head)).toEqual([
      expect.objectContaining({ groupId: "13 3", date: "2027-01-12" }),
    ]);
    // the next day the conflict is still there, dated that day (shown as such)
    expect(noSlot(freshOnHead({ ...next, today: "2027-01-13" }, head))).toEqual(
      [expect.objectContaining({ groupId: "13 3", date: "2027-01-13" })],
    );
    expect(days.filter((d) => d > at && !upToDateOn(next, head, d))).toEqual(
      [],
    );
    // a conflict that goes is still a change: one lesson fewer of c1 again
    const back = { ...next, items: world.items, today: "2027-01-13" };
    const fresh = freshOnHead(back, head);
    expect(noSlot(fresh)).toEqual([]);
    expect(isUpToDate({ head, fresh, slots: back.slots, flexEdits: [] })).toBe(
      false,
    );
  });

  // Task 4.2b re-review 1: the carried match holds after edits that change no
  // plan and after real changes that do not move her assessment.
  const CE1: TimeCase = {
    base: "spread",
    homework: { group: 0, item: 7 },
    buffer: 2,
    more: 0,
    counts: [1, 6, 5, 4, 3, 6],
    quiz: { after: 5, slotUse: "whole", link: false },
    noop: "none",
    change: null,
    cut: [],
    revisionWeeks: 2,
    exam: null,
    start: "2026-12-07",
    days: [0],
  };
  const laterDays = (w: PlanInputs) =>
    [...new Set(w.slots.map((s) => s.date))].filter((d) => d > w.today).sort();
  const q1Match = (s: PlanSnapshot) =>
    (s.reportMatch?.entries ?? [])
      .filter((e) => e.itemId === "q1")
      .map((e) => [e.groupId, e.reportKey]);
  const report4Drafts = (s: PlanSnapshot) =>
    draftsOf(s)
      .filter((d) => d.reportKey.endsWith("Report 4: Long"))
      .map((d) => [d.groupId, d.slotKey]);

  test("CE1: the head stores the basis its match was made on, so a re-match with nothing moved keeps it", () => {
    const { world } = timeWorld(CE1);
    const head = sequence(world);
    expect(report4Drafts(head)).toHaveLength(3);
    // as if the key had changed: every assessment whose lesson did not move keeps its match
    const keyed = head.reportMatch as NonNullable<PlanSnapshot["reportMatch"]>;
    const changedKey = copy({
      ...head,
      reportMatch: { ...keyed, inputs: "another key" },
    });
    const fresh = freshOnHead({ ...world, today: "2026-12-09" }, changedKey);
    expect(q1Match(fresh)).toEqual(q1Match(head));
    expect(report4Drafts(fresh)).toEqual(report4Drafts(head));
  });

  test("CE1: an unrelated cancellation (13 3, 29 Apr) keeps her quiz's match and the Report 4 drafts", () => {
    const { world } = timeWorld(CE1);
    const head = sequence(world);
    const slot = world.slots.find(
      (x) =>
        x.groupId === "13 3" && x.date === "2027-04-29" && x.status === "open",
    );
    expect(slot).toBeDefined();
    const cut: PlanInputs = {
      ...world,
      today: "2026-12-09",
      slots: world.slots.map((x) =>
        x.key === slot?.key ? { ...x, status: "cancelled" as const } : x,
      ),
    };
    const fresh = freshOnHead(cut, head);
    expect(q1Match(fresh)).toEqual(q1Match(head));
    expect(report4Drafts(fresh)).toEqual(report4Drafts(head));
  });

  // One test per kind: each re-plans on every later day, so together they ran
  // past the 5 s default on a slower CI machine. Same checks, same coverage.
  test.each(["rowNote", "review", "itemTitle", "itemNote"] as const)(
    "CE1: a note edited on a locked row, or a title (%s), changes no key and no plan",
    (kind) => {
      const { world } = timeWorld(CE1);
      const head = sequence(world);
      const edited = noopEdit(world, kind);
      expect(realInputsKey(edited)).toBe(realInputsKey(world));
      expect(
        laterDays(world).filter((d) => !upToDateOn(edited, head, d)),
      ).toEqual([]);
    },
  );

  test("seed 7117 (run 849): a note edit after the plan is accepted keeps it up to date", () => {
    const c: TimeCase = {
      base: "spread",
      homework: { group: 1, item: 7 },
      buffer: 3,
      more: 3,
      counts: [6, 1, 4, 5, 5, 5],
      quiz: { after: 5, slotUse: "in-lesson", link: false },
      noop: "rowNote",
      change: null,
      cut: [],
      revisionWeeks: 1,
      exam: null,
      start: "2026-12-07",
      days: [0],
    };
    const { world } = timeWorld(c);
    const head = sequence(world);
    const edited = noopEdit(world, c.noop);
    expect(
      laterDays(world).filter((d) => !upToDateOn(edited, head, d)),
    ).toEqual([]);
  });

  // Task 4.2b re-review 2: the key sees every real edit of a "Needs more
  // time" row, and a held-back note follows her assessment, not its name.
  const CE2: TimeCase = {
    base: "spread",
    homework: null,
    buffer: 0,
    more: 13,
    counts: [1, 3, 6, 2, 1, 4],
    quiz: { after: 5, slotUse: "whole", link: false },
    noop: "none",
    change: null,
    cut: [6532],
    revisionWeeks: 0,
    exam: null,
    start: "2027-01-11",
    days: [4756, 0],
  };
  const CE3: TimeCase = {
    base: "spread",
    homework: null,
    buffer: 0,
    more: 7,
    counts: [1, 2, 1, 6, 1, 1],
    quiz: { after: 5, slotUse: "whole", link: true },
    noop: "none",
    change: null,
    cut: [2035],
    revisionWeeks: 3,
    exam: null,
    start: "2027-01-11",
    days: [0],
  };
  const S7117: TimeCase = {
    base: "spread",
    homework: { group: 1, item: 7 },
    buffer: 3,
    more: 3,
    counts: [6, 1, 4, 5, 5, 5],
    quiz: { after: 5, slotUse: "in-lesson", link: false },
    noop: "none",
    change: null,
    cut: [],
    revisionWeeks: 1,
    exam: null,
    start: "2026-12-07",
    days: [0],
  };
  /** The head as if its inputs had really changed: a re-plan on it carries nothing over by the key. */
  const forcedKey = (head: PlanSnapshot): PlanSnapshot =>
    head.reportMatch
      ? copy({
          ...head,
          reportMatch: { ...head.reportMatch, inputs: "another key" },
        })
      : head;
  const givenOf = (s: PlanSnapshot) =>
    (s.spread?.given ?? []).map((g) => `${g.itemId} x${g.extras}`).join(", ");

  test.each([
    ["CE1", CE1, "c28 x1, c29 x2, c30 x1, c31 x1, c33 x1, c34 x1"],
    ["CE2", CE2, "c28 x1, c29 x2, c30 x1"],
    ["seed 7117", S7117, "c28 x1, c29 x2, c30 x1, c31 x1, c33 x1, c34 x1"],
  ] as const)(
    "%s: a row's priority 1 and cap 2 set to priority 2 and cap 1 is a real change, and the freed lesson goes to the next row",
    (_name, c, expected) => {
      const { world } = timeWorld(c);
      const head = sequence(world);
      const sp = world.spread as NonNullable<PlanInputs["spread"]>;
      const row = sp.rows.find((r) => r.priority === 1 && r.cap === 2);
      expect(row?.itemId).toBe("c28");
      const edited: PlanInputs = {
        ...world,
        today: laterDays(world)[1] as string,
        spread: {
          ...sp,
          rows: sp.rows.map((r) =>
            r === row ? { ...r, priority: 2 as const, cap: 1 as const } : r,
          ),
        },
      };
      expect(realInputsKey(edited)).not.toBe(realInputsKey(world));
      const fresh = freshOnHead(edited, head);
      expect(givenOf(fresh)).toBe(expected);
      expect(fresh).toEqual(freshOnHead(edited, forcedKey(head)));
    },
  );

  test("the key reads each field of a row, a slot and an exam by its name", () => {
    const { world } = timeWorld(CE1);
    const sp = world.spread as NonNullable<PlanInputs["spread"]>;
    const row = sp.rows[0] as (typeof sp.rows)[number];
    const rows = (priority: 1 | 2 | 3, cap: 1 | 2): PlanInputs => ({
      ...world,
      spread: {
        ...sp,
        rows: [{ ...row, priority, cap }, ...sp.rows.slice(1)],
      },
    });
    expect(realInputsKey(rows(1, 2))).not.toBe(realInputsKey(rows(2, 1)));
    // the order of the rows, and of any other list, is not read
    expect(
      realInputsKey({
        ...world,
        spread: { ...sp, rows: [...sp.rows].reverse() },
      }),
    ).toBe(realInputsKey(world));
    // a double's second lesson is not its first
    const [a, b] = world.slots;
    if (a === undefined || b === undefined) throw new Error("no slots");
    const doubled = (first: typeof a, second: typeof a): PlanInputs => ({
      ...world,
      slots: world.slots.map((s) =>
        s === first
          ? { ...s, doubleWith: second.key }
          : s === second
            ? { ...s, doubleWith: null }
            : s,
      ),
    });
    expect(realInputsKey(doubled(a, b))).not.toBe(realInputsKey(doubled(b, a)));
    // the sequencer keeps one checkpoint per exam code
    const exam = world.exams[0];
    if (exam === undefined) throw new Error("no exam");
    expect(
      realInputsKey({
        ...world,
        exams: [{ ...exam, code: `${exam.code}X` }, ...world.exams.slice(1)],
      }),
    ).not.toBe(realInputsKey(world));
    // its title is display only
    expect(
      realInputsKey({
        ...world,
        exams: [{ ...exam, title: `${exam.title}X` }, ...world.exams.slice(1)],
      }),
    ).toBe(realInputsKey(world));
  });

  test("CE3: renaming her assessment keeps the held-back notes, under its new name", () => {
    const { world } = timeWorld(CE3);
    const head = sequence(world);
    const held = (s: PlanSnapshot) =>
      (s.spread?.heldBack ?? []).map((h) => [
        h.itemId,
        h.guard.kind,
        h.guard.itemId,
        h.guard.label,
      ]);
    expect(held(head)).toEqual([
      ["c27", "report", "q1", "q1"],
      ["c30", "report", "q1", "q1"],
    ]);
    const renamed: PlanInputs = {
      ...world,
      today: laterDays(world)[1] as string,
      items: world.items.map((i) =>
        i.kind === "assessment" ? { ...i, title: `${i.title} (renamed)` } : i,
      ),
    };
    expect(realInputsKey(renamed)).toBe(realInputsKey(world));
    const fresh = freshOnHead(renamed, head);
    expect(held(fresh)).toEqual([
      ["c27", "report", "q1", "q1 (renamed)"],
      ["c30", "report", "q1", "q1 (renamed)"],
    ]);
    expect(givenOf(fresh)).toBe(givenOf(head));
    // a re-walk (after a real change) keeps and names them the same way
    expect(held(freshOnHead(renamed, forcedKey(head)))).toEqual(held(fresh));
    // the new name is the only difference from the head; the plan stores the
    // name it shows, so it reads out of date until she accepts it, and then
    // stays up to date
    expect(
      copy(fresh.spread?.heldBack ?? []).map((h) => ({
        ...h,
        guard: { ...h.guard, label: "q1" },
      })),
    ).toEqual(head.spread?.heldBack);
    expect(upToDateOn(renamed, head, renamed.today)).toBe(false);
    const accepted = copy(fresh);
    expect(
      laterDays(renamed).filter((d) => !upToDateOn(renamed, accepted, d)),
    ).toEqual([]);
  });

  /** A real edit of her locked list: a row's priority, its cap, both swapped, a row removed, or the list unlocked. */
  const rowEdits = fc.record({
    kind: fc.constantFrom(
      "priority" as const,
      "cap" as const,
      "swap" as const,
      "remove" as const,
      "unlock" as const,
      "lock" as const,
    ),
    pick: fc.nat(10_000),
    day: fc.nat(10_000),
  });
  type RowEdit = typeof rowEdits extends fc.Arbitrary<infer T> ? T : never;
  function rowEdit(w: PlanInputs, e: RowEdit): PlanInputs {
    const sp = w.spread;
    if (sp === null || sp.rows.length === 0) return w;
    if (e.kind === "unlock" || e.kind === "lock") return { ...w, spread: null };
    const at = e.pick % sp.rows.length;
    const next = (p: 1 | 2 | 3) => (p === 3 ? 1 : ((p + 1) as 2 | 3));
    return {
      ...w,
      spread: {
        ...sp,
        rows: sp.rows.flatMap((r, i) =>
          i !== at
            ? [r]
            : e.kind === "remove"
              ? []
              : e.kind === "priority"
                ? [{ ...r, priority: next(r.priority) }]
                : e.kind === "cap"
                  ? [{ ...r, cap: r.cap === 1 ? (2 as const) : (1 as const) }]
                  : // priority and cap exchanged (1, 2) ↔ (2, 1); a row with equal ones moves both
                    r.priority === r.cap
                    ? [
                        {
                          ...r,
                          priority: next(r.priority),
                          cap: r.cap === 1 ? (2 as const) : (1 as const),
                        },
                      ]
                    : r.priority <= 2
                      ? [
                          {
                            ...r,
                            priority: r.cap,
                            cap: r.priority as 1 | 2,
                          },
                        ]
                      : [{ ...r, priority: 1 as const }],
        ),
      },
    };
  }
  /**
   * After a real edit of the list on a later day (also after a re-accepted
   * change), the re-plan on the head is the plan a head with another key
   * gives: the key missed nothing, so nothing was carried that should not be.
   */
  const rowEditProp = (c: TimeCase, e: RowEdit) => {
    const { world } = timeWorld(c);
    const days = laterDays(world);
    const check = (w: PlanInputs, head: PlanSnapshot, from: string) => {
      const after = days.filter((d) => d > from);
      const today = after[e.day % Math.max(after.length, 1)];
      if (today === undefined) return;
      // "lock": the head was made with the list unlocked, and she locks it
      const edited = { ...(e.kind === "lock" ? w : rowEdit(w, e)), today };
      const fresh = freshOnHead(edited, head);
      expect(realInputsKey(edited)).not.toBe(head.reportMatch?.inputs);
      expect(fresh).toEqual(freshOnHead(edited, forcedKey(head)));
    };
    const before = e.kind === "lock" ? rowEdit(world, e) : world;
    const first = sequence(before);
    check(world, first, world.today);
    if (!c.change) return;
    const at = days[c.change.at % days.length];
    if (at === undefined) return;
    const next = changed(world, c.change, at);
    const nextBefore = e.kind === "lock" ? rowEdit(next, e) : next;
    check(next, copy(freshOnHead(nextBefore, first)), at);
  };
  const spreadCases = timeCases.map((c) => ({ ...c, base: "spread" as const }));

  shardedTest(
    "a real edit of a locked row (priority, cap, both, removed, unlocked or locked): the re-plan carries nothing the edit should change",
    () =>
      fc.assert(
        fc.property(spreadCases, rowEdits, rowEditProp),
        stress("rows", partRuns(25)),
      ),
    limit,
  );
});
