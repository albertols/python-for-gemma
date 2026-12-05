import {
  type CoverChoice,
  disruptionsOf,
  moveChange,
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
  type ChangeFlow,
  ChangeFlowView,
  ChangePreviewPanel,
  changeFlowOf,
  hitSentence,
  outcomeSentence,
  PIN_BLOCKED,
  pinIdsOf,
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
  scheme: { items: { id: string; title: string }[] } | null = {
    items: paceWorld().items,
  },
): string {
  const client = new QueryClient();
  // the scheme the diff names lessons from (paceWorld's titles are the item ids)
  if (scheme)
    client.setQueryData(["scheme", IAL], { ...scheme, overrides: [] });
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

test("while the scheme loads, the diff waits for the lesson names instead of showing ids, and cannot be recorded yet", () => {
  // titles that differ from the ids, so an id on screen would show
  const titled = {
    items: paceWorld().items.map((i) => ({ ...i, title: `Topic ${i.id}` })),
  };
  const named = html(absencePreview(), {}, titled);
  expect(named).toContain("Topic c");
  expect(named).not.toContain("Loading the lesson names");
  const loading = html(absencePreview(), {}, null);
  const plan = loading.indexOf("Changes to IAL Business Unit 4");
  expect(loading.slice(plan)).toContain("Loading the lesson names...");
  expect(loading.slice(plan)).not.toContain("Before and after, by group");
  expect(loading.slice(plan)).not.toMatch(/c\d#\d/);
  expect(loading).toMatch(/<button[^>]*disabled=""[^>]*>Record and apply/);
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

/** A flow in one state, as `useChangeFlow` returns it. */
const flowOf = (over: Partial<ChangeFlow>): ChangeFlow => ({
  active: true,
  preview: undefined,
  shown: undefined,
  busy: false,
  saving: false,
  stale: false,
  blocked: false,
  error: null,
  reset: () => {},
  recompute: () => {},
  store: () => {},
  ...over,
});
const flowHtml = (flow: ChangeFlow, decideLater?: boolean) => {
  const client = new QueryClient();
  client.setQueryData(["scheme", IAL], {
    items: paceWorld().items,
    overrides: [],
  });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(ChangeFlowView, {
        flow,
        idle: "Fill in what happened to see what it would change.",
        onCancel: () => {},
        ...(decideLater === undefined ? {} : { decideLater }),
      }),
    ),
  );
};

test("the flow view says what it waits for, with a way out, until the preview is there", () => {
  const idle = flowHtml(flowOf({ active: false }));
  expect(idle).toContain("Fill in what happened to see what it would change.");
  expect(idle).toContain(">Cancel</button>");
  const waiting = flowHtml(flowOf({}));
  expect(waiting).toContain("Working out what it would change...");
  expect(waiting).toContain(">Cancel</button>");
  const failed = flowHtml(flowOf({ error: "A reason is needed." }));
  expect(failed).toContain('role="alert"');
  expect(failed).toContain("A reason is needed.");
  // once the preview is there, the panel's own three buttons are the way out
  const shown = flowHtml(flowOf({ shown: absencePreview() }));
  expect(shown).toContain("Record and apply");
  expect(shown.match(/>Cancel<\/button>/g)).toHaveLength(1);
});

test("a flow whose change is itself the decision hides Record, decide later; the others keep it", () => {
  const kept = flowHtml(flowOf({ shown: absencePreview() }));
  expect(kept).toContain("Record, decide later");
  const hidden = flowHtml(flowOf({ shown: absencePreview() }), false);
  expect(hidden).not.toContain("Record, decide later");
  expect(hidden).toContain("Record and apply");
  expect(hidden.match(/>Cancel<\/button>/g)).toHaveLength(1);
});

test("the sentence after a store says whether a plan changed", () => {
  expect(
    outcomeSentence("apply", { accepted: [{ planId: IAL, revisionId: "r2" }] }),
  ).toBe("The plan is updated.");
  expect(outcomeSentence("apply", { accepted: [] })).toBe(
    "No plan needed to change.",
  );
  expect(outcomeSentence("record-only", { accepted: [] })).toBe(
    "No plan is changed yet: the plan's notice lists the lessons that need a decision.",
  );
});

/** paceWorld with 13 1's lesson on 25 November cancelled, and her move of c3#1 onto it, as the preview answers it. */
function unhonouredMovePreview(): {
  change: PlanChange;
  preview: ChangePreviewData;
} {
  const change = moveChange({
    courseId: IAL,
    groupId: "13 1",
    lessonId: "c3#1",
    toSlotKey: "13 1|2026-11-25|2",
    pins: [],
  });
  const closed = {
    ...paceWorld(),
    slots: paceWorld().slots.map((s) =>
      s.key === "13 1|2026-11-25|2"
        ? { ...s, status: "cancelled" as const }
        : s,
    ),
  };
  const preview = previewChange({
    change,
    plans: [
      {
        planId: IAL,
        baseRevisionId: "r1",
        head: sequence(closed),
        inputsBefore: closed,
        inputsAfter: {
          ...closed,
          pins: change.kind === "decisions" ? (change.pins ?? []) : [],
        },
      },
    ],
  });
  return {
    change,
    preview: {
      ...preview,
      proposals: preview.proposals.map((p) => ({ ...p, candidateKey: "k1" })),
    },
  };
}

test("a preview where a pin of the change cannot be honoured cannot be applied, and says why", () => {
  const { change, preview } = unhonouredMovePreview();
  expect(preview.proposals[0]?.conflicts).toContainEqual(
    expect.objectContaining({
      kind: "pin-slot-unavailable",
      pinId: "move:13 1:c3#1",
    }),
  );
  expect(pinIdsOf(change)).toEqual(["move:13 1:c3#1"]);
  const sink = {
    isPending: false,
    error: null,
    reset: () => {},
    store: () => {},
  };
  const source = {
    data: preview,
    isPlaceholderData: false,
    isFetching: false,
    error: null,
    refetch: () => {},
  };
  const flow = changeFlowOf(true, source, sink, pinIdsOf(change));
  expect(flow.blocked).toBe(true);
  // the same preview for a change that does not add that pin is not blocked
  expect(changeFlowOf(true, source, sink, ["other"]).blocked).toBe(false);
  expect(changeFlowOf(true, source, sink).blocked).toBe(false);

  const out = flowHtml(flowOf({ shown: preview, blocked: true }));
  expect(out).toContain(PIN_BLOCKED);
  expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Record and apply/);
  expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Record, decide later/);
  const open = flowHtml(flowOf({ shown: preview }));
  expect(open).not.toContain(PIN_BLOCKED);
  expect(open).not.toMatch(/<button[^>]*disabled=""[^>]*>Record and apply/);
});
