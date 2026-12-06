import { ibWorld, RULE_REPORTS, ruleWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  draftId,
  type ReportKey,
  reportKey,
  ruleDefaultsFor,
} from "./assessment-rule.ts";
import {
  type CarriedDrafts,
  type DraftResult,
  draftAssessments,
  draftNotice,
  draftReason,
  NO_CARRIED,
  reportNameOf,
  shortReportName,
} from "./drafts.ts";
import type { DraftPlacement, PlanInputs } from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import type { ReportWindow } from "./reminders.ts";
import type { AssessmentSpec, SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

const [rw1, rw2, rw3, rw4] = RULE_REPORTS as [
  ReportWindow,
  ReportWindow,
  ReportWindow,
  ReportWindow,
];
const R1 = reportKey(rw1);
const R2 = reportKey(rw2);
const R3 = reportKey(rw3);
const R4 = reportKey(rw4);
const COURSE = "ial-business-u4";
const idOf = (key: ReportKey) => draftId(COURSE, key);
const G = ["13 1", "13 3", "13 5"];

const run = (w: PlanInputs, carried: CarriedDrafts = NO_CARRIED) =>
  draftAssessments(w, sequence({ ...w, drafting: null }), carried);

/** Each group's draft slot for the report. */
const slotsOf = (r: DraftResult, key: ReportKey) =>
  Object.fromEntries(
    r.anchors
      .filter((a) => a.draft?.reportKey === key)
      .map((a) => [a.groupId, a.slotKey]),
  );
const draftOf = (r: DraftResult, key: ReportKey, groupId: string) =>
  r.anchors.find((a) => a.draft?.reportKey === key && a.groupId === groupId)
    ?.draft as DraftPlacement;
const statusOf = (r: DraftResult, key: ReportKey) =>
  r.reports.find((x) => x.reportKey === key)?.status;

function cancel(w: PlanInputs, ...keys: string[]): PlanInputs {
  for (const k of keys)
    if (!w.slots.some((s) => s.key === k)) throw new Error(`no slot ${k}`);
  return {
    ...w,
    slots: w.slots.map((s) =>
      keys.includes(s.key) ? { ...s, status: "cancelled" } : s,
    ),
  };
}

const report = (id: string, name: string, deadline: string | null) => ({
  ...rw1,
  id,
  name,
  dataDeadline: deadline,
});

/** The world with these reports, each set to the given choice (class unless said). */
function withReports(
  w: PlanInputs,
  reports: ReportWindow[],
  choices: Record<ReportKey, "class" | "mocks" | "nothing"> = {},
): PlanInputs {
  const d = w.drafting;
  if (!d) throw new Error("ruleWorld drafts");
  return {
    ...w,
    drafting: {
      ...d,
      reports,
      rule: { ...d.rule, choices: { ...d.rule.choices, ...choices } },
    },
  };
}
const with4a4b = (w: PlanInputs, a: string, b: string) => {
  const r4a = report("rw4a", "Report 4a: Long", a);
  const r4b = report("rw4b", "Report 4b: Long", b);
  return {
    w: withReports(w, [rw1, rw2, rw3, r4a, r4b], {
      [reportKey(r4a)]: "class",
      [reportKey(r4b)]: "class",
    }),
    A: reportKey(r4a),
    B: reportKey(r4b),
  };
};

const herItem = (
  id: string,
  spec: Partial<AssessmentSpec>,
  order = 7,
): SowItem => ({
  id,
  courseId: COURSE,
  order,
  kind: "assessment",
  title: id === "a4" ? "Assessment for Report 4" : id,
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
const withItems = (w: PlanInputs, ...items: SowItem[]): PlanInputs => ({
  ...w,
  items: [...w.items, ...items],
});
const draftAt = (
  key: ReportKey,
  groupId: string,
  slotKey: string,
  state: DraftPlacement["state"],
): DraftPlacement => ({
  draftId: idOf(key),
  reportKey: key,
  reportName: "Report 4: Long",
  deadline: "2027-03-12",
  groupId,
  slotKey,
  slotUse: "whole",
  marks: 20,
  durationMinutes: 30,
  covers: [],
  window: { from: "2027-02-26", to: "2027-03-05" },
  fallback: false,
  state,
});

const REPORT_4 = {
  "13 1": "13 1|2027-03-05|6",
  "13 3": "13 3|2027-03-04|4",
  "13 5": "13 5|2027-03-05|4",
};

describe("the window", () => {
  test("ruleWorld drafts Report 4 only, in each group's latest lesson 7 to 14 days before 12 March", () => {
    const r = run(ruleWorld());
    expect(slotsOf(r, R4)).toEqual(REPORT_4);
    expect(r.anchors).toHaveLength(3);
    expect(r.conflicts).toEqual([]);
    for (const a of r.anchors) {
      expect(a.itemId).toBe(idOf(R4));
      expect(a.draft).toMatchObject({
        draftId: idOf(R4),
        reportName: "Report 4: Long",
        deadline: "2027-03-12",
        window: { from: "2027-02-26", to: "2027-03-05" },
        fallback: false,
        state: "planned",
        covers: [],
      });
    }
  });

  test("each draft says why", () => {
    const r = run(ruleWorld());
    expect(draftReason(draftOf(r, R4, "13 1"))).toBe(
      "7 days before Report 4 (12 Mar)",
    );
    expect(draftReason(draftOf(r, R4, "13 3"))).toBe(
      "8 days before Report 4 (12 Mar)",
    );
    expect(
      draftReason({
        slotKey: "13 1|2026-12-08|2",
        deadline: "2026-12-09",
        reportName: "Report 2: Short",
      }),
    ).toBe("1 day before Report 2 (9 Dec)");
    expect(draftNotice(draftOf(r, R4, "13 1"))).toBeNull();
  });

  test("her case drafts nothing, and says why for each report", () => {
    const r = run(ruleWorld({ herCase: true }));
    expect(r.anchors).toEqual([]);
    expect(r.reports.map((x) => x.status)).toEqual([
      "past",
      "yours",
      "not-class",
      "yours",
    ]);
    expect(r.reports.map((x) => x.yours)).toEqual([[], ["a1"], [], ["a2"]]);
  });

  test("20 IAL marks take the whole lesson; 12 marks are in-lesson, 18 minutes", () => {
    const whole = run(ruleWorld());
    expect(draftOf(whole, R4, "13 1")).toMatchObject({
      marks: 20,
      durationMinutes: 30,
      slotUse: "whole",
    });
    const w = ruleWorld();
    if (w.drafting) w.drafting.rule = { ...w.drafting.rule, usualMarks: 12 };
    const r = run(w);
    expect(draftOf(r, R4, "13 1")).toMatchObject({
      marks: 12,
      durationMinutes: 18,
      slotUse: "in-lesson",
    });
    expect(r.anchors.every((a) => a.slotUse === "in-lesson")).toBe(true);
  });

  test("both ends of the window are included", () => {
    const r = run(
      cancel(
        ruleWorld(),
        "13 1|2027-03-01|5",
        "13 1|2027-03-03|2",
        "13 1|2027-03-05|6",
      ),
    );
    expect(draftOf(r, R4, "13 1")).toMatchObject({
      slotKey: "13 1|2027-02-26|6",
      fallback: false,
    });
    expect(draftReason(draftOf(r, R4, "13 1"))).toBe(
      "14 days before Report 4 (12 Mar)",
    );
    const w = ruleWorld();
    if (w.drafting) w.drafting.rule = { ...w.drafting.rule, minDaysBefore: 8 };
    expect(draftOf(run(w), R4, "13 1").slotKey).toBe("13 1|2027-03-03|2");
  });

  test("a deadline in the February half-term drafts in term", () => {
    const w = withReports(
      ruleWorld(),
      [rw1, rw2, { ...rw3, dataDeadline: "2027-02-17" }, rw4],
      { [R3]: "class" },
    );
    expect(slotsOf(run(w), R3)).toEqual({
      "13 1": "13 1|2027-02-10|2",
      "13 3": "13 3|2027-02-09|5",
      "13 5": "13 5|2027-02-09|2",
    });
  });

  test("a window that spans the half-term has no lessons in the holiday: the latest before it, with no fallback", () => {
    // Report 3 on its own date, 23 Feb: the window is 9 to 16 Feb, and 15 to 19 Feb is the half-term
    const r = run(
      withReports(ruleWorld(), [rw1, rw2, rw3, rw4], { [R3]: "class" }),
    );
    expect(slotsOf(r, R3)).toEqual({
      "13 1": "13 1|2027-02-12|6",
      "13 3": "13 3|2027-02-11|4",
      "13 5": "13 5|2027-02-12|4",
    });
    expect(r.anchors.every((a) => a.draft?.fallback === false)).toBe(true);
  });
});

describe("the fallback", () => {
  test("no lesson in the window: the latest lesson before it, with a notice", () => {
    const r = run(
      cancel(
        ruleWorld(),
        "13 3|2027-03-02|5",
        "13 3|2027-03-04|3",
        "13 3|2027-03-04|4",
      ),
    );
    const d = draftOf(r, R4, "13 3");
    expect(d).toMatchObject({ slotKey: "13 3|2027-02-25|4", fallback: true });
    expect(draftNotice(d)).toBe(
      "No lesson for 13 3 between 26 Feb and 5 Mar for Report 4; placed on 25 Feb",
    );
    expect(draftOf(r, R4, "13 1").fallback).toBe(false);
  });

  test("a fallback never reaches into the previous report's period", () => {
    const r = run(
      cancel(
        ruleWorld(),
        "13 3|2027-03-02|5",
        "13 3|2027-03-04|3",
        "13 3|2027-03-04|4",
        "13 3|2027-02-25|3",
        "13 3|2027-02-25|4",
      ),
    );
    // 13 3 still has 23 Feb P5, but that is Report 3's deadline day
    expect(r.conflicts).toEqual([
      {
        kind: "draft-no-lesson",
        groupId: "13 3",
        reportKey: R4,
        itemId: idOf(R4),
      },
    ]);
    expect(slotsOf(r, R4)).toEqual({
      "13 1": REPORT_4["13 1"],
      "13 5": REPORT_4["13 5"],
    });
    expect(statusOf(r, R4)).toBe("drafted");
  });

  test("a report during study leave falls back before the revision block, with a notice", () => {
    const leave: Disruption = {
      id: "t:leave",
      scope: { kind: "year", yearGroup: 13 },
      from: "2027-05-11",
      to: "2027-06-29",
      periods: null,
      effect: "cancelled",
      reason: "Study leave",
      source: "teacher",
    };
    const r5 = report("rw5", "Report 5: Short", "2027-05-21");
    const R5 = reportKey(r5);
    const r = run(
      withReports(ruleWorld({ disruptions: [leave] }), [...RULE_REPORTS, r5], {
        [R5]: "class",
      }),
    );
    expect(slotsOf(r, R5)).toEqual({
      "13 1": "13 1|2027-04-30|6",
      "13 3": "13 3|2027-04-22|4",
      "13 5": "13 5|2027-04-22|6",
    });
    const drafts = r.anchors.filter((a) => a.draft?.reportKey === R5);
    expect(drafts.every((a) => a.draft?.fallback === true)).toBe(true);
    expect(draftNotice(draftOf(r, R5, "13 1"))).toBe(
      "No lesson for 13 1 between 7 May and 14 May for Report 5; placed on 30 Apr",
    );
  });
});

describe("reports close together", () => {
  test("two reports two days apart get two drafts, each in its own window", () => {
    const { w, A, B } = with4a4b(ruleWorld(), "2027-03-10", "2027-03-12");
    const r = run(w);
    expect(slotsOf(r, A)).toEqual({
      "13 1": "13 1|2027-03-03|2",
      "13 3": "13 3|2027-03-02|5",
      "13 5": "13 5|2027-03-02|2",
    });
    expect(slotsOf(r, B)).toEqual(REPORT_4);
  });

  test("two reports on the same day never share a lesson: the first by key takes the latest", () => {
    const { w, A, B } = with4a4b(ruleWorld(), "2027-03-12", "2027-03-12");
    const r = run(w);
    expect(slotsOf(r, A)).toEqual(REPORT_4);
    expect(slotsOf(r, B)).toEqual({
      "13 1": "13 1|2027-03-03|2",
      "13 3": "13 3|2027-03-04|3",
      "13 5": "13 5|2027-03-04|6",
    });
    expect(new Set(r.anchors.map((a) => a.slotKey)).size).toBe(6);
  });

  test("an assessment of hers on 11 March counts for the report of 12 March only", () => {
    const { w, A, B } = with4a4b(ruleWorld(), "2027-03-10", "2027-03-12");
    const r = run(
      withItems(w, herItem("a3", { date: "2027-03-11", status: "sat" })),
    );
    expect(statusOf(r, A)).toBe("drafted");
    expect(statusOf(r, B)).toBe("yours");
    expect(r.reports.find((x) => x.reportKey === B)?.yours).toEqual(["a3"]);
    expect(Object.keys(slotsOf(r, A))).toEqual(G);
    expect(slotsOf(r, B)).toEqual({});
  });
});

describe("what suppresses a draft", () => {
  test("an assessment of hers for any one group suppresses the draft for all", () => {
    const w = withItems(ruleWorld(), herItem("a3", { date: "2027-03-12" }));
    const first = sequence({ ...w, drafting: null });
    expect(
      first.assessments.filter((a) => a.itemId === "a3").map((a) => a.slotKey),
    ).toEqual(["13 1|2027-03-12|6", "13 3|2027-03-16|5", "13 5|2027-03-16|2"]);
    const r = draftAssessments(w, first, NO_CARRIED);
    expect(slotsOf(r, R4)).toEqual({});
    expect(statusOf(r, R4)).toBe("yours");
  });

  test("a draft never takes a pinned lesson's slot", () => {
    const w: PlanInputs = {
      ...ruleWorld(),
      pins: [
        {
          id: "p1",
          groupId: "13 1",
          lessonId: "c4#2",
          kind: "slot",
          slotKey: "13 1|2027-03-05|6",
        },
      ],
    };
    expect(draftOf(run(w), R4, "13 1").slotKey).toBe("13 1|2027-03-03|2");
  });

  test("a whole-lesson draft never takes a slot that holds an in-lesson assessment of hers", () => {
    // her in-lesson assessment on 13 1's 5 Mar counts for Report 4a (10 Mar); Report 4b's draft goes elsewhere
    const { w, A, B } = with4a4b(ruleWorld(), "2027-03-10", "2027-03-12");
    const r = run(
      withItems(
        w,
        herItem("a3", { date: "2027-03-05", slotUse: "in-lesson", marks: 10 }),
      ),
    );
    expect(statusOf(r, A)).toBe("yours");
    expect(draftOf(r, B, "13 1").slotKey).toBe("13 1|2027-03-03|2");
  });

  test("past, skipped, mocks, nothing and date unknown draft nothing", () => {
    const r6 = report("rw6", "Report 6: Short", null);
    const w = withReports(ruleWorld(), [...RULE_REPORTS, r6], {
      [R2]: "nothing",
    });
    if (w.drafting) w.drafting.skips = [R4];
    const r = run(w);
    expect(r.anchors).toEqual([]);
    expect(r.conflicts).toEqual([]);
    expect(r.reports.map((x) => [x.reportKey, x.status])).toEqual([
      [R1, "past"],
      [R2, "not-class"],
      [R3, "not-class"],
      [R4, "skipped"],
      [reportKey(r6), "date-unknown"],
    ]);
  });

  test("drafting off, or the rule switched off, drafts nothing", () => {
    const nothing = {
      anchors: [],
      reports: [],
      conflicts: [],
      reportMatch: null,
    };
    expect(run({ ...ruleWorld(), drafting: null })).toEqual(nothing);
    const w = ruleWorld();
    if (w.drafting) w.drafting.rule = { ...w.drafting.rule, enabled: false };
    expect(run(w)).toEqual(nothing);
  });

  test("a draft is never on or after the group's first official exam", () => {
    const w: PlanInputs = {
      ...ruleWorld(),
      revisionWeeks: 0,
      exams: [
        ...ruleWorld().exams,
        {
          id: "x:early",
          code: "EARLY",
          title: "Early paper",
          date: "2027-03-03",
          session: "morning",
          durationMinutes: 60,
          groupIds: ["13 1"],
          source: null,
        },
      ],
    };
    expect(slotsOf(run(w), R4)).toEqual({
      ...REPORT_4,
      "13 1": "13 1|2027-03-01|5",
    });
  });
});

describe("her linked item", () => {
  const a4 = herItem("a4", { forReport: R4 });

  test("her linked item is placed by the window and nothing is drafted beside it", () => {
    const r = run(withItems(ruleWorld(), a4));
    expect(r.anchors).toEqual(
      G.map((g) => ({
        groupId: g,
        itemId: "a4",
        slotKey: REPORT_4[g as keyof typeof REPORT_4],
        slotUse: "whole",
        draft: null,
      })),
    );
    expect(statusOf(r, R4)).toBe("yours");
    expect(r.reports.find((x) => x.reportKey === R4)?.yours).toEqual(["a4"]);
  });

  test("her linked item whose report is gone gives one report-gone conflict per group", () => {
    const gone = "13/A level/Report 9: Gone";
    const r = run(withItems(ruleWorld(), herItem("a4", { forReport: gone })));
    expect(r.conflicts).toEqual(
      G.map((g) => ({
        kind: "report-gone",
        groupId: g,
        itemId: "a4",
        reportKey: gone,
      })),
    );
    expect(slotsOf(r, R4)).toEqual(REPORT_4);
  });

  test("her linked item of a past report, or of one with no date, is reported for each group, never dropped silently", () => {
    const past = run(withItems(ruleWorld(), herItem("a4", { forReport: R1 })));
    expect(statusOf(past, R1)).toBe("past");
    expect(past.conflicts).toEqual(
      G.map((g) => ({
        kind: "draft-no-lesson",
        groupId: g,
        reportKey: R1,
        itemId: "a4",
      })),
    );
    const r6 = report("rw6", "Report 6: Short", null);
    const R6 = reportKey(r6);
    const unknown = run(
      withItems(
        withReports(ruleWorld(), [...RULE_REPORTS, r6]),
        herItem("a4", { forReport: R6 }),
      ),
    );
    expect(statusOf(unknown, R6)).toBe("date-unknown");
    expect(
      unknown.conflicts.map((c) => [c.kind, "groupId" in c ? c.groupId : null]),
    ).toEqual(G.map((g) => ["draft-no-lesson", g]));
  });
});

describe("what is carried from the plan before", () => {
  test("a group that sat its draft gets no new one, and the report still reads as drafted", () => {
    const one = run(ruleWorld(), {
      ...NO_CARRIED,
      history: [draftAt(R4, "13 1", REPORT_4["13 1"], "taught")],
    });
    expect(Object.keys(slotsOf(one, R4))).toEqual(["13 3", "13 5"]);
    const all = run(ruleWorld(), {
      ...NO_CARRIED,
      history: G.map((g) =>
        draftAt(R4, g, REPORT_4[g as keyof typeof REPORT_4], "assumed"),
      ),
    });
    expect(all.anchors).toEqual([]);
    expect(statusOf(all, R4)).toBe("drafted");
  });

  test("a draft marked not sat is drafted again", () => {
    const r = run(ruleWorld(), {
      ...NO_CARRIED,
      history: [draftAt(R4, "13 1", "13 1|2027-03-01|5", "skipped")],
    });
    expect(slotsOf(r, R4)).toEqual(REPORT_4);
  });

  test("a group that sat the draft before she made it hers does not get her item again", () => {
    const r = run(withItems(ruleWorld(), herItem("a4", { forReport: R4 })), {
      ...NO_CARRIED,
      history: [draftAt(R4, "13 1", REPORT_4["13 1"], "taught")],
    });
    expect(r.anchors.map((a) => [a.groupId, a.itemId])).toEqual([
      ["13 3", "a4"],
      ["13 5", "a4"],
    ]);
  });

  test("a frozen draft, and her frozen linked item, keep their slots", () => {
    const frozen = draftAt(R4, "13 3", "13 3|2027-03-02|5", "planned");
    const r = run(ruleWorld(), { ...NO_CARRIED, frozen: [frozen] });
    expect(slotsOf(r, R4)).toEqual({
      ...REPORT_4,
      "13 3": "13 3|2027-03-02|5",
    });
    expect(draftOf(r, R4, "13 3")).toEqual(frozen);

    const linked = run(
      withItems(ruleWorld(), herItem("a4", { forReport: R4 })),
      {
        ...NO_CARRIED,
        frozenLinked: [
          {
            groupId: "13 1",
            itemId: "a4",
            slotKey: "13 1|2027-03-01|5",
            slotUse: "whole",
          },
        ],
      },
    );
    expect(linked.anchors.map((a) => [a.groupId, a.slotKey])).toEqual([
      ["13 1", "13 1|2027-03-01|5"],
      ["13 3", REPORT_4["13 3"]],
      ["13 5", REPORT_4["13 5"]],
    ]);
  });
});

describe("names", () => {
  test("a report's name from its key, and its short name", () => {
    expect(reportNameOf(R4)).toBe("Report 4: Long");
    expect(reportNameOf("11/-/Report 2: Long")).toBe("Report 2: Long");
    expect(shortReportName("Report 4: Long")).toBe("Report 4");
    expect(shortReportName("Final report")).toBe("Final report");
  });
});

describe("an IB course with the rule on (Task F.6, synthetic, shaped like a real Year 12 IB year)", () => {
  const ibReport = (
    id: string,
    name: string,
    deadline: string,
  ): ReportWindow => ({
    ...rw1,
    id,
    yearGroup: 12,
    programme: "IB",
    name,
    dataDeadline: deadline,
  });
  const reports = [
    ibReport("ib1", "Report 1", "2026-10-26"),
    ibReport("ib2", "Report 2", "2027-03-10"),
    ibReport("ib3", "Report 3", "2027-04-26"),
    ibReport("ib4", "Report 4", "2027-06-08"),
  ];
  const [k1, k2, k3, k4] = reports.map(reportKey) as [
    ReportKey,
    ReportKey,
    ReportKey,
    ReportKey,
  ];
  const IBC = "ib-business";
  const unit = (id: string, order: number, date: string): SowItem => ({
    ...herItem(id, { date }, order),
    courseId: IBC,
  });
  function ib(r4: "class" | "mocks"): PlanInputs {
    const w = ibWorld();
    return {
      ...w,
      items: [
        ...w.items,
        unit("u1-exam", 7, "2026-12-17"),
        unit("u4-exam", 8, "2027-04-15"),
      ],
      drafting: {
        rule: {
          courseId: IBC,
          enabled: true,
          ...ruleDefaultsFor("IB"),
          choices: { [k1]: "class", [k2]: "class", [k3]: "class", [k4]: r4 },
        },
        board: "IB",
        reports,
        skips: [],
      },
    };
  }
  const result = (w: PlanInputs) =>
    draftAssessments(w, sequence({ ...w, drafting: null }), NO_CARRIED);
  const yours = (r: DraftResult, key: ReportKey) =>
    r.reports.find((x) => x.reportKey === key)?.yours;

  test("her unit assessments cover Reports 2 and 3; Report 4 gets one draft, on IB S only", () => {
    const r = result(ib("class"));
    expect(statusOf(r, k1)).toBe("past");
    expect(yours(r, k2)).toEqual(["u1-exam"]);
    expect(yours(r, k3)).toEqual(["u4-exam"]);
    expect(yours(r, k4)).toEqual([]);
    expect(statusOf(r, k4)).toBe("drafted");
    expect(
      r.anchors
        .filter((a) => a.draft)
        .map((a) => [a.groupId, a.draft?.reportKey]),
    ).toEqual([["IB S", k4]]);
  });

  test("choosing the mocks for Report 4 leaves no draft", () => {
    const r = result(ib("mocks"));
    expect(r.anchors.filter((a) => a.draft)).toEqual([]);
    expect(statusOf(r, k4)).toBe("not-class");
  });
});
