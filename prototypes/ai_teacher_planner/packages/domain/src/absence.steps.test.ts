import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import {
  absenceInput,
  featureFile,
  paceWorld,
  withDisruptions,
} from "@planner/fixtures";
import { expect } from "vitest";
import { disruptionsOf, strandedPlacements } from "./disruptions.ts";
import type { CoverChoice, PlanInputs, PlanSnapshot } from "./plan.ts";
import {
  type ChangePlan,
  type ChangePreview,
  type PlanChange,
  previewChange,
} from "./reflow.ts";
import { sequence } from "./sequence.ts";

const IAL = "ial-business-u4";
/** 13 1 teaches once in the absence: on 18 November, period 2. Its lesson is lost; 13 3 and 13 5 had cover. */
const LOST_13_1: CoverChoice = {
  slotKey: "13 1|2026-11-18|2",
  choice: "lost",
  swapLessonId: null,
};

const changeWith = (coverChoices: CoverChoice[]): PlanChange => ({
  kind: "add-disruption",
  input: absenceInput(),
  coverChoices,
});
/** The inputs as the API overlays them: the absence in the slots, her choices added. */
const after = (world: PlanInputs, coverChoices: CoverChoice[]): PlanInputs => ({
  ...withDisruptions(
    world,
    disruptionsOf(absenceInput(), () => "abs"),
  ),
  coverChoices,
});
const planFor = (head: PlanSnapshot, choices: CoverChoice[]): ChangePlan => ({
  planId: IAL,
  baseRevisionId: "r1",
  head,
  inputsBefore: paceWorld(),
  inputsAfter: after(paceWorld(), choices),
});

const feature = await loadFeature(featureFile("07-absence"));
describeFeature(feature, ({ Scenario }) => {
  Scenario(
    "I enter an absence and see what it does before anything is saved",
    ({ Given, When, Then, And }) => {
      let head: PlanSnapshot;
      let change: PlanChange;
      let preview: ChangePreview;

      Given("I was absent Tuesday to Thursday and two groups had cover", () => {
        head = sequence(paceWorld());
        change = changeWith([LOST_13_1]);
      });
      When("I enter the absence", () => {
        preview = previewChange({
          change,
          plans: [planFor(head, [LOST_13_1])],
        });
      });
      Then("I see a preview with the three cover choices", () => {
        // every lesson she missed can be previewed kept, swapped or lost, and each gives its own plan
        expect(preview.affected).toHaveLength(6);
        for (const a of preview.affected) {
          const others = [LOST_13_1].filter((c) => c.slotKey !== a.slotKey);
          const options: CoverChoice[] = [
            { slotKey: a.slotKey, choice: "keep", swapLessonId: null },
            { slotKey: a.slotKey, choice: "swap", swapLessonId: "c4#1" },
            { slotKey: a.slotKey, choice: "lost", swapLessonId: null },
          ];
          const plans = options.map((option) => {
            const choices = [...others, option];
            const p = previewChange({
              change: changeWith(choices),
              plans: [planFor(head, choices)],
            });
            const candidate = p.proposals[0]?.candidate;
            expect(candidate).toBeDefined();
            expect(
              candidate?.conflicts.filter((c) => c.kind === "swap-unavailable"),
            ).toEqual([]);
            return JSON.stringify(
              candidate?.placements.filter((x) => x.groupId === a.groupId),
            );
          });
          expect(new Set(plans).size).toBe(3);
        }
      });
      And("which topics are affected", () => {
        expect(
          preview.affected.map((a) => `${a.groupId} ${a.itemTitle}`),
        ).toEqual([
          "13 5 c2",
          "13 3 c2",
          "13 1 c2",
          "13 3 c2",
          "13 3 c2",
          "13 5 c2",
        ]);
      });
      And("how many teacher-led lessons each group loses", () => {
        expect(preview.teacherLedLost).toEqual({ "13 3": 3, "13 5": 2 });
      });
      And("options to realign", () => {
        expect(preview.proposals.map((p) => p.planId)).toEqual([IAL]);
        // 13 1's lost lesson moves on
        expect(preview.proposals[0]?.diff.entries[0]).toMatchObject({
          groupId: "13 1",
          lessonId: "c2#2",
          change: "moved",
          from: "13 1|2026-11-18|2",
          hitByDisruption: true,
        });
      });
    },
  );

  Scenario(
    "I record the absence and decide later",
    ({ Given, When, Then, And }) => {
      let head: PlanSnapshot;
      let asAccepted: string;
      let recorded: PlanInputs;
      let affectedSlots: string[];

      Given("I was absent Tuesday to Thursday and two groups had cover", () => {
        head = sequence(paceWorld());
        asAccepted = JSON.stringify(head);
        affectedSlots = previewChange({
          change: changeWith([LOST_13_1]),
          plans: [planFor(head, [LOST_13_1])],
        }).affected.map((a) => a.slotKey);
      });
      When("I record the absence and decide later", () => {
        // the fact and her choice are stored; no proposal is accepted
        recorded = after(paceWorld(), [LOST_13_1]);
      });
      Then("the affected lessons are marked stranded", () => {
        const stranded = strandedPlacements(
          head,
          recorded.slots,
          recorded.today,
        );
        expect(stranded.map((p) => p.groupId)).toEqual([
          "13 5",
          "13 3",
          "13 1",
          "13 3",
          "13 3",
          "13 5",
        ]);
        expect(stranded.map((p) => p.slotKey)).toEqual(affectedSlots);
      });
      And("nothing else moves", () => {
        // the plan she is on is the plan she accepted, and nothing outside the six needs a decision
        expect(JSON.stringify(head)).toBe(asAccepted);
        const stranded = new Set(
          strandedPlacements(head, recorded.slots, recorded.today).map(
            (p) => p.slotKey,
          ),
        );
        const usable = new Set(
          recorded.slots
            .filter((s) => s.status !== "cancelled")
            .map((s) => s.key),
        );
        for (const p of head.placements)
          if (p.slotKey !== null && !stranded.has(p.slotKey))
            expect(usable.has(p.slotKey)).toBe(true);
      });
    },
  );
});
