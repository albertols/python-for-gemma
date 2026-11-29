import { ruleWorld } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { type ReportKey, reportKey, reportPeriods } from "./assessment-rule.ts";
import { addDays, daysBetween, type IsoDate } from "./dates.ts";
import { type DraftResult, draftAssessments, NO_CARRIED } from "./drafts.ts";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import type { ReportWindow } from "./reminders.ts";
import { defaultDuration, defaultSlotUse, type SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import { bySlotOrder, type Slot, type SlotKey } from "./slots.ts";

const base = ruleWorld();
const G = ["13 1", "13 3", "13 5"];
const Y13 = base.slots.filter((s) => G.includes(s.groupId));
const FIRST_DEADLINE = "2026-12-07";
const DEADLINE_SPAN = daysBetween(FIRST_DEADLINE, "2027-05-28");
const TODAY_SPAN = daysBetween("2026-11-30", "2027-02-01");
const runs = { numRuns: 40 };
const REPORT_0 = "13/A level/Report 0: Gen";

interface Case {
  deadlines: number[];
  minDays: number;
  maxDays: number;
  marks: number;
  cancelled: number[];
  today: number;
}

const caseArb: fc.Arbitrary<Case> = fc
  .integer({ min: 0, max: 10 })
  .chain((minDays) =>
    fc.record({
      deadlines: fc.array(fc.integer({ min: 0, max: DEADLINE_SPAN }), {
        minLength: 1,
        maxLength: 3,
      }),
      minDays: fc.constant(minDays),
      maxDays: fc.integer({ min: minDays, max: 21 }),
      marks: fc.integer({ min: 5, max: 40 }),
      cancelled: fc.uniqueArray(fc.nat({ max: Y13.length - 1 }), {
        maxLength: Math.floor(Y13.length * 0.15),
      }),
      today: fc.integer({ min: 0, max: TODAY_SPAN }),
    }),
  );

function worldOf(c: Case): PlanInputs {
  const d = base.drafting;
  if (!d) throw new Error("ruleWorld drafts");
  const report = (i: number, deadline: IsoDate): ReportWindow => ({
    id: `gen${i}`,
    yearGroup: 13,
    programme: "A level",
    name: `Report ${i}: Gen`,
    dataDeadline: deadline,
    hodReview: null,
    sentHome: null,
  });
  // Report 0 is past and holds a1 (sat on 24 Nov), so a1 never counts for a generated report.
  const reports = [
    report(0, "2026-11-25"),
    ...c.deadlines.map((n, i) => report(i + 1, addDays(FIRST_DEADLINE, n))),
  ];
  const off = new Set(c.cancelled.map((i) => (Y13[i] as Slot).key));
  return {
    ...base,
    today: addDays("2026-11-30", c.today),
    slots: base.slots.map((s) =>
      off.has(s.key) ? { ...s, status: "cancelled" } : s,
    ),
    drafting: {
      ...d,
      reports,
      rule: {
        ...d.rule,
        minDaysBefore: c.minDays,
        maxDaysBefore: c.maxDays,
        usualMarks: c.marks,
        choices: Object.fromEntries(
          reports.map((r) => [reportKey(r), "class"]),
        ),
      },
    },
  };
}

const firstPassOf = (w: PlanInputs) => sequence({ ...w, drafting: null });

/** The definition of a usable lesson for a draft, written again from the rule. */
function freeSlots(
  w: PlanInputs,
  first: PlanSnapshot,
  g: string,
  whole: boolean,
): Slot[] {
  const end = freezeHorizonEnd(
    w.today,
    w.slots.filter((s) => G.includes(s.groupId)),
  );
  if (end === null) return [];
  const exam = w.exams
    .filter((e) => e.groupIds.includes(g))
    .map((e) => e.date)
    .sort()[0];
  const revision = first.checkpoints.find((c) => c.id === "cp:revision")
    ?.perGroupDate?.[g];
  const blocked = new Set<SlotKey>([
    ...first.assessments
      .filter((a) => whole || a.slotUse === "whole")
      .map((a) => a.slotKey),
    ...first.placements
      .filter((p) => p.pinned && p.slotKey !== null)
      .map((p) => p.slotKey as SlotKey),
  ]);
  return w.slots
    .filter(
      (s) =>
        s.groupId === g &&
        s.status === "open" &&
        s.date > end &&
        (exam === undefined || s.date < exam) &&
        (revision === undefined || s.date < revision) &&
        !blocked.has(s.key),
    )
    .sort(bySlotOrder);
}

const draftsFor = (r: DraftResult, key: ReportKey) =>
  r.anchors.filter((a) => a.draft?.reportKey === key);

describe("drafting invariants", () => {
  test("1. when the window has a free lesson, the draft is the latest one in it, without a fallback", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const w = worldOf(c);
        const first = firstPassOf(w);
        const r = draftAssessments(w, first, NO_CARRIED);
        // Read from the case, never from the result: a drafter that places nothing must still be caught.
        const whole =
          defaultSlotUse(defaultDuration("IAL", c.marks)) === "whole";
        const takenBefore = new Set<SlotKey>();
        for (const outcome of r.reports) {
          const mine = draftsFor(r, outcome.reportKey);
          // Every generated report is "class", with no assessment of hers and no skip:
          // each one not yet past wants a draft, whatever status the code gives it.
          const wants =
            outcome.reportKey !== REPORT_0 &&
            outcome.deadline !== null &&
            outcome.deadline >= w.today;
          if (wants && outcome.deadline !== null) {
            expect(["drafted", "no-lesson"]).toContain(outcome.status);
            const from = addDays(outcome.deadline, -c.maxDays);
            const to = addDays(outcome.deadline, -c.minDays);
            let anyInWindow = false;
            for (const g of G) {
              const inWindow = freeSlots(w, first, g, whole).filter(
                (s) =>
                  !takenBefore.has(s.key) && s.date >= from && s.date <= to,
              );
              const latest = inWindow.at(-1);
              if (latest === undefined) continue;
              anyInWindow = true;
              const d = mine.find((a) => a.groupId === g)?.draft;
              expect(d?.slotKey).toBe(latest.key);
              expect(d?.fallback).toBe(false);
              expect(d?.window).toEqual({ from, to });
            }
            if (anyInWindow) expect(outcome.status).not.toBe("no-lesson");
          }
          for (const a of mine) takenBefore.add(a.slotKey);
        }
      }),
      runs,
    );
  });

  test("2. no draft is in the freeze horizon, on a slot that is not open, on or after the exam, or in the revision block", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const w = worldOf(c);
        const first = firstPassOf(w);
        const r = draftAssessments(w, first, NO_CARRIED);
        const end = freezeHorizonEnd(
          w.today,
          w.slots.filter((s) => G.includes(s.groupId)),
        );
        const bySlot = new Map(w.slots.map((s) => [s.key, s]));
        const revision = first.checkpoints.find((x) => x.id === "cp:revision")
          ?.perGroupDate as Record<string, IsoDate> | undefined;
        for (const a of r.anchors) {
          const s = bySlot.get(a.slotKey);
          expect(s?.status).toBe("open");
          expect(s?.groupId).toBe(a.groupId);
          expect(end).not.toBeNull();
          expect(slotDate(a.slotKey) > (end as IsoDate)).toBe(true);
          expect(slotDate(a.slotKey) < "2027-06-01").toBe(true);
          const rev = revision?.[a.groupId];
          if (rev !== undefined) expect(slotDate(a.slotKey) < rev).toBe(true);
          // the fallback stays inside the report's period
          const d = a.draft;
          if (d?.fallback) {
            expect(slotDate(a.slotKey) < d.window.from).toBe(true);
            const p = reportPeriods(w.drafting?.reports ?? []).find(
              (x) => x.reportKey === d.reportKey,
            );
            if (p?.after) expect(slotDate(a.slotKey) > p.after).toBe(true);
          }
        }
      }),
      runs,
    );
  });

  test("3. at most one anchor per report and group, and per slot", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const r = draftAssessments(
          worldOf(c),
          firstPassOf(worldOf(c)),
          NO_CARRIED,
        );
        const pairs = r.anchors.map(
          (a) => `${a.draft?.reportKey}|${a.groupId}`,
        );
        expect(new Set(pairs).size).toBe(pairs.length);
        const slots = r.anchors.map((a) => a.slotKey);
        expect(new Set(slots).size).toBe(slots.length);
      }),
      runs,
    );
  });

  const hers = (
    spec: Partial<NonNullable<SowItem["assessment"]>>,
  ): SowItem => ({
    id: "h1",
    courseId: base.courseId,
    order: 99,
    kind: "assessment",
    title: "h1",
    lessons: 0,
    track: "core",
    packRefs: [],
    prerequisites: [],
    availableFrom: null,
    note: null,
    assessment: {
      date: null,
      type: "Test",
      marks: 20,
      durationMinutes: 30,
      slotUse: "whole",
      status: "planned",
      covers: [],
      ...spec,
    },
    provenance: TEACHER,
  });

  test("4. an assessment of hers, sat or planned, dated inside a report's period removes every draft for that report", () => {
    fc.assert(
      fc.property(
        caseArb,
        fc.nat(),
        fc.nat(),
        fc.constantFrom("sat", "planned-whole", "planned-in-lesson"),
        (c, pick, at, kind) => {
          const w = worldOf(c);
          const periods = reportPeriods(w.drafting?.reports ?? []).filter(
            (p) =>
              p.reportKey !== REPORT_0 && (p.after === null || p.after < p.to),
          );
          fc.pre(periods.length > 0);
          const p = periods[pick % periods.length] as (typeof periods)[number];
          const after = p.after ?? addDays(p.to, -60);
          let item: SowItem;
          if (kind === "sat") {
            const days = daysBetween(after, p.to);
            item = hers({
              status: "sat",
              date: addDays(after, 1 + (at % days)),
            });
          } else {
            // a planned one on a day one of the groups has a lesson in the period
            const open = Y13.filter(
              (s) =>
                w.slots.find((x) => x.key === s.key)?.status === "open" &&
                s.date > after &&
                s.date <= p.to &&
                s.date >= w.today &&
                s.date < "2027-06-01",
            );
            fc.pre(open.length > 0);
            const s = open[at % open.length] as Slot;
            item = hers({
              date: s.date,
              slotUse: kind === "planned-whole" ? "whole" : "in-lesson",
            });
          }
          const withHers = { ...w, items: [...w.items, item] };
          const r = draftAssessments(
            withHers,
            firstPassOf(withHers),
            NO_CARRIED,
          );
          expect(draftsFor(r, p.reportKey)).toEqual([]);
          expect(
            r.reports.find((x) => x.reportKey === p.reportKey)?.yours,
          ).toContain("h1");
        },
      ),
      runs,
    );
  });
});
