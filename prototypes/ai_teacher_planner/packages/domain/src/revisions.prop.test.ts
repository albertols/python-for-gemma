import { ibWorld, paceWorld, ruleWorld, spreadWorld } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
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
   * of one group set as homework. In ruleWorld the quiz may be linked to
   * Report 4 (`link`). spreadWorld runs with buffer 0 and its quiz always
   * linked: two known M2b/M2c interplays are open there (task-4.2a report,
   * fix round 2). With a buffer, the spread's budget falls as the head's buffer
   * spares pass and later extras are cut. An unlinked quiz is dated by the
   * drafting first pass, which moves as extras become history. `change` re-accepts the plan on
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
            ? spreadWorld({ a30: null, buffer: 0 })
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
          // in spreadWorld her quiz is always linked (see the note above)
          ...((c.quiz.link && drafting) || c.base === "spread"
            ? { forReport: REPORT_4 }
            : {}),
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

  const upToDateOn = (world: PlanInputs, head: PlanSnapshot, today: string) => {
    const w = { ...world, today };
    return isUpToDate({
      head,
      fresh: freshOnHead(w, head),
      slots: w.slots,
      flexEdits: w.flexEdits,
    });
  };

  test("nothing changed: the accepted plan is up to date on every later day, also after re-accepting it for a change", () =>
    fc.assert(
      fc.property(timeCases, (c) => {
        const { world, later } = timeWorld(c);
        const first = sequence(world);
        for (const today of later)
          expect({ today, upToDate: upToDateOn(world, first, today) }).toEqual({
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
        for (const today of later.filter((d) => d > at))
          expect({
            at,
            today,
            upToDate: upToDateOn(next, head, today),
          }).toEqual({ at, today, upToDate: true });
      }),
      run,
    ));
});
