import fs from "node:fs";
import fc from "fast-check";
import { afterAll, expect, test } from "vitest";
import { seededRepos } from "../test-support.ts";
import { acceptPlan } from "./accept-plan.ts";
import { loggedOutcomes, placementsIn } from "./placements.ts";
import { savePositions } from "./positions.ts";
import { proposePlan } from "./propose-plan.ts";

const COURSE = "ial-business-u4";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
const planned = async () => {
  const s = await seededRepos("m2-planned");
  dirs.push(s.dataDir);
  return s;
};
/** The slot a lesson of the head is on: her edits are keyed by it. */
const slotOf = (
  repos: Awaited<ReturnType<typeof planned>>["repos"],
  lessonId: string,
): string => {
  const p = repos.plans
    .head(COURSE)
    ?.snapshot.placements.find((x) => x.lessonId === lessonId);
  if (!p?.slotKey) throw new Error(`${lessonId} has no slot`);
  return p.slotKey;
};
const stateOf = (
  views: { groupId: string; lessonId: string; state: string }[],
  groupId: string,
  lessonId: string,
) => views.find((v) => v.groupId === groupId && v.lessonId === lessonId)?.state;

test("on the board a logged outcome wins, a stored history state stays, and a past planned lesson is assumed", async () => {
  const { repos } = await planned();
  const head = JSON.stringify(repos.plans.head(COURSE));
  repos.facts.append([
    {
      groupId: "13 1",
      lessonId: "ch1#1",
      slotKey: "13 1|2026-10-26|5",
      outcome: "taught",
      recordedOn: "2026-11-20",
      note: null,
    },
    {
      groupId: "13 1",
      lessonId: "ch1#2",
      slotKey: "13 1|2026-10-28|2",
      outcome: "skipped",
      recordedOn: "2026-11-20",
      note: "Fire drill",
    },
    // no slot: it is the lesson's placement on or before the day she recorded it
    {
      groupId: "13 3",
      lessonId: "ch1#1",
      slotKey: null,
      outcome: "cover",
      recordedOn: "2026-10-28",
      note: null,
    },
    // a later answer for the same lesson replaces the first
    {
      groupId: "13 5",
      lessonId: "ch1#1",
      slotKey: "13 5|2026-10-26|6",
      outcome: "skipped",
      recordedOn: "2026-11-19",
      note: null,
    },
    {
      groupId: "13 5",
      lessonId: "ch1#1",
      slotKey: "13 5|2026-10-26|6",
      outcome: "homework",
      recordedOn: "2026-11-20",
      note: null,
    },
  ]);
  const { placements } = placementsIn(
    repos,
    "2026-10-26",
    "2026-10-30",
    "2026-11-20",
  );
  expect(stateOf(placements, "13 1", "ch1#1")).toBe("taught");
  expect(stateOf(placements, "13 1", "ch1#2")).toBe("skipped");
  expect(stateOf(placements, "13 3", "ch1#1")).toBe("cover");
  expect(stateOf(placements, "13 5", "ch1#1")).toBe("homework");
  expect(stateOf(placements, "13 1", "ch1#3")).toBe("assumed");
  expect(stateOf(placements, "13 3", "ch1#2")).toBe("assumed");
  // today and later: as planned
  const ahead = placementsIn(repos, "2026-11-20", "2026-11-27", "2026-11-20");
  expect(ahead.placements.every((p) => p.state === "planned")).toBe(true);
  expect(stateOf(ahead.placements, "13 1", "ch3#2")).toBe("planned");
  // the head is never changed by what is shown
  expect(JSON.stringify(repos.plans.head(COURSE))).toBe(head);
});

test("a half-done lesson carries on in a later slot, titled (continued), and it is one lesson", async () => {
  const s = await planned();
  const { repos, packs } = s;
  const today = "2026-11-20";
  const head = repos.plans.head(COURSE);
  repos.facts.append([
    {
      groupId: "13 1",
      lessonId: "ch1#2",
      slotKey: "13 1|2026-10-28|2",
      outcome: "half",
      recordedOn: today,
      note: null,
    },
  ]);
  const proposal = proposePlan(repos, packs, COURSE, today);
  acceptPlan(
    repos,
    packs,
    COURSE,
    today,
    { baseRevisionId: head?.id ?? null, candidateKey: proposal.candidateKey },
    { id: "r:half", createdAt: "2026-11-20T09:00:00Z" },
  );
  const { placements } = placementsIn(repos, "2026-10-26", "2027-06-30", today);
  const mine = placements.filter(
    (p) => p.groupId === "13 1" && p.lessonId === "ch1#2",
  );
  expect(mine.map((p) => [p.state, p.title])).toEqual([
    ["half", "Demand"],
    ["planned", "Demand (continued)"],
  ]);
});

test("a past spare lesson she did not edit is not shown, and one she edited is assumed", async () => {
  const { repos } = await planned();
  repos.decisions.replace(COURSE, "flexEdits", [
    {
      slotKey: slotOf(repos, "flex:13 1:cp:a-ch3#1"),
      title: "Past paper",
      purpose: "exam-practice",
    },
  ]);
  const { placements } = placementsIn(
    repos,
    "2026-11-23",
    "2026-12-11",
    "2026-12-09",
  );
  const spare = placements
    .filter((p) => p.kind === "flex")
    .map((p) => [p.lessonId, p.date, p.state, p.title]);
  expect(spare).toEqual([
    // 13 3 on 26 Nov and 13 1 on 7 Dec are past and unedited: not shown
    ["flex:13 1:cp:a-ch3#1", "2026-12-04", "assumed", "Past paper"],
    // today is 9 Dec: today's spare lesson is still ahead of her
    ["flex:13 1:cp:a-ch3#3", "2026-12-09", "planned", "Spare lesson"],
    ["flex:13 3:cp:a-ch3#1", "2026-12-10", "planned", "Spare lesson"],
    ["flex:13 3:cp:a-ch3#2", "2026-12-10", "planned", "Spare lesson"],
    ["flex:13 5:cp:a-ch3#2", "2026-12-10", "planned", "Spare lesson"],
    ["flex:13 5:cp:block:T1b#1", "2026-12-11", "planned", "Spare lesson"],
    ["flex:13 1:cp:block:T1b#1", "2026-12-11", "planned", "Spare lesson"],
  ]);
});

test("a spare lesson carries the purpose she gave it; a content lesson has none", async () => {
  const { repos } = await planned();
  repos.decisions.replace(COURSE, "flexEdits", [
    {
      slotKey: slotOf(repos, "flex:13 3:cp:a-ch2#1"),
      title: null,
      purpose: "support",
    },
  ]);
  const { placements } = placementsIn(
    repos,
    "2026-11-26",
    "2026-11-26",
    "2026-11-20",
  );
  const purposeOf = (lessonId: string) =>
    placements.find((p) => p.lessonId === lessonId)?.purpose;
  expect(purposeOf("flex:13 3:cp:a-ch2#1")).toBe("support");
  expect(purposeOf("ch3#4")).toBeNull();
});

test("block membership and her purpose are kept apart: her title wins, and her purpose never moves a lesson in or out of the block", async () => {
  const { repos } = await planned();
  const { placements: all } = placementsIn(
    repos,
    "2026-11-20",
    "2027-07-31",
    "2026-11-20",
  );
  const block = all.filter((p) => p.inRevisionBlock);
  const [renamed, plain] = block;
  if (!renamed?.slotKey || !plain?.slotKey)
    throw new Error("no revision block in the plan");
  expect(plain).toMatchObject({
    title: "Revision and exam practice",
    purpose: null,
    purposeFrom: null,
  });
  // 13 3's spare lesson on 26 Nov is an ordinary one
  const ordinary = "flex:13 3:cp:a-ch2#1";
  expect(all.find((p) => p.lessonId === ordinary)).toMatchObject({
    inRevisionBlock: false,
    purpose: "exam-practice",
    purposeFrom: "rule",
  });
  repos.decisions.replace(COURSE, "flexEdits", [
    { slotKey: renamed.slotKey, title: "Mock paper 1", purpose: null },
    // a purpose with no title of hers keeps the default title
    { slotKey: plain.slotKey, title: null, purpose: "exam-practice" },
    // she marks an ordinary spare lesson for revision: it is still not in the block
    { slotKey: slotOf(repos, ordinary), title: null, purpose: "revision" },
  ]);
  const { placements } = placementsIn(
    repos,
    "2026-11-20",
    "2027-07-31",
    "2026-11-20",
  );
  const view = (id: string) => placements.find((p) => p.lessonId === id);
  expect(view(renamed.lessonId)).toMatchObject({
    title: "Mock paper 1",
    inRevisionBlock: true,
    purpose: null,
    purposeFrom: "teacher",
  });
  expect(view(plain.lessonId)).toMatchObject({
    title: "Revision and exam practice",
    inRevisionBlock: true,
    purpose: "exam-practice",
  });
  expect(view(ordinary)).toMatchObject({
    title: "Spare lesson",
    inRevisionBlock: false,
    purpose: "revision",
    purposeFrom: "teacher",
  });
  // a content lesson is never in the block
  expect(placements.find((p) => p.kind !== "flex")?.inRevisionBlock).toBe(
    false,
  );
});

test("the topics declared before each group's position are listed with the date she gave it", async () => {
  const s = await seededRepos("m2-no-positions");
  dirs.push(s.dataDir);
  const { repos, packs } = s;
  const today = "2026-11-20";
  savePositions(
    repos,
    COURSE,
    ["13 1", "13 3", "13 5"].map((groupId) => ({
      groupId,
      nextLessonId: "ch2#1",
      // 13 1 taught Prices out of order
      doneItemIds: groupId === "13 1" ? ["ch4"] : [],
      asOf: today,
    })),
  );
  const proposal = proposePlan(repos, packs, COURSE, today);
  acceptPlan(
    repos,
    packs,
    COURSE,
    today,
    { baseRevisionId: null, candidateKey: proposal.candidateKey },
    { id: "r:test", createdAt: "2026-11-20T09:00:00Z" },
  );
  const { declared } = placementsIn(repos, "2026-11-16", "2026-11-29", today);
  expect(declared).toEqual([
    {
      courseId: COURSE,
      groupId: "13 1",
      before: today,
      topics: ["Demand", "Prices"],
    },
    { courseId: COURSE, groupId: "13 3", before: today, topics: ["Demand"] },
    { courseId: COURSE, groupId: "13 5", before: today, topics: ["Demand"] },
  ]);
});

test("a group whose position declares nothing has no declared band", async () => {
  const { repos } = await planned();
  expect(
    placementsIn(repos, "2026-11-16", "2026-11-29", "2026-11-20").declared,
  ).toEqual([]);
});

test("the board's logged outcome does not depend on the order the log arrives in: the highest seq wins, whatever recordedOn says", async () => {
  const { repos } = await planned();
  const placements = (
    repos.plans.head(COURSE)?.snapshot.placements ?? []
  ).filter(
    (p) =>
      p.groupId === "13 1" &&
      p.slotKey !== null &&
      p.lessonId.startsWith("ch1#"),
  );
  const days = ["2026-10-28", "2026-11-05", "2026-11-19"];
  const entry = fc.record({
    at: fc.nat(placements.length - 1),
    outcome: fc.constantFrom("taught", "cover", "skipped", "homework"),
    recordedOn: fc.constantFrom(...days),
  });
  fc.assert(
    fc.property(
      fc.array(entry, { minLength: 2, maxLength: 8 }).chain((list) =>
        fc.tuple(
          fc.constant(list),
          fc.shuffledSubarray(
            list.map((_, i) => i),
            { minLength: list.length, maxLength: list.length },
          ),
        ),
      ),
      ([list, order]) => {
        const log = list.map((e, i) => {
          const p = placements[e.at];
          if (!p) throw new Error("a placement");
          return {
            seq: i + 1,
            groupId: p.groupId,
            lessonId: p.lessonId,
            slotKey: p.slotKey,
            outcome: e.outcome,
            recordedOn: e.recordedOn,
            note: null,
          };
        });
        const inOrder = loggedOutcomes(log, placements);
        const shuffled = loggedOutcomes(
          order.map((i) => log[i] as (typeof log)[number]),
          placements,
        );
        expect([...shuffled].sort()).toEqual([...inOrder].sort());
        for (const p of placements) {
          const last = log
            .filter((e) => e.lessonId === p.lessonId && e.slotKey === p.slotKey)
            .at(-1);
          expect(
            shuffled.get(`${p.groupId}\u0000${p.lessonId}\u0000${p.slotKey}`),
          ).toBe(last?.outcome);
        }
      },
    ),
    { numRuns: 100 },
  );
});

const ORDINARY = "flex:13 3:cp:a-ch2#1";
const ordinaryOn26Nov = (repos: Awaited<ReturnType<typeof planned>>["repos"]) =>
  placementsIn(repos, "2026-11-26", "2026-11-26", "2026-11-20").placements.find(
    (p) => p.lessonId === ORDINARY,
  );

test("an unedited spare lesson is exam practice by her rule", async () => {
  const { repos } = await planned();
  expect(repos.rules.get(COURSE)?.examPractice).toBe(true);
  expect(ordinaryOn26Nov(repos)).toMatchObject({
    title: "Spare lesson",
    purpose: "exam-practice",
    purposeFrom: "rule",
    inRevisionBlock: false,
  });
});

test("a lesson of the revision block keeps Revision and exam practice", async () => {
  const { repos } = await planned();
  const { placements } = placementsIn(
    repos,
    "2026-11-20",
    "2027-07-31",
    "2026-11-20",
  );
  const block = placements.filter((p) => p.inRevisionBlock);
  expect(block.length).toBeGreaterThan(0);
  for (const p of block)
    expect(p).toMatchObject({
      title: "Revision and exam practice",
      purpose: null,
      purposeFrom: null,
    });
});

test("her rename wins", async () => {
  const { repos } = await planned();
  repos.decisions.replace(COURSE, "flexEdits", [
    { slotKey: slotOf(repos, ORDINARY), title: "Past paper", purpose: null },
  ]);
  expect(ordinaryOn26Nov(repos)).toMatchObject({
    title: "Past paper",
    purpose: null,
    purposeFrom: "teacher",
  });
});

test("with the setting off, a spare lesson is a spare lesson", async () => {
  const { repos } = await planned();
  const rule = repos.rules.get(COURSE);
  if (!rule) throw new Error("no rule");
  repos.rules.save({ ...rule, examPractice: false });
  expect(ordinaryOn26Nov(repos)).toMatchObject({
    title: "Spare lesson",
    purpose: null,
    purposeFrom: null,
  });
});

test("the board titles a spare by her edit on its slot, and a content lesson on that slot keeps its own name", async () => {
  const { repos } = await planned();
  const content = (repos.plans.head(COURSE)?.snapshot.placements ?? []).find(
    (p) =>
      p.groupId === "13 3" &&
      p.slotKey?.includes("|2026-11-26|") &&
      !p.lessonId.startsWith("flex:"),
  );
  if (!content?.slotKey) throw new Error("no content lesson on 26 Nov");
  repos.decisions.replace(COURSE, "flexEdits", [
    { slotKey: slotOf(repos, ORDINARY), title: "Mock paper 1", purpose: null },
    { slotKey: content.slotKey, title: "Not a spare", purpose: "support" },
  ]);
  const shown = placementsIn(repos, "2026-11-26", "2026-11-26", "2026-11-20");
  expect(shown.placements.find((p) => p.lessonId === ORDINARY)).toMatchObject({
    title: "Mock paper 1",
    purposeFrom: "teacher",
  });
  expect(
    shown.placements.find((p) => p.lessonId === content.lessonId),
  ).toMatchObject({ purpose: null, purposeFrom: null });
  expect(
    shown.placements.find((p) => p.lessonId === content.lessonId)?.title,
  ).not.toBe("Not a spare");
});
