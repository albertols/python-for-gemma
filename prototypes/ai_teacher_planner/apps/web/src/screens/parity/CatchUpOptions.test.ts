import {
  type CatchUpOption,
  catchUpOptions,
  type Disruption,
  sequence,
} from "@planner/domain";
import { SEED_TIMETABLE, shortWorld, withDisruptions } from "@planner/fixtures";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { CatchUpOptionData } from "../../api/queries.ts";
import {
  catchUpOutcome,
  levelSentence,
  OptionCard,
  shortSentence,
} from "./CatchUpOptions.tsx";

/** 13 3's options before a1 in shortWorld after it loses 17 November, period 5, as the options route sends them. */
function options(): CatchUpOptionData[] {
  const world = shortWorld();
  const closure: Disruption = {
    id: "closure",
    scope: { kind: "group", groupId: "13 3" },
    from: "2026-11-17",
    to: "2026-11-17",
    periods: [5],
    effect: "cancelled",
    reason: "Closure",
    source: "teacher",
  };
  return catchUpOptions({
    planId: world.courseId,
    baseRevisionId: "r1",
    head: sequence(world),
    inputs: withDisruptions(world, [closure]),
    timetable: SEED_TIMETABLE,
    groupId: "13 3",
    checkpointId: "cp:a1",
  }).map((o: CatchUpOption) => ({
    ...o,
    proposal: o.proposal && { ...o.proposal, candidateKey: "k" },
  }));
}

const card = (option: CatchUpOptionData) =>
  renderToStaticMarkup(
    createElement(OptionCard, {
      option,
      previewing: false,
      disabled: false,
      onPreview: () => {},
    }),
  );

test("lessons short before and after, and the day the group is level again", () => {
  expect(shortSentence({ change: null, shortBefore: 1, shortAfter: 1 })).toBe(
    "1 lesson short now",
  );
  expect(
    shortSentence({
      change: { kind: "decisions", courseId: "c" },
      shortBefore: 2,
      shortAfter: 1,
    }),
  ).toBe("2 lessons short now, 1 with this option");
  expect(levelSentence({ levelAgainOn: null })).toBeNull();
  expect(levelSentence({ levelAgainOn: "2026-12-17" })).toBe(
    "Level again on Thursday 17 December 2026",
  );
});

test("an option with a change says what it changes, before and after, and has a Preview named after it", () => {
  const all = options();
  const changing = all.filter((o) => o.change !== null);
  expect(changing.length).toBeGreaterThan(0);
  for (const o of changing) {
    const html = card(o);
    expect(html).toContain(o.title);
    expect(html).toContain(o.detail);
    expect(html).toContain(shortSentence(o));
    expect(html).toContain(`aria-label="Preview: ${o.title}"`);
    expect(html).not.toContain("Nothing to do");
  }
});

test("an option with nothing to change says Nothing to do and why, and has no Preview", () => {
  const wait = options().find((o) => o.kind === "wait");
  if (!wait) throw new Error("no wait option");
  expect(wait.change).toBeNull();
  const html = card(wait);
  expect(html).toContain("Nothing to do.");
  expect(html).toContain(wait.detail);
  expect(html).not.toContain("Preview");
});

test("after a store: applied says the plan is updated; deciding later says the choice is stored and no plan changed", () => {
  expect(catchUpOutcome("apply", { accepted: [{} as never] })).toBe(
    "The plan is updated.",
  );
  expect(catchUpOutcome("record-only", { accepted: [] })).toBe(
    "Your choice is stored. No plan is changed yet: the plan shows as out of date until you accept a new one.",
  );
});
