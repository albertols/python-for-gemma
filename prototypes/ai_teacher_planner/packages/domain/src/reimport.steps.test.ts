import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import {
  featureFile,
  paceWorld,
  paceWorldOn,
  SEED_GROUPS,
  SEED_TERMS,
  SEED_TIMETABLE,
  syntheticRows,
  withClosure,
} from "@planner/fixtures";
import { expect } from "vitest";
import {
  type CalendarRow,
  teachingBlocks,
  toCalendarDays,
} from "./calendar.ts";
import {
  disruptionsFromEvents,
  type EventClassification,
  eventCandidates,
  staleClassifications,
} from "./events.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import {
  type ChangePlan,
  type ChangePreview,
  type PlanChange,
  previewChange,
} from "./reflow.ts";
import {
  type CalendarChange,
  diffCalendar,
  newCandidates,
} from "./reimport.ts";
import { isUpToDate } from "./revisions.ts";
import { sequence } from "./sequence.ts";
import { buildSlots } from "./slots.ts";

const CLOSED = "2026-12-10";
const MOCK_WEEK = [
  "2027-01-11",
  "2027-01-12",
  "2027-01-13",
  "2027-01-14",
  "2027-01-15",
];
/** Her confirmation that "Mock exams" cancels Year 13's lessons on every date the calendar gives it. */
const MOCKS_13: EventClassification = {
  id: "m13",
  wordingKey: "mock exams",
  yearGroup: 13,
  onlyDates: null,
  decision: "cancels",
  groupIds: null,
  periods: null,
  until: null,
  provenance: "teacher",
};
/** The three plans, each from paceWorld's scheme on its course's groups. */
const WORLDS: PlanInputs[] = [
  paceWorld(),
  paceWorldOn("ib-business", ["IB S", "IB H"]),
  paceWorldOn("igcse-business", ["11D"]),
];

/** What the planner derives from these rows with her confirmations: the candidates and each world's slots and blocks. */
function fromRows(
  rows: readonly CalendarRow[],
  classifications: readonly EventClassification[],
) {
  const days = toCalendarDays(rows, SEED_TERMS);
  const base = { days, timetables: [SEED_TIMETABLE], groups: SEED_GROUPS };
  const allSlots = buildSlots({ ...base, disruptions: [] });
  const candidates = eventCandidates({
    rows,
    days,
    groups: SEED_GROUPS,
    slots: allSlots,
  });
  const slots = buildSlots({
    ...base,
    disruptions: disruptionsFromEvents(
      candidates,
      classifications,
      SEED_GROUPS,
    ),
  });
  return {
    candidates,
    inputs: (w: PlanInputs, head: PlanSnapshot | null): PlanInputs => ({
      ...w,
      slots,
      blocks: teachingBlocks(days, SEED_TERMS),
      previous: head,
    }),
  };
}

/** Every plan accepted on `rows`, then a re-import of `next`: the change and the plans as the API builds them. */
function reimport(
  rows: readonly CalendarRow[],
  next: readonly CalendarRow[],
  classifications: readonly EventClassification[],
) {
  const before = fromRows(rows, classifications);
  const after = fromRows(next, classifications);
  const plans: ChangePlan[] = WORLDS.map((w) => {
    const head = sequence(before.inputs(w, null));
    return {
      planId: w.courseId,
      baseRevisionId: `r:${w.courseId}`,
      head,
      inputsBefore: before.inputs(w, head),
      inputsAfter: after.inputs(w, head),
    };
  });
  const change: PlanChange = { kind: "calendar-reimport", rows: [...next] };
  return {
    before,
    after,
    plans,
    changes: diffCalendar(rows, next),
    preview: previewChange({ change, plans }),
  };
}

const feature = await loadFeature(featureFile("16-reimport"));
describeFeature(feature, ({ Scenario }) => {
  Scenario(
    "Importing the same calendar twice changes nothing",
    ({ Given, When, Then, And }) => {
      let rows: CalendarRow[];
      let result: ReturnType<typeof reimport>;
      Given("the calendar is imported and every plan is accepted", () => {
        rows = syntheticRows();
      });
      When("I import the same calendar again", () => {
        result = reimport(rows, syntheticRows(), []);
      });
      Then("there are no changes and no proposals", () => {
        expect(result.changes).toEqual([]);
        expect(
          newCandidates(result.before.candidates, result.after.candidates),
        ).toEqual([]);
        expect(result.preview.proposals).toEqual([]);
        expect(result.preview.affected).toEqual([]);
        expect(result.preview.corrections).toBe(0);
      });
      And("the head revision of every plan is the same", () => {
        // nothing to accept, and every head is still up to date with the calendar
        for (const plan of result.plans) {
          const head = plan.head as PlanSnapshot;
          expect(
            isUpToDate({
              head,
              fresh: sequence(plan.inputsAfter),
              slots: plan.inputsAfter.slots,
              flexEdits: plan.inputsAfter.flexEdits,
            }),
          ).toBe(true);
        }
      });
    },
  );

  Scenario("The school adds a closure", ({ Given, When, Then, And }) => {
    let rows: CalendarRow[];
    let result: ReturnType<typeof reimport>;
    let changes: CalendarChange[];
    let preview: ChangePreview;
    Given(
      "the calendar is imported, every plan is accepted and I confirmed the Year 13 mock week",
      () => {
        rows = syntheticRows();
      },
    );
    When(
      "the school adds a closure on 10 December 2026 and I import the calendar again",
      () => {
        result = reimport(rows, withClosure(CLOSED), [MOCKS_13]);
        changes = result.changes;
        preview = result.preview;
      },
    );
    Then("the change is that 10 December 2026 lost its week label", () => {
      expect(changes.map((c) => [c.date, c.kind])).toEqual([
        [CLOSED, "label-changed"],
      ]);
      // a closed day is no pupil day, so it brings no wording to confirm
      expect(
        newCandidates(result.before.candidates, result.after.candidates),
      ).toEqual([]);
    });
    And(
      "the preview has a proposal for each plan with lessons that day",
      () => {
        const withLessons = result.plans
          .filter((p) =>
            p.head?.placements.some((x) => x.slotKey?.split("|")[1] === CLOSED),
          )
          .map((p) => p.planId);
        expect(withLessons).toEqual(["ial-business-u4", "ib-business"]);
        expect(preview.proposals.map((p) => p.planId)).toEqual(withLessons);
        // the lessons that day are what it hits; 11D teaches nothing that day
        expect(
          preview.affected.map((a) => `${a.slotKey} ${a.lessonId}`),
        ).toEqual([
          "IB S|2026-12-10|1 c3#4",
          "IB S|2026-12-10|2 c4#1",
          "13 3|2026-12-10|3 c4#1",
          "13 3|2026-12-10|4 c4#2",
          "13 5|2026-12-10|6 c4#2",
        ]);
        for (const p of preview.proposals)
          expect(
            p.candidate.placements.some(
              (x) => x.slotKey?.split("|")[1] === CLOSED,
            ),
          ).toBe(false);
      },
    );
    And("the Year 13 mock week is still confirmed and still cancels", () => {
      expect(staleClassifications(result.after.candidates, [MOCKS_13])).toEqual(
        [],
      );
      const ial = result.plans.find((p) => p.planId === "ial-business-u4");
      const mockSlots = (ial?.inputsAfter.slots ?? []).filter(
        (s) => s.groupId.startsWith("13 ") && MOCK_WEEK.includes(s.date),
      );
      expect(mockSlots.length).toBeGreaterThan(0);
      expect(mockSlots.every((s) => s.status === "cancelled")).toBe(true);
      // and no plan's candidate teaches Year 13 that week
      const candidate = preview.proposals.find(
        (p) => p.planId === "ial-business-u4",
      )?.candidate;
      expect(
        candidate?.placements.filter(
          (x) =>
            x.slotKey !== null &&
            MOCK_WEEK.includes(x.slotKey.split("|")[1] ?? ""),
        ),
      ).toEqual([]);
    });
  });
});
