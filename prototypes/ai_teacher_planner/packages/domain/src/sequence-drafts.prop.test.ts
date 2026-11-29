import { RULE_REPORTS, ruleWorld } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { draftId, reportKey } from "./assessment-rule.ts";
import { expandLessons } from "./lessons.ts";
import {
  type DraftPlacement,
  draftsOf,
  type LessonLogEntry,
  type PlanInputs,
  type PlanSnapshot,
} from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import type { ReportWindow } from "./reminders.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";

// Task 2b.3: with drafting on, the sequencer's invariants (Tasks 2.2 to 2.4) still
// hold, no lesson shares a slot with a whole-lesson draft, and history drafts never change.

const base = ruleWorld();
const GROUPS = base.groups.map((g) => g.id);
const [, , rw3, rw4] = RULE_REPORTS as [
  ReportWindow,
  ReportWindow,
  ReportWindow,
  ReportWindow,
];
const R3 = reportKey(rw3);
const R4 = reportKey(rw4);
const COURSE = "ial-business-u4";
/** Open slots from February to Report 4, where the drafts are. */
const SPRING = base.slots
  .filter(
    (s) =>
      s.status === "open" && s.date >= "2027-02-01" && s.date <= "2027-03-12",
  )
  .map((s) => s.key);
const TODAYS = [
  "2026-11-30",
  "2027-02-08",
  "2027-02-26",
  "2027-03-04",
  "2027-03-08",
];

interface Scenario {
  c3: number;
  c4: number;
  r3: "class" | "mocks";
  r4: "class" | "nothing";
  skipR4: boolean;
  marks: 20 | 10;
  a2: "none" | "undated" | "dated";
  a4: boolean;
  cancelled: string[];
  today: number;
  seed: number;
}

const scenario: fc.Arbitrary<Scenario> = fc.record({
  c3: fc.integer({ min: 1, max: 8 }),
  c4: fc.integer({ min: 1, max: 30 }),
  r3: fc.constantFrom("class" as const, "mocks" as const),
  r4: fc.constantFrom("class" as const, "nothing" as const),
  skipR4: fc.boolean(),
  marks: fc.constantFrom(20 as const, 10 as const),
  a2: fc.constantFrom("none" as const, "undated" as const, "dated" as const),
  a4: fc.boolean(),
  cancelled: fc.uniqueArray(fc.constantFrom(...SPRING), { maxLength: 8 }),
  today: fc.integer({ min: 0, max: 1 }),
  seed: fc.integer({ min: 0, max: 1_000_000 }),
});

const item = (
  id: string,
  order: number,
  spec: Partial<NonNullable<SowItem["assessment"]>>,
): SowItem => ({
  id,
  courseId: COURSE,
  order,
  kind: "assessment",
  title: id,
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

function build(s: Scenario, today = TODAYS[s.today] as string): PlanInputs {
  const d = base.drafting;
  if (!d) throw new Error("ruleWorld drafts");
  const items = base.items.map((i) =>
    i.id === "c3"
      ? { ...i, lessons: s.c3 }
      : i.id === "c4"
        ? { ...i, lessons: s.c4 }
        : i,
  );
  if (s.a2 !== "none")
    items.push(item("a2", 6, { date: s.a2 === "dated" ? "2027-03-01" : null }));
  if (s.a4) items.push(item("a4", 7, { forReport: R4 }));
  return {
    ...base,
    today,
    items,
    slots: base.slots.map((x) =>
      s.cancelled.includes(x.key) ? { ...x, status: "cancelled" } : x,
    ),
    drafting: {
      ...d,
      skips: s.skipR4 ? [R4] : [],
      rule: {
        ...d.rule,
        usualMarks: s.marks,
        choices: { ...d.rule.choices, [R3]: s.r3, [R4]: s.r4 },
      },
    },
  };
}

function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let x = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) % 2147483648;
    const j = x % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

const isFlex = (id: string) => id.startsWith("flex:");
const run = { numRuns: 30 };
const wholeDrafts = (snap: PlanSnapshot) =>
  draftsOf(snap).filter((d) => d.slotUse === "whole" && d.state === "planned");

describe("sequence properties with drafting on", () => {
  test("each lesson is placed at most once, and a slot holds one lesson unless a merged pair", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const snap = sequence(build(sc));
        const seen = new Set<string>();
        for (const p of snap.placements) {
          const k = `${p.groupId}|${p.lessonId}`;
          expect(seen.has(k)).toBe(false);
          seen.add(k);
        }
        const owners = new Map<string, number>();
        for (const p of snap.placements)
          if (p.slotKey && p.mergedInto === null)
            owners.set(p.slotKey, (owners.get(p.slotKey) ?? 0) + 1);
        for (const n of owners.values()) expect(n).toBe(1);
      }),
      run,
    ));

  test("no placement or new draft is on a cancelled slot, a past slot or another group's slot", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const w = build(sc);
        const snap = sequence(w);
        const byKey = new Map(w.slots.map((x) => [x.key, x]));
        const keyed: { groupId: string; slotKey: string | null }[] = [
          ...snap.placements,
          ...draftsOf(snap),
        ];
        for (const p of keyed) {
          if (p.slotKey === null) continue;
          const slot = byKey.get(p.slotKey);
          expect(slot?.status).toBe("open");
          expect(slot?.groupId).toBe(p.groupId);
          expect((slot?.date ?? "") >= w.today).toBe(true);
        }
      }),
      run,
    ));

  test("unpinned lessons appear in scheme order when read in slot order", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const w = build(sc);
        const snap = sequence(w);
        for (const g of GROUPS) {
          const order = new Map(
            expandLessons(w.items, [], g, "core").map((l, i) => [l.id, i]),
          );
          const read = snap.placements
            .filter(
              (p) =>
                p.groupId === g &&
                p.slotKey !== null &&
                !p.pinned &&
                p.mergedInto === null &&
                !isFlex(p.lessonId),
            )
            .map((p) => order.get(p.lessonId) ?? -1);
          expect(read).toEqual([...read].sort((a, b) => a - b));
        }
      }),
      run,
    ));

  test("planned, declared and never-placed overflow lessons add up to the scheme", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const w = build(sc);
        const snap = sequence(w);
        for (const g of GROUPS) {
          const total = expandLessons(w.items, [], g, "core").length;
          const mine = snap.placements.filter((p) => p.groupId === g);
          const has = new Set(mine.map((p) => p.lessonId));
          const planned = mine.filter((p) => !isFlex(p.lessonId)).length;
          const never = new Set(
            snap.overflow
              .filter((o) => o.groupId === g)
              .flatMap((o) => o.lessonIds)
              .filter((id) => !has.has(id)),
          );
          const absorbed = snap.absorbed.filter((a) => a.groupId === g).length;
          expect(planned + never.size + absorbed).toBe(total);
        }
      }),
      run,
    ));

  test("no lesson shares a slot with a whole-slot assessment or a whole-lesson draft", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const snap = sequence(build(sc));
        const whole = [
          ...snap.assessments
            .filter((a) => a.slotUse === "whole")
            .map((a) => a.slotKey),
          ...wholeDrafts(snap).map((d) => d.slotKey),
        ];
        expect(new Set(whole).size).toBe(whole.length);
        for (const k of whole)
          expect(snap.placements.some((p) => p.slotKey === k)).toBe(false);
      }),
      run,
    ));

  test("at most one planned draft per report and group, with covers the same for every group", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const drafts = draftsOf(sequence(build(sc))).filter(
          (d) => d.state === "planned",
        );
        const keys = drafts.map((d) => `${d.reportKey}|${d.groupId}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const d of drafts) {
          expect(d.draftId).toBe(draftId(COURSE, d.reportKey));
          const other = drafts.find((x) => x.reportKey === d.reportKey);
          expect(d.covers).toEqual(other?.covers);
        }
        // her own item for Report 4, a skip or another choice means no Report 4 draft
        if (sc.a4 || sc.skipR4 || sc.r4 !== "class")
          expect(drafts.some((d) => d.reportKey === R4)).toBe(false);
      }),
      run,
    ));

  test("shuffling items, slots, groups and positions gives a deep-equal snapshot", () =>
    fc.assert(
      fc.property(scenario, (sc) => {
        const w = build(sc);
        const d = w.drafting;
        const shuffled: PlanInputs = {
          ...w,
          groups: shuffle(w.groups, sc.seed),
          items: shuffle(w.items, sc.seed + 1),
          slots: shuffle(w.slots, sc.seed + 2),
          positions: shuffle(w.positions, sc.seed + 3),
          drafting: d && { ...d, reports: shuffle(d.reports, sc.seed + 4) },
        };
        expect(sequence(shuffled)).toEqual(sequence(w));
      }),
      run,
    ));

  test("history drafts are deep-equal across replans with a later today", () =>
    fc.assert(
      fc.property(
        scenario,
        fc.uniqueArray(fc.integer({ min: 1, max: TODAYS.length - 1 }), {
          minLength: 2,
          maxLength: 3,
        }),
        fc.array(fc.constantFrom("taught" as const, "skipped" as const), {
          maxLength: 3,
        }),
        (sc, picks, answers) => {
          const days = [0, ...picks.sort((a, b) => a - b)].map(
            (i) => TODAYS[i] as string,
          );
          let previous: PlanSnapshot | null = null;
          let log: LessonLogEntry[] = [];
          let history: DraftPlacement[] = [];
          for (const today of days) {
            // her answers, for the drafts now behind her that she has not answered
            if (previous)
              for (const [n, d] of draftsOf(previous)
                .filter((x) => (x.slotKey.split("|")[1] as string) < today)
                .entries()) {
                const outcome = answers[n];
                if (
                  outcome &&
                  !log.some(
                    (e) => e.groupId === d.groupId && e.slotKey === d.slotKey,
                  )
                )
                  log = [
                    ...log,
                    {
                      seq: log.length + 1,
                      groupId: d.groupId,
                      lessonId: d.draftId,
                      slotKey: d.slotKey,
                      outcome,
                      recordedOn: today,
                      note: null,
                    },
                  ];
              }
            const snap = sequence({ ...build(sc, today), previous, log });
            const now = draftsOf(snap);
            for (const h of history)
              if (
                !log.some(
                  (e) =>
                    e.groupId === h.groupId &&
                    e.slotKey === h.slotKey &&
                    e.recordedOn === today,
                )
              )
                expect(now).toContainEqual(h);
            expect(
              snap.placements.some((p) => p.lessonId.startsWith("draft:")),
            ).toBe(false);
            history = now.filter((d) => d.state !== "planned");
            previous = snap;
          }
        },
      ),
      { numRuns: 20 },
    ));
});
