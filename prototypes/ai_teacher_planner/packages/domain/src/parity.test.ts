import {
  absence,
  paceWorld,
  paceWorldOn,
  SEED_TIMETABLE,
  shortWorld,
  withDisruptions,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { cycleJitter, type ParityReport, parity } from "./parity.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";
import type { TimetableVersion } from "./timetable.ts";

// paceWorld items have no packRefs: the test says which unit each item is in.
const unitOf = () => "u1";

/** The one parity report of a plan of the three Year 13 groups. */
function report(snapshot: PlanSnapshot, inputs = paceWorld()): ParityReport {
  const reports = parity({
    snapshot,
    inputs,
    timetable: SEED_TIMETABLE,
    unitOf,
  });
  expect(reports).toHaveLength(1);
  const r = reports[0];
  if (!r) throw new Error("no report");
  return r;
}
const checkpointOf = (world: PlanInputs, checkpointId: string) => {
  const cp = report(sequence(world), world).checkpoints.find(
    (c) => c.checkpoint.id === checkpointId,
  );
  if (!cp) throw new Error(`no ${checkpointId}`);
  return cp;
};
const slackAt = (world: PlanInputs, checkpointId: string) =>
  checkpointOf(world, checkpointId).slack;
const shortAt = (world: PlanInputs, checkpointId: string) =>
  checkpointOf(world, checkpointId).lessonsShort;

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
const withAbsence = (w: PlanInputs) => withDisruptions(w, [absence()]);
/** paceWorld with 13 5 standing at `nextLessonId` and the others at c1#1. */
const thirteenFiveAt = (nextLessonId: string): PlanInputs => {
  const w = paceWorld();
  w.positions = w.positions.map((p) =>
    p.groupId === "13 5" ? { ...p, nextLessonId } : p,
  );
  return w;
};

describe("jitter", () => {
  test("the timetable's jitter for the three Year 13 groups is 1", () =>
    expect(cycleJitter(SEED_TIMETABLE, ["13 1", "13 3", "13 5"])).toBe(1));

  test("jitter for one group is 0", () =>
    expect(cycleJitter(SEED_TIMETABLE, ["13 1"])).toBe(0));

  test("jitter counts every day of the fortnight, starting from either week", () => {
    // A teaches twice on W1 Monday, B once on W2 Monday: level after the
    // fortnight, but 2 apart at the end of W1 Monday when the cycle starts in W1.
    const v: TimetableVersion = {
      id: "t",
      validFrom: "2026-09-01",
      duties: [],
      entries: [
        { week: "W1", weekday: 1, period: 1, groupId: "A", room: null },
        { week: "W1", weekday: 1, period: 2, groupId: "A", room: null },
        { week: "W2", weekday: 1, period: 1, groupId: "B", room: null },
        { week: "W2", weekday: 2, period: 1, groupId: "B", room: null },
      ],
    };
    expect(cycleJitter(v, ["A", "B"])).toBe(2);
    expect(cycleJitter(v, ["B", "A", "B"])).toBe(2);
  });
});

describe("slack before each checkpoint", () => {
  test("slack before the assessment in the base world", () =>
    expect(slackAt(paceWorld(), "cp:a1")).toEqual({
      "13 1": 0,
      "13 3": 1,
      "13 5": 0,
    }));

  test("the worked example: 13 3 loses a lesson with no spare one and is one short", () => {
    const world = withDisruptions(shortWorld(), [cancel("13 3|2026-11-17|5")]);
    expect(slackAt(world, "cp:a1")).toEqual({
      "13 1": 1,
      "13 3": -1,
      "13 5": 0,
    });
    expect(shortAt(world, "cp:a1")["13 3"]).toEqual(["c2#3"]);
    expect(shortAt(world, "cp:a1")).toEqual({
      "13 1": [],
      "13 3": ["c2#3"],
      "13 5": [],
    });
  });

  test("with a spare lesson in the window, the spare lesson goes and nobody is short", () => {
    const world = withDisruptions(paceWorld(), [cancel("13 3|2026-11-17|5")]);
    expect(slackAt(world, "cp:a1")).toEqual({
      "13 1": 0,
      "13 3": 0,
      "13 5": 0,
    });
  });

  test("brought-forward lessons are not slack", () => {
    // 13 1 and 13 5 bring c3#1 and c3#2 forward before a1 and have no spare lesson
    const s = sequence(paceWorld());
    expect(
      s.placements.some(
        (p) =>
          p.groupId === "13 1" &&
          p.lessonId === "c3#1" &&
          (p.slotKey ?? "") < "13 1|2026-11-27",
      ),
    ).toBe(true);
    expect(report(s).checkpoints[0]?.slack["13 1"]).toBe(0);
  });

  test("a spare lesson she edited counts as slack in the window it sits in", () => {
    // her edit keeps 13 3's spare before a1 on its slot, under its slot key
    const world: PlanInputs = {
      ...paceWorld(),
      flexEdits: [
        {
          slotKey: "13 3|2026-11-26|4",
          title: "Past paper",
          purpose: "exam-practice",
        },
      ],
    };
    const s = sequence(world);
    expect(
      s.placements.find((p) => p.slotKey === "13 3|2026-11-26|4")?.lessonId,
    ).toBe("flex:13 3|2026-11-26|4");
    expect(slackAt(world, "cp:a1")).toEqual({
      "13 1": 0,
      "13 3": 1,
      "13 5": 0,
    });
  });

  test("a short group's slack is minus the lessons short, whatever spares she edited in the window", () => {
    // four of 13 3's content slots before a1 kept as her edited spares: 5 slots for 6 lessons due
    const world: PlanInputs = {
      ...paceWorld(),
      flexEdits: [
        "13 3|2026-11-12|3",
        "13 3|2026-11-12|4",
        "13 3|2026-11-17|5",
        "13 3|2026-11-19|3",
      ].map((slotKey) => ({ slotKey, title: null, purpose: null })),
    };
    expect(shortAt(world, "cp:a1")["13 3"]).toHaveLength(1);
    expect(slackAt(world, "cp:a1")["13 3"]).toBe(-1);
  });

  test("revision-block lessons are not slack before revision", () => {
    const s = sequence(paceWorld());
    const r = report(s);
    const revision = r.checkpoints.find(
      (c) => c.checkpoint.id === "cp:revision",
    );
    expect(revision).toBeDefined();
    for (const g of ["13 1", "13 3", "13 5"]) {
      const before = s.placements.filter(
        (p) =>
          p.groupId === g &&
          p.lessonId.startsWith(`flex:${g}:cp:revision#`) &&
          p.purpose !== "revision",
      ).length;
      expect(
        s.placements.some((p) => p.groupId === g && p.purpose === "revision"),
      ).toBe(true);
      expect(revision?.slack[g]).toBe(before);
    }
  });

  test("checkpoints come in checkpoint order, one entry per checkpoint of the plan", () => {
    const s = sequence(paceWorld());
    expect(report(s).checkpoints.map((c) => c.checkpoint.id)).toEqual(
      s.checkpoints.map((c) => c.id),
    );
  });
});

describe("the gap today", () => {
  test("a gap within the jitter is not flagged; a larger one is", () => {
    const two = thirteenFiveAt("c1#3");
    expect(report(sequence(two), two).gapToday).toEqual({
      ahead: "13 5",
      behind: "13 1",
      lessons: 2,
      beyondJitter: true,
    });
    const one = thirteenFiveAt("c1#2");
    expect(report(sequence(one), one).gapToday).toEqual({
      ahead: "13 5",
      behind: "13 1",
      lessons: 1,
      beyondJitter: false,
    });
  });

  test("groups that are level have no gap", () =>
    expect(report(sequence(paceWorld())).gapToday).toBeNull());

  test("only delivered lessons count, not what is planned for today or later", () => {
    // on 12 Nov each group has taught what was assumed before today
    const head = sequence(paceWorld());
    const later = sequence({
      ...paceWorld(),
      today: "2026-11-12",
      previous: head,
    });
    const r = report(later, { ...paceWorld(), today: "2026-11-12" });
    const done = (g: string) =>
      later.placements.filter(
        (p) =>
          p.groupId === g &&
          p.state === "assumed" &&
          !p.lessonId.startsWith("flex:"),
      ).length;
    const counts = ["13 1", "13 3", "13 5"].map(done);
    const gap = Math.max(...counts) - Math.min(...counts);
    expect(r.gapToday?.lessons ?? 0).toBe(gap);
  });
});

describe("teacher-led lessons missed", () => {
  test("cover lessons are counted per unit, and position alone does not show them", () => {
    const r = report(sequence(withAbsence(paceWorld())));
    expect(r.teacherLedMissed).toContainEqual({
      groupId: "13 3",
      unit: "u1",
      lessons: 3,
    });
    expect(r.gapToday?.beyondJitter ?? false).toBe(false);
  });

  test("each group's lessons are split by the unit of their item", () => {
    const r = parity({
      snapshot: sequence(withAbsence(paceWorld())),
      inputs: paceWorld(),
      timetable: SEED_TIMETABLE,
      unitOf: (itemId) => (itemId === "c2" ? "u2" : "u1"),
    })[0];
    expect(r?.teacherLedMissed).toEqual([
      { groupId: "13 1", unit: "u2", lessons: 1 },
      { groupId: "13 3", unit: "u2", lessons: 3 },
      { groupId: "13 5", unit: "u2", lessons: 2 },
    ]);
  });
});

describe("pace sets", () => {
  test("a plan with one group has no parity report", () => {
    const single = paceWorldOn("igcse-business", ["11D"]);
    expect(
      parity({
        snapshot: sequence(single),
        inputs: single,
        timetable: SEED_TIMETABLE,
        unitOf,
      }),
    ).toEqual([]);
  });

  test("the report names the pace set's groups and the timetable's jitter", () => {
    const r = report(sequence(paceWorld()));
    expect(r.groupIds).toEqual(["13 1", "13 3", "13 5"]);
    expect(r.jitter).toBe(1);
  });
});
