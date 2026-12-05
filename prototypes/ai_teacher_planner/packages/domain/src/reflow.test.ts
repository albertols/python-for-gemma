import {
  absenceInput,
  paceWorld,
  paceWorldOn,
  ruleWorld,
  SEED_TERMS,
  SEED_TIMETABLE,
  syntheticRows,
  withDisruptions,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { toCalendarDays } from "./calendar.ts";
import {
  type DisruptionInput,
  disruptionsOf,
  strandedPlacements,
} from "./disruptions.ts";
import { isHistory, slotDate } from "./history.ts";
import type {
  CoverChoice,
  LessonLogEntry,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import {
  CHANGE_LOG_NOTE,
  type ChangePlan,
  changeCorrections,
  type PlanChange,
  previewChange,
} from "./reflow.ts";
import { sequence } from "./sequence.ts";
import { buildSlots } from "./slots.ts";
import type { TimetableVersion } from "./timetable.ts";

const IAL = "ial-business-u4";
const first = sequence(paceWorld());

// only the IAL course has a plan in the API: the IB and IGCSE plans are built here
const ibWorld = () => paceWorldOn("ib-business", ["IB S", "IB H"]);
const igcseWorld = () => paceWorldOn("igcse-business", ["11D"]);

/** What the API's overlay does to a plan's inputs for a disruption or a choice: the slots and her choices after it. */
function after(world: PlanInputs, change: PlanChange): PlanInputs {
  if (change.kind === "add-disruption") {
    const rows = disruptionsOf(change.input, () => "new");
    return {
      ...withDisruptions(world, rows),
      coverChoices: [...world.coverChoices, ...change.coverChoices],
    };
  }
  if (change.kind === "set-cover-choices")
    return {
      ...world,
      coverChoices: [...world.coverChoices, ...change.coverChoices],
    };
  throw new Error(`not used here: ${change.kind}`);
}

const plan = (
  head: PlanSnapshot | null,
  before: PlanInputs,
  inputsAfter: PlanInputs,
): ChangePlan => ({
  planId: before.courseId,
  baseRevisionId: head ? `r:${before.courseId}` : null,
  head,
  inputsBefore: before,
  inputsAfter,
});
/** A plan with its head made from `world`, and the change applied to `world`. */
const planned = (world: PlanInputs, change: PlanChange) =>
  plan(sequence(world), world, after(world, change));

const addDisruption = (
  input: DisruptionInput,
  coverChoices: CoverChoice[] = [],
): PlanChange => ({ kind: "add-disruption", input, coverChoices });
const absent = addDisruption(absenceInput());
const year13 = (from: string, to = from): DisruptionInput => ({
  scope: "year",
  yearGroup: 13,
  from,
  to,
  periods: null,
  effect: "cancelled",
  reason: "Trip",
});
const ialPlan = plan(first, paceWorld(), after(paceWorld(), absent));

describe("previewChange", () => {
  test("an absence previews the lessons hit, the topics, and teacher-led lessons lost per group", () => {
    const p = previewChange({ change: absent, plans: [ialPlan] });
    expect(p.affected.map((a) => a.groupId).sort()).toEqual([
      "13 1",
      "13 3",
      "13 3",
      "13 3",
      "13 5",
      "13 5",
    ]);
    expect(p.teacherLedLost).toEqual({ "13 1": 1, "13 3": 3, "13 5": 2 });
    // the topic is c2 for everyone; none of them is a drafted assessment
    expect(new Set(p.affected.map((a) => a.itemTitle))).toEqual(
      new Set(["c2"]),
    );
    expect(p.affected.every((a) => a.kind === "lesson")).toBe(true);
    expect(p.affected[0]).toEqual({
      groupId: "13 5",
      lessonId: "c2#2",
      slotKey: "13 5|2026-11-17|1",
      itemTitle: "c2",
      kind: "lesson",
    });
    // with cover kept, every lesson stays put: the proposal marks them cover
    expect(p.proposals.map((x) => x.planId)).toEqual([IAL]);
    expect(p.corrections).toBe(0);
  });

  test("a Year 13 closure gives a proposal for the IAL plan and none for IB or IGCSE", () => {
    const change = addDisruption(year13("2026-11-16"));
    const p = previewChange({
      change,
      plans: [
        planned(paceWorld(), change),
        planned(ibWorld(), change),
        planned(igcseWorld(), change),
      ],
    });
    expect(p.proposals.map((x) => x.planId)).toEqual([IAL]);
    expect(p.affected.every((a) => a.groupId.startsWith("13 "))).toBe(true);
    expect(p.affected.length).toBeGreaterThan(0);
  });

  test("a whole-school closure gives one proposal per plan that has lessons that day", () => {
    // on Monday 16 November 2026, 13 1, 13 5, IB H and 11D all teach a lesson
    const change = addDisruption({
      scope: "school",
      from: "2026-11-16",
      to: "2026-11-16",
      periods: null,
      reason: "Closed",
    });
    const p = previewChange({
      change,
      plans: [
        planned(paceWorld(), change),
        planned(ibWorld(), change),
        planned(igcseWorld(), change),
      ],
    });
    expect(p.proposals.map((x) => x.planId).sort()).toEqual([
      "ial-business-u4",
      "ib-business",
      "igcse-business",
    ]);
  });

  test("a closure tomorrow releases tomorrow's frozen lessons and lists them first", () => {
    // today 2026-11-16, horizon before the change ends 2026-11-17; cancel Year 13 on 2026-11-17
    const world = { ...paceWorld(), today: "2026-11-16" };
    const change = addDisruption(year13("2026-11-17"));
    const p = previewChange({
      change,
      plans: [plan(first, world, after(world, change))],
    });
    expect(p.proposals[0]?.diff.entries[0]).toMatchObject({
      hitByDisruption: true,
      from: expect.stringContaining("2026-11-17"),
    });
  });

  test("an absence entered for last week is a correction, and a lesson she confirmed as taught is left alone", () => {
    // today 2026-11-23; absence 2026-11-17 to 19; 13 3's lesson on 17 Nov is logged taught, the rest are assumed
    const world: PlanInputs = {
      ...paceWorld(),
      today: "2026-11-23",
      log: [
        {
          seq: 1,
          groupId: "13 3",
          lessonId: "c2#1",
          slotKey: "13 3|2026-11-17|5",
          outcome: "taught",
          recordedOn: "2026-11-20",
          note: null,
        },
      ],
    };
    const p = previewChange({
      change: absent,
      plans: [plan(first, world, after(world, absent))],
    });
    expect(p.corrections).toBe(5);
    expect(p.affected).toHaveLength(6);
    // only history changes (assumed to cover), so there is nothing to re-plan
    expect(p.proposals).toEqual([]);
  });

  test("lost on a past cover slot is logged as skipped: the lesson is taught again, and the diff calls it a correction", () => {
    const world = { ...paceWorld(), today: "2026-11-23" };
    const change = addDisruption(absenceInput(), [
      { slotKey: "13 1|2026-11-18|2", choice: "lost", swapLessonId: null },
    ]);
    const p = previewChange({
      change,
      plans: [plan(first, world, after(world, change))],
    });
    expect(p.corrections).toBe(6);
    expect(p.proposals).toHaveLength(1);
    expect(p.proposals[0]?.diff.entries).toContainEqual(
      expect.objectContaining({
        groupId: "13 1",
        lessonId: "c2#2",
        change: "correction",
        from: "13 1|2026-11-18|2",
        toState: "skipped",
      }),
    );
  });

  test("removing a disruption previews the lessons moving back", () => {
    const closed = after(paceWorld(), addDisruption(year13("2026-11-16")));
    const head = sequence({ ...closed, previous: first });
    const p = previewChange({
      change: { kind: "remove-disruption", batchId: "b1" },
      plans: [plan(head, closed, paceWorld())],
    });
    expect(p.proposals).toHaveLength(1);
    expect(p.proposals[0]?.candidate.placements).toEqual(first.placements);
    const moves = p.proposals[0]?.diff.entries ?? [];
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.some((e) => slotDate(e.to ?? "") === "2026-11-16")).toBe(true);
    expect(p.affected).toEqual([]);
  });

  test("a timetable version starting next term previews moves from that date only", () => {
    // version from 2027-01-08 moving 13 1 from Friday P6 to P5: no entry dated before 2027-01-08
    const world = paceWorld();
    world.items = world.items.map((i) =>
      i.id === "c4" ? { ...i, lessons: 40 } : i,
    );
    const next: TimetableVersion = {
      ...SEED_TIMETABLE,
      id: "from-2027-01-08",
      validFrom: "2027-01-08",
      entries: SEED_TIMETABLE.entries.map((e) =>
        e.groupId === "13 1" && e.weekday === 5 && e.period === 6
          ? { ...e, period: 5 as const }
          : e,
      ),
    };
    const slots = buildSlots({
      days: toCalendarDays(syntheticRows(), SEED_TERMS),
      timetables: [SEED_TIMETABLE, next],
      groups: world.groups,
      disruptions: [],
    });
    const p = previewChange({
      change: { kind: "set-timetable", version: next },
      plans: [plan(sequence(world), world, { ...world, slots })],
    });
    const entries = p.proposals[0]?.diff.entries ?? [];
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) {
      if (e.from) expect(slotDate(e.from) >= "2027-01-08").toBe(true);
      if (e.to) expect(slotDate(e.to) >= "2027-01-08").toBe(true);
    }
  });

  test("an absence over a drafted assessment names it as a draft, and the draft moves", () => {
    // ruleWorld drafts Report 4 on 4 March (13 3 P4) and 5 March 2027 (13 1 P6, 13 5 P4)
    const input: DisruptionInput = {
      ...absenceInput(),
      from: "2027-03-04",
      to: "2027-03-05",
    };
    const change = addDisruption(input);
    const world = ruleWorld();
    const rows = disruptionsOf(input, () => "abs");
    const p = previewChange({
      change,
      plans: [plan(sequence(world), world, ruleWorld({ disruptions: rows }))],
    });
    const drafts = p.affected.filter((a) => a.kind === "draft");
    expect(drafts.map((d) => d.slotKey)).toEqual([
      "13 3|2027-03-04|4",
      "13 5|2027-03-05|4",
      "13 1|2027-03-05|6",
    ]);
    expect(drafts[0]?.itemTitle).toBe("Assessment for Report 4");
    expect(
      p.proposals[0]?.diff.entries.filter(
        (e) => e.draft !== undefined && e.change === "moved",
      ),
    ).toHaveLength(3);
  });

  test("a change only to her cover choices previews like any other change", () => {
    const recorded = after(paceWorld(), absent);
    const change: PlanChange = {
      kind: "set-cover-choices",
      coverChoices: [
        { slotKey: "13 3|2026-11-19|3", choice: "lost", swapLessonId: null },
      ],
    };
    const p = previewChange({
      change,
      plans: [plan(first, recorded, after(recorded, change))],
    });
    expect(p.proposals).toHaveLength(1);
    expect(p.affected.map((a) => a.slotKey)).toEqual(["13 3|2026-11-19|3"]);
    expect(p.teacherLedLost).toEqual({ "13 1": 1, "13 3": 2, "13 5": 2 });
  });

  test("history is never re-planned: past placements are the same in the head and the candidate", () => {
    const world = { ...paceWorld(), today: "2026-11-18" };
    const head = sequence({ ...world, previous: first });
    const change = addDisruption(year13("2026-11-19", "2026-11-20"));
    const p = previewChange({
      change,
      plans: [plan(head, world, after(world, change))],
    });
    const candidate = p.proposals[0]?.candidate;
    expect(candidate).toBeDefined();
    expect(candidate?.placements.filter(isHistory)).toEqual(
      head.placements.filter(isHistory),
    );
  });

  test("a change that touches no plan reports no teacher-led lessons lost, even when the head is out of date", () => {
    // the absence was recorded with "decide later": the head has no cover yet
    const recorded = after(paceWorld(), absent);
    const trip: DisruptionInput = {
      scope: "groups",
      groupIds: ["IB S"],
      from: "2026-11-16",
      to: "2026-11-16",
      periods: null,
      reason: "Trip",
    };
    const both = withDisruptions(paceWorld(), [
      ...disruptionsOf(absenceInput(), () => "abs"),
      ...disruptionsOf(trip, () => "trip"),
    ]);
    const p = previewChange({
      change: addDisruption(trip),
      plans: [plan(first, recorded, both)],
    });
    expect(p.proposals).toEqual([]);
    expect(p.affected).toEqual([]);
    expect(p.teacherLedLost).toEqual({});
  });
});

describe("cover choices that settle the lessons waiting for her", () => {
  // the absence was recorded with "decide later": the head has no cover yet
  const recorded = after(paceWorld(), absent);
  const COVER_SLOTS = [
    "13 5|2026-11-17|1",
    "13 3|2026-11-17|5",
    "13 1|2026-11-18|2",
    "13 3|2026-11-19|3",
    "13 3|2026-11-19|4",
    "13 5|2026-11-19|6",
  ];
  const keepAll: PlanChange = {
    kind: "set-cover-choices",
    coverChoices: COVER_SLOTS.map((slotKey) => ({
      slotKey,
      choice: "keep",
      swapLessonId: null,
    })),
  };

  test("keeping every lesson as cover work, the default, is a proposal that settles them all", () => {
    expect(
      strandedPlacements(first, recorded.slots, recorded.today),
    ).toHaveLength(6);
    const p = previewChange({
      change: keepAll,
      plans: [plan(first, recorded, after(recorded, keepAll))],
    });
    expect(p.proposals).toHaveLength(1);
    const proposal = p.proposals[0];
    // each lesson stays where it is and is now taught as cover work
    expect(
      proposal?.diff.entries
        .filter((e) => e.change === "cover-work")
        .map((e) => e.from)
        .sort(),
    ).toEqual([...COVER_SLOTS].sort());
    expect(
      proposal?.diff.entries
        .filter((e) => e.change === "cover-work")
        .every((e) => e.to === e.from && !e.hitByDisruption),
    ).toBe(true);
    expect(
      strandedPlacements(
        proposal?.candidate as PlanSnapshot,
        recorded.slots,
        recorded.today,
      ),
    ).toEqual([]);
    expect(p.teacherLedLost).toEqual({ "13 1": 1, "13 3": 3, "13 5": 2 });
  });

  test("once the plan has them as cover work, the same choices change nothing and give no proposal", () => {
    const settled = sequence({ ...recorded, previous: first });
    const p = previewChange({
      change: keepAll,
      plans: [plan(settled, recorded, after(recorded, keepAll))],
    });
    expect(p.proposals).toEqual([]);
  });
});

describe("what the diff says happened to a lesson on a cover slot", () => {
  test("a lesson marked lost says so; a cancelled one says nothing of cover", () => {
    const lost = addDisruption(absenceInput(), [
      { slotKey: "13 1|2026-11-18|2", choice: "lost", swapLessonId: null },
    ]);
    const entry = previewChange({
      change: lost,
      plans: [planned(paceWorld(), lost)],
    }).proposals[0]?.diff.entries.find((e) => e.from === "13 1|2026-11-18|2");
    expect(entry).toMatchObject({
      lessonId: "c2#2",
      hitByDisruption: true,
      cover: "lost",
    });
    const closure = addDisruption(year13("2026-11-17"));
    const hit = previewChange({
      change: closure,
      plans: [planned(paceWorld(), closure)],
    }).proposals[0]?.diff.entries.filter((e) => e.hitByDisruption);
    expect(hit?.length).toBeGreaterThan(0);
    expect(hit?.every((e) => e.cover === undefined)).toBe(true);
  });

  test("the lesson a swap pushes out of the cover lesson says it made room", () => {
    const swap = addDisruption(absenceInput(), [
      { slotKey: "13 3|2026-11-17|5", choice: "swap", swapLessonId: "c3#1" },
    ]);
    const entries =
      previewChange({ change: swap, plans: [planned(paceWorld(), swap)] })
        .proposals[0]?.diff.entries ?? [];
    expect(entries.find((e) => e.from === "13 3|2026-11-17|5")).toMatchObject({
      lessonId: "c2#1",
      cover: "swap",
    });
    // the swapped-in lesson came from an ordinary slot
    expect(
      entries.find((e) => e.lessonId === "c3#1" && e.groupId === "13 3")?.cover,
    ).toBeUndefined();
  });
});

describe("log entries a change writes for past lessons", () => {
  const today = "2026-11-23";
  /** The six entries "record, decide later" writes for the past absence, as the repository stores them. */
  const recordedLog = (): LessonLogEntry[] => {
    const world = { ...paceWorld(), today };
    return changeCorrections(plan(first, world, after(world, absent))).map(
      (e, n) => ({ ...e, outcome: e.outcome as "cover", seq: n + 1 }),
    );
  };
  const recordedWorld = (log: LessonLogEntry[]): PlanInputs => ({
    ...after({ ...paceWorld(), today }, absent),
    log,
  });

  test("they carry the planner's own note, so they never pass for her answers", () => {
    const log = recordedLog();
    expect(log).toHaveLength(6);
    expect(log.every((e) => e.note === CHANGE_LOG_NOTE)).toBe(true);
    expect(log.every((e) => e.outcome === "cover")).toBe(true);
  });

  test("a later lost choice turns the planner's cover entry into a skip, and the lesson is taught again", () => {
    const before = recordedWorld(recordedLog());
    const change: PlanChange = {
      kind: "set-cover-choices",
      coverChoices: [
        { slotKey: "13 1|2026-11-18|2", choice: "lost", swapLessonId: null },
      ],
    };
    const p = previewChange({
      change,
      plans: [plan(first, before, after(before, change))],
    });
    expect(p.corrections).toBe(1);
    expect(p.logChanges).toEqual([
      expect.objectContaining({
        groupId: "13 1",
        lessonId: "c2#2",
        slotKey: "13 1|2026-11-18|2",
        outcome: "skipped",
        note: CHANGE_LOG_NOTE,
      }),
    ]);
    expect(p.proposals).toHaveLength(1);
    const candidate = p.proposals[0]?.candidate;
    const c22 = candidate?.placements.filter(
      (x) => x.groupId === "13 1" && x.lessonId === "c2#2",
    );
    expect(c22?.map((x) => x.state).sort()).toEqual(["planned", "skipped"]);
    // and keep again turns the skip back into cover
    const lostLog: LessonLogEntry[] = [
      ...before.log,
      { ...(p.logChanges[0] as LessonLogEntry), outcome: "skipped", seq: 7 },
    ];
    const lostWorld = { ...after(before, change), log: lostLog };
    const keep: PlanChange = {
      kind: "set-cover-choices",
      coverChoices: [
        { slotKey: "13 1|2026-11-18|2", choice: "keep", swapLessonId: null },
      ],
    };
    const back = previewChange({
      change: keep,
      plans: [
        plan(first, lostWorld, {
          ...lostWorld,
          coverChoices: keep.coverChoices,
        }),
      ],
    });
    expect(back.logChanges.map((e) => e.outcome)).toEqual(["cover"]);
  });

  test("her own answer is never touched", () => {
    const log = recordedLog().map((e) =>
      e.groupId === "13 1" ? { ...e, note: null } : e,
    );
    const before = recordedWorld(log);
    const change: PlanChange = {
      kind: "set-cover-choices",
      coverChoices: [
        { slotKey: "13 1|2026-11-18|2", choice: "lost", swapLessonId: null },
      ],
    };
    const p = previewChange({
      change,
      plans: [plan(first, before, after(before, change))],
    });
    expect(p.corrections).toBe(0);
    expect(p.proposals).toEqual([]);
  });

  test("removing the absence deletes the planner's entries, so the lessons are assumed again; her own answer stays", () => {
    const log: LessonLogEntry[] = [
      ...recordedLog().filter((e) => e.slotKey !== "13 3|2026-11-17|5"),
      {
        seq: 9,
        groupId: "13 3",
        lessonId: "c2#1",
        slotKey: "13 3|2026-11-17|5",
        outcome: "taught",
        recordedOn: "2026-11-20",
        note: null,
      },
    ];
    const before = recordedWorld(log);
    const p = previewChange({
      change: { kind: "remove-disruption", batchId: "b1" },
      plans: [plan(first, before, { ...paceWorld(), today, log })],
    });
    expect(p.corrections).toBe(5);
    expect(p.logChanges.every((e) => e.outcome === "assumed")).toBe(true);
    expect(p.logChanges.map((e) => e.slotKey)).not.toContain(
      "13 3|2026-11-17|5",
    );
    expect(p.proposals).toEqual([]);
  });
});
