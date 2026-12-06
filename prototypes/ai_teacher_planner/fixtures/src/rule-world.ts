import {
  type AssessmentRule,
  buildSlots,
  type Disruption,
  type ExternalExam,
  type PlanInputs,
  type ReportWindow,
  RULE_DEFAULTS,
  reportKey,
  type SowItem,
  TEACHER,
  teachingBlocks,
  toCalendarDays,
} from "@planner/domain";
import { paceWorld } from "./pace-world.ts";
import { SEED_TERMS, SEED_TIMETABLE } from "./seed.ts";
import { syntheticRows } from "./synthetic-calendar-model.ts";

const COURSE = "ial-business-u4";
const GROUPS = ["13 1", "13 3", "13 5"];
const TODAY = "2026-11-30";

const report = (id: string, name: string, deadline: string): ReportWindow => ({
  id,
  yearGroup: 13,
  programme: "A level",
  name,
  dataDeadline: deadline,
  hodReview: null,
  sentHome: null,
});

/** Her four Year 13 reports, in deadline order. Names and dates only. */
export const RULE_REPORTS: ReportWindow[] = [
  report("rw1", "Report 1: Short", "2026-10-15"),
  report("rw2", "Report 2: Short", "2026-12-09"),
  report("rw3", "Report 3: Long", "2027-02-23"),
  report("rw4", "Report 4: Long", "2027-03-12"),
];

/** She enters the mocks as a teacher disruption that cancels Year 13's lessons. */
const MOCKS: Disruption = {
  id: "t:mocks",
  scope: { kind: "year", yearGroup: 13 },
  from: "2027-01-18",
  to: "2027-01-29",
  periods: null,
  effect: "cancelled",
  reason: "Mock exams",
  source: "teacher",
};

const WBS14: ExternalExam = {
  id: "x:wbs14",
  code: "WBS14",
  title: "Unit 4",
  date: "2027-06-01",
  session: "morning",
  durationMinutes: 90,
  groupIds: GROUPS,
  source: null,
};

/**
 * `paceWorld` moved to 30 Nov 2026, where the assessment rule drafts. Every group stands at c3#1;
 * a1 is sat on 24 Nov (her C26); Year 13's mocks are 18 to 29 Jan; one official exam on 1 Jun;
 * her four reports, with the rule on and her choices (Report 3 is the mocks).
 * `herCase` adds a2, her planned C35 on 1 Mar. `disruptions` are added to the mocks, as
 * `PlanInputs` holds only the slots they make (study leave, for example). A new object each call.
 */
export function ruleWorld(
  options: { herCase?: boolean; disruptions?: Disruption[] } = {},
): PlanInputs {
  const w = paceWorld();
  const days = toCalendarDays(syntheticRows(), SEED_TERMS);
  const items: SowItem[] = w.items.map((i) =>
    i.id === "a1" && i.assessment
      ? {
          ...i,
          assessment: { ...i.assessment, date: "2026-11-24", status: "sat" },
        }
      : i,
  );
  if (options.herCase)
    items.push({
      id: "a2",
      courseId: COURSE,
      order: 6,
      kind: "assessment",
      title: "a2",
      lessons: 0,
      track: "core",
      packRefs: [],
      prerequisites: [],
      availableFrom: null,
      note: null,
      assessment: {
        date: "2027-03-01",
        type: "Test",
        marks: 20,
        durationMinutes: 30,
        slotUse: "whole",
        status: "planned",
        covers: ["c3", "c4"],
      },
      provenance: TEACHER,
    });
  const rule: AssessmentRule = {
    courseId: COURSE,
    enabled: true,
    ...RULE_DEFAULTS,
    choices: {
      [reportKey(RULE_REPORTS[0] as ReportWindow)]: "class",
      [reportKey(RULE_REPORTS[1] as ReportWindow)]: "class",
      [reportKey(RULE_REPORTS[2] as ReportWindow)]: "mocks",
      [reportKey(RULE_REPORTS[3] as ReportWindow)]: "class",
    },
  };
  return {
    ...w,
    today: TODAY,
    slots: buildSlots({
      days,
      timetables: [SEED_TIMETABLE],
      groups: w.groups,
      disruptions: [MOCKS, ...(options.disruptions ?? [])],
    }),
    blocks: teachingBlocks(days, SEED_TERMS),
    items,
    positions: w.groups.map((g) => ({
      groupId: g.id,
      nextLessonId: "c3#1",
      doneItemIds: ["c1", "c2"],
      asOf: TODAY,
    })),
    exams: [WBS14],
    revisionWeeks: 2,
    drafting: { rule, board: "IAL", reports: [...RULE_REPORTS], skips: [] },
  };
}
