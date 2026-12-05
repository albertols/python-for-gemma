import {
  ABSENCE,
  absence,
  paceWorld,
  shortWorld,
  withDisruptions,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  affectedBy,
  mergeDisruptions,
  strandedPlacements,
  teacherLedMissed,
} from "./disruptions.ts";
import { delivered } from "./history.ts";
import type {
  CoverChoice,
  Placement,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import { isUpToDate, propose } from "./revisions.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

const GROUPS = ["13 1", "13 3", "13 5"];
const first = sequence(paceWorld());
const withAbsence = (w: PlanInputs) => withDisruptions(w, [absence()]);
const slotsWithAbsence = withAbsence(paceWorld()).slots;

/** Every placement on a slot, as `slot=lesson`. */
const slotsOf = (s: PlanSnapshot) =>
  s.placements
    .filter((p) => p.slotKey !== null)
    .map((p) => `${p.slotKey}=${p.lessonId}`)
    .sort();
/** The lesson on a slot (the first of a merged pair). */
const at = (s: PlanSnapshot, key: string) =>
  s.placements.find((p) => p.slotKey === key && p.mergedInto === null);
const placementOf = (s: PlanSnapshot, group: string, lesson: string) =>
  s.placements.find((p) => p.groupId === group && p.lessonId === lesson);
const sparesBefore = (s: PlanSnapshot, group: string, checkpointId: string) =>
  s.placements.filter((p) =>
    p.lessonId.startsWith(`flex:${group}:${checkpointId}#`),
  ).length;
/** `date|period` of a slot key, which sorts in slot order (periods are 1 to 6). */
const when = (key: string | null | undefined) =>
  key ? key.slice(key.indexOf("|") + 1) : "";
/** One period of one group cancelled by her. */
const cancel = (key: string): Disruption => {
  const [groupId = "", date = "", period = "0"] = key.split("|");
  return {
    id: `c:${key}`,
    scope: { kind: "group", groupId },
    from: date,
    to: date,
    periods: [Number(period) as 1],
    effect: "cancelled",
    reason: "Cancelled",
    source: "teacher",
  };
};
const choose = (w: PlanInputs, ...coverChoices: CoverChoice[]): PlanInputs => ({
  ...w,
  coverChoices,
});
const lost = (slotKey: string): CoverChoice => ({
  slotKey,
  choice: "lost",
  swapLessonId: null,
});
const swap = (slotKey: string, swapLessonId: string): CoverChoice => ({
  slotKey,
  choice: "swap",
  swapLessonId,
});

describe("cover choices", () => {
  test("an absence with cover keeps every lesson where it was and marks it as cover", () => {
    const s = sequence(withAbsence(paceWorld()));
    expect(slotsOf(s)).toEqual(slotsOf(first));
    expect(teacherLedMissed(s)).toMatchObject({
      "13 1": [expect.any(String)],
      "13 3": expect.arrayContaining([expect.any(String)]),
    });
    expect(Object.values(teacherLedMissed(s)).map((l) => l.length)).toEqual([
      1, 3, 2,
    ]);
    expect(teacherLedMissed(s)).toEqual({
      "13 1": ["c2#2"],
      "13 3": ["c2#1", "c2#2", "c2#3"],
      "13 5": ["c2#2", "c2#3"],
    });
  });

  test("choosing keep is the same as making no choice", () => {
    const keep = choose(
      withAbsence(paceWorld()),
      ...slotsWithAbsence
        .filter((s) => s.status === "cover")
        .map(
          (s): CoverChoice => ({
            slotKey: s.key,
            choice: "keep",
            swapLessonId: null,
          }),
        ),
    );
    expect(sequence(keep)).toEqual(sequence(withAbsence(paceWorld())));
  });

  test("treating a cover slot as lost moves the planned lesson on", () => {
    const s = sequence(
      choose(withAbsence(paceWorld()), lost("13 3|2026-11-19|3")),
    );
    expect(at(s, "13 3|2026-11-19|3")).toBeUndefined();
    expect(placementOf(s, "13 3", "c2#2")).toMatchObject({
      slotKey: "13 3|2026-11-19|4",
      viaCover: true,
    });
    // 13 3's spare lesson before a1 is gone
    expect(sparesBefore(first, "13 3", "cp:a1")).toBe(1);
    expect(sparesBefore(s, "13 3", "cp:a1")).toBe(0);
  });

  test("swapping puts the chosen lesson in the cover slot and the planned one after it", () => {
    const s = sequence(
      choose(withAbsence(paceWorld()), swap("13 3|2026-11-17|5", "c3#1")),
    );
    expect(at(s, "13 3|2026-11-17|5")).toMatchObject({
      lessonId: "c3#1",
      state: "planned",
      viaCover: true,
      pinned: false,
    });
    expect(placementOf(s, "13 3", "c2#1")?.slotKey).toBe("13 3|2026-11-19|3");
    expect(s.conflicts).toEqual([]);
  });

  test("a swap to a lesson that is already taught is a conflict", () => {
    const key = "13 3|2026-11-17|5";
    const w = choose(withAbsence(paceWorld()), swap(key, "c1#1"));
    w.positions = w.positions.map((p) =>
      p.groupId === "13 3" ? { ...p, nextLessonId: "c1#2" } : p,
    );
    const s = sequence(w);
    expect(s.conflicts).toContainEqual({
      kind: "swap-unavailable",
      groupId: "13 3",
      lessonId: "c1#1",
      slotKey: key,
    });
    // the slot falls back to keep
    expect(placementOf(s, "13 3", "c1#1")?.state).toBe("declared");
    expect(at(s, key)).toEqual(at(sequence({ ...w, coverChoices: [] }), key));
    expect(at(s, key)?.viaCover).toBe(true);
  });

  test("a swap to a lesson not in the scheme, or to one frozen in another slot, is a conflict", () => {
    const unknown = sequence(
      choose(withAbsence(paceWorld()), swap("13 3|2026-11-17|5", "zz#1")),
    );
    expect(unknown.conflicts).toContainEqual({
      kind: "swap-unavailable",
      groupId: "13 3",
      lessonId: "zz#1",
      slotKey: "13 3|2026-11-17|5",
    });
    // today 16 Nov: c2#1 is frozen on 17 Nov P5, so it cannot go to 19 Nov P3
    const frozen = sequence({
      ...choose(withAbsence(paceWorld()), swap("13 3|2026-11-19|3", "c2#1")),
      today: "2026-11-16",
      previous: first,
    });
    expect(frozen.conflicts).toContainEqual({
      kind: "swap-unavailable",
      groupId: "13 3",
      lessonId: "c2#1",
      slotKey: "13 3|2026-11-19|3",
    });
    expect(at(frozen, "13 3|2026-11-17|5")?.lessonId).toBe("c2#1");
  });

  test("a choice on a slot that is not a cover slot changes nothing", () => {
    const w = choose(paceWorld(), lost("13 3|2026-11-19|3"));
    expect(sequence(w)).toEqual(first);
  });
});

describe("homework and holds", () => {
  const short = () =>
    withDisruptions(shortWorld(), [cancel("13 3|2026-11-17|5")]);

  test("a lesson set as homework takes no slot and counts as delivered", () => {
    expect(sequence(short()).overflow).toEqual([
      { checkpointId: "cp:a1", groupId: "13 3", lessonIds: ["c2#3"] },
    ]);
    const s = sequence({
      ...short(),
      homework: [{ groupId: "13 3", lessonId: "c2#3" }],
    });
    expect(s.overflow).toEqual([]);
    expect(placementOf(s, "13 3", "c2#3")).toEqual({
      groupId: "13 3",
      lessonId: "c2#3",
      slotKey: null,
      state: "homework",
      pinned: false,
      mergedInto: null,
      viaCover: false,
    });
    expect(delivered(s, "13 3").has("c2#3")).toBe(true);
    // the other groups still teach it
    expect(placementOf(s, "13 1", "c2#3")?.state).toBe("planned");
  });

  test("a hold moves a lesson past the assessment for everyone, and the others gain a spare lesson", () => {
    const s = sequence({
      ...short(),
      holds: [
        { id: "h1", checkpointId: "cp:a1", firstDeferredLessonId: "c2#3" },
      ],
    });
    expect(s.overflow).toEqual([]);
    for (const g of GROUPS) {
      const a1 = s.assessments.find(
        (a) => a.groupId === g && a.itemId === "a1",
      );
      expect(when(placementOf(s, g, "c2#3")?.slotKey) > when(a1?.slotKey)).toBe(
        true,
      );
    }
    expect(GROUPS.map((g) => placementOf(s, g, "c2#3")?.slotKey)).toEqual([
      "13 1|2026-11-30|5",
      "13 3|2026-11-26|4",
      "13 5|2026-11-27|4",
    ]);
    expect(GROUPS.map((g) => sparesBefore(s, g, "cp:a1"))).toEqual([2, 0, 1]);
  });

  test("a hold from the second lesson of a merged pair holds the pair back", () => {
    // 13 3 merged c2#2 and c2#3; the hold starts from c2#3, so the pair
    // (taught as one lesson) waits until after the assessment too
    const s = sequence({
      ...short(),
      merges: [{ id: "m1", groupId: "13 3", first: "c2#2", second: "c2#3" }],
      holds: [
        { id: "h1", checkpointId: "cp:a1", firstDeferredLessonId: "c2#3" },
      ],
    });
    expect(s.overflow).toEqual([]);
    const a1 = s.assessments.find(
      (a) => a.groupId === "13 3" && a.itemId === "a1",
    );
    const pair = placementOf(s, "13 3", "c2#2");
    expect(when(pair?.slotKey) > when(a1?.slotKey)).toBe(true);
    expect(placementOf(s, "13 3", "c2#3")).toMatchObject({
      slotKey: pair?.slotKey,
      mergedInto: "c2#2",
    });
  });

  test("a hold on a checkpoint the plan does not have changes nothing", () => {
    const w = short();
    expect(
      sequence({
        ...w,
        holds: [
          { id: "h1", checkpointId: "cp:nope", firstDeferredLessonId: "c2#3" },
        ],
      }),
    ).toEqual(sequence(w));
  });

  test("homework on a lesson frozen in the next two teaching days is reported, and the lesson stays", () => {
    // today 16 Nov: c2#1 is frozen on 17 Nov P5
    const s = sequence({
      ...paceWorld(),
      today: "2026-11-16",
      previous: first,
      homework: [{ groupId: "13 3", lessonId: "c2#1" }],
    });
    expect(placementOf(s, "13 3", "c2#1")).toMatchObject({
      slotKey: "13 3|2026-11-17|5",
      state: "planned",
    });
    expect(s.conflicts).toContainEqual({
      kind: "homework-unavailable",
      groupId: "13 3",
      lessonId: "c2#1",
      reason: "frozen",
    });
  });

  test("homework on a frozen lesson whose slot she swaps is set: the swap released it", () => {
    // fast-check seed -1630553031, shrunk: today 18 Nov, c2#2 is frozen on
    // 19 Nov P3 in the head; her swap of that cover slot hits it (spec 10.8)
    const s = sequence({
      ...choose(withAbsence(paceWorld()), swap("13 3|2026-11-19|3", "c3#1")),
      today: "2026-11-18",
      previous: first,
      homework: [{ groupId: "13 3", lessonId: "c2#2" }],
    });
    expect(placementOf(s, "13 3", "c2#2")).toMatchObject({
      slotKey: null,
      state: "homework",
    });
    expect(at(s, "13 3|2026-11-19|3")).toMatchObject({
      lessonId: "c3#1",
      viaCover: true,
    });
    expect(s.conflicts).toEqual([]);
  });

  test("homework on a lesson not in the scheme is reported; on a lesson already behind her it is moot", () => {
    const w = paceWorld();
    w.positions = w.positions.map((p) =>
      p.groupId === "13 3" ? { ...p, nextLessonId: "c1#2" } : p,
    );
    const s = sequence({
      ...w,
      homework: [
        { groupId: "13 3", lessonId: "zz#9" },
        { groupId: "13 3", lessonId: "c1#1" },
      ],
    });
    expect(s.conflicts).toEqual([
      {
        kind: "homework-unavailable",
        groupId: "13 3",
        lessonId: "zz#9",
        reason: "unknown",
      },
    ]);
    expect(placementOf(s, "13 3", "c1#1")?.state).toBe("declared");
    expect({ ...s, conflicts: [] }).toEqual(sequence(w));
  });

  test("a hold from a lesson no group has is reported once, and holds nothing back", () => {
    const w = short();
    const s = sequence({
      ...w,
      holds: [
        { id: "h1", checkpointId: "cp:a1", firstDeferredLessonId: "zz#1" },
      ],
    });
    expect(s.conflicts).toEqual([
      { kind: "hold-lesson-unknown", holdId: "h1", lessonId: "zz#1" },
    ]);
    expect({ ...s, conflicts: [] }).toEqual(sequence(w));
  });

  test("once the frozen lesson is behind her, the homework conflict is moot and the plan stays up to date", () => {
    const homework = [{ groupId: "13 3", lessonId: "c2#1" }];
    const head = sequence({
      ...paceWorld(),
      today: "2026-11-16",
      previous: first,
      homework,
    });
    const later = { ...paceWorld(), today: "2026-11-18", homework };
    const fresh = sequence({ ...later, previous: head });
    expect(fresh.conflicts).toEqual([]);
    expect(isUpToDate({ head, fresh, slots: later.slots, flexEdits: [] })).toBe(
      true,
    );
  });
});

describe("stranded lessons", () => {
  test("after an absence is recorded, the old head's lessons on cover slots are stranded", () =>
    expect(
      strandedPlacements(first, slotsWithAbsence, first.today)
        .map((p) => p.groupId)
        .sort(),
    ).toEqual(["13 1", "13 3", "13 3", "13 3", "13 5", "13 5"]));

  test("after the choices are applied, nothing is stranded", () =>
    expect(
      strandedPlacements(
        sequence(withAbsence(paceWorld())),
        slotsWithAbsence,
        "2026-11-09",
      ),
    ).toEqual([]));

  test("an absence starting tomorrow: after the choices are applied, nothing is stranded", () => {
    const w = {
      ...withAbsence(paceWorld()),
      today: "2026-11-16",
      previous: first,
    };
    const s = sequence(w);
    expect(strandedPlacements(s, w.slots, w.today)).toEqual([]);
    // the frozen lessons on 17 November stay, now marked as cover
    expect(at(s, "13 3|2026-11-17|5")).toMatchObject({
      lessonId: "c2#1",
      viaCover: true,
    });
    expect(at(s, "13 5|2026-11-17|1")).toMatchObject({
      lessonId: "c2#2",
      viaCover: true,
    });
  });

  test("history is never stranded", () => {
    const head: PlanSnapshot = {
      ...first,
      placements: first.placements.map(
        (p): Placement =>
          p.slotKey === "13 1|2026-11-09|5" ? { ...p, state: "taught" } : p,
      ),
    };
    const slots = withDisruptions(paceWorld(), [
      cancel("13 1|2026-11-09|5"), // taught, in the past
      cancel("13 1|2026-11-11|2"), // only planned, in the past
      cancel("13 1|2026-11-13|6"), // planned, from today on
    ]).slots;
    expect(
      strandedPlacements(head, slots, "2026-11-12").map((p) => p.slotKey),
    ).toEqual(["13 1|2026-11-13|6"]);
  });

  test("a slot that is gone strands its lesson; a spare lesson is never stranded", () => {
    const slots = withDisruptions(paceWorld(), [
      cancel("13 3|2026-11-26|4"), // holds 13 3's spare lesson before a1
    ]).slots.filter((s) => s.key !== "13 1|2026-11-16|5");
    expect(at(first, "13 3|2026-11-26|4")?.lessonId).toMatch(/^flex:/);
    expect(strandedPlacements(first, slots, first.today)).toEqual([
      at(first, "13 1|2026-11-16|5"),
    ]);
  });
});

describe("teacher-led lessons missed", () => {
  test("a spare lesson under cover is not counted", () => {
    const cover: Disruption = {
      ...cancel("13 3|2026-11-26|4"),
      effect: "cover",
    };
    const s = sequence(withDisruptions(paceWorld(), [cover]));
    expect(at(s, "13 3|2026-11-26|4")).toMatchObject({ viaCover: true });
    expect(at(s, "13 3|2026-11-26|4")?.lessonId).toMatch(/^flex:/);
    expect(teacherLedMissed(s)).toEqual({});
  });

  test("lessons logged as cover and extra lessons count; drafts do not", () => {
    const p = (lessonId: string, extra: Partial<Placement>): Placement => ({
      groupId: "13 1",
      lessonId,
      slotKey: null,
      state: "planned",
      pinned: false,
      mergedInto: null,
      viaCover: false,
      ...extra,
    });
    const snap: PlanSnapshot = {
      ...first,
      placements: [
        p("c1#1", { state: "cover", slotKey: "13 1|2026-11-09|5" }),
        p("x:c1#1", { viaCover: true, slotKey: "13 1|2026-11-11|2" }),
        p("draft:ial:r1", { viaCover: true, slotKey: "13 1|2026-11-13|6" }),
        p("c1#2", { slotKey: "13 1|2026-11-16|5" }),
      ],
    };
    expect(teacherLedMissed(snap)).toEqual({ "13 1": ["c1#1", "x:c1#1"] });
  });

  test("a past lesson on a cover slot that she logged as taught was teacher-led and is not missed", () => {
    // the absence is behind her on 23 Nov; she logs 13 3's 17 Nov lesson as taught
    const head = sequence(withAbsence(paceWorld()));
    const s = sequence({
      ...withAbsence(paceWorld()),
      today: "2026-11-23",
      previous: head,
      log: [
        {
          seq: 1,
          groupId: "13 3",
          lessonId: "c2#1",
          slotKey: "13 3|2026-11-17|5",
          outcome: "taught",
          recordedOn: "2026-11-17",
          note: null,
        },
      ],
    });
    expect(at(s, "13 3|2026-11-17|5")).toMatchObject({
      lessonId: "c2#1",
      state: "taught",
    });
    // the others stay assumed under cover and still count
    expect(at(s, "13 3|2026-11-19|3")).toMatchObject({
      state: "assumed",
      viaCover: true,
    });
    expect(teacherLedMissed(s)).toEqual({
      "13 1": ["c2#2"],
      "13 3": ["c2#2", "c2#3"],
      "13 5": ["c2#2", "c2#3"],
    });
  });
});

describe("disruptions entered twice or overlapping", () => {
  const d: Disruption = {
    id: "d1",
    scope: { kind: "group", groupId: "13 3" },
    from: "2026-11-17",
    to: "2026-11-19",
    periods: [3, 5],
    effect: "cancelled",
    reason: "Trip",
    source: "teacher",
  };

  test("the same disruption entered twice cancels each slot once", () =>
    expect(mergeDisruptions([d, { ...d, id: "d2" }])).toHaveLength(1));

  test("disruptions that differ in scope, dates, periods or effect are all kept; period order does not matter", () => {
    expect(
      mergeDisruptions([
        d,
        { ...d, id: "d2", periods: [5, 3], reason: "Other words" },
        { ...d, id: "d3", periods: null },
        { ...d, id: "d4", to: "2026-11-20" },
        { ...d, id: "d5", effect: "cover" },
        { ...d, id: "d6", scope: { kind: "group", groupId: "13 1" } },
      ]).map((x) => x.id),
    ).toEqual(["d1", "d3", "d4", "d5", "d6"]);
  });

  test("two overlapping disruptions: removing one leaves the other in force", () => {
    const trip = { ...d, periods: null };
    const exams: Disruption = {
      ...trip,
      id: "d2",
      from: "2026-11-19",
      to: "2026-11-24",
      reason: "Exams",
    };
    const status = (ds: Disruption[], key: string) =>
      withDisruptions(paceWorld(), ds).slots.find((s) => s.key === key)?.status;
    expect(status([trip, exams], "13 3|2026-11-19|3")).toBe("cancelled");
    expect(status([exams], "13 3|2026-11-19|3")).toBe("cancelled");
    expect(status([trip], "13 3|2026-11-19|3")).toBe("cancelled");
    expect(status([exams], "13 3|2026-11-17|5")).toBe("open");
    expect(status([trip], "13 3|2026-11-24|5")).toBe("open");
    expect(status([trip, exams], "13 3|2026-11-24|5")).toBe("cancelled");
  });

  test("affectedBy lists the lessons a disruption would hit, in date order", () => {
    const groups = paceWorld().groups;
    const hits = affectedBy(first, paceWorld().slots, ABSENCE, groups);
    // the absence also covers 11D and IB lessons: they are not this plan's
    expect(hits.map((h) => `${h.slot.key}=${h.placement.lessonId}`)).toEqual([
      "13 5|2026-11-17|1=c2#2",
      "13 3|2026-11-17|5=c2#1",
      "13 1|2026-11-18|2=c2#2",
      "13 3|2026-11-19|3=c2#2",
      "13 3|2026-11-19|4=c2#3",
      "13 5|2026-11-19|6=c2#3",
    ]);
    // entered twice, each lesson is listed once
    expect(
      affectedBy(
        first,
        paceWorld().slots,
        [ABSENCE, { ...ABSENCE, id: "abs2" }],
        groups,
      ),
    ).toEqual(hits);
  });

  test("affectedBy leaves out spare lessons", () => {
    const hits = affectedBy(
      first,
      paceWorld().slots,
      cancel("13 3|2026-11-26|4"),
      paceWorld().groups,
    );
    expect(hits).toEqual([]);
  });
});

describe("the diff", () => {
  test("a lesson set as homework is a state change from its slot to none", () => {
    const p = propose({
      planId: "p",
      baseRevisionId: "r1",
      head: first,
      inputs: {
        ...paceWorld(),
        homework: [{ groupId: "13 3", lessonId: "c2#3" }],
      },
      label: "t",
    });
    expect(p.diff.entries).toContainEqual({
      groupId: "13 3",
      lessonId: "c2#3",
      change: "state",
      from: "13 3|2026-11-19|4",
      to: null,
      fromState: "planned",
      toState: "homework",
      hitByDisruption: false,
      slotGone: false,
    });
  });

  test("a frozen lesson on a cover slot she marks lost is released and listed first as hit", () => {
    const p = propose({
      planId: "p",
      baseRevisionId: "r1",
      head: first,
      inputs: {
        ...choose(withAbsence(paceWorld()), lost("13 3|2026-11-17|5")),
        today: "2026-11-16",
      },
      label: "t",
    });
    expect(at(p.candidate, "13 3|2026-11-17|5")).toBeUndefined();
    expect(p.diff.entries[0]).toMatchObject({
      groupId: "13 3",
      lessonId: "c2#1",
      change: "moved",
      from: "13 3|2026-11-17|5",
      hitByDisruption: true,
    });
  });

  test("a cover slot marked lost or swapped is a hit even when the lesson was already there with cover", () => {
    const head = sequence(withAbsence(paceWorld()));
    expect(at(head, "13 3|2026-11-19|3")?.viaCover).toBe(true);
    for (const choice of [
      lost("13 3|2026-11-19|3"),
      swap("13 3|2026-11-19|3", "c3#1"),
    ]) {
      const p = propose({
        planId: "p",
        baseRevisionId: "r1",
        head,
        inputs: choose(withAbsence(paceWorld()), choice),
        label: "t",
      });
      expect(p.diff.entries[0]).toMatchObject({
        groupId: "13 3",
        lessonId: "c2#2",
        change: "moved",
        from: "13 3|2026-11-19|3",
        hitByDisruption: true,
      });
    }
  });

  test("a frozen lesson on a cover slot she swaps is released, and the swap takes the slot", () => {
    const s = sequence({
      ...choose(withAbsence(paceWorld()), swap("13 3|2026-11-17|5", "c3#1")),
      today: "2026-11-16",
      previous: first,
    });
    expect(at(s, "13 3|2026-11-17|5")).toMatchObject({
      lessonId: "c3#1",
      viaCover: true,
      pinned: false,
    });
    expect(placementOf(s, "13 3", "c2#1")?.slotKey).toBe("13 3|2026-11-19|3");
  });
});
