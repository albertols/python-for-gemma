import {
  type CoverChoice,
  disruptionsOf,
  type PlanChange,
  previewChange,
  sequence,
} from "@planner/domain";
import { absenceInput, paceWorld, withDisruptions } from "@planner/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ChangePreviewData } from "../api/queries.ts";
import {
  ChangePreviewPanel,
  hitSentence,
  STALE_CHANGE,
} from "./ChangePreviewPanel.tsx";

const IAL = "ial-business-u4";
const LOST_13_1: CoverChoice = {
  slotKey: "13 1|2026-11-18|2",
  choice: "lost",
  swapLessonId: null,
};

/** The absence of 17 to 19 November in paceWorld, 13 1's lesson lost, as POST /api/changes/preview answers it. */
function absencePreview(): ChangePreviewData {
  const change: PlanChange = {
    kind: "add-disruption",
    input: absenceInput(),
    coverChoices: [LOST_13_1],
  };
  const preview = previewChange({
    change,
    plans: [
      {
        planId: IAL,
        baseRevisionId: "r1",
        head: sequence(paceWorld()),
        inputsBefore: paceWorld(),
        inputsAfter: {
          ...withDisruptions(
            paceWorld(),
            disruptionsOf(absenceInput(), () => "abs"),
          ),
          coverChoices: [LOST_13_1],
        },
      },
    ],
  });
  return {
    ...preview,
    proposals: preview.proposals.map((p) => ({ ...p, candidateKey: "k1" })),
  };
}

function html(
  preview: ChangePreviewData,
  extra: { stale?: boolean; error?: string | null } = {},
): string {
  const client = new QueryClient();
  // the scheme the diff names lessons from (paceWorld's titles are the item ids)
  client.setQueryData(["scheme", IAL], {
    items: paceWorld().items,
    overrides: [],
  });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(ChangePreviewPanel, {
        preview,
        titleOf: () => "IAL Business Unit 4",
        onApply: () => {},
        onRecordOnly: () => {},
        onCancel: () => {},
        onRecompute: () => {},
        ...extra,
      }),
    ),
  );
}

test("the lessons hit come first, with their topics, then the teacher-led lessons lost, then each plan's diff", () => {
  const out = html(absencePreview());
  const hit = out.indexOf("Lessons hit");
  const lost = out.indexOf("Teacher-led lessons lost");
  const plan = out.indexOf("Changes to IAL Business Unit 4");
  expect(hit).toBeGreaterThan(-1);
  expect(hit).toBeLessThan(lost);
  expect(lost).toBeLessThan(plan);
  expect(out.slice(hit, lost)).toContain(
    "13 5, Tuesday 17 November, period 1: c2",
  );
  expect(out.slice(hit, lost).match(/<li>/g)).toHaveLength(6);
  expect(out.slice(lost, plan)).toContain("13 3: 3");
  expect(out.slice(lost, plan)).toContain("13 5: 2");
  // the diff, with the lessons that lost their slot listed first
  expect(out.slice(plan)).toContain("Lessons that lost their slot");
  expect(out.slice(plan)).toContain("Before and after, by group");
});

test("the three ways out, in order", () => {
  const out = html(absencePreview());
  const apply = out.indexOf("Record and apply");
  const later = out.indexOf("Record, decide later");
  const cancel = out.lastIndexOf(">Cancel<");
  expect(apply).toBeGreaterThan(-1);
  expect(apply).toBeLessThan(later);
  expect(later).toBeLessThan(cancel);
});

test("nothing hit and nothing lost say so", () => {
  const out = html({
    proposals: [],
    affected: [],
    teacherLedLost: {},
    corrections: 0,
    logChanges: [],
  });
  expect(out).toContain("No lesson in your plans is hit.");
  expect(out).toContain("No plan changes.");
  expect(out).not.toContain("Teacher-led lessons lost");
});

test("a refused apply says the plan changed and offers the new preview", () => {
  const out = html(absencePreview(), { stale: true });
  expect(out).toContain(STALE_CHANGE);
  expect(out).toContain("Show the new preview");
  expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Record and apply/);
});

test("a drafted assessment hit by the change says it moves", () => {
  expect(
    hitSentence({
      groupId: "13 1",
      lessonId: "draft:13 1:r4",
      slotKey: "13 1|2026-11-27|6",
      itemTitle: "Assessment for Report 4",
      kind: "draft",
    }),
  ).toBe(
    "13 1, Friday 27 November, period 6: Assessment for Report 4 (a drafted assessment: it moves to another lesson)",
  );
});

test("past lessons the change corrects in the log are counted", () => {
  const out = html({
    ...absencePreview(),
    corrections: 2,
    logChanges: [],
  });
  expect(out).toContain("It also corrects 2 past lessons in the lesson log.");
});
