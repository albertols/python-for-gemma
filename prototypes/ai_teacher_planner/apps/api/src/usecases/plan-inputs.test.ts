import fs from "node:fs";
import { TEACHER } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { seededRepos } from "../test-support.ts";
import { createDisruption } from "./disruptions.ts";
import { loadPlanInputs } from "./plan-inputs.ts";
import type { SeedState } from "./seed-m2.ts";

const COURSE = "ial-business-u4";
const now = () => new Date("2026-11-24T10:00:00Z");
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function seeded(state: SeedState) {
  const s = await seededRepos(state);
  dirs.push(s.dataDir);
  return s;
}

test("the inputs come from the database: her cancellations in the slots, the course's groups, exams and revision weeks, and the head", async () => {
  const { repos, packs } = await seeded("m2-planned");
  createDisruption(
    repos,
    {
      scope: "groups",
      groupIds: ["13 1"],
      from: "2026-11-23",
      to: "2026-11-23",
      periods: null,
      reason: "Trip",
    },
    now(),
  );
  repos.courses.setRevisionWeeks(COURSE, 3);
  const inputs = loadPlanInputs(repos, packs, COURSE, "2026-11-20");
  expect(inputs.today).toBe("2026-11-20");
  expect(inputs.groups.map((g) => g.id)).toEqual(["13 1", "13 3", "13 5"]);
  expect(new Set(inputs.slots.map((s) => s.groupId))).toEqual(
    new Set(["13 1", "13 3", "13 5"]),
  );
  expect(inputs.slots.find((s) => s.key === "13 1|2026-11-23|5")?.status).toBe(
    "cancelled",
  );
  // only the exam her IAL groups sit, not the IGCSE papers
  expect(inputs.exams.map((e) => e.code)).toEqual(["WBS14 01"]);
  expect(inputs.revisionWeeks).toBe(3);
  expect(inputs.blocks.map((b) => b.id)).toContain("T1b");
  expect(inputs.items.map((i) => i.id)).toEqual([
    "ch1",
    "ch2",
    "a-ch2",
    "ch3",
    "a-ch3",
    "ch4",
  ]);
  expect(inputs.positions).toHaveLength(3);
  expect(inputs.previous).toEqual(repos.plans.head(COURSE)?.snapshot);
});

test("there is nothing to plan before the pack is locked", async () => {
  const { repos, packs } = await seeded("m2-draft-pack");
  expect(() => loadPlanInputs(repos, packs, COURSE, "2026-11-20")).toThrow(
    expect.objectContaining({ status: 409, code: "pack-not-locked" }),
  );
  expect(() => loadPlanInputs(repos, packs, "nope", "2026-11-20")).toThrow(
    expect.objectContaining({ status: 404 }),
  );
});

test("each seed state holds what it says, and no more", async () => {
  const draft = await seeded("m2-draft-pack");
  expect(draft.packs.locked(COURSE)).toBeNull();
  expect(
    draft.packs.draft(COURSE)?.chapters.find((c) => c.id === "ch5")
      ?.specPointIds,
  ).toEqual([]);
  expect(draft.repos.scheme.items(COURSE)).toEqual([]);

  const noPositions = await seeded("m2-no-positions");
  expect(noPositions.packs.locked(COURSE)?.hash).toMatch(/^[0-9a-f]{64}$/);
  expect(noPositions.repos.scheme.items(COURSE)).toHaveLength(6);
  expect(noPositions.repos.facts.positions(COURSE)).toEqual([]);
  expect(noPositions.repos.plans.head(COURSE)).toBeNull();

  const planned = await seeded("m2-planned");
  expect(
    planned.repos.facts
      .positions(COURSE)
      .map((p) => [p.groupId, p.nextLessonId, p.asOf]),
  ).toEqual([
    ["13 1", "ch1#1", "2026-10-26"],
    ["13 3", "ch1#1", "2026-10-26"],
    ["13 5", "ch1#1", "2026-10-26"],
  ]);
  const head = planned.repos.plans.head(COURSE);
  expect(head).toMatchObject({ parentId: null, label: "First plan" });
  expect(head?.snapshot.today).toBe("2026-10-26");
  // the spare lesson before a-ch2 that Task 2.21 checks on the board
  expect(
    head?.snapshot.placements.filter((p) => p.lessonId.includes(":cp:a-ch2#")),
  ).toEqual([
    expect.objectContaining({
      groupId: "13 3",
      lessonId: "flex:13 3:cp:a-ch2#1",
      slotKey: "13 3|2026-11-26|4",
    }),
  ]);

  const m1b = await seeded("m1b");
  expect(m1b.repos.courses.list()).toHaveLength(3);
  expect(m1b.packs.draft(COURSE)).toBeNull();
  expect(m1b.repos.scheme.items(COURSE)).toEqual([]);
  expect(m1b.repos.plans.heads()).toEqual([]);
});

test("plan inputs carry the rule and the skips; a course with no rule plans with drafting null", async () => {
  const { repos, packs } = await seeded("m2-planned");
  const rule = repos.rules.get(COURSE);
  if (!rule) throw new Error("the seed has no rule");
  repos.rules.setSkip(COURSE, "13/A level/Report 4: Long", true, "2026-11-20");
  const inputs = loadPlanInputs(repos, packs, COURSE, "2026-11-20");
  expect(inputs.drafting).toMatchObject({
    rule,
    board: "IAL",
    skips: ["13/A level/Report 4: Long"],
  });
  // her default calendar has no Year 13 reports yet
  expect(inputs.drafting?.reports.filter((r) => r.yearGroup === 13)).toEqual(
    [],
  );
  const withReports = await seeded("m2b-reports");
  const reports = loadPlanInputs(
    withReports.repos,
    withReports.packs,
    COURSE,
    "2026-11-20",
  ).drafting?.reports;
  expect(
    reports
      ?.filter((r) => r.yearGroup === 13)
      .map((r) => [r.programme, r.name, r.dataDeadline]),
  ).toEqual([
    ["A level", "Report 1: Short", "2026-10-15"],
    ["A level", "Report 2: Short", "2026-12-09"],
    ["A level", "Report 3: Long", "2027-02-23"],
    ["A level", "Report 4: Long", "2027-03-12"],
  ]);
  expect(reports?.every((r) => !("raw" in r))).toBe(true);

  // no rule row: the course plans as it did before M2b
  const none = await seeded("m2-planned");
  none.db.exec(
    "delete from assessment_rule_choices; delete from assessment_rules",
  );
  expect(
    loadPlanInputs(none.repos, none.packs, COURSE, "2026-11-20").drafting,
  ).toBeNull();
});

test("plan inputs carry the locked list and the buffer; off or no locked list plans with spread null", async () => {
  const { repos, packs } = await seeded("m2c-extra-time");
  const inputs = () => loadPlanInputs(repos, packs, COURSE, "2026-11-20");
  // settings are seeded, there is no list yet
  expect(inputs().spread).toBeNull();
  const rows = [
    {
      itemId: "ch4",
      priority: 1 as const,
      cap: 1 as const,
      reasons: [],
      note: "my pick",
      provenance: TEACHER,
    },
  ];
  // a draft is never used
  repos.extraTime.saveList({
    courseId: COURSE,
    state: "draft",
    itemId: null,
    rows,
    savedAt: "2026-11-20T09:00:00.000Z",
  });
  expect(inputs().spread).toBeNull();
  repos.extraTime.saveList({
    courseId: COURSE,
    state: "locked",
    itemId: null,
    rows,
    savedAt: "2026-11-20T09:00:00.000Z",
  });
  expect(inputs().spread).toEqual({ rows, buffer: 2 });
  repos.extraTime.saveSettings({ courseId: COURSE, enabled: true, buffer: 5 });
  expect(inputs().spread).toEqual({ rows, buffer: 5 });
  repos.extraTime.saveSettings({ courseId: COURSE, enabled: false, buffer: 5 });
  expect(inputs().spread).toBeNull();
});

test("her cover choices, homework and pace holds come from the database", async () => {
  const { repos, packs } = await seeded("m2-planned");
  const choice = {
    slotKey: "13 3|2026-11-26|3",
    choice: "swap" as const,
    swapLessonId: "ch3#5",
  };
  repos.decisions.replace(COURSE, "coverChoices", [choice]);
  repos.decisions.replace(COURSE, "homework", [
    { groupId: "13 5", lessonId: "ch3#4" },
  ]);
  repos.decisions.replace(COURSE, "holds", [
    { id: "h1", checkpointId: "cp:a-ch3", firstDeferredLessonId: "ch3#6" },
  ]);
  const inputs = loadPlanInputs(repos, packs, COURSE, "2026-11-20");
  expect(inputs.coverChoices).toEqual([choice]);
  expect(inputs.homework).toEqual([{ groupId: "13 5", lessonId: "ch3#4" }]);
  expect(inputs.holds).toEqual([
    { id: "h1", checkpointId: "cp:a-ch3", firstDeferredLessonId: "ch3#6" },
  ]);
});
