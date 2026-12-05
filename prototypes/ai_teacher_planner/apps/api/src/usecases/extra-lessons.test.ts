import fs from "node:fs";
import { ENGINE, spreadOf } from "@planner/domain";
import { afterAll, expect, test } from "vitest";
import { seededRepos } from "../test-support.ts";
import { acceptPlan } from "./accept-plan.ts";
import { checkInWeeks, recordCheckIn } from "./check-in.ts";
import { exportData } from "./export-data.ts";
import { saveExtraSettings } from "./extra-time.ts";
import {
  attachMaterial,
  readNote,
  removedFromPlan,
  summary,
  writeNote,
} from "./lesson-notes.ts";
import { placementsIn } from "./placements.ts";
import { proposePlan } from "./propose-plan.ts";
import { todayView } from "./today-view.ts";

// M2c: extra lessons on the board's data, Today, the check-in, notes and exports.
// They use `m2c-list-locked` (Prices gets one extra lesson), accepted on 2026-11-20.
const COURSE = "ial-business-u4";
const ACCEPTED_ON = "2026-11-20";
const REASON = "set in most invented past papers; covers four invented points";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function accepted() {
  const s = await seededRepos("m2c-list-locked");
  dirs.push(s.dataDir);
  accept(s, ACCEPTED_ON, "r:extras-1");
  return s;
}
function accept(
  { repos, packs }: Awaited<ReturnType<typeof seededRepos>>,
  today: string,
  id: string,
) {
  const proposal = proposePlan(repos, packs, COURSE, today);
  acceptPlan(
    repos,
    packs,
    COURSE,
    today,
    {
      baseRevisionId: proposal.baseRevisionId,
      candidateKey: proposal.candidateKey,
    },
    { id, createdAt: `${today}T09:00:00Z` },
  );
}
const extraOf = (
  repos: Awaited<ReturnType<typeof accepted>>["repos"],
  today: string,
  groupId = "13 1",
) =>
  placementsIn(repos, "2026-11-01", "2027-06-30", today).placements.find(
    (p) => p.groupId === groupId && p.lessonId === "x:ch4#1",
  );

test("the board's data shows Prices' extra as lesson 3 of 3, from the engine, with its reason", async () => {
  const { repos } = await accepted();
  const view = extraOf(repos, ACCEPTED_ON);
  expect(view).toMatchObject({
    lessonId: "x:ch4#1",
    itemId: "ch4",
    index: 3,
    of: 3,
    title: "Prices",
    kind: "teaching",
    provenance: ENGINE,
    purpose: null,
    inRevisionBlock: false,
    extra: { n: 1, of: 1, reason: REASON },
  });
});

test("her own lessons of Prices read 1 of 3 and 2 of 3, like the engine's, and carry no extra", async () => {
  const { repos } = await accepted();
  const own = placementsIn(repos, "2026-11-01", "2027-06-30", ACCEPTED_ON)
    .placements.filter((p) => p.groupId === "13 1" && p.itemId === "ch4")
    .map((p) => [p.lessonId, p.index, p.of, p.extra]);
  expect(own).toEqual([
    ["ch4#1", 1, 3, null],
    ["ch4#2", 2, 3, null],
    ["x:ch4#1", 3, 3, { n: 1, of: 1, reason: REASON }],
  ]);
});

test("a spare lesson has no extra", async () => {
  const { repos } = await accepted();
  const spare = placementsIn(
    repos,
    "2026-11-01",
    "2027-06-30",
    ACCEPTED_ON,
  ).placements.filter((p) => p.kind === "flex");
  expect(spare.length).toBeGreaterThan(0);
  expect(spare.every((p) => p.extra === null)).toBe(true);
});

test("with the spread off, an extra she has already had keeps its count and its reason", async () => {
  const s = await accepted();
  const day = "2026-12-14";
  saveExtraSettings(s.repos, COURSE, { enabled: false, buffer: 2 });
  accept(s, day, "r:extras-off");
  const head = s.repos.plans.head(COURSE);
  if (!head) throw new Error("no head");
  expect(spreadOf(head.snapshot)?.given).toEqual([
    expect.objectContaining({
      itemId: "ch4",
      extras: 1,
      kept: true,
      reason: REASON,
    }),
  ]);
  expect(extraOf(s.repos, day)).toMatchObject({
    index: 3,
    of: 3,
    extra: { n: 1, of: 1, reason: REASON },
  });
});

test("Today names an extra by its item and says it is an extra", async () => {
  const { repos } = await accepted();
  const lesson = todayView(repos, "2026-12-04").lessons.find(
    (l) => l.slot.groupId === "13 1" && l.slot.period === 6,
  )?.lesson;
  expect(lesson).toEqual({
    lessonId: "x:ch4#1",
    title: "Prices",
    kind: "teaching",
    extra: { n: 1, of: 1, reason: REASON },
  });
});

test("the check-in titles an extra 'Prices 3 of 3' with its extra, and records it by its id", async () => {
  const s = await accepted();
  const today = "2026-12-07";
  const lesson = checkInWeeks(s.repos, s.packs, today)
    .flatMap((w) => w.lessons)
    .find((l) => l.groupId === "13 1" && l.lessonId === "x:ch4#1");
  expect(lesson).toMatchObject({
    kind: "lesson",
    title: "Prices",
    index: 3,
    of: 3,
    slotKey: "13 1|2026-12-04|6",
    extra: { n: 1, of: 1, reason: REASON },
  });
  // her own lesson of the same item has no extra
  const own = checkInWeeks(s.repos, s.packs, today)
    .flatMap((w) => w.lessons)
    .find((l) => l.groupId === "13 1" && l.lessonId === "ch4#2");
  expect(own).toMatchObject({ index: 2, of: 3 });
  expect(own?.extra).toBeUndefined();
  expect(
    recordCheckIn(s.repos, s.packs, today, [
      { groupId: "13 1", lessonId: "x:ch4#1", outcome: "taught", note: null },
    ]).written,
  ).toBe(1);
  expect(s.repos.facts.log(["13 1"])).toEqual([
    expect.objectContaining({
      lessonId: "x:ch4#1",
      slotKey: "13 1|2026-12-04|6",
      outcome: "taught",
    }),
  ]);
});

test("the export titles an extra 'Prices (3 of 3) (extra time)', her own lessons 'Prices (1 of 3)'", async () => {
  const { repos } = await accepted();
  const data = exportData(repos, {
    from: "2026-11-30",
    to: "2026-12-11",
    today: ACCEPTED_ON,
    groupId: "13 1",
  });
  const titles = (data?.lessons ?? []).map((l) => l.title);
  expect(titles).toContain("Prices (3 of 3) (extra time)");
  expect(titles).toContain("Prices (1 of 3)");
  expect(titles).toContain("Prices (2 of 3)");
});

test("a draft extra-time list is not 'awaiting review' in an export: it is not used until locked", async () => {
  const { repos } = await accepted();
  repos.ai.insertRun({
    id: "run-x",
    skillId: "planner-rank-extra-time",
    status: "done",
    startedAt: "2026-11-20T08:00:00.000Z",
    durationMs: 1000,
    provider: "fake",
    model: "fake",
    failure: null,
    note: null,
  });
  repos.ai.insertItem({
    id: "item-x",
    runId: "run-x",
    kind: "extra-time-list",
    target: COURSE,
    courseId: COURSE,
    data: { rows: [] },
    review: "suggested",
    reviewedAt: null,
    sources: [],
  });
  const data = exportData(repos, {
    from: "2026-11-30",
    to: "2026-12-11",
    today: ACCEPTED_ON,
  });
  expect(data?.heldBack).toEqual([]);
});

test("a note on an extra is named 'Prices, extra lesson 1 of 1', her own lesson 'Prices, lesson 1 of 3', and the extra is listed as removed when it goes", async () => {
  const s = await accepted();
  const now = new Date("2026-11-21T09:00:00Z");
  writeNote(s.repos, "13 1", "x:ch4#1", "Use the invented mix again", now);
  writeNote(s.repos, "13 1", "ch4#1", "Intro", now);
  expect(readNote(s.repos, "13 1", "x:ch4#1").text).toBe(
    "Use the invented mix again",
  );
  expect(s.repos.lessonNotes.get("13 1", "x:ch4#1")?.title).toBe(
    "Prices, extra lesson 1 of 1",
  );
  expect(s.repos.lessonNotes.get("13 1", "ch4#1")?.title).toBe(
    "Prices, lesson 1 of 3",
  );
  expect(
    summary(s.repos)
      .map((n) => n.lessonId)
      .sort(),
  ).toEqual(["ch4#1", "x:ch4#1"]);
  expect(removedFromPlan(s.repos)).toEqual([]);
  // she switches the spread off and accepts the new plan: the extra goes, her note stays
  saveExtraSettings(s.repos, COURSE, { enabled: false, buffer: 2 });
  accept(s, "2026-11-21", "r:extras-gone");
  const gone = removedFromPlan(s.repos);
  expect(gone.map((n) => [n.lessonId, n.title, n.text])).toEqual([
    ["x:ch4#1", "Prices, extra lesson 1 of 1", "Use the invented mix again"],
  ]);
  void attachMaterial;
});
