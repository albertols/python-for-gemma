import { RULE_REPORTS, ruleWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  countsFor,
  defaultChoice,
  draftId,
  draftTitle,
  RULE_DEFAULTS,
  reportKey,
  reportPeriods,
  reportRows,
  reportsFor,
} from "./assessment-rule.ts";
import type { PlanSnapshot } from "./plan.ts";
import type { ReportWindow } from "./reminders.ts";
import { type SowItem, validateScheme } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import type { Group } from "./timetable.ts";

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
const G = ["13 1", "13 3", "13 5"];

const group = (
  id: string,
  yearGroup: Group["yearGroup"],
  programme: Group["programme"],
): Group => ({
  id,
  yearGroup,
  programme,
  courseId: "ial-business-u4",
  track: "core",
  colour: "#000000",
});
const y13 = group("13 1", 13, "A level");

describe("keys, ids and titles", () => {
  test("a report's key is its year, programme and tidied name", () =>
    expect(
      reportKey({
        yearGroup: 13,
        programme: "A level",
        name: " Report 4:  Long ",
      }),
    ).toBe("13/A level/Report 4: Long"));
  test("a Year 11 report has no programme in its key", () =>
    expect(
      reportKey({ yearGroup: 11, programme: null, name: "Report 2: Long" }),
    ).toBe("11/-/Report 2: Long"));
  test("id and title", () => {
    expect(draftId("ial-business-u4", R2)).toBe(
      "draft:ial-business-u4:13/A level/Report 2: Short",
    );
    expect(draftTitle("Report 2: Short")).toBe("Assessment for Report 2");
    expect(draftTitle("Spring report")).toBe("Assessment for Spring report");
  });
  test("the defaults are 7 to 14 days, 20 marks, exam practice on", () =>
    expect(RULE_DEFAULTS).toEqual({
      minDaysBefore: 7,
      maxDaysBefore: 14,
      usualMarks: 20,
      examPractice: true,
    }));
});

describe("which reports a course has", () => {
  const other: ReportWindow[] = [
    { ...rw1, id: "y12", yearGroup: 12, name: "Report 1: Short" },
    {
      ...rw1,
      id: "ib",
      programme: "IB",
      name: "Report 1: IB",
    },
  ];
  test("the course's reports are its year's, with its programme or none, in deadline order", () => {
    const shuffled = [rw4, ...other, rw2, rw1, rw3];
    expect(reportsFor(shuffled, [y13]).map(reportKey)).toEqual([
      R1,
      R2,
      R3,
      R4,
    ]);
  });
  test("a report with no programme is for every programme, and an unknown deadline comes last", () => {
    const open: ReportWindow = {
      ...rw1,
      id: "any",
      programme: null,
      name: "Open",
      dataDeadline: null,
    };
    const early: ReportWindow = {
      ...rw1,
      id: "any2",
      programme: null,
      name: "Early",
      dataDeadline: "2026-09-01",
    };
    expect(reportsFor([open, rw1, early], [y13]).map((w) => w.name)).toEqual([
      "Early",
      "Report 1: Short",
      "Open",
    ]);
  });
});

describe("the choice for a report", () => {
  test("class before the first exam, nothing on or after it", () => {
    expect(defaultChoice(rw4, "2027-06-01")).toBe("class");
    expect(
      defaultChoice({ ...rw4, dataDeadline: "2027-06-10" }, "2027-06-01"),
    ).toBe("nothing");
    expect(
      defaultChoice({ ...rw4, dataDeadline: "2027-06-01" }, "2027-06-01"),
    ).toBe("nothing");
  });
  test("with no exam, or no deadline, it is a class assessment", () => {
    expect(defaultChoice(rw4, null)).toBe("class");
    expect(defaultChoice({ ...rw4, dataDeadline: null }, "2027-06-01")).toBe(
      "class",
    );
  });
  test("a stored choice wins; a report never seen is new and a class assessment", () => {
    const w = ruleWorld();
    const drafting = w.drafting;
    if (drafting === null) throw new Error("the world drafts");
    const seen = { ...drafting.rule.choices };
    delete seen[R4];
    const rows = reportRows(
      { ...drafting, rule: { ...drafting.rule, choices: seen } },
      w.groups,
      "2027-06-01",
    );
    expect(rows.map((r) => [r.reportKey, r.choice, r.isNew])).toEqual([
      [R1, "class", false],
      [R2, "class", false],
      [R3, "mocks", false],
      [R4, "class", true],
    ]);
    expect(rows[2]?.period).toEqual({
      reportKey: R3,
      after: "2026-12-09",
      to: "2027-02-23",
    });
    expect(rows[2]?.deadline).toBe("2027-02-23");
    expect(rows[2]?.name).toBe("Report 3: Long");
  });
});

describe("report periods", () => {
  test("periods run from after the previous deadline to each report's own", () =>
    expect(reportPeriods(RULE_REPORTS)).toEqual([
      { reportKey: R1, after: null, to: "2026-10-15" },
      { reportKey: R2, after: "2026-10-15", to: "2026-12-09" },
      { reportKey: R3, after: "2026-12-09", to: "2027-02-23" },
      { reportKey: R4, after: "2027-02-23", to: "2027-03-12" },
    ]));
  test("an unreadable deadline has no period, and the next report starts after the last known one", () => {
    const unknown = { ...rw2, id: "u", dataDeadline: null };
    expect(reportPeriods([rw1, unknown, rw3])).toEqual([
      { reportKey: R1, after: null, to: "2026-10-15" },
      { reportKey: R3, after: "2026-10-15", to: "2027-02-23" },
    ]);
  });
  test("two reports due on one day: the first by key takes the period, the second has an empty one", () => {
    const a = { ...rw4, id: "a", name: "Report 4a" };
    const b = { ...rw4, id: "b", name: "Report 4b" };
    const Ka = reportKey(a);
    const Kb = reportKey(b);
    const periods = reportPeriods([b, rw3, a]);
    expect(periods).toEqual([
      { reportKey: R3, after: null, to: "2027-02-23" },
      { reportKey: Ka, after: "2027-02-23", to: "2027-03-12" },
      { reportKey: Kb, after: "2027-03-12", to: "2027-03-12" },
    ]);
    const w = ruleWorld({ herCase: true });
    const c = countsFor({
      items: w.items,
      firstPass: sequence(w),
      groupIds: G,
      periods,
    });
    expect([c.get(Ka), c.get(Kb)]).toEqual([["a2"], undefined]);
  });
  test("input order does not matter", () =>
    expect(reportPeriods([rw3, rw1, rw4, rw2])).toEqual(
      reportPeriods(RULE_REPORTS),
    ));
});

describe("which of her assessments count", () => {
  const run = (herCase: boolean) => {
    const w = ruleWorld({ herCase });
    return countsFor({
      items: w.items,
      firstPass: sequence(w),
      groupIds: G,
      periods: reportPeriods(RULE_REPORTS),
    });
  };
  test("her case: the sat C26 counts for Report 2 and the planned C35 for Report 4", () => {
    const c = run(true);
    expect([c.get(R2), c.get(R3) ?? [], c.get(R4)]).toEqual([
      ["a1"],
      [],
      ["a2"],
    ]);
  });
  test("without her case only the sat one counts", () => {
    const c = run(false);
    expect([c.get(R2), c.get(R4) ?? []]).toEqual([["a1"], []]);
  });
  test("a sat assessment with no date counts for nothing", () => {
    const w = ruleWorld();
    const items = w.items.map((i) =>
      i.id === "a1" && i.assessment
        ? { ...i, assessment: { ...i.assessment, date: null } }
        : i,
    );
    const c = countsFor({
      items,
      firstPass: sequence({ ...w, items }),
      groupIds: G,
      periods: reportPeriods(RULE_REPORTS),
    });
    expect([...c.values()].flat()).toEqual([]);
  });
  test("a planned assessment with no placement counts by its own date", () => {
    const w = ruleWorld();
    const base = w.items.find((i) => i.id === "a1") as SowItem;
    const planned: SowItem = {
      ...base,
      id: "p1",
      assessment: {
        ...(base.assessment as NonNullable<SowItem["assessment"]>),
        date: "2027-03-01",
        status: "planned",
      },
    };
    const c = countsFor({
      items: [planned],
      firstPass: { ...sequence(w), assessments: [] },
      groupIds: G,
      periods: reportPeriods(RULE_REPORTS),
    });
    expect(c.get(R4)).toEqual(["p1"]);
  });
  test("a planned undated assessment behind her counts by the slot the previous plan gave it; the first pass wins for a group it places", () => {
    const w = ruleWorld();
    const base = w.items.find((i) => i.id === "a1") as SowItem;
    const quiz: SowItem = {
      ...base,
      id: "q1",
      assessment: {
        ...(base.assessment as NonNullable<SowItem["assessment"]>),
        date: null,
        slotUse: "in-lesson",
        status: "planned",
      },
    };
    const none: PlanSnapshot = { ...sequence(w), assessments: [] };
    const at = (groupId: string, slotKey: string) => ({
      groupId,
      itemId: "q1",
      slotKey,
      slotUse: "in-lesson" as const,
    });
    const count = (
      firstPass: PlanSnapshot,
      behind: ReturnType<typeof at>[] = [],
    ) =>
      countsFor({
        items: [quiz],
        firstPass,
        groupIds: G,
        periods: reportPeriods(RULE_REPORTS),
        behind,
      });
    // without a date and with no placement it counts for nothing
    expect([...count(none).values()].flat()).toEqual([]);
    // behind her on 1 Mar (Report 4's period): it still counts for Report 4
    expect(count(none, [at("13 1", "13 1|2027-03-01|5")]).get(R4)).toEqual([
      "q1",
    ]);
    // 13 1 skipped that lesson and the first pass places the quiz on 15 Mar: that date wins
    const placed = { ...none, assessments: [at("13 1", "13 1|2027-03-15|5")] };
    expect(count(placed, [at("13 1", "13 1|2027-03-01|5")]).get(R4)).toBe(
      undefined,
    );
  });
  test("an item linked to a report counts for it, and only by the link when undated", () => {
    const w = ruleWorld();
    const linked: SowItem = {
      ...(w.items.find((i) => i.id === "a1") as SowItem),
      id: "a4",
      order: 9,
      assessment: {
        date: null,
        type: "Test",
        marks: 20,
        durationMinutes: 30,
        slotUse: "whole",
        status: "planned",
        covers: ["c3"],
        forReport: R3,
      },
    };
    const items = [...w.items, linked];
    const c = countsFor({
      items,
      firstPass: sequence({ ...w, items }),
      groupIds: G,
      periods: reportPeriods(RULE_REPORTS),
    });
    expect(c.get(R3)).toEqual(["a4"]);
    expect(c.get(R2)).toEqual(["a1"]);
    expect([...c.values()].flat().filter((id) => id === "a4")).toHaveLength(1);
  });
});

describe("a report linked twice", () => {
  test("two assessments linked to one report are refused", () => {
    const w = ruleWorld();
    const a1 = w.items.find((i) => i.id === "a1") as SowItem;
    const link = (id: string): SowItem => ({
      ...a1,
      id,
      assessment: {
        ...(a1.assessment as NonNullable<SowItem["assessment"]>),
        date: null,
        forReport: R4,
      },
    });
    const items = [...w.items, link("a4"), link("a5")];
    expect(validateScheme(items)).toContain(
      'Two assessments are linked to "13/A level/Report 4: Long": "a4" and "a5".',
    );
    expect(validateScheme([...w.items, link("a4")])).toEqual([]);
  });
});
