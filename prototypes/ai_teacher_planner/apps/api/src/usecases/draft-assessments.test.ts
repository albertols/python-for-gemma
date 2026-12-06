import fs from "node:fs";
import { ENGINE, TEACHER } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { seededRepos } from "../test-support.ts";
import { acceptPlan } from "./accept-plan.ts";
import { assessmentRuleView, makeItMine } from "./assessment-rule.ts";
import { checkInWeeks, recordCheckIn } from "./check-in.ts";
import { exportData } from "./export-data.ts";
import { placementsIn } from "./placements.ts";
import { proposePlan } from "./propose-plan.ts";
import { todayView } from "./today-view.ts";

const COURSE = "ial-business-u4";
const R4 = "13/A level/Report 4: Long";
const R2 = "13/A level/Report 2: Short";
const ID_R4 = `draft:${COURSE}:${R4}`;
const NOV = "2026-11-20";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** m2b-reports with the drafts accepted into the head (the seed's head holds none). */
async function withDrafts() {
  const s = await seededRepos("m2b-reports");
  dirs.push(s.dataDir);
  const p = proposePlan(s.repos, s.packs, COURSE, NOV);
  acceptPlan(
    s.repos,
    s.packs,
    COURSE,
    NOV,
    { baseRevisionId: p.baseRevisionId, candidateKey: p.candidateKey },
    { id: "r:with-drafts", createdAt: "2026-11-20T09:00:00Z" },
  );
  return s;
}

test("make it mine saves her assessment for Report 4", async () => {
  const { repos, packs } = await withDrafts();
  expect(makeItMine(repos, packs, COURSE, R4, NOV)).toEqual({
    id: "a-report-4-long",
    courseId: COURSE,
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
      type: "Assessment",
      marks: 20,
      durationMinutes: 30,
      slotUse: "whole",
      status: "planned",
      covers: ["ch4"],
      forReport: R4,
    },
    provenance: TEACHER,
  });
  expect(repos.scheme.items(COURSE).map((i) => i.id)).toContain(
    "a-report-4-long",
  );
});

test("the next proposal moves each draft to her item on the same slot", async () => {
  const { repos, packs } = await withDrafts();
  makeItMine(repos, packs, COURSE, R4, NOV);
  const next = proposePlan(repos, packs, COURSE, NOV);
  expect(next.candidate.drafts?.filter((d) => d.reportKey === R4)).toEqual([]);
  expect(
    next.candidate.assessments
      .filter((a) => a.itemId === "a-report-4-long")
      .map((a) => a.slotKey)
      .sort(),
  ).toEqual(["13 1|2027-03-05|6", "13 3|2027-03-04|4", "13 5|2027-03-05|4"]);
  const moved = next.diff.entries.filter((e) => e.lessonId === ID_R4);
  expect(moved).toHaveLength(3);
  for (const e of moved) expect(e.draft?.replacedBy).toBe("a-report-4-long");
});

test("make it mine twice, or for Report 2, is refused with 409", async () => {
  const { repos, packs } = await withDrafts();
  makeItMine(repos, packs, COURSE, R4, NOV);
  expect(() => makeItMine(repos, packs, COURSE, R4, NOV)).toThrowError(
    expect.objectContaining({ status: 409, code: "already-yours" }),
  );
  expect(() => makeItMine(repos, packs, COURSE, R2, NOV)).toThrowError(
    expect.objectContaining({ status: 409, code: "no-draft" }),
  );
});

test("a taken id gets -2", async () => {
  const { repos, packs } = await withDrafts();
  const first = makeItMine(repos, packs, COURSE, R4, NOV);
  // her item is linked to another report, so Report 4 is drafted again but the id is taken
  repos.scheme.replace(
    COURSE,
    repos.scheme
      .items(COURSE)
      .map((i) =>
        i.id === first.id && i.assessment
          ? { ...i, assessment: { ...i.assessment, forReport: R2 } }
          : i,
      ),
    [],
  );
  expect(makeItMine(repos, packs, COURSE, R4, NOV).id).toBe(
    "a-report-4-long-2",
  );
});

test("the board's data shows a draft as an assessment from the rule", async () => {
  const { repos } = await withDrafts();
  const { assessments } = placementsIn(repos, "2027-03-01", "2027-03-05", NOV);
  const mine = assessments.filter((a) => a.itemId === ID_R4);
  expect(mine).toHaveLength(3);
  expect(mine.find((a) => a.groupId === "13 1")).toMatchObject({
    itemId: ID_R4,
    title: "Assessment for Report 4",
    slotUse: "whole",
    provenance: ENGINE,
    slotKey: "13 1|2027-03-05|6",
    draft: {
      reportKey: R4,
      reason: "7 days before Report 4 (12 Mar)",
      notice: null,
      state: "planned",
      covers: ["Prices"],
    },
  });
});

test("Today on 5 March 2027 shows 13 1's draft in period 6, from the rule", async () => {
  const { repos } = await withDrafts();
  const slot = todayView(repos, "2027-03-05").lessons.find(
    (l) => l.slot.groupId === "13 1" && l.slot.period === 6,
  );
  expect(slot?.assessment).toEqual({
    itemId: ID_R4,
    title: "Assessment for Report 4",
    slotUse: "whole",
    fromRule: true,
  });
});

test("the check-in on 8 March 2027 asks about each draft and takes only sat or not sat", async () => {
  const { repos, packs } = await withDrafts();
  const day = "2027-03-08";
  const asked = checkInWeeks(repos, packs, day)
    .flatMap((w) => w.lessons)
    .filter((l) => l.kind === "draft");
  expect(
    asked.map((l) => ({
      kind: l.kind,
      lessonId: l.lessonId,
      title: l.title,
      slotKey: l.slotKey,
    })),
  ).toEqual(
    expect.arrayContaining([
      {
        kind: "draft",
        lessonId: ID_R4,
        title: "Assessment for Report 4",
        slotKey: "13 1|2027-03-05|6",
      },
    ]),
  );
  expect(asked).toHaveLength(3);
  expect(
    checkInWeeks(repos, packs, day)
      .flatMap((w) => w.lessons)
      .filter((l) => l.kind === "lesson" && l.lessonId.startsWith("draft:")),
  ).toEqual([]);

  const before = repos.facts.log(["13 1", "13 3", "13 5"]).length;
  let error: unknown;
  try {
    recordCheckIn(repos, packs, day, [
      { groupId: "13 1", lessonId: ID_R4, outcome: "cover", note: null },
    ]);
  } catch (e) {
    error = e;
  }
  expect(error).toMatchObject({
    status: 422,
    issues: ["An assessment is sat or not sat."],
  });
  expect(repos.facts.log(["13 1", "13 3", "13 5"]).length).toBe(before);

  const done = recordCheckIn(repos, packs, day, [
    { groupId: "13 1", lessonId: ID_R4, outcome: "taught", note: null },
  ]);
  expect(done.written).toBe(1);
  expect(repos.facts.log(["13 1"]).at(-1)).toMatchObject({
    lessonId: ID_R4,
    slotKey: "13 1|2027-03-05|6",
    outcome: "taught",
  });
  const next = proposePlan(repos, packs, COURSE, day);
  expect(
    next.candidate.drafts?.find(
      (d) => d.groupId === "13 1" && d.draftId === ID_R4,
    )?.state,
  ).toBe("taught");
  expect(
    next.candidate.placements.some((p) => p.lessonId.startsWith("draft:")),
  ).toBe(false);
  // it is answered, so the course is not out of date because of it and the question is gone
  expect(
    checkInWeeks(repos, packs, day)
      .flatMap((w) => w.lessons)
      .filter((l) => l.kind === "draft" && l.groupId === "13 1"),
  ).toEqual([]);
});

test("the export titles a draft 'Assessment for Report 4 · Assessment (from your rule)'", async () => {
  const { repos } = await withDrafts();
  const data = exportData(repos, {
    from: "2027-03-01",
    to: "2027-03-05",
    today: NOV,
  });
  const mine = data?.lessons.filter((l) =>
    l.title.startsWith("Assessment for"),
  );
  expect(mine).toHaveLength(3);
  expect(mine?.[0]?.title).toBe(
    "Assessment for Report 4 · Assessment (from your rule)",
  );
  expect(mine?.every((l) => l.state === "planned")).toBe(true);
});

test("an export never calls a 'Not sat' draft assumed", async () => {
  const { repos } = await withDrafts();
  repos.facts.append([
    {
      groupId: "13 1",
      lessonId: ID_R4,
      slotKey: "13 1|2027-03-05|6",
      outcome: "skipped",
      recordedOn: "2027-03-08",
      note: null,
    },
  ]);
  const data = exportData(repos, {
    from: "2027-03-05",
    to: "2027-03-05",
    today: "2027-03-08",
    groupId: "13 1",
  });
  expect(
    data?.lessons.find((l) => l.title.startsWith("Assessment for"))?.state,
  ).toBe("skipped");
});

test("the rule view still lists the drafts of a plan made today", async () => {
  const { repos, packs } = await withDrafts();
  expect(assessmentRuleView(repos, packs, COURSE, NOV).drafts).toHaveLength(3);
});
