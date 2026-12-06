import fs from "node:fs";
import { afterAll, describe, expect, test } from "vitest";
import { seededRepos } from "../test-support.ts";
import { acceptPlan } from "./accept-plan.ts";
import { assessmentCalendar, recordSitting } from "./assessment-calendar.ts";
import { checkInWeeks, recordCheckIn } from "./check-in.ts";
import { placementsIn } from "./placements.ts";
import { savePositions } from "./positions.ts";
import { planStatus, proposePlan } from "./propose-plan.ts";
import { saveScheme } from "./scheme.ts";

const COURSE = "ial-business-u4";
const TODAY = "2026-11-20";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
const planned = async () => {
  const s = await seededRepos("m2-planned");
  dirs.push(s.dataDir);
  return s;
};
/** The slot a lesson of the head is on: her spare-lesson edits are keyed by it. */
const slotOfHead = (
  repos: Awaited<ReturnType<typeof planned>>["repos"],
  lessonId: string,
): string => {
  const p = repos.plans
    .head(COURSE)
    ?.snapshot.placements.find((x) => x.lessonId === lessonId);
  if (!p?.slotKey) throw new Error(`${lessonId} has no slot`);
  return p.slotKey;
};
/** What the board shows for one lesson on one day. */
const shown = (
  repos: Awaited<ReturnType<typeof planned>>["repos"],
  groupId: string,
  lessonId: string,
  date: string,
) =>
  placementsIn(repos, date, date, TODAY).placements.find(
    (p) => p.groupId === groupId && p.lessonId === lessonId,
  )?.state;

test("a group's whole week is confirmed with one answer per lesson, and the week leaves the check-in", async () => {
  const { repos, packs } = await planned();
  const [first] = checkInWeeks(repos, packs, TODAY);
  expect(first?.weekOf).toBe("2026-10-26");
  const mine = (first?.lessons ?? []).filter((l) => l.groupId === "13 1");
  expect(mine.length).toBeGreaterThan(0);
  const done = recordCheckIn(
    repos,
    packs,
    TODAY,
    mine.map((l) => ({
      groupId: l.groupId,
      lessonId: l.lessonId,
      outcome: "taught" as const,
      note: null,
    })),
  );
  expect(done).toEqual({ written: mine.length, outOfDate: [] });
  const after = checkInWeeks(repos, packs, TODAY)[0];
  expect(after?.weekOf).toBe("2026-10-26");
  expect(after?.lessons.some((l) => l.groupId === "13 1")).toBe(false);
  expect(after?.lessons.some((l) => l.groupId === "13 3")).toBe(true);
  for (const l of mine)
    expect(shown(repos, l.groupId, l.lessonId, l.date)).toBe("taught");
});

test("a changed answer is the latest log entry: the board and the next plan use it, on the same day too", async () => {
  const { repos, packs } = await planned();
  const lesson = checkInWeeks(repos, packs, TODAY)[0]?.lessons.find(
    (l) => l.groupId === "13 1",
  );
  if (!lesson) throw new Error("13 1 has a lesson to check in");
  const { groupId, lessonId, slotKey, date } = lesson;
  const answer = (outcome: "taught" | "skipped", recordedOn = TODAY) =>
    repos.facts.append([
      { groupId, lessonId, slotKey, outcome, recordedOn, note: null },
    ]);

  // she confirms it, then says "actually that one was skipped", the same day
  answer("taught");
  answer("skipped");
  expect(shown(repos, groupId, lessonId, date)).toBe("skipped");
  const plannedAgain = (state: string) =>
    proposePlan(repos, packs, COURSE, TODAY).candidate.placements.filter(
      (p) =>
        p.groupId === groupId && p.lessonId === lessonId && p.state === state,
    );
  expect(plannedAgain("skipped")).toHaveLength(1);
  expect(plannedAgain("taught")).toHaveLength(0);
  // a skipped lesson is taught again: it has a new planned slot
  expect(plannedAgain("planned").length).toBeGreaterThan(0);

  // the plan with the skip is accepted: the skip is now in the head's history
  const accepted = proposePlan(repos, packs, COURSE, TODAY);
  acceptPlan(
    repos,
    packs,
    COURSE,
    TODAY,
    {
      baseRevisionId: accepted.baseRevisionId,
      candidateKey: accepted.candidateKey,
    },
    { id: "r:with-skip", createdAt: "2026-11-20T09:00:00Z" },
  );
  expect(repos.plans.head(COURSE)?.snapshot.placements).toContainEqual(
    expect.objectContaining({ groupId, lessonId, slotKey, state: "skipped" }),
  );

  // later she changes her mind: it was taught after all. The newer entry wins
  // over the state the head carries, on the board and in the next proposal
  answer("taught", "2026-11-23");
  expect(shown(repos, groupId, lessonId, date)).toBe("taught");
  const next = proposePlan(repos, packs, COURSE, "2026-11-23");
  const mineNow = next.candidate.placements.filter(
    (p) => p.groupId === groupId && p.lessonId === lessonId,
  );
  expect(mineNow.find((p) => p.slotKey === slotKey)?.state).toBe("taught");
  expect(mineNow.some((p) => p.state === "planned")).toBe(false);
  expect(next.diff.entries).toContainEqual(
    expect.objectContaining({
      groupId,
      lessonId,
      change: "correction",
      toState: "taught",
    }),
  );
  // and the plan on hand is no longer up to date: there is something to accept
  expect(planStatus(repos, packs, COURSE, "2026-11-23").upToDate).toBe(false);
});

test("a back-dated answer written later still wins on the board", async () => {
  const { repos, packs } = await planned();
  const lesson = checkInWeeks(repos, packs, TODAY)[0]?.lessons.find(
    (l) => l.groupId === "13 1",
  );
  if (!lesson) throw new Error("13 1 has a lesson to check in");
  const { groupId, lessonId, slotKey, date } = lesson;
  repos.facts.append([
    {
      groupId,
      lessonId,
      slotKey,
      outcome: "taught",
      recordedOn: TODAY,
      note: null,
    },
    {
      groupId,
      lessonId,
      slotKey,
      outcome: "skipped",
      recordedOn: "2026-10-30",
      note: null,
    },
  ]);
  expect(shown(repos, groupId, lessonId, date)).toBe("skipped");
});

test("the check-in names each lesson by its number, so the halves of a double differ", async () => {
  const { repos, packs } = await planned();
  const double = checkInWeeks(repos, packs, TODAY)
    .flatMap((w) => w.lessons)
    .filter((l) => l.groupId === "13 3" && l.date === "2026-11-12");
  expect(double).toHaveLength(2);
  expect(new Set(double.map((l) => l.lessonId)).size).toBe(2);
  expect(double.map((l) => [l.index, l.of])).toEqual(
    double.map((l) => [Number(l.lessonId.split("#")[1]), 4]),
  );
  expect(double.map((l) => l.slotKey.split("|")[2])).toEqual(
    [...double.map((l) => l.slotKey.split("|")[2])].sort(),
  );
});

test("a past spare lesson she edited is in the check-in, one she did not edit is not", async () => {
  const { repos, packs } = await planned();
  const today = "2026-12-09";
  const spare = () =>
    checkInWeeks(repos, packs, today)
      .flatMap((w) => w.lessons)
      .filter((l) => l.lessonId.startsWith("flex:"))
      .map((l) => [l.lessonId, l.title, l.date]);
  // nothing edited: every past spare lesson is dropped by a new plan, so none is asked about
  expect(spare()).toEqual([]);
  repos.decisions.replace(COURSE, "flexEdits", [
    {
      slotKey: slotOfHead(repos, "flex:13 1:cp:a-ch3#1"),
      title: "Past paper",
      purpose: "exam-practice",
    },
  ]);
  expect(spare()).toEqual([
    ["flex:13 1:cp:a-ch3#1", "Past paper", "2026-12-04"],
  ]);
});

test("a past revision lesson she edited is asked about as Revision and exam practice, unless she renamed it", async () => {
  const { repos, packs } = await planned();
  const block = (repos.plans.head(COURSE)?.snapshot.placements ?? [])
    .filter((p) => p.groupId === "13 1" && p.purpose === "revision")
    .map((p) => ({
      id: p.lessonId,
      slotKey: p.slotKey ?? "",
      date: (p.slotKey ?? "").split("|")[1],
    }))
    .sort((a, b) => ((a.date ?? "") < (b.date ?? "") ? -1 : 1));
  const [first, second] = block;
  if (!first?.date || !second?.date) throw new Error("no revision block");
  repos.decisions.replace(COURSE, "flexEdits", [
    { slotKey: first.slotKey, title: null, purpose: "exam-practice" },
    { slotKey: second.slotKey, title: "Mock paper 1", purpose: null },
  ]);
  const today = "2027-07-31";
  const asked = checkInWeeks(repos, packs, today)
    .flatMap((w) => w.lessons)
    .filter((l) => l.lessonId.startsWith("flex:"))
    .map((l) => [l.lessonId, l.title]);
  expect(asked).toEqual([
    [first.id, "Revision and exam practice"],
    [second.id, "Mock paper 1"],
  ]);
});

describe("her assessments in the check-in (M6, Task 6.4)", () => {
  // On Monday 30 November a-ch2 has passed for 13 1 and 13 5 (27 Nov) and not
  // for 13 3 (1 Dec).
  const MONDAY = "2026-11-30";
  const assessments = (
    repos: Awaited<ReturnType<typeof planned>>["repos"],
    packs: Awaited<ReturnType<typeof planned>>["packs"],
    today = MONDAY,
  ) =>
    checkInWeeks(repos, packs, today)
      .flatMap((w) => w.lessons)
      .filter((l) => l.kind === "assessment")
      .map((l) => [l.groupId, l.lessonId, l.date, l.title]);

  test("the check-in asks about an assessment whose slot has passed", async () => {
    const { repos, packs } = await planned();
    // by date, then period: 13 5 sits it in period 4, 13 1 in period 6
    expect(assessments(repos, packs)).toEqual([
      ["13 5", "a-ch2", "2026-11-27", "20 mark"],
      ["13 1", "a-ch2", "2026-11-27", "20 mark"],
    ]);
    // not before its day
    expect(assessments(repos, packs, "2026-11-27")).toEqual([]);
  });

  test("Sat and Not sat are stored as sittings, and the assessment leaves the check-in", async () => {
    const { repos, packs } = await planned();
    const done = recordCheckIn(repos, packs, MONDAY, [
      { groupId: "13 1", lessonId: "a-ch2", outcome: "taught", note: null },
      { groupId: "13 5", lessonId: "a-ch2", outcome: "skipped", note: null },
    ]);
    expect(done).toEqual({ written: 2, outOfDate: [] });
    expect(
      repos.sittings
        .list(COURSE)
        .map((s) => [s.itemId, s.groupId, s.sat, s.recordedOn]),
    ).toEqual([
      ["a-ch2", "13 1", true, MONDAY],
      ["a-ch2", "13 5", false, MONDAY],
    ]);
    // the lesson log holds lessons only
    expect(
      repos.facts.log(["13 1", "13 5"]).filter((e) => e.lessonId === "a-ch2"),
    ).toEqual([]);
    expect(assessments(repos, packs)).toEqual([]);
  });

  test("an assessment is sat or not sat, with no note", async () => {
    const { repos, packs } = await planned();
    for (const entry of [
      {
        groupId: "13 1",
        lessonId: "a-ch2",
        outcome: "half" as const,
        note: null,
      },
      {
        groupId: "13 1",
        lessonId: "a-ch2",
        outcome: "taught" as const,
        note: "Fire drill",
      },
    ])
      expect(() => recordCheckIn(repos, packs, MONDAY, [entry])).toThrow(
        "Nothing was saved from this check-in.",
      );
    expect(repos.sittings.list(COURSE)).toEqual([]);
  });
});

test("an assessment whose lesson was cancelled after its day is asked about as missed, not assumed (M6 fix)", async () => {
  const { repos, packs } = await planned();
  const today = "2026-12-14";
  const a3 = () =>
    checkInWeeks(repos, packs, today)
      .flatMap((w) => w.lessons)
      .find(
        (l) =>
          l.kind === "assessment" &&
          l.groupId === "13 1" &&
          l.lessonId === "a-ch3",
      );
  expect(a3()).toBeDefined();
  expect(a3()?.missed).toBeUndefined();
  // 13 1's lesson with a-ch3 in it (11 Dec) is cancelled after the day
  repos.disruptions.add([
    {
      id: "d:fire",
      batchId: "b:fire",
      createdAt: "2026-12-14T08:00:00.000Z",
      scope: { kind: "group", groupId: "13 1" },
      from: "2026-12-11",
      to: "2026-12-11",
      periods: null,
      effect: "cancelled",
      reason: "Fire drill",
      source: "teacher",
    },
  ]);
  expect(a3()).toMatchObject({ slotKey: "13 1|2026-12-11|6", missed: true });
});

describe("an undated assessment behind her position (M6 gate fix: her 11D plan)", () => {
  /** m2-planned with an undated whole-lesson "Exam practice" between ch2 and a-ch2, and every group standing at ch3#2 on 20 Nov. */
  const behind = async () => {
    const s = await planned();
    const items = s.repos.scheme.items(COURSE);
    const ach2 = items.find((i) => i.id === "a-ch2");
    if (!ach2?.assessment) throw new Error("no a-ch2");
    saveScheme(
      s.repos,
      s.packs,
      COURSE,
      [
        ...items,
        {
          ...ach2,
          id: "a-practice",
          order: 2.5,
          title: "Exam practice",
          assessment: { ...ach2.assessment, date: null, covers: [] },
        },
      ],
      s.repos.scheme.overrides(COURSE),
    );
    savePositions(
      s.repos,
      COURSE,
      ["13 1", "13 3", "13 5"].map((groupId) => ({
        groupId,
        nextLessonId: "ch3#2",
        doneItemIds: [],
        asOf: TODAY,
      })),
    );
    return s;
  };

  test("a plan never places it, and the check-in asks whether it was sat, on the day she gave her position", async () => {
    const { repos, packs } = await behind();
    const proposal = proposePlan(repos, packs, COURSE, TODAY);
    expect(
      proposal.candidate.assessments.some((a) => a.itemId === "a-practice"),
    ).toBe(false);
    const asked = checkInWeeks(repos, packs, TODAY)
      .flatMap((w) => w.lessons)
      .filter((l) => l.lessonId === "a-practice");
    expect(asked.map((l) => [l.kind, l.groupId, l.date, l.slotKey])).toEqual([
      ["assessment", "13 1", TODAY, ""],
      ["assessment", "13 3", TODAY, ""],
      ["assessment", "13 5", TODAY, ""],
    ]);
    recordCheckIn(repos, packs, TODAY, [
      {
        groupId: "13 1",
        lessonId: "a-practice",
        outcome: "taught",
        note: null,
      },
    ]);
    expect(repos.sittings.list(COURSE)).toMatchObject([
      { itemId: "a-practice", groupId: "13 1", sat: true },
    ]);
  });
  test("the calendar shows it as assumed sat with no date, and she can say it was not sat", async () => {
    const { repos, packs } = await behind();
    const entry = (g: string) =>
      assessmentCalendar(repos, packs, TODAY).entries.find(
        (e) => e.groupId === g && e.itemId === "a-practice",
      );
    expect(entry("13 3")).toMatchObject({
      date: null,
      slotKey: null,
      state: "assumed",
      termId: null,
    });
    expect(
      recordSitting(repos, packs, COURSE, "a-practice", "13 3", false, TODAY),
    ).toMatchObject({ sat: false });
    expect(entry("13 3")?.state).toBe("not-sat");
  });

  test("she can change her answer: Sat, then Not sat, then Sat again (gate review)", async () => {
    const { repos, packs } = await behind();
    const state = () =>
      assessmentCalendar(repos, packs, TODAY).entries.find(
        (e) => e.groupId === "13 1" && e.itemId === "a-practice",
      )?.state;
    for (const sat of [true, false, true]) {
      expect(
        recordSitting(repos, packs, COURSE, "a-practice", "13 1", sat, TODAY),
      ).toMatchObject({ sat });
      expect(state()).toBe(sat ? "sat" : "not-sat");
    }
  });
});
