import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { featureFile, RULE_REPORTS, ruleWorld } from "@planner/fixtures";
import { expect } from "vitest";
import { draftTitle, type ReportKey, reportKey } from "./assessment-rule.ts";
import { draftReason, type ReportOutcome } from "./drafts.ts";
import { draftsOf, type PlanInputs, type PlanSnapshot } from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import type { ReportWindow } from "./reminders.ts";
import { explainDrafts } from "./sequence.ts";

const [rw1, rw2, rw3, rw4] = RULE_REPORTS as [
  ReportWindow,
  ReportWindow,
  ReportWindow,
  ReportWindow,
];
const R2 = reportKey(rw2);
const R4 = reportKey(rw4);
const REPORT_4 = [
  "13 1|2027-03-05|6",
  "13 3|2027-03-04|4",
  "13 5|2027-03-05|4",
];

const forReport = (s: PlanSnapshot, key: ReportKey) =>
  draftsOf(s).filter((d) => d.reportKey === key);

/** Her world on 30 Nov 2026, with the rule as she set it. */
function givenHerRule(w: PlanInputs): PlanInputs {
  expect(w.today).toBe("2026-11-30");
  expect(w.drafting?.rule).toMatchObject({
    enabled: true,
    usualMarks: 20,
    examPractice: true,
    minDaysBefore: 7,
    maxDaysBefore: 14,
  });
  return w;
}

const herYear = await loadFeature(featureFile("m2b-her-year"));
describeFeature(herYear, ({ Scenario }) => {
  Scenario(
    "My own assessments cover every report, so nothing is drafted",
    ({ Given, And, When, Then }) => {
      let w: PlanInputs;
      let snapshot: PlanSnapshot;
      let reports: ReportOutcome[] = [];
      Given(
        "my Year 13 A level reports on 15 October, 9 December, 23 February and 12 March",
        () => {
          w = ruleWorld({ herCase: true });
          expect(
            w.drafting?.reports.map((r) => [
              r.yearGroup,
              r.programme,
              r.dataDeadline,
            ]),
          ).toEqual([
            [13, "A level", "2026-10-15"],
            [13, "A level", "2026-12-09"],
            [13, "A level", "2027-02-23"],
            [13, "A level", "2027-03-12"],
          ]);
        },
      );
      And(
        "my rule: a class assessment for Reports 1, 2 and 4, the mocks count for Report 3, 20 marks, exam practice on",
        () => {
          givenHerRule(w);
          expect(w.drafting?.rule.choices).toEqual({
            [reportKey(rw1)]: "class",
            [R2]: "class",
            [reportKey(rw3)]: "mocks",
            [R4]: "class",
          });
        },
      );
      And(
        "C26 was sat on 24 November, C35 is planned for 1 March and the mocks cancel 18 to 29 January",
        () => {
          expect(w.items.find((i) => i.id === "a1")?.assessment).toMatchObject({
            status: "sat",
            date: "2026-11-24",
          });
          expect(w.items.find((i) => i.id === "a2")?.assessment).toMatchObject({
            status: "planned",
            date: "2027-03-01",
          });
          const year13 = new Set(
            w.groups.filter((g) => g.yearGroup === 13).map((g) => g.id),
          );
          const y13 = w.slots.filter(
            (s) =>
              year13.has(s.groupId) &&
              s.date >= "2027-01-18" &&
              s.date <= "2027-01-29",
          );
          expect(y13.length).toBeGreaterThan(0);
          expect(y13.every((s) => s.status === "cancelled")).toBe(true);
        },
      );
      When("the planner plans on 30 November 2026", () => {
        ({ snapshot, reports } = explainDrafts(w));
      });
      Then("nothing is drafted", () => {
        expect(draftsOf(snapshot)).toEqual([]);
        expect(
          snapshot.conflicts.filter((c) => c.kind === "draft-no-lesson"),
        ).toEqual([]);
      });
      And("Report 2 and Report 4 are covered by my own assessments", () => {
        const of = (key: ReportKey) => reports.find((r) => r.reportKey === key);
        expect(of(R2)).toMatchObject({ status: "yours", yours: ["a1"] });
        expect(of(R4)).toMatchObject({ status: "yours", yours: ["a2"] });
      });
    },
  );
});

const GIVEN_RULE =
  "my Year 13 reports and rule, and no assessment of mine between 23 February and 12 March";

/** Her reports and rule, and none of her assessments in Report 4's period. */
function givenNoneOfMine(): PlanInputs {
  const w = givenHerRule(ruleWorld());
  const hers = w.items.filter(
    (i) =>
      i.assessment !== null &&
      (i.assessment.date === null ||
        (i.assessment.date > "2027-02-23" &&
          i.assessment.date <= "2027-03-12")),
  );
  expect(hers).toEqual([]);
  return w;
}

const rule = await loadFeature(featureFile("m2b-assessment-rule"));
describeFeature(rule, ({ Scenario }) => {
  Scenario(
    "A report with no assessment of mine gets one in each group's own lesson",
    ({ Given, When, Then, And }) => {
      let w: PlanInputs;
      let s: PlanSnapshot;
      Given(GIVEN_RULE, () => {
        w = givenNoneOfMine();
      });
      When("the planner plans", () => {
        s = explainDrafts(w).snapshot;
      });
      Then(
        `13 1, 13 3 and 13 5 each get "Assessment for Report 4" in their latest lesson 7 to 14 days before 12 March`,
        () => {
          const drafts = forReport(s, R4);
          expect(drafts.map((d) => d.groupId)).toEqual([
            "13 1",
            "13 3",
            "13 5",
          ]);
          expect(drafts.map((d) => d.slotKey)).toEqual(REPORT_4);
          for (const d of drafts) {
            expect(draftTitle(d.reportName)).toBe("Assessment for Report 4");
            expect(d.window).toEqual({ from: "2027-02-26", to: "2027-03-05" });
            expect(d.fallback).toBe(false);
            // the latest: none of the group's open lessons later in the window is free of a lesson of hers
            const later = w.slots.filter(
              (x) =>
                x.groupId === d.groupId &&
                x.status === "open" &&
                x.key > d.slotKey &&
                x.date <= d.window.to,
            );
            expect(later.map((x) => x.key)).toEqual([]);
          }
          expect(draftsOf(s)).toHaveLength(3);
        },
      );
      And(`13 3's says "8 days before Report 4 (12 Mar)"`, () => {
        const d = forReport(s, R4).find((x) => x.groupId === "13 3");
        expect(d && draftReason(d)).toBe("8 days before Report 4 (12 Mar)");
      });
    },
  );

  Scenario("Not this time", ({ Given, When, Then }) => {
    let w: PlanInputs;
    let s: PlanSnapshot;
    Given(GIVEN_RULE, () => {
      w = givenNoneOfMine();
      expect(forReport(explainDrafts(w).snapshot, R4)).toHaveLength(3);
    });
    When(`I choose "Not this time" for Report 4`, () => {
      const d = w.drafting;
      if (!d) throw new Error("ruleWorld drafts");
      s = explainDrafts({ ...w, drafting: { ...d, skips: [R4] } }).snapshot;
    });
    Then("nothing is drafted for Report 4 in any group", () => {
      expect(forReport(s, R4)).toEqual([]);
      expect(s.conflicts).toEqual([]);
    });
  });

  Scenario("Make it mine", ({ Given, When, Then }) => {
    let w: PlanInputs;
    let s: PlanSnapshot;
    let covers: string[] = [];
    Given(GIVEN_RULE, () => {
      w = givenNoneOfMine();
      covers = forReport(explainDrafts(w).snapshot, R4)[0]?.covers ?? [];
      expect(covers).toEqual(["c3", "c4"]);
    });
    When("I make the Report 4 draft mine", () => {
      s = explainDrafts({
        ...w,
        items: [
          ...w.items,
          {
            id: "a4",
            courseId: "ial-business-u4",
            order: 7,
            kind: "assessment",
            title: "Assessment for Report 4",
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
              covers,
              forReport: R4,
            },
            provenance: TEACHER,
          },
        ],
      }).snapshot;
    });
    Then(
      "my assessment for Report 4 is in the same three lessons and nothing is drafted beside it",
      () => {
        expect(
          s.assessments
            .filter((a) => a.itemId === "a4")
            .map((a) => [a.slotKey, a.slotUse]),
        ).toEqual(REPORT_4.map((k) => [k, "whole"]));
        expect(draftsOf(s)).toEqual([]);
        for (const k of REPORT_4)
          expect(s.placements.some((p) => p.slotKey === k)).toBe(false);
      },
    );
  });
});
