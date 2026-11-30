import { absence, paceWorld, withDisruptions } from "@planner/fixtures";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { strandedPlacements } from "./disruptions.ts";
import { freezeHorizonEnd, slotDate } from "./history.ts";
import { expandLessons } from "./lessons.ts";
import type {
  CoverChoice,
  HomeworkMode,
  PaceHold,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import { sequence } from "./sequence.ts";
import type { Disruption, Slot } from "./slots.ts";

/** Keep the search small: the autumn term is plenty. */
const END = "2027-01-31";
const base = paceWorld();
const GROUPS = base.groups.map((g) => g.id);
const LESSONS = expandLessons(base.items, [], "", "core").map((l) => l.id);
const TODAYS = ["2026-11-09", "2026-11-16", "2026-11-18"];
const first = sequence(base);

/** Shuffle by a keyed hash, so a seed fixes the order. */
function shuffle<T>(items: readonly T[], seed: number): T[] {
  const keyed = items.map((item, i) => ({
    item,
    key: Math.imul(i + 1, 2654435761 + seed) % 1000003,
    i,
  }));
  keyed.sort((a, b) => a.key - b.key || a.i - b.i);
  return keyed.map((k) => k.item);
}

interface Scenario {
  today: string;
  onHead: boolean;
  /** Extra teacher-scope cover days on top of the absence, as day offsets from 17 Nov. */
  coverDays: number[];
  choices: { slot: number; choice: CoverChoice["choice"]; lesson: number }[];
  homework: { group: string; lesson: number }[];
  hold: { lesson: number } | null;
  seed: number;
}

const scenario: fc.Arbitrary<Scenario> = fc.record({
  today: fc.constantFrom(...TODAYS),
  onHead: fc.boolean(),
  coverDays: fc.subarray([7, 8, 9, 14, 15]),
  choices: fc.array(
    fc.record({
      slot: fc.nat(40),
      choice: fc.constantFrom<CoverChoice["choice"]>("keep", "lost", "swap"),
      lesson: fc.nat(LESSONS.length + 2),
    }),
    { maxLength: 6 },
  ),
  homework: fc.array(
    fc.record({
      group: fc.constantFrom(...GROUPS),
      lesson: fc.nat(LESSONS.length - 1),
    }),
    { maxLength: 3 },
  ),
  hold: fc.option(fc.record({ lesson: fc.nat(5) }), { nil: null }),
  seed: fc.nat(1000),
});

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function build(s: Scenario): PlanInputs {
  const extra = s.coverDays.map(
    (n, i): Disruption => ({
      ...absence(),
      id: `cv${i}`,
      from: addDays("2026-11-17", n),
      to: addDays("2026-11-17", n),
    }),
  );
  const w = withDisruptions(paceWorld(), [absence(), ...extra]);
  w.slots = w.slots.filter((x) => x.date <= END);
  w.today = s.today;
  w.previous = s.onHead ? first : null;
  const cover = w.slots.filter(
    (x) => x.status === "cover" && GROUPS.includes(x.groupId),
  );
  w.coverChoices = s.choices.flatMap((c): CoverChoice[] => {
    const slot = cover[c.slot % Math.max(cover.length, 1)];
    if (!slot) return [];
    return [
      {
        slotKey: slot.key,
        choice: c.choice,
        swapLessonId:
          c.choice === "swap" ? (LESSONS[c.lesson] ?? `zz#${c.lesson}`) : null,
      },
    ];
  });
  w.homework = s.homework.map(
    (h): HomeworkMode => ({
      groupId: h.group,
      lessonId: LESSONS[h.lesson] ?? "c1#1",
    }),
  );
  // a hold at a1, from one of c2#1 to c3#3
  w.holds =
    s.hold === null
      ? []
      : [
          {
            id: "h1",
            checkpointId: "cp:a1",
            firstDeferredLessonId: LESSONS[3 + s.hold.lesson] ?? "c2#1",
          } satisfies PaceHold,
        ];
  return w;
}

/** The choice that counts for each slot: the first in (slot, choice, lesson) order. */
function choiceOf(w: PlanInputs): Map<string, CoverChoice> {
  const out = new Map<string, CoverChoice>();
  for (const c of [...w.coverChoices].sort(
    (a, b) =>
      a.slotKey.localeCompare(b.slotKey) ||
      a.choice.localeCompare(b.choice) ||
      (a.swapLessonId ?? "").localeCompare(b.swapLessonId ?? ""),
  ))
    if (!out.has(c.slotKey)) out.set(c.slotKey, c);
  return out;
}

const isFlex = (id: string) => id.startsWith("flex:");
const order = new Map(LESSONS.map((id, i) => [id, i]));
const when = (key: string | null) =>
  key ? key.slice(key.indexOf("|") + 1) : "";
const run = { numRuns: 40 };
const plan = (s: Scenario): { w: PlanInputs; snap: PlanSnapshot } => {
  const w = build(s);
  return { w, snap: sequence(w) };
};

describe("sequence properties with cover choices, homework and holds", () => {
  test("each lesson is placed at most once, and a slot holds one lesson unless a merged pair", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { snap } = plan(s);
        const seen = new Set<string>();
        const owners = new Map<string, number>();
        for (const p of snap.placements) {
          const k = `${p.groupId}|${p.lessonId}`;
          expect(seen.has(k)).toBe(false);
          seen.add(k);
          if (p.slotKey && p.mergedInto === null)
            owners.set(p.slotKey, (owners.get(p.slotKey) ?? 0) + 1);
        }
        for (const n of owners.values()) expect(n).toBe(1);
      }),
      run,
    ));

  test("no lesson is on a cancelled, lost, past or other group's slot, and viaCover says whether its slot is a cover slot", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { w, snap } = plan(s);
        const byKey = new Map(w.slots.map((x): [string, Slot] => [x.key, x]));
        const choices = choiceOf(w);
        for (const p of snap.placements) {
          if (p.slotKey === null || p.state !== "planned") continue;
          const slot = byKey.get(p.slotKey);
          expect(slot?.groupId).toBe(p.groupId);
          expect(slot?.status).not.toBe("cancelled");
          expect(choices.get(p.slotKey)?.choice).not.toBe("lost");
          expect((slot?.date ?? "") >= w.today).toBe(true);
          expect(p.viaCover).toBe(slot?.status === "cover");
        }
      }),
      run,
    ));

  test("every swap is honoured or reported, and a swap is never a pin", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { w, snap } = plan(s);
        for (const c of choiceOf(w).values()) {
          if (c.choice !== "swap" || slotDate(c.slotKey) < w.today) continue;
          const groupId = c.slotKey.split("|")[0] ?? "";
          const there = snap.placements.find(
            (p) => p.slotKey === c.slotKey && p.mergedInto === null,
          );
          const honoured =
            there?.lessonId === c.swapLessonId &&
            there.viaCover &&
            !there.pinned;
          const reported = snap.conflicts.some(
            (x) =>
              x.kind === "swap-unavailable" &&
              x.groupId === groupId &&
              x.slotKey === c.slotKey,
          );
          expect(honoured || reported).toBe(true);
        }
        expect(snap.placements.some((p) => p.pinned)).toBe(false);
      }),
      run,
    ));

  test("a lesson set as homework that is still to teach takes no slot and is delivered; a frozen one is reported", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { w, snap } = plan(s);
        for (const h of w.homework) {
          const mine = snap.placements.filter(
            (p) => p.groupId === h.groupId && p.lessonId === h.lessonId,
          );
          const hw = mine.find((p) => p.state === "homework");
          if (hw) {
            expect(hw.slotKey).toBeNull();
            expect(mine).toHaveLength(1);
            continue;
          }
          // only a lesson already behind her, or frozen in the horizon, is not set as homework
          const horizon = freezeHorizonEnd(w.today, w.slots) ?? w.today;
          const behind = mine.some((p) => p.state !== "planned");
          const frozen =
            w.previous !== null &&
            mine.some(
              (p) => p.slotKey !== null && slotDate(p.slotKey) <= horizon,
            );
          expect(behind || frozen).toBe(true);
          // a frozen one is reported; one behind her is moot
          const reported = snap.conflicts.some(
            (c) =>
              c.kind === "homework-unavailable" &&
              c.groupId === h.groupId &&
              c.lessonId === h.lessonId &&
              c.reason === "frozen",
          );
          expect(reported).toBe(!behind);
        }
      }),
      run,
    ));

  test("planned, history, homework, declared, absorbed and never-placed lessons add up to the scheme", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { snap } = plan(s);
        for (const g of GROUPS) {
          const mine = snap.placements.filter(
            (p) => p.groupId === g && !isFlex(p.lessonId),
          );
          const has = new Set(mine.map((p) => p.lessonId));
          const overflowed = snap.overflow
            .filter((o) => o.groupId === g)
            .flatMap((o) => o.lessonIds);
          const never = new Set(overflowed.filter((id) => !has.has(id)));
          const absorbed = snap.absorbed.filter((a) => a.groupId === g).length;
          expect(has.size + never.size + absorbed).toBe(LESSONS.length);
        }
      }),
      run,
    ));

  test("with a hold, no group teaches a deferred lesson before its a1 from the stream", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { w, snap } = plan(s);
        const hold = w.holds[0];
        if (!hold || w.previous !== null) return;
        const from = order.get(hold.firstDeferredLessonId) ?? 0;
        const swapped = new Set(
          [...choiceOf(w).values()].flatMap((c) =>
            c.choice === "swap" && c.swapLessonId ? [c.swapLessonId] : [],
          ),
        );
        for (const g of GROUPS) {
          const a1 = snap.assessments.find(
            (a) => a.groupId === g && a.itemId === "a1",
          );
          if (!a1) continue;
          for (const p of snap.placements)
            if (
              p.groupId === g &&
              p.state === "planned" &&
              p.slotKey !== null &&
              !swapped.has(p.lessonId) &&
              (order.get(p.lessonId) ?? -1) >= from
            )
              expect(when(p.slotKey) > when(a1.slotKey)).toBe(true);
        }
      }),
      run,
    ));

  test("a plan made from the choices, on top of a head, leaves nothing stranded", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const { w, snap } = plan(s);
        expect(strandedPlacements(snap, w.slots, w.today)).toEqual([]);
      }),
      run,
    ));

  test("shuffling the choices, homework and holds gives a deep-equal snapshot", () =>
    fc.assert(
      fc.property(scenario, (s) => {
        const w = build(s);
        const shuffled: PlanInputs = {
          ...w,
          coverChoices: shuffle(w.coverChoices, s.seed),
          homework: shuffle(w.homework, s.seed + 1),
          holds: shuffle(w.holds, s.seed + 2),
          slots: shuffle(w.slots, s.seed + 3),
        };
        expect(sequence(shuffled)).toEqual(sequence(w));
      }),
      run,
    ));
});
