import {
  paceWorld,
  paceWorldOn,
  ruleWorld,
  SEED_TERMS,
  withDisruptions,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  type AssessmentEntry,
  type AssessmentWarning,
  assessmentEntries,
  assessmentWarnings,
  type ExamEvent,
  examEventsOf,
} from "./assessments.ts";
import type { AssessmentSitting } from "./coverage.ts";
import type { IsoDate } from "./dates.ts";
import type { ExternalExam } from "./exams.ts";
import type { LessonLogEntry, PlanInputs, PlanSnapshot } from "./plan.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";
import type { Group } from "./timetable.ts";

// The world (pre-flight finding 25): paceWorld's Year 13 IAL plan (13 1, 13 3,
// 13 5 from c1#1 on 9 Nov; a1 on 27 Nov covering c1 and c2) with an a2 dated
// 13 Jan 2027 covering c3 and c4, and an IB S plan of the same scheme
// (`paceWorldOn("ib-business", ["IB S"])`). Measured on the engine: a1 is on
// 27 Nov for 13 1 and 13 5 and on 1 Dec for 13 3; a2 is on 13 Jan for 13 1
// and 14 Jan for 13 3 and 13 5, or on 18 and 19 Jan once Year 13's mock week
// (11 to 15 Jan) cancels their lessons; IB S sits a1 on 2 Dec.

const MOCKS: Disruption = {
  id: "ev:mocks",
  scope: { kind: "year", yearGroup: 13 },
  from: "2027-01-11",
  to: "2027-01-15",
  periods: null,
  effect: "cancelled",
  reason: "Mock exams",
  source: "calendar",
};

const a2 = (w: PlanInputs): SowItem => {
  const a1 = w.items.find((i) => i.id === "a1");
  if (!a1?.assessment) throw new Error("paceWorld has no a1");
  return {
    ...a1,
    id: "a2",
    order: 6,
    title: "a2",
    assessment: { ...a1.assessment, date: "2027-01-13", covers: ["c3", "c4"] },
  };
};

/** a2 again, under another id and order, with another date. */
const another = (
  w: PlanInputs,
  id: string,
  order: number,
  date: IsoDate | null,
): SowItem => {
  const base = a2(w);
  if (!base.assessment) throw new Error("a2 has no assessment");
  return {
    ...base,
    id,
    order,
    title: id,
    assessment: { ...base.assessment, date },
  };
};

/** The Year 13 world with a2, and the mock week cancelling Year 13's lessons when `mocks`. */
function ialWorld(
  options: { mocks?: boolean; extra?: (w: PlanInputs) => SowItem[] } = {},
): PlanInputs {
  const base = paceWorld();
  const w = options.mocks ? withDisruptions(base, [MOCKS]) : base;
  return { ...w, items: [...w.items, a2(w), ...(options.extra?.(w) ?? [])] };
}

interface Plan {
  inputs: PlanInputs;
  snapshot: PlanSnapshot;
  log?: LessonLogEntry[];
}
const planOf = (inputs: PlanInputs, log: LessonLogEntry[] = []): Plan => ({
  inputs,
  snapshot: sequence(inputs),
  log,
});

function entriesOf(
  plans: readonly Plan[],
  options: { today?: IsoDate; sittings?: AssessmentSitting[] } = {},
): AssessmentEntry[] {
  return assessmentEntries({
    plans: plans.map((p) => ({
      snapshot: p.snapshot,
      items: p.inputs.items,
      groups: p.inputs.groups,
      log: p.log ?? [],
    })),
    slots: plans.flatMap((p) => p.inputs.slots),
    terms: SEED_TERMS,
    sittings: options.sittings ?? [],
    today: options.today ?? "2026-11-09",
  });
}

function warningsOf(
  plans: readonly Plan[],
  options: {
    today?: IsoDate;
    examEvents?: ExamEvent[];
    groups?: Group[];
    entries?: AssessmentEntry[];
  } = {},
): AssessmentWarning[] {
  const today = options.today ?? "2026-11-09";
  return assessmentWarnings({
    entries: options.entries ?? entriesOf(plans, { today }),
    groups: options.groups ?? plans.flatMap((p) => p.inputs.groups),
    terms: SEED_TERMS,
    examEvents: options.examEvents ?? [],
    today,
  });
}

const MOCK_EVENT: ExamEvent = {
  groupIds: ["13 1", "13 3", "13 5"],
  from: "2027-01-11",
  to: "2027-01-15",
  text: "Mock exams",
  category: "mock-exams",
  countsFor: ["13 1", "13 3", "13 5"],
};

const ial = planOf(ialWorld());
const ib = planOf(paceWorldOn("ib-business", ["IB S"]));

const dates = (entries: readonly AssessmentEntry[], itemId: string) =>
  Object.fromEntries(
    entries.filter((e) => e.itemId === itemId).map((e) => [e.groupId, e.date]),
  );

describe("assessmentEntries", () => {
  test("one entry per assessment per group, dated by that group's own slot", () => {
    const entries = entriesOf([ial, ib]);
    expect(dates(entries, "a1")).toEqual({
      "13 1": "2026-11-27",
      "13 3": "2026-12-01",
      "13 5": "2026-11-27",
      "IB S": "2026-12-02",
    });
    const e = entries.find((x) => x.groupId === "13 3" && x.itemId === "a1");
    expect(e).toMatchObject({
      courseId: "ial-business-u4",
      origin: "scheme",
      title: "a1",
      type: "Test",
      marks: 30,
      durationMinutes: 45,
      extraTimeMinutes: 56,
      extraTimeWarning:
        "With 25% extra time this takes 56 minutes, 1 more than the lesson",
      scheduledDate: "2026-11-27",
      slotKey: "13 3|2026-12-01|5",
      slotUse: "whole",
      state: "planned",
      termId: "T1",
      planned: true,
      noSlot: false,
    });
  });

  test("entries are sorted by date, then group, then item", () => {
    const keys = entriesOf([ial, ib]).map((e) => `${e.date} ${e.groupId}`);
    expect(keys).toEqual([...keys].sort());
  });

  test("an assessment whose slot has passed is assumed sat, as coverage reads it", () => {
    const entries = entriesOf([ial], { today: "2026-11-30" });
    const state = (g: string) =>
      entries.find((e) => e.groupId === g && e.itemId === "a1")?.state;
    expect(state("13 1")).toBe("assumed");
    expect(state("13 3")).toBe("planned");
  });

  test("a sitting decides first: sat, or not sat", () => {
    const entries = entriesOf([ial], {
      today: "2026-11-30",
      sittings: [
        { itemId: "a1", groupId: "13 1", sat: true },
        { itemId: "a1", groupId: "13 5", sat: false },
      ],
    });
    const state = (g: string) =>
      entries.find((e) => e.groupId === g && e.itemId === "a1")?.state;
    expect(state("13 1")).toBe("sat");
    expect(state("13 5")).toBe("not-sat");
  });

  test("an in-lesson assessment whose lesson she logged as skipped is missed, not assumed", () => {
    const inLesson = ialWorld();
    inLesson.items = inLesson.items.map((i) =>
      i.id === "a1" && i.assessment
        ? { ...i, assessment: { ...i.assessment, slotUse: "in-lesson" } }
        : i,
    );
    const plan = planOf(inLesson);
    const placed = plan.snapshot.assessments.find(
      (a) => a.groupId === "13 1" && a.itemId === "a1",
    );
    const lesson = plan.snapshot.placements.find(
      (p) => p.groupId === "13 1" && p.slotKey === placed?.slotKey,
    );
    if (!placed || !lesson) throw new Error("a1 has no lesson for 13 1");
    plan.log = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: lesson.lessonId,
        slotKey: placed.slotKey,
        outcome: "skipped",
        recordedOn: "2026-11-30",
        note: null,
      },
    ];
    const entries = entriesOf([plan], { today: "2026-11-30" });
    expect(
      entries.find((e) => e.groupId === "13 1" && e.itemId === "a1")?.state,
    ).toBe("missed");
  });

  test("an assessment she sat before the plan has no slot and keeps its own date", () => {
    const w = ruleWorld();
    const entries = entriesOf([planOf(w)], { today: w.today });
    expect(
      entries.find((e) => e.groupId === "13 1" && e.itemId === "a1"),
    ).toMatchObject({
      date: "2026-11-24",
      slotKey: null,
      state: "sat",
      termId: "T1",
    });
  });

  test("the drafts from her rule are assessments: one entry each, origin rule", () => {
    const w = ruleWorld();
    const plan = planOf(w);
    const drafts = plan.snapshot.drafts ?? [];
    expect(drafts.length).toBeGreaterThan(0);
    const entries = entriesOf([plan], { today: w.today });
    const fromRule = entries.filter((e) => e.origin === "rule");
    expect(fromRule).toHaveLength(drafts.length);
    const d = drafts[0];
    if (!d) throw new Error("no draft");
    expect(
      fromRule.find((e) => e.itemId === d.draftId && e.groupId === d.groupId),
    ).toMatchObject({
      title: expect.stringMatching(/^Assessment for /),
      marks: d.marks,
      slotKey: d.slotKey,
      date: d.slotKey.split("|")[1],
      scheduledDate: null,
      state: "planned",
    });
  });

  test("an undated assessment before her position is in the past: never placed, assumed sat (M6 gate fix)", () => {
    const w = ialWorld({ extra: (x) => [another(x, "a0", 2.5, null)] });
    w.positions = w.positions.map((p) => ({ ...p, nextLessonId: "c3#2" }));
    const plan = planOf(w);
    const entries = assessmentEntries({
      plans: [
        {
          snapshot: plan.snapshot,
          items: w.items,
          groups: w.groups,
          log: [],
          positions: w.positions,
        },
      ],
      slots: w.slots,
      terms: SEED_TERMS,
      sittings: [{ itemId: "a0", groupId: "13 5", sat: false }],
      today: "2026-11-09",
    });
    const a0 = (g: string) =>
      entries.find((e) => e.groupId === g && e.itemId === "a0");
    expect(a0("13 1")).toMatchObject({
      slotKey: null,
      date: null,
      state: "assumed",
      termId: null,
    });
    // her answer still decides first
    expect(a0("13 5")?.state).toBe("not-sat");
    // and it is no "no date" warning: it is behind her
    expect(
      assessmentWarnings({
        entries,
        groups: w.groups,
        terms: SEED_TERMS,
        examEvents: [],
        today: "2026-11-09",
      }).filter((x) => x.kind === "no-date"),
    ).toEqual([]);
  });

  test("a course with no plan lists its dated assessments by their own date, not planned yet", () => {
    const w = paceWorldOn("igcse-business", ["11D"]);
    const entries = assessmentEntries({
      plans: [{ snapshot: null, items: w.items, groups: w.groups, log: [] }],
      slots: w.slots,
      terms: SEED_TERMS,
      sittings: [],
      today: "2026-11-09",
    });
    expect(entries).toEqual([
      expect.objectContaining({
        groupId: "11D",
        itemId: "a1",
        date: "2026-11-27",
        slotKey: null,
        planned: false,
        state: "planned",
      }),
    ]);
  });
});

describe("assessmentWarnings", () => {
  test("two assessments for one group in one week are a warning for that group only", () => {
    // a3 dated Thursday 3 Dec: 13 3 sits a1 on 1 Dec and a3 on 3 Dec
    const a3 = (w: PlanInputs): SowItem => another(w, "a3", 7, "2026-12-03");
    const plan = planOf(ialWorld({ extra: (w) => [a3(w)] }));
    const sameWeek = warningsOf([plan]).filter((w) => w.kind === "same-week");
    expect(sameWeek).toEqual([
      {
        kind: "same-week",
        groupId: "13 3",
        weekOf: "2026-11-30",
        itemIds: ["a1", "a3"],
      },
    ]);
  });

  test("an assessment in the confirmed mock week is a warning naming the event, and the entry shows where it moved", () => {
    const plan = planOf(ialWorld({ mocks: true }));
    const warnings = warningsOf([plan], { examEvents: [MOCK_EVENT] });
    expect(warnings).toContainEqual({
      kind: "in-exam-week",
      groupId: "13 1",
      itemId: "a2",
      date: "2027-01-13",
      eventText: "Mock exams",
    });
    expect(
      entriesOf([plan]).find((e) => e.groupId === "13 1" && e.itemId === "a2"),
    ).toMatchObject({ date: "2027-01-18", scheduledDate: "2027-01-13" });
  });

  test("an unconfirmed mock week gives no warning", () => {
    expect(warningsOf([ial]).filter((w) => w.kind === "in-exam-week")).toEqual(
      [],
    );
  });

  test("an official exam on the day she gave counts as an exam week", () => {
    const exam: ExamEvent = {
      groupIds: ["13 1"],
      from: "2026-11-27",
      to: "2026-11-27",
      text: "IAL Business Unit 4 (WBS14 01)",
      category: "external-exam",
      countsFor: [],
    };
    expect(
      warningsOf([ial], { examEvents: [exam] }).filter(
        (w) => w.kind === "in-exam-week",
      ),
    ).toEqual([
      {
        kind: "in-exam-week",
        groupId: "13 1",
        itemId: "a1",
        date: "2026-11-27",
        eventText: "IAL Business Unit 4 (WBS14 01)",
      },
    ]);
  });

  test("a group with one assessment in term 1 is told it needs two", () => {
    expect(warningsOf([ial, ib])).toContainEqual({
      kind: "too-few-in-term",
      groupId: "IB S",
      termId: "T1",
      count: 1,
      needed: 2,
    });
  });

  test("a confirmed mock week counts as one of the two in its term", () => {
    const plan = planOf(ialWorld({ mocks: true }));
    const t2 = (events: ExamEvent[]) =>
      warningsOf([plan], { examEvents: events }).filter(
        (w) => w.kind === "too-few-in-term" && w.termId === "T2",
      );
    // Year 13, term 2: a2 alone is one
    expect(t2([]).map((w) => w.groupId)).toEqual(["13 1", "13 3", "13 5"]);
    // the mock week and a2 make two
    expect(t2([MOCK_EVENT])).toEqual([]);
  });

  test("term 3 is not checked for Year 11 and Year 13, and is checked for Year 12", () => {
    const d11: Group = {
      id: "11D",
      yearGroup: 11,
      programme: "IGCSE",
      courseId: "igcse-business",
      track: "core",
      colour: "g1",
    };
    const t3 = warningsOf([ial, ib], {
      groups: [...ial.inputs.groups, ...ib.inputs.groups, d11],
    })
      .filter((w) => w.kind === "too-few-in-term" && w.termId === "T3")
      .map((w) => w.groupId);
    expect(t3).toEqual(["IB S"]);
  });

  test("a term that has ended is not checked", () => {
    const terms = warningsOf([ial, ib], { today: "2027-01-08" })
      .filter((w) => w.kind === "too-few-in-term")
      .map((w) => (w.kind === "too-few-in-term" ? w.termId : ""));
    expect(terms).not.toContain("T1");
  });

  test("an undated assessment is a no-date warning and is not counted in any term", () => {
    // a3 has no date: the plan still places it after c4, in term 1
    const undated = (w: PlanInputs): SowItem => another(w, "a3", 7, null);
    const plan = planOf(ialWorld({ extra: (w) => [undated(w)] }));
    const entries = entriesOf([plan]);
    const e = entries.find((x) => x.groupId === "13 1" && x.itemId === "a3");
    expect(e).toMatchObject({ scheduledDate: null, termId: null });
    const warnings = warningsOf([plan], { entries });
    expect(warnings).toContainEqual({
      kind: "no-date",
      groupId: "13 1",
      itemId: "a3",
    });
    // term 1 still holds a1 alone for 13 1
    expect(warnings).toContainEqual({
      kind: "too-few-in-term",
      groupId: "13 1",
      termId: "T1",
      count: 1,
      needed: 2,
    });
  });

  test("the engine's assessment-no-slot conflict is a no-slot warning", () => {
    // a dated assessment with no lesson for a week after its date: the first
    // week of the summer holiday
    const late = (w: PlanInputs): SowItem => another(w, "a4", 8, "2027-06-30");
    const plan = planOf(ialWorld({ extra: (w) => [late(w)] }));
    expect(
      plan.snapshot.conflicts.some(
        (c) => c.kind === "assessment-no-slot" && c.itemId === "a4",
      ),
    ).toBe(true);
    expect(warningsOf([plan])).toContainEqual({
      kind: "no-slot",
      groupId: "13 1",
      itemId: "a4",
      date: "2027-06-30",
    });
    // still there once its week is over: the plan never placed it, so she must act
    const later = "2027-07-12";
    expect(
      warningsOf([plan], {
        today: later,
        entries: entriesOf([plan], { today: later }),
      }),
    ).toContainEqual({
      kind: "no-slot",
      groupId: "13 1",
      itemId: "a4",
      date: "2027-06-30",
    });
  });

  test("an assessment placed on its slot is never no-slot, even after its day (M6 gate fix)", () => {
    const head = sequence(ialWorld());
    const later = planOf({
      ...ialWorld(),
      today: "2026-12-07",
      previous: head,
    });
    const entries = entriesOf([later], { today: "2026-12-07" });
    expect(
      entries
        .filter((e) => e.itemId === "a1")
        .map((e) => [e.groupId, e.slotKey !== null, e.noSlot]),
    ).toEqual([
      ["13 1", true, false],
      ["13 5", true, false],
      ["13 3", true, false],
    ]);
    expect(
      warningsOf([later], { today: "2026-12-07", entries }).filter(
        (w) => w.kind === "no-slot",
      ),
    ).toEqual([]);
  });

  test("an assessment she has answered never carries a no-slot warning", () => {
    const late = (w: PlanInputs): SowItem => another(w, "a4", 8, "2027-06-30");
    const plan = planOf(ialWorld({ extra: (w) => [late(w)] }));
    const today = "2027-07-12";
    const entries = entriesOf([plan], {
      today,
      sittings: [
        { itemId: "a4", groupId: "13 1", sat: true },
        { itemId: "a4", groupId: "13 5", sat: false },
      ],
    });
    expect(
      warningsOf([plan], { today, entries })
        .filter((w) => w.kind === "no-slot")
        .map((w) => w.groupId),
    ).toEqual(["13 3"]);
  });

  test("a same-week warning for a week already over is not given", () => {
    const a3 = (w: PlanInputs): SowItem => another(w, "a3", 7, "2026-12-03");
    const plan = planOf(ialWorld({ extra: (w) => [a3(w)] }));
    const today = "2026-12-14";
    expect(
      warningsOf([plan], {
        today,
        entries: entriesOf([plan], { today }),
      }).filter((w) => w.kind === "same-week"),
    ).toEqual([]);
  });

  test("a course with no plan gets no warnings", () => {
    const w = paceWorldOn("igcse-business", ["11D"]);
    const entries = assessmentEntries({
      plans: [{ snapshot: null, items: w.items, groups: w.groups, log: [] }],
      slots: w.slots,
      terms: SEED_TERMS,
      sittings: [],
      today: "2026-11-09",
    });
    expect(
      assessmentWarnings({
        entries,
        groups: [],
        terms: SEED_TERMS,
        examEvents: [],
        today: "2026-11-09",
      }),
    ).toEqual([]);
  });

  test("warnings are sorted by date, then group", () => {
    const warnings = warningsOf([ial, ib], { examEvents: [MOCK_EVENT] });
    const key = (w: AssessmentWarning) =>
      `${
        w.kind === "same-week"
          ? w.weekOf
          : w.kind === "too-few-in-term"
            ? (SEED_TERMS.find((t) => t.id === w.termId)?.firstPupilDay ?? "")
            : w.kind === "no-date"
              ? "9999"
              : w.date
      } ${w.groupId}`;
    const keys = warnings.map(key);
    expect(keys).toEqual([...keys].sort());
  });
});

describe("examEventsOf", () => {
  const groups: Group[] = [
    ...paceWorld().groups,
    ...paceWorldOn("ib-business", ["IB S"]).groups,
  ];
  test("a cancellation for mocks or an official exam is an exam event for the groups it cancels", () => {
    const mine: Disruption = {
      id: "d1",
      scope: { kind: "group", groupId: "IB S" },
      from: "2027-02-01",
      to: "2027-02-02",
      periods: [1, 2],
      effect: "cancelled",
      reason: "IB mock",
      source: "teacher",
    };
    const trip: Disruption = { ...mine, id: "d2", reason: "Geography trip" };
    const exam: ExternalExam = {
      id: "x1",
      code: "WBS14 01",
      title: "IAL Business Unit 4: Global Business",
      date: "2027-06-01",
      session: "morning",
      durationMinutes: 120,
      groupIds: ["13 1", "13 3"],
      source: null,
    };
    expect(
      examEventsOf({
        disruptions: [MOCKS, mine, trip],
        groups,
        exams: [exam],
      }),
    ).toEqual([
      {
        groupIds: ["13 1", "13 3", "13 5"],
        from: "2027-01-11",
        to: "2027-01-15",
        text: "Mock exams",
        category: "mock-exams",
        countsFor: ["13 1", "13 3", "13 5"],
      },
      {
        groupIds: ["IB S"],
        from: "2027-02-01",
        to: "2027-02-02",
        text: "IB mock",
        category: "mock-exams",
        countsFor: ["IB S"],
      },
      {
        groupIds: ["13 1", "13 3"],
        from: "2027-06-01",
        to: "2027-06-01",
        text: "IAL Business Unit 4: Global Business (WBS14 01)",
        category: "external-exam",
        countsFor: [],
      },
    ]);
  });

  test("her absence covered by someone else is not an exam event", () => {
    const away: Disruption = {
      id: "d3",
      scope: { kind: "teacher" },
      from: "2027-01-12",
      to: "2027-01-12",
      periods: null,
      effect: "cover",
      reason: "Invigilating mocks",
      source: "teacher",
    };
    expect(examEventsOf({ disruptions: [away], groups, exams: [] })).toEqual(
      [],
    );
  });
});

describe("a cancellation of her own lessons worded as mocks (scope teacher)", () => {
  const groups: Group[] = [
    ...paceWorld().groups,
    ...paceWorldOn("ib-business", ["IB S"]).groups,
  ];
  const mine = (reason: string): Disruption => ({
    id: `t:${reason}`,
    scope: { kind: "teacher" },
    from: "2027-01-12",
    to: "2027-01-12",
    periods: null,
    effect: "cancelled",
    reason,
    source: "teacher",
  });
  const event = (reason: string) =>
    examEventsOf({ disruptions: [mine(reason)], groups, exams: [] })[0];

  test("is an exam day for every group she teaches, and a mock for none when it names no year or board", () => {
    expect(event("Invigilating mocks")).toMatchObject({
      groupIds: ["13 1", "13 3", "13 5", "IB S"],
      countsFor: [],
    });
  });

  test("counts as a mock only for the groups whose year or board it names", () => {
    expect(event("Year 13 mocks")?.countsFor).toEqual(["13 1", "13 3", "13 5"]);
    expect(event("IB mock exams")?.countsFor).toEqual(["IB S"]);
    expect(event("Y12 mocks")?.countsFor).toEqual(["IB S"]);
  });

  test("so it cannot hide a group's too-few-in-term warning", () => {
    const plan = planOf(ialWorld({ mocks: true }));
    const examEvents = examEventsOf({
      disruptions: [mine("Invigilating mocks")],
      groups,
      exams: [],
    });
    // Year 13, term 2: a2 alone, and her invigilation is not their mock
    expect(
      warningsOf([plan], { examEvents })
        .filter((w) => w.kind === "too-few-in-term" && w.termId === "T2")
        .map((w) => w.groupId),
    ).toEqual(["13 1", "13 3", "13 5"]);
  });
});
