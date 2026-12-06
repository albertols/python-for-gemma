import {
  type Checkpoint,
  type Conflict,
  draftId,
  type PlanDiffEntry,
  type PlanMetrics,
  type Proposal,
  type SpreadSummary,
  sequence,
} from "@planner/domain";
import { spreadWorld, syntheticScheme } from "@planner/fixtures";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import {
  changeSentence,
  changesByGroup,
  conflictSentence,
  heldBackLines,
  namesFrom,
  ProposalDiff,
  summaryRows,
  withExtraNames,
  withRevisionNames,
} from "./ProposalDiff.tsx";

const scheme = syntheticScheme("ial-business-u4");
const undated = {
  ...(scheme.find((i) => i.id === "a-ch2") as (typeof scheme)[number]),
  id: "a-mock",
  title: "Mock",
};
const names = namesFrom(
  [
    ...scheme,
    {
      ...undated,
      assessment: undated.assessment && { ...undated.assessment, date: null },
    },
  ],
  [],
);
const metrics = (
  placed: number,
  overflow: number,
  exam: boolean,
): PlanMetrics["perGroup"][string] => ({
  placed,
  extra: 0,
  spare: 4,
  revision: 7,
  overflow,
  lastContentDate: "2026-12-02",
  officialExam: exam ? { code: "WBS14 01", date: "2027-06-01" } : null,
});
const entry = (over: Partial<PlanDiffEntry>): PlanDiffEntry => ({
  groupId: "13 1",
  lessonId: "ch3#3",
  change: "moved",
  from: "13 1|2026-11-23|5",
  to: "13 1|2026-11-25|2",
  fromState: "planned",
  toState: "planned",
  hitByDisruption: false,
  slotGone: false,
  ...over,
});

test("every kind of conflict is one plain sentence naming the group and the lesson", () => {
  const cases: [Conflict, string][] = [
    [
      {
        kind: "assessment-no-slot",
        groupId: "13 3",
        itemId: "a-ch2",
        date: "2026-11-27",
      },
      '13 3: there is no lesson left for "20 mark" on 27 November 2026.',
    ],
    [
      { kind: "position-unknown", groupId: "13 1", lessonId: "ch9#1" },
      '13 1: the position names "ch9#1", which is not in the scheme, so nothing is planned for this group.',
    ],
    [
      {
        kind: "pin-lesson-unknown",
        pinId: "p1",
        groupId: "13 1",
        lessonId: "ch9#1",
        slotKey: null,
      },
      '13 1: a pin names "ch9#1", which is not in the scheme, so the pin is not used.',
    ],
    [
      {
        kind: "pin-frozen",
        pinId: "p1",
        groupId: "13 1",
        lessonId: "ch3#3",
        slotKey: "13 1|2026-11-25|2",
      },
      "13 1, Markets 3 of 4: This lesson is in the next two teaching days, so it stays where it is.",
    ],
    [
      {
        kind: "anchor-frozen",
        groupId: "13 5",
        itemId: "a-ch2",
        date: "2026-11-30",
        slotKey: "13 5|2026-11-27|4",
      },
      "13 5, 20 mark: This assessment is in the next two teaching days, so it stays where it is.",
    ],
    [
      {
        kind: "pin-slot-unavailable",
        pinId: "p1",
        groupId: "13 1",
        lessonId: "ch3#3",
        slotKey: "13 1|2026-11-23|5",
      },
      "13 1: Markets 3 of 4 is pinned to Monday 23 November, period 5, which has no lesson now.",
    ],
    [
      {
        kind: "swap-unavailable",
        groupId: "13 1",
        lessonId: "ch3#3",
        slotKey: "13 1|2026-11-23|5",
      },
      "13 1: Markets 3 of 4 cannot be taught in the cover lesson on Monday 23 November, period 5, because it is already taught, in the next two teaching days or not in the scheme. The lesson planned there stays, with cover.",
    ],
    [
      {
        kind: "homework-unavailable",
        groupId: "13 1",
        lessonId: "ch3#3",
        reason: "frozen",
      },
      "13 1, Markets 3 of 4: This lesson is in today or the next teaching day, so it stays where it is and is not set as homework.",
    ],
    [
      {
        kind: "homework-unavailable",
        groupId: "13 1",
        lessonId: "zz#9",
        reason: "unknown",
      },
      '13 1: homework names "zz#9", which is not in the scheme, so nothing is set as homework.',
    ],
    [
      { kind: "hold-lesson-unknown", holdId: "h1", lessonId: "zz#1" },
      'A hold names "zz#1", which is not in the scheme, so no lesson is held back.',
    ],
    [
      {
        kind: "not-after-missed",
        pinId: "p1",
        groupId: "13 1",
        lessonId: "ch3#3",
        date: "2026-11-24",
        plannedDate: "2026-11-25",
      },
      "13 1: Markets 3 of 4 should be taught by 24 November 2026 but is planned for 25 November 2026.",
    ],
    [
      {
        kind: "not-after-missed",
        pinId: "p1",
        groupId: "13 1",
        lessonId: "ch3#3",
        date: "2026-11-24",
        plannedDate: null,
      },
      "13 1: Markets 3 of 4 should be taught by 24 November 2026 but does not fit in the plan.",
    ],
    [
      {
        kind: "hl-prerequisite",
        groupId: "13 1",
        lessonId: "ch3#3",
        prerequisiteItemId: "ch2",
        finishesOn: "2026-12-01",
      },
      '13 1: Markets 3 of 4 needs "Supply" first, which finishes on 1 December 2026.',
    ],
  ];
  for (const [conflict, sentence] of cases)
    expect(conflictSentence(conflict, names)).toBe(sentence);
});

test("the two drafting conflicts in words", () => {
  const R4 = "13/A level/Report 4: Long";
  const linked = namesFrom(
    [
      {
        ...undated,
        id: "a4",
        title: "Assessment for Report 4",
        assessment: undated.assessment && {
          ...undated.assessment,
          date: null,
          forReport: R4,
        },
      },
    ],
    [],
  );
  expect(
    conflictSentence(
      {
        kind: "draft-no-lesson",
        groupId: "13 3",
        reportKey: R4,
        itemId: draftId("ial-business-u4", R4),
      },
      linked,
    ),
  ).toBe(
    "13 3: no lesson in Report 4's period for its assessment, so nothing is drafted.",
  );
  expect(
    conflictSentence(
      { kind: "report-gone", groupId: "13 1", itemId: "a4", reportKey: R4 },
      linked,
    ),
  ).toBe(
    '13 1: "Assessment for Report 4" is linked to Report 4: Long, which the calendar no longer has. Give it a date or link it again.',
  );
});

test("a lesson past the end of a known item is named by its title, and an undated assessment has no date", () => {
  expect(
    conflictSentence(
      { kind: "position-unknown", groupId: "13 1", lessonId: "ch3#5" },
      names,
    ),
  ).toBe(
    "13 1: the position names Markets lesson 5, but Markets has 4 lessons, so nothing is planned for this group.",
  );
  expect(
    conflictSentence(
      {
        kind: "pin-lesson-unknown",
        pinId: "p1",
        groupId: "13 1",
        lessonId: "ch3#5",
        slotKey: null,
      },
      names,
    ),
  ).toBe(
    "13 1: a pin names Markets lesson 5, but Markets has 4 lessons, so the pin is not used.",
  );
  // an undated assessment is dated today in the conflict; the sentence leaves the date out
  expect(
    conflictSentence(
      {
        kind: "assessment-no-slot",
        groupId: "13 3",
        itemId: "a-mock",
        date: "2026-11-20",
      },
      names,
    ),
  ).toBe('13 3: there is no lesson left for "Mock".');
});

const checkpoint = (
  id: string,
  kind: Checkpoint["kind"],
  date: string,
): Checkpoint => ({ id, kind, date, label: id, itemId: null });
const REVISION = checkpoint("cp:revision", "revision", "2027-05-18");
const EXAM = checkpoint("cp:exam:WBS14 01", "exam", "2027-06-01");
const BLOCK = checkpoint("cp:block:T1b", "block-end", "2026-12-22");

test("lessons that are never placed do not fit before revision, before the exam, or at all; never after the exam", () => {
  const after: PlanMetrics = {
    perGroup: { "11D": metrics(30, 2, false), "13 1": metrics(13, 1, true) },
  };
  const label = (checkpoints: Checkpoint[]) =>
    summaryRows(null, after, checkpoints)[3];
  expect(label([BLOCK, REVISION, EXAM])).toEqual({
    label: "Lessons that do not fit before revision",
    values: { "11D": "2", "13 1": "1" },
  });
  expect(label([BLOCK, EXAM])?.label).toBe(
    "Lessons that do not fit before the exam",
  );
  expect(label([BLOCK])?.label).toBe("Lessons that do not fit");
  expect(label([])?.label).toBe("Lessons that do not fit");
});

test("the summary has one row per measure, before and after", () => {
  const before: PlanMetrics = {
    perGroup: { "13 1": metrics(12, 1, true), "13 3": metrics(13, 0, true) },
  };
  const after: PlanMetrics = {
    perGroup: { "13 1": metrics(13, 0, true), "13 3": metrics(13, 0, true) },
  };
  expect(summaryRows(before, after, [BLOCK, REVISION, EXAM])).toEqual([
    { label: "Lessons placed", values: { "13 1": "12 → 13", "13 3": "13" } },
    { label: "Spare lessons", values: { "13 1": "4", "13 3": "4" } },
    {
      label: "Revision and exam practice",
      values: { "13 1": "7", "13 3": "7" },
    },
    {
      label: "Lessons that do not fit before revision",
      values: { "13 1": "1 → 0", "13 3": "0" },
    },
    {
      label: "Last content lesson",
      values: { "13 1": "2 December 2026", "13 3": "2 December 2026" },
    },
    {
      label: "Official exam",
      values: {
        "13 1": "WBS14 01 on 1 June 2027",
        "13 3": "WBS14 01 on 1 June 2027",
      },
    },
  ]);
  const first = summaryRows(null, {
    perGroup: { "11D": metrics(30, 2, false) },
  });
  expect(first[5]).toEqual({
    label: "Official exam",
    values: { "11D": "None" },
  });
});

test("the lessons that do not fit are listed by name under the table, per group", () => {
  const proposal = noChanges();
  proposal.after = {
    perGroup: { "13 1": metrics(13, 0, true), "13 3": metrics(12, 2, true) },
  };
  proposal.candidate = {
    ...proposal.candidate,
    checkpoints: [BLOCK, REVISION, EXAM],
    placements: [
      {
        groupId: "13 3",
        lessonId: "ch3#3",
        slotKey: "13 3|2027-05-13|5",
        state: "planned",
        pinned: false,
        mergedInto: null,
        viaCover: false,
      },
    ],
    overflow: [
      // ch3#3 was short at the block end but is placed later: it fits
      { checkpointId: "cp:block:T1b", groupId: "13 3", lessonIds: ["ch3#3"] },
      {
        checkpointId: "cp:revision",
        groupId: "13 3",
        lessonIds: ["ch4#1", "ch4#2"],
      },
    ],
  };
  const out = renderToStaticMarkup(
    createElement(ProposalDiff, { proposal, names }),
  ).replace(/<!-- -->/g, "");
  expect(out).toContain(
    '<section aria-label="Lessons that do not fit before revision"',
  );
  expect(out).toContain("<li>13 3: Prices 1 of 2, Prices 2 of 2</li>");
  expect(out).not.toContain("13 3: Markets 3 of 4");
  expect(out).not.toContain("<li>13 1:");
  // nothing to list: no section
  const fits = renderToStaticMarkup(
    createElement(ProposalDiff, { proposal: noChanges(), names }),
  );
  expect(fits).not.toContain('aria-label="Lessons that do not fit');
});

test("lessons hit by a change come first across all groups, then the rest by group", () => {
  const entries = [
    entry({ groupId: "13 1", lessonId: "ch3#4" }),
    entry({ groupId: "13 3", lessonId: "ch3#3", hitByDisruption: true }),
    entry({ groupId: "13 1", lessonId: "ch3#3" }),
  ];
  const { hit, byGroup } = changesByGroup({ entries, changedByGroup: {} });
  expect(hit.map((e) => `${e.groupId} ${e.lessonId}`)).toEqual(["13 3 ch3#3"]);
  expect(
    byGroup.map((g) => [g.groupId, g.entries.map((e) => e.lessonId)]),
  ).toEqual([["13 1", ["ch3#4", "ch3#3"]]]);
});

test("a lesson whose slot no longer exists says so", () => {
  expect(
    changeSentence(entry({ hitByDisruption: true, slotGone: true }), names),
  ).toBe(
    "Markets 3 of 4: its lesson slot no longer exists. Monday 23 November, period 5 → Wednesday 25 November, period 2",
  );
});

test("a half-done lesson is a correction that says where it carries on", () => {
  expect(
    changeSentence(
      entry({ change: "correction", fromState: "assumed", toState: "half" }),
      names,
    ),
  ).toBe(
    "Markets 3 of 4: half done on Monday 23 November, period 5, carries on Wednesday 25 November, period 2",
  );
});

test("a skipped lesson is a correction, and a changed answer says what it was and is now", () => {
  expect(
    changeSentence(
      entry({
        change: "correction",
        fromState: "assumed",
        toState: "skipped",
      }),
      names,
    ),
  ).toBe(
    "Markets 3 of 4: did not happen on Monday 23 November, period 5, now Wednesday 25 November, period 2",
  );
  expect(
    changeSentence(
      entry({
        change: "correction",
        fromState: "skipped",
        toState: "taught",
        to: null,
      }),
      names,
    ),
  ).toBe(
    "Markets 3 of 4: Monday 23 November, period 5, Not finished: teach it again → Taught",
  );
});

test("the dialog lists the hit lessons first under their own heading, with the group", () => {
  const proposal = noChanges();
  proposal.diff = {
    entries: [
      entry({ groupId: "13 3", hitByDisruption: true, slotGone: true }),
    ],
    changedByGroup: { "13 3": 1 },
  };
  const out = renderToStaticMarkup(
    createElement(ProposalDiff, { proposal, names }),
  );
  expect(out).toContain('aria-label="Lessons that lost their slot"');
  expect(out).toContain(
    "<li>13 3, Markets 3 of 4: its lesson slot no longer exists.",
  );
  expect(out.indexOf("Lessons that lost their slot")).toBeLessThan(
    out.indexOf("Changes for 13 1"),
  );
});

test("a change gives the old and the new date", () => {
  expect(changeSentence(entry({ hitByDisruption: true }), names)).toBe(
    "Markets 3 of 4: its lesson was cancelled. Monday 23 November, period 5 → Wednesday 25 November, period 2",
  );
  expect(changeSentence(entry({ change: "added", from: null }), names)).toBe(
    "Markets 3 of 4: new, Wednesday 25 November, period 2",
  );
  expect(changeSentence(entry({ change: "removed", to: null }), names)).toBe(
    "Markets 3 of 4: Monday 23 November, period 5 → does not fit",
  );
});

const R4 = "13/A level/Report 4: Long";
const draftEntry = (
  over: Partial<PlanDiffEntry>,
  draft: NonNullable<PlanDiffEntry["draft"]> = {
    title: "Assessment for Report 4",
    reason: "7 days before Report 4 (12 Mar)",
    replacedBy: null,
  },
): PlanDiffEntry =>
  entry({
    groupId: "13 1",
    lessonId: draftId("ial-business-u4", R4),
    draft,
    ...over,
  });

test("a draft in the proposal: new, moved, no longer drafted, now yours", () => {
  expect(
    changeSentence(
      draftEntry({
        change: "added",
        from: null,
        fromState: null,
        to: "13 1|2027-03-05|6",
      }),
      names,
    ),
  ).toBe(
    "Assessment for Report 4: new, Friday 5 March, period 6: 7 days before Report 4 (12 Mar)",
  );
  expect(
    changeSentence(
      draftEntry({ from: "13 1|2027-03-03|2", to: "13 1|2027-03-05|6" }),
      names,
    ),
  ).toBe(
    "Assessment for Report 4: moved, Wednesday 3 March, period 2 → Friday 5 March, period 6",
  );
  expect(
    changeSentence(
      draftEntry({ change: "removed", from: "13 1|2027-03-05|6", to: null }),
      names,
    ),
  ).toBe("Assessment for Report 4: no longer drafted");
  expect(
    changeSentence(
      draftEntry(
        { change: "state", from: "13 1|2027-03-05|6", to: "13 1|2027-03-05|6" },
        {
          title: "Assessment for Report 4",
          reason: "7 days before Report 4 (12 Mar)",
          replacedBy: "a4",
        },
      ),
      names,
    ),
  ).toBe("Assessment for Report 4: now yours");
});

test("a lesson that lost a cover slot says what her absence did, never that it was cancelled", () => {
  const hit = { hitByDisruption: true };
  expect(changeSentence(entry({ ...hit, cover: "lost" }), names)).toBe(
    "Markets 3 of 4: marked lost while you were away. Monday 23 November, period 5 → Wednesday 25 November, period 2",
  );
  expect(changeSentence(entry({ ...hit, cover: "swap" }), names)).toBe(
    "Markets 3 of 4: moved to make room for the lesson swapped in. Monday 23 November, period 5 → Wednesday 25 November, period 2",
  );
  expect(changeSentence(entry({ ...hit, cover: "kept" }), names)).toBe(
    "Markets 3 of 4: its lesson had cover, and the plan moves it on. Monday 23 November, period 5 → Wednesday 25 November, period 2",
  );
  // a cancelled slot keeps its own words
  expect(changeSentence(entry(hit), names)).toContain(
    "its lesson was cancelled.",
  );
});

test("a lesson kept as cover work stays where it is and says so", () => {
  expect(
    changeSentence(
      entry({
        change: "cover-work",
        from: "13 3|2026-11-23|5",
        to: "13 3|2026-11-23|5",
        fromState: "planned",
        toState: "planned",
      }),
      names,
    ),
  ).toBe(
    "Markets 3 of 4: Monday 23 November, period 5, now taught as cover work",
  );
});

test("a draft that was in the lost slot says so, and still names the draft", () => {
  expect(
    changeSentence(
      draftEntry({
        from: "13 1|2027-03-03|2",
        to: "13 1|2027-03-05|6",
        hitByDisruption: true,
      }),
      names,
    ),
  ).toBe(
    "Assessment for Report 4: its lesson was cancelled, so it moved, Wednesday 3 March, period 2 → Friday 5 March, period 6",
  );
});

test("a draft whose covers changed is a line of its own, in the scheme's words", () => {
  const scheme2 = namesFrom(
    [
      ...scheme,
      ...["c33", "c34", "c35", "c36"].map((id, n) => ({
        ...(scheme[0] as (typeof scheme)[number]),
        id,
        title: `Chapter ${33 + n}`,
      })),
    ],
    [],
  );
  const covers = (after: string[]) =>
    draftEntry(
      {
        change: "covers",
        from: "13 1|2027-03-05|6",
        to: "13 1|2027-03-05|6",
      },
      {
        title: "Assessment for Report 4",
        reason: "7 days before Report 4 (12 Mar)",
        replacedBy: null,
        covers: { before: ["c33", "c34"], after },
      },
    );
  expect(changeSentence(covers(["c33", "c34", "c35", "c36"]), scheme2)).toBe(
    "Assessment for Report 4: now covers Chapter 33 to Chapter 36 (4 topics)",
  );
  expect(changeSentence(covers(["c36"]), scheme2)).toBe(
    "Assessment for Report 4: now covers Chapter 36",
  );
  expect(changeSentence(covers([]), scheme2)).toBe(
    "Assessment for Report 4: now covers nothing yet",
  );
});

test("her own item linked to a report that has no lesson gets its own sentence, with no period in it", () => {
  const linked = namesFrom(
    [
      {
        ...undated,
        id: "a4",
        title: "Assessment for Report 4",
        assessment: undated.assessment && {
          ...undated.assessment,
          date: null,
          forReport: R4,
        },
      },
    ],
    [],
  );
  const sentence = conflictSentence(
    { kind: "draft-no-lesson", groupId: "13 1", reportKey: R4, itemId: "a4" },
    linked,
  );
  expect(sentence).toBe(
    '13 1: no lesson to put "Assessment for Report 4" in for Report 4, so it is not placed.',
  );
  expect(sentence).not.toContain("period");
});

function noChanges(): Proposal {
  return {
    planId: "ial-business-u4",
    baseRevisionId: null,
    label: "First plan",
    candidate: {
      courseId: "ial-business-u4",
      today: "2026-11-20",
      placements: [],
      assessments: [],
      checkpoints: [],
      overflow: [],
      absorbed: [],
      conflicts: [],
    },
    diff: { entries: [], changedByGroup: { "13 1": 0 } },
    before: null,
    after: { perGroup: { "13 1": metrics(13, 0, true) } },
    conflicts: [],
  };
}

test("a proposal with no conflicts and no changes says so", () => {
  const out = renderToStaticMarkup(
    createElement(ProposalDiff, { proposal: noChanges(), names }),
  );
  expect(out).toContain("No conflicts.");
  expect(out).toContain("Nothing moves for 13 1.");
});

test("the summary counts spare lessons and revision lessons in rows of their own", () => {
  const rows = summaryRows(
    {
      perGroup: { "13 1": { ...metrics(13, 0, true), spare: 9, revision: 0 } },
    },
    {
      perGroup: { "13 1": { ...metrics(13, 0, true), spare: 2, revision: 7 } },
    },
  );
  expect(rows.slice(1, 3)).toEqual([
    { label: "Spare lessons", values: { "13 1": "9 → 2" } },
    { label: "Revision and exam practice", values: { "13 1": "0 → 7" } },
  ]);
});

test("a lesson of the revision block is named Revision and exam practice; another spare lesson stays Spare lesson", () => {
  const candidate = {
    placements: [
      {
        groupId: "13 1",
        lessonId: "flex:13 1:cp:revision#3",
        slotKey: "13 1|2027-05-24|5",
        state: "planned" as const,
        pinned: false,
        mergedInto: null,
        viaCover: false,
        purpose: "revision" as const,
      },
    ],
  };
  const named = withRevisionNames(names, candidate);
  expect(named.lesson("13 1", "flex:13 1:cp:revision#3")).toBe(
    "Revision and exam practice",
  );
  expect(named.lesson("13 1", "flex:13 1:cp:revision#1")).toBe("Spare lesson");
  expect(named.lesson("13 3", "flex:13 3:cp:revision#3")).toBe("Spare lesson");
  expect(named.lesson("13 1", "ch3#3")).toBe("Markets 3 of 4");
});

// ---- extra lessons (M2c) ----

const spread = spreadWorld();
const topics = namesFrom(spread.items, []);
const spreadPlan = sequence(spread);

test("an extra in the proposal: new, moved and removed", () => {
  expect(
    changeSentence(
      entry({
        lessonId: "x:c28#1",
        change: "added",
        from: null,
        to: "13 1|2027-02-01|5",
        extra: { n: 1, of: 2, reason: "applies two invented models" },
      }),
      topics,
    ),
  ).toBe(
    "Topic 28 — extra lesson 1 of 2: new, Monday 1 February, period 5: applies two invented models",
  );
  expect(
    changeSentence(
      entry({
        lessonId: "x:c34#1",
        change: "removed",
        from: "13 3|2027-05-11|5",
        to: null,
        extra: { n: 1, of: 1, reason: "applies the invented mix" },
      }),
      topics,
    ),
  ).toBe("Topic 34 — extra lesson 1 of 1: removed");
  expect(
    changeSentence(
      entry({
        lessonId: "x:c28#2",
        change: "moved",
        from: "13 1|2027-02-01|5",
        to: "13 1|2027-02-03|2",
        extra: { n: 2, of: 2, reason: "applies two invented models" },
      }),
      topics,
    ),
  ).toBe(
    "Topic 28 — extra lesson 2 of 2: moved, Monday 1 February, period 5 → Wednesday 3 February, period 2",
  );
});

test("an extra that lost its slot, or whose answer changed, says so like a lesson does", () => {
  const extra = { n: 1, of: 2, reason: "applies two invented models" };
  expect(
    changeSentence(
      entry({
        lessonId: "x:c28#1",
        change: "removed",
        from: "13 1|2027-02-01|5",
        to: null,
        slotGone: true,
        extra,
      }),
      topics,
    ),
  ).toBe(
    "Topic 28 — extra lesson 1 of 2: its lesson slot no longer exists. removed",
  );
  expect(
    changeSentence(
      entry({
        lessonId: "x:c28#1",
        change: "state",
        from: "13 1|2027-02-01|5",
        to: "13 1|2027-02-01|5",
        fromState: "planned",
        toState: "skipped",
        extra,
      }),
      topics,
    ),
  ).toBe(
    "Topic 28 — extra lesson 1 of 2: Monday 1 February, period 5, Planned → Not finished: teach it again",
  );
});

test("names: an extra is its item's extra lesson, an official exam's x: id is left as it is", () => {
  expect(topics.lesson("13 1", "x:c28#1")).toBe("Topic 28 — extra lesson 1");
  expect(topics.lesson("13 1", "x:WBS14")).toBe("x:WBS14");
  expect(topics.lesson("13 1", "x:c28#0")).toBe("x:c28#0");
  // an extra is never "past the end" of its item
  expect(topics.pastTheEnd("13 1", "x:c28#9")).toBeNull();
  expect(topics.pastTheEnd("13 1", "c28#9")).toMatch(/Topic 28 lesson 9/);
});

test("withExtraNames: an extra's 'of' and her own lessons' total come from the plan's extras", () => {
  const named = withExtraNames(topics, spreadPlan);
  expect(named.lesson("13 1", "x:c28#2")).toBe(
    "Topic 28 — extra lesson 2 of 2",
  );
  expect(named.lesson("13 1", "x:c28#1")).toBe(
    "Topic 28 — extra lesson 1 of 2",
  );
  // Topic 28 has 2 extra lessons: her own lessons count them, as the board does
  const own = spread.items.find((i) => i.id === "c28")?.lessons ?? 0;
  expect(named.lesson("13 1", "c28#1")).toBe(`Topic 28 1 of ${own + 2}`);
  // an item with no extras is named as before, and a spare lesson too
  expect(named.lesson("13 1", "c1#1")).toBe(topics.lesson("13 1", "c1#1"));
  expect(named.lesson("13 1", "flex:13 1:cp:revision#1")).toBe("Spare lesson");
  // the revision block's name still wins when both are applied
  const both = withRevisionNames(named, spreadPlan);
  expect(both.lesson("13 1", "x:c28#1")).toBe("Topic 28 — extra lesson 1 of 2");
});

const SUMMARY: SpreadSummary = {
  buffer: 2,
  budget: 3,
  given: [],
  heldBack: [
    {
      itemId: "c29",
      count: 2,
      guard: { kind: "assessment", label: "Assessment 30", date: "2027-02-12" },
      groupIds: ["13 1", "13 3", "13 5"],
    },
  ],
  belowBuffer: [{ groupId: "13 3", spares: 1 }],
};

test("the proposal lists held-back extras and the buffer warning, in that order", () => {
  expect(heldBackLines(SUMMARY, topics)).toEqual([
    '2 extra lessons held back for Topic 29: they would make the assessment "Assessment 30" late for 13 1, 13 3 and 13 5.',
    "13 3 has 1 spare lesson left, below your buffer of 2: extra lessons already started are kept.",
  ]);
  expect(heldBackLines(null, topics)).toEqual([]);
  expect(
    heldBackLines({ ...SUMMARY, heldBack: [], belowBuffer: [] }, topics),
  ).toEqual([]);
});

test("the dialog lists the held-back extras and the buffer warning under their own heading", () => {
  const after = metrics(10, 0, false);
  const proposal = {
    before: null,
    after: { perGroup: { "13 1": after } },
    candidate: { ...spreadPlan, spread: SUMMARY, checkpoints: [] },
    conflicts: [],
    diff: { entries: [] },
  } as unknown as Proposal;
  const html = renderToStaticMarkup(
    createElement(ProposalDiff, { proposal, names: topics }),
  );
  expect(html).toContain("Extra lessons");
  expect(html).toContain("2 extra lessons held back for Topic 29");
  expect(html).toContain(
    "13 3 has 1 spare lesson left, below your buffer of 2",
  );
  // a plan with no summary adds no section
  const plain = renderToStaticMarkup(
    createElement(ProposalDiff, {
      proposal: {
        ...proposal,
        candidate: { ...proposal.candidate, spread: null },
      } as Proposal,
      names: topics,
    }),
  );
  expect(plain).not.toContain("Extra lessons");
});
