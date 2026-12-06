import { type CoverageWorld, coverageWorld, ibWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  type AssessmentSitting,
  assessedSentence,
  COVERAGE_STATES,
  coverage,
  coverageSentence,
  coverageSummary,
} from "./coverage.ts";
import type { IsoDate } from "./dates.ts";
import type {
  DraftPlacement,
  LessonLogEntry,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import { sequence } from "./sequence.ts";

// coverageWorld(): the synthetic scheme planned from 9 Nov for 13 1, 13 3 and
// 13 5. The plan's ids, as the M6 pre-flight translates them: the plan's s1 is
// sp1 (ch1), the point linked to two chapters is sp3 (ch2 and ch3), scenario
// 11 is sp4 (ch4, which nothing assesses), out of scope are sp7 and sp8, and
// the HL-only point is sp6. On 8 Dec ch3 is taught for 13 1 and 3 of 4 for
// 13 3; ch4 ends for every group by 16 Dec. a-ch2 (ch1, ch2) is on 27 Nov for
// 13 1 and 1 Dec for 13 3; a-ch3 (ch3) on 11 Dec for 13 1 and 15 Dec for 13 3.

const world = coverageWorld();
const head = sequence(world);

interface Options {
  w?: CoverageWorld;
  plan?: PlanSnapshot;
  groupId?: string;
  today?: IsoDate;
  log?: LessonLogEntry[];
  sittings?: AssessmentSitting[];
  continuesAfter?: boolean;
}
const rows = ({
  w = world,
  plan = head,
  groupId = "13 1",
  today = "2026-11-09",
  log = [],
  sittings = [],
  continuesAfter,
}: Options = {}) =>
  coverage({
    pack: w.pack,
    items: w.items,
    head: plan,
    log,
    slots: w.slots,
    groups: w.groups,
    overrides: w.overrides,
    groupId,
    today,
    sittings,
    ...(continuesAfter === undefined ? {} : { continuesAfter }),
  });
const row = (id: string, o: Options = {}) => {
  const r = rows(o).find((x) => x.specPointId === id);
  if (!r) throw new Error(`no row for ${id}`);
  return r;
};
const state = (id: string, o: Options = {}) => row(id, o).state;

/** The world planned again with some change to its inputs. */
const replanned = (change: (w: CoverageWorld) => void) => {
  const w = coverageWorld();
  change(w);
  return { w, plan: sequence(w) };
};

describe("coverage", () => {
  test("before anything is taught, in-scope points are not started and out-of-scope ones say so", () => {
    expect(state("sp1")).toBe("not-started");
    expect(state("sp7")).toBe("out-of-scope");
    expect(state("sp8")).toBe("out-of-scope");
    expect(row("sp7").note).toBe("Taught in another year");
  });

  test("every row carries the point's code, title, unit and level", () => {
    expect(row("sp1")).toMatchObject({
      specPointId: "sp1",
      code: "1.1",
      title: "Invented point 1",
      unitId: "u1",
      level: "core",
      linkedItems: ["ch1"],
      readFrom: "13 1",
    });
  });

  test("a point linked to two chapters is partial when one is taught", () => {
    // 8 Dec: ch2 and ch3 are both taught for 13 1; for 13 3 ch3 is 3 of 4
    expect(row("sp3", { today: "2026-12-08", groupId: "13 3" })).toMatchObject({
      state: "partial",
      linkedItems: ["ch2", "ch3"],
      deliveredItems: ["ch2"],
    });
  });

  test("the basis says how it was taught", () => {
    // 13 1 says ch1 and ch2 were taught before she began (her position is
    // ch3#1); ch3's lessons pass on the plan and are assumed
    const { w, plan } = replanned((w) => {
      w.positions = w.positions.map((p) =>
        p.groupId === "13 1" ? { ...p, nextLessonId: "ch3#1" } : p,
      );
    });
    const sp3 = row("sp3", { w, plan, today: "2026-12-08" });
    expect(sp3.state).toBe("taught");
    expect(sp3.basis).toEqual(["assumed", "declared"]);
    expect(row("sp1", { w, plan, today: "2026-12-08" }).basis).toEqual([
      "declared",
    ]);
  });

  test("a lesson she logged as taught is logged, homework is homework", () => {
    const ch1 = head.placements.filter(
      (p) => p.groupId === "13 1" && p.lessonId.startsWith("ch1#"),
    );
    const log: LessonLogEntry[] = ch1.map((p, i) => ({
      seq: i + 1,
      groupId: "13 1",
      lessonId: p.lessonId,
      slotKey: p.slotKey,
      outcome: i === 2 ? "homework" : "taught",
      recordedOn: "2026-11-13",
      note: null,
    }));
    expect(row("sp1", { today: "2026-11-16", log })).toMatchObject({
      state: "taught",
      basis: ["homework", "logged"],
    });
  });

  test("a lesson delivered as cover shows cover in the basis", () => {
    const first = head.placements.find(
      (p) => p.groupId === "13 1" && p.lessonId === "ch1#1",
    );
    const log: LessonLogEntry[] = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "ch1#1",
        slotKey: first?.slotKey ?? null,
        outcome: "cover",
        recordedOn: "2026-11-09",
        note: null,
      },
    ];
    // 12 Nov: ch1#1 under cover, ch1#2 assumed, ch1#3 still to come
    expect(row("sp1", { today: "2026-11-12", log })).toMatchObject({
      state: "partial",
      basis: ["assumed", "cover"],
    });
    // a lesson the plan put on a cover slot (her keep or swap choice)
    const viaCover = {
      ...head,
      placements: head.placements.map((p) =>
        p.groupId === "13 1" && p.lessonId === "ch1#2"
          ? { ...p, viaCover: true }
          : p,
      ),
    };
    expect(row("sp1", { plan: viaCover, today: "2026-11-12" }).basis).toEqual([
      "assumed",
      "cover",
    ]);
  });

  test("a lesson she logged as skipped is not delivered", () => {
    const p = head.placements.find(
      (x) => x.groupId === "13 1" && x.lessonId === "ch1#3",
    );
    const log: LessonLogEntry[] = [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "ch1#3",
        slotKey: p?.slotKey ?? null,
        outcome: "skipped",
        recordedOn: "2026-11-13",
        note: null,
      },
    ];
    expect(row("sp1", { today: "2026-11-16", log })).toMatchObject({
      state: "partial",
      deliveredItems: [],
    });
  });

  test("an assessment counts once it is sat, and says whether she confirmed it", () => {
    // 8 Dec: a-ch2's slot for 13 1 (27 Nov) has passed, with no sitting stored
    expect(row("sp1", { today: "2026-12-08" }).assessedBy).toEqual([
      { itemId: "a-ch2", confirmed: false },
    ]);
    // not before its slot
    expect(row("sp1", { today: "2026-11-27" }).assessedBy).toEqual([]);
    // she said it was sat
    const sat = [{ itemId: "a-ch2", groupId: "13 1", sat: true }];
    expect(
      row("sp1", { today: "2026-12-08", sittings: sat }).assessedBy,
    ).toEqual([{ itemId: "a-ch2", confirmed: true }]);
    // she said it was not sat
    const notSat = [{ itemId: "a-ch2", groupId: "13 1", sat: false }];
    expect(
      row("sp1", { today: "2026-12-08", sittings: notSat }).assessedBy,
    ).toEqual([]);
    // another group's sitting is not this group's
    const other = [{ itemId: "a-ch2", groupId: "13 3", sat: false }];
    expect(
      row("sp1", { today: "2026-12-08", sittings: other }).assessedBy,
    ).toEqual([{ itemId: "a-ch2", confirmed: false }]);
  });

  test("an in-lesson assessment whose lesson she logged as skipped or not finished is not assumed sat", () => {
    // a-ch3 (covering ch3, in-lesson) sits in 13 1's ch4#2 lesson on 11 Dec
    const a = head.assessments.find(
      (x) => x.groupId === "13 1" && x.itemId === "a-ch3",
    );
    const host = head.placements.find(
      (p) => p.groupId === "13 1" && p.slotKey === a?.slotKey,
    );
    expect(a?.slotUse).toBe("in-lesson");
    expect(host?.lessonId).toBe("ch4#2");
    const log = (outcome: "skipped" | "half" | "taught"): LessonLogEntry[] => [
      {
        seq: 1,
        groupId: "13 1",
        lessonId: "ch4#2",
        slotKey: a?.slotKey ?? null,
        outcome,
        recordedOn: "2026-12-11",
        note: null,
      },
    ];
    const ids = (o: Options) =>
      row("sp3", { today: "2026-12-16", ...o }).assessedBy.map((x) => x.itemId);
    expect(ids({})).toEqual(["a-ch2", "a-ch3"]);
    expect(ids({ log: log("taught") })).toEqual(["a-ch2", "a-ch3"]);
    expect(ids({ log: log("skipped") })).toEqual(["a-ch2"]);
    expect(ids({ log: log("half") })).toEqual(["a-ch2"]);
    // her sitting row still decides
    expect(
      row("sp3", {
        today: "2026-12-16",
        log: log("skipped"),
        sittings: [{ itemId: "a-ch3", groupId: "13 1", sat: true }],
      }).assessedBy,
    ).toContainEqual({ itemId: "a-ch3", confirmed: true });
  });

  test("an assessment imported as sat is confirmed", () => {
    const w = coverageWorld();
    w.items = w.items.map((i) =>
      i.id === "a-ch2" && i.assessment
        ? { ...i, assessment: { ...i.assessment, status: "sat" } }
        : i,
    );
    expect(row("sp1", { w, today: "2026-11-09" }).assessedBy).toEqual([
      { itemId: "a-ch2", confirmed: true },
    ]);
  });

  test("an assessment whose lesson was cancelled after the plan was made is not assumed sat", () => {
    const a = head.assessments.find(
      (x) => x.groupId === "13 1" && x.itemId === "a-ch2",
    );
    const w = coverageWorld();
    w.slots = w.slots.map((s) =>
      s.key === a?.slotKey ? { ...s, status: "cancelled" } : s,
    );
    expect(row("sp1", { w, today: "2026-12-08" }).assessedBy).toEqual([]);
  });

  describe("drafts from her rule are assessments", () => {
    const draft = (over: Partial<DraftPlacement>): DraftPlacement => ({
      draftId: "draft:ial-business-u4:t1",
      reportKey: "t1" as DraftPlacement["reportKey"],
      reportName: "Term 1 report",
      deadline: "2026-12-18",
      groupId: "13 1",
      slotKey: "13 1|2026-12-14|5",
      slotUse: "in-lesson",
      marks: 20,
      durationMinutes: 30,
      covers: ["ch4"],
      window: { from: "2026-12-04", to: "2026-12-14" },
      fallback: false,
      state: "planned",
      ...over,
    });
    const withDraft = (d: DraftPlacement): PlanSnapshot => ({
      ...head,
      drafts: [d],
    });

    test("a draft whose lesson has passed is assumed sat", () => {
      expect(
        row("sp4", { plan: withDraft(draft({})), today: "2026-12-16" }),
      ).toMatchObject({
        assessedBy: [{ itemId: "draft:ial-business-u4:t1", confirmed: false }],
        flag: null,
      });
      expect(
        row("sp4", { plan: withDraft(draft({})), today: "2026-12-14" })
          .assessedBy,
      ).toEqual([]);
    });

    test("a draft she logged as sat is confirmed; not sat leaves it out", () => {
      const log = (outcome: "taught" | "skipped"): LessonLogEntry[] => [
        {
          seq: 1,
          groupId: "13 1",
          lessonId: "draft:ial-business-u4:t1",
          slotKey: "13 1|2026-12-14|5",
          outcome,
          recordedOn: "2026-12-15",
          note: null,
        },
      ];
      const plan = withDraft(draft({}));
      expect(
        row("sp4", { plan, today: "2026-12-16", log: log("taught") })
          .assessedBy,
      ).toEqual([{ itemId: "draft:ial-business-u4:t1", confirmed: true }]);
      expect(
        row("sp4", { plan, today: "2026-12-16", log: log("skipped") })
          .assessedBy,
      ).toEqual([]);
      expect(
        row("sp4", {
          plan: withDraft(draft({ state: "taught" })),
          today: "2026-12-16",
        }).assessedBy,
      ).toEqual([{ itemId: "draft:ial-business-u4:t1", confirmed: true }]);
    });

    test("a draft in a lesson she logged as skipped is not assumed sat", () => {
      const host = head.placements.find(
        (p) => p.slotKey === "13 1|2026-12-14|5",
      );
      const log: LessonLogEntry[] = [
        {
          seq: 1,
          groupId: "13 1",
          lessonId: host?.lessonId ?? "",
          slotKey: "13 1|2026-12-14|5",
          outcome: "skipped",
          recordedOn: "2026-12-14",
          note: null,
        },
      ];
      expect(host).toBeDefined();
      expect(
        row("sp4", { plan: withDraft(draft({})), today: "2026-12-16", log })
          .assessedBy,
      ).toEqual([]);
    });

    test("another group's draft is not this group's", () => {
      expect(
        row("sp4", {
          plan: withDraft(
            draft({ groupId: "13 3", slotKey: "13 3|2026-12-14|5" }),
          ),
          today: "2026-12-16",
        }).assessedBy,
      ).toEqual([]);
    });
  });

  test("scenario 11: the unit has ended and nothing assessed chapter 4", () => {
    // 16 Dec: ch4 is delivered for 13 1 (its last lesson was 11 Dec)
    expect(row("sp4", { today: "2026-12-16" })).toMatchObject({
      state: "taught",
      assessedBy: [],
      flag: "taught-never-assessed",
    });
    expect(row("sp1", { today: "2026-12-16" }).flag).toBeNull();
  });

  test("the flag is not raised before the unit ends", () => {
    // without a-ch2 nothing assesses ch1: sp1 is taught and never assessed,
    // but on 1 Dec 13 1 still has ch3 and ch4 to finish, so u1 has not ended
    const { w, plan } = replanned((w) => {
      w.items = w.items.filter((i) => i.id !== "a-ch2");
    });
    expect(row("sp4", { w, plan, today: "2026-12-01" }).state).toBe(
      "not-started",
    );
    expect(row("sp1", { w, plan, today: "2026-12-01" })).toMatchObject({
      state: "taught",
      assessedBy: [],
      flag: null,
    });
    expect(row("sp1", { w, plan, today: "2026-12-16" }).flag).toBe(
      "taught-never-assessed",
    );
  });

  describe("a course that continues after this year", () => {
    // nothing assesses ch1 to ch3 either, so only the unit's end decides
    const unassessed = (w: CoverageWorld) => {
      w.items = w.items.filter((i) => i.kind !== "assessment");
    };

    test("a unit with points not in this year's scheme has not ended: nothing is flagged early", () => {
      // ch4 (sp4) and ch5 (sp5) are next year's
      const { w, plan } = replanned((w) => {
        unassessed(w);
        w.items = w.items.filter((i) => i.id !== "ch4");
      });
      const on16 = (id: string, continuesAfter: boolean) =>
        row(id, { w, plan, today: "2026-12-16", continuesAfter });
      for (const id of ["sp1", "sp2", "sp3"]) {
        expect(on16(id, true)).toMatchObject({
          state: "taught",
          assessedBy: [],
          flag: null,
        });
        // a one-year course: a chapter she left out does not hold the unit open
        expect(on16(id, false).flag).toBe("taught-never-assessed");
      }
    });

    test("a unit wholly in this year's scheme is still flagged at its end", () => {
      const { w, plan } = replanned((w) => {
        unassessed(w);
        // ch4 links sp5 too, so every point of u1 is in this year's scheme
        w.pack = {
          ...w.pack,
          chapters: w.pack.chapters.map((c) =>
            c.id === "ch4" ? { ...c, specPointIds: ["sp4", "sp5"] } : c,
          ),
        };
      });
      const at = (today: string) =>
        rows({ w, plan, today, continuesAfter: true })
          .filter((r) => r.unitId === "u1" && r.state !== "out-of-scope")
          .map((r) => [r.specPointId, r.flag]);
      expect(at("2026-12-16")).toEqual([
        ["sp1", "taught-never-assessed"],
        ["sp2", "taught-never-assessed"],
        ["sp3", "taught-never-assessed"],
        ["sp4", "taught-never-assessed"],
        ["sp5", "taught-never-assessed"],
      ]);
      // before ch4 ends (planned without assessments, ch4 is not started on 30 Nov), nothing
      expect(row("sp4", { w, plan, today: "2026-11-30" }).state).toBe(
        "not-started",
      );
      expect(at("2026-11-30").every(([, flag]) => flag === null)).toBe(true);
    });
  });

  test("a chapter removed from the scheme leaves its points 'not in your scheme'", () => {
    const { w, plan } = replanned((w) => {
      w.items = w.items.filter((i) => i.id !== "ch4");
    });
    expect(row("sp4", { w, plan, today: "2026-12-16" })).toMatchObject({
      state: "not-in-scheme",
      linkedItems: [],
      note: "Not in your scheme",
      flag: null,
    });
    // ch5 is in the pack and never in the scheme
    expect(state("sp5")).toBe("not-in-scheme");
  });

  test("a course that continues after this year says 'Not in this year's scheme'", () => {
    expect(row("sp5", { continuesAfter: true })).toMatchObject({
      state: "not-in-scheme",
      note: "Not in this year's scheme",
    });
  });

  test("a chapter set to 0 lessons for the group is not linked for it", () => {
    const { w, plan } = replanned((w) => {
      w.overrides = [{ groupId: "13 1", itemId: "ch4", lessons: 0 }];
    });
    expect(row("sp4", { w, plan, today: "2026-12-16" }).state).toBe(
      "not-in-scheme",
    );
    expect(
      row("sp4", { w, plan, groupId: "13 3", today: "2026-12-16" }).state,
    ).toBe("taught");
  });

  test("an unlinked point in a draft pack is unmapped, never not-started", () => {
    const w = coverageWorld();
    w.pack = {
      ...w.pack,
      chapters: w.pack.chapters.map((c) =>
        c.id === "ch5" ? { ...c, specPointIds: [] } : c,
      ),
    };
    expect(row("sp5", { w })).toMatchObject({
      state: "unmapped",
      linkedItems: [],
    });
  });

  test("an HL-only point is out of scope for a core group", () => {
    expect(row("sp6")).toMatchObject({
      state: "out-of-scope",
      level: "hl-only",
      note: "HL only",
      readFrom: null,
    });
  });

  test("coverage differs by group", () => {
    // 8 Dec: 13 3 is one lesson behind on ch3
    expect(state("sp3", { today: "2026-12-08", groupId: "13 3" })).toBe(
      "partial",
    );
    expect(state("sp3", { today: "2026-12-08", groupId: "13 1" })).toBe(
      "taught",
    );
  });

  test("an item with a lesson the plan could not place is not delivered", () => {
    // ch4's second lesson has no placement for 13 1
    const short = {
      ...head,
      placements: head.placements.filter(
        (p) => !(p.groupId === "13 1" && p.lessonId === "ch4#2"),
      ),
    };
    expect(row("sp4", { plan: short, today: "2026-12-16" })).toMatchObject({
      state: "partial",
      deliveredItems: [],
    });
  });

  test("an unknown group is refused", () => {
    expect(() => rows({ groupId: "12 9" })).toThrow(/12 9/);
  });

  test("the summary adds up to the number of points", () => {
    const all = rows({ today: "2026-12-16" });
    const summary = coverageSummary(all);
    expect(COVERAGE_STATES.reduce((n, s) => n + summary[s], 0)).toBe(
      world.pack.specPoints.length,
    );
    expect(summary).toEqual({
      "out-of-scope": 3,
      unmapped: 0,
      "not-in-scheme": 1,
      "not-started": 0,
      partial: 0,
      taught: 4,
      flagged: 1,
    });
  });
});

describe("an assessment still to come", () => {
  // a-ch4 covers ch4 and is dated 13 Jan 2027, after u1 ends for 13 1 (11 Dec)
  const { w, plan } = replanned((w) => {
    const test2 = w.items.find((i) => i.id === "a-ch2");
    if (!test2?.assessment) throw new Error("no a-ch2");
    w.items.push({
      ...test2,
      id: "a-ch4",
      order: 7,
      title: "Prices test",
      assessment: {
        ...test2.assessment,
        date: "2027-01-13",
        covers: ["ch4"],
      },
    });
  });

  test("a unit that has ended is not flagged while an assessment covering it is planned; the row says it is coming", () => {
    expect(
      plan.assessments.find((a) => a.groupId === "13 1" && a.itemId === "a-ch4")
        ?.slotKey,
    ).toMatch(/^13 1\|2027-01-13\|/);
    expect(row("sp4", { w, plan, today: "2026-12-16" })).toMatchObject({
      state: "taught",
      assessedBy: [],
      flag: null,
      comingAssessment: { itemId: "a-ch4", date: "2027-01-13" },
    });
    // a point nothing is coming for has no coming assessment
    expect(row("sp1", { w, plan, today: "2026-12-16" }).comingAssessment).toBe(
      null,
    );
  });

  test("after its day it counts once sat, and the point is flagged when she says it was not sat", () => {
    const after = { w, plan, today: "2027-01-20" };
    expect(row("sp4", after)).toMatchObject({
      assessedBy: [{ itemId: "a-ch4", confirmed: false }],
      comingAssessment: null,
      flag: null,
    });
    expect(
      row("sp4", {
        ...after,
        sittings: [{ itemId: "a-ch4", groupId: "13 1", sat: false }],
      }),
    ).toMatchObject({
      assessedBy: [],
      comingAssessment: null,
      flag: "taught-never-assessed",
    });
  });

  test("a draft from her rule still to come counts as coming too", () => {
    const draft: DraftPlacement = {
      draftId: "draft:ial-business-u4:t2",
      reportKey: "t2" as DraftPlacement["reportKey"],
      reportName: "Term 2 report",
      deadline: "2027-02-12",
      groupId: "13 1",
      slotKey: "13 1|2027-01-11|5",
      slotUse: "in-lesson",
      marks: 20,
      durationMinutes: 30,
      covers: ["ch4"],
      window: { from: "2027-01-29", to: "2027-02-05" },
      fallback: false,
      state: "planned",
    };
    expect(
      row("sp4", { plan: { ...head, drafts: [draft] }, today: "2026-12-16" }),
    ).toMatchObject({
      flag: null,
      comingAssessment: {
        itemId: "draft:ial-business-u4:t2",
        date: "2027-01-11",
      },
    });
  });
});

describe("tracks (IB)", () => {
  // ibWorld: IB S (core) teaches k1, k2, k3; IB H (hl) teaches h1, h2 and p3.
  // k1 → ch1, k2 → ch2, k3 → ch3, h1 → ch6 (the HL-only sp6), and h2 → ch3:
  // HL content of a core chapter made into an IB H item. Planned 23 Nov.
  const ib = (): CoverageWorld => {
    const w: PlanInputs = ibWorld();
    const refs: Record<string, string[]> = {
      k1: ["ch1"],
      k2: ["ch2"],
      k3: ["ch3"],
      h1: ["ch6"],
      h2: ["ch3"],
    };
    return {
      ...w,
      items: w.items.map((i) => ({ ...i, packRefs: refs[i.id] ?? [] })),
      pack: { ...coverageWorld().pack, courseId: w.courseId },
    };
  };
  const w = ib();
  const plan = sequence(w);

  test("a core point is linked only to the core track's items", () => {
    const sp3 = row("sp3", { w, plan, groupId: "IB S", today: "2026-11-23" });
    expect(sp3).toMatchObject({ linkedItems: ["k2", "k3"], readFrom: "IB S" });
  });

  test("for IB S an HL-only point is out of scope, HL only (IB H)", () => {
    expect(
      row("sp6", { w, plan, groupId: "IB S", today: "2026-11-23" }),
    ).toMatchObject({ state: "out-of-scope", note: "HL only (IB H)" });
  });

  test("for IB H core points read IB S's lessons and HL-only points IB H's", () => {
    // 21 Dec: IB S has taught k1 to k3 (k3 ends 16 Dec); IB H's h1 starts 14 Dec
    const today = "2026-12-21";
    const ibs = row("sp3", { w, plan, groupId: "IB S", today });
    const ibh = row("sp3", { w, plan, groupId: "IB H", today });
    expect(ibh).toMatchObject({
      state: ibs.state,
      linkedItems: ["k2", "k3"],
      deliveredItems: ibs.deliveredItems,
      readFrom: "IB S",
    });
    expect(ibh.state).toBe("taught");
    expect(row("sp6", { w, plan, groupId: "IB H", today })).toMatchObject({
      linkedItems: ["h1"],
      readFrom: "IB H",
    });
  });
});

describe("IB S assessments count for IB H's HL content (her answer, 6 Dec)", () => {
  // ch3 also holds HL content (sp6), taught to IB H as h2 (ch3). IB S sits
  // a-k3, covering k3 (ch3), on Thursday 17 Dec; a-k1 (ch1) on 26 Nov.
  const world = (): CoverageWorld => {
    const w: PlanInputs = ibWorld();
    const refs: Record<string, string[]> = {
      k1: ["ch1"],
      k2: ["ch2"],
      k3: ["ch3"],
      h1: ["ch6"],
      h2: ["ch3"],
    };
    const assessment = (
      id: string,
      order: number,
      date: string,
      covers: string[],
    ) => ({
      ...(w.items[0] as PlanInputs["items"][number]),
      id,
      order,
      kind: "assessment" as const,
      lessons: 0,
      title: id,
      packRefs: [],
      assessment: {
        date,
        type: "Test",
        marks: 20,
        durationMinutes: 30,
        slotUse: "in-lesson" as const,
        status: "planned" as const,
        covers,
      },
    });
    const base = coverageWorld().pack;
    return {
      ...w,
      items: [
        ...w.items.map((i) => ({ ...i, packRefs: refs[i.id] ?? [] })),
        assessment("a-k1", 1.5, "2026-11-26", ["k1"]),
        assessment("a-k3", 3.5, "2026-12-17", ["k3"]),
      ],
      pack: {
        ...base,
        courseId: w.courseId,
        chapters: base.chapters.map((c) =>
          c.id === "ch3" ? { ...c, specPointIds: ["sp3", "sp6"] } : c,
        ),
      },
    };
  };
  const w = world();
  const plan = sequence(w);
  const sp6 = (today: string, sittings: AssessmentSitting[] = []) =>
    row("sp6", { w, plan, groupId: "IB H", today, sittings });

  test("an HL-only point is assessed by IB S's assessment of a chapter its HL item shares", () => {
    expect(sp6("2026-12-21")).toMatchObject({
      linkedItems: ["h1", "h2"],
      readFrom: "IB H",
      assessedBy: [{ itemId: "a-k3", confirmed: false }],
    });
    // IB S said it was sat
    expect(
      sp6("2026-12-21", [{ itemId: "a-k3", groupId: "IB S", sat: true }])
        .assessedBy,
    ).toEqual([{ itemId: "a-k3", confirmed: true }]);
  });

  test("before IB S sits it, it is coming for IB H", () => {
    expect(sp6("2026-12-16")).toMatchObject({
      assessedBy: [],
      flag: null,
      comingAssessment: { itemId: "a-k3", date: "2026-12-17" },
    });
  });

  test("an IB S assessment of a chapter no HL item shares does not count", () => {
    // a-k1 covers k1 (ch1); neither h1 (ch6) nor h2 (ch3) is taught from ch1
    expect(sp6("2026-12-21").assessedBy.map((a) => a.itemId)).not.toContain(
      "a-k1",
    );
  });
});

describe("words", () => {
  const summary = {
    "out-of-scope": 2,
    unmapped: 0,
    "not-in-scheme": 1,
    "not-started": 9,
    partial: 3,
    taught: 12,
    flagged: 1,
  };

  test("the summary line", () => {
    expect(coverageSentence(summary, null)).toBe(
      "Taught 12, partly 3, not started 9, not in your scheme 1",
    );
  });

  test("a course that ends after this year says so", () => {
    expect(coverageSentence(summary, "2028-05-31")).toBe(
      "Taught 12, partly 3, not started 9, not in this year's scheme 1 (the course ends May 2028)",
    );
  });

  test("unmapped points are counted only when there are some", () => {
    expect(coverageSentence({ ...summary, unmapped: 2 }, null)).toBe(
      "Taught 12, partly 3, not started 9, not in your scheme 1, not linked to a chapter 2",
    );
  });

  test("an assessment says chapter level, and whether she confirmed it", () => {
    expect(assessedSentence("20 mark", true)).toBe(
      "Assessed at chapter level by 20 mark (you confirmed it)",
    );
    expect(assessedSentence("20 mark", false)).toBe(
      "Assessed at chapter level by 20 mark (assumed: its lesson has passed)",
    );
  });
});
