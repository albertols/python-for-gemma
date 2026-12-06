import fs from "node:fs";
import type { SowItem } from "@planner/domain";
import {
  buildSyntheticPlanningSheet,
  buildSyntheticSchedule,
  SYNTHETIC_PLANNING_ROWS,
  syntheticScheme,
} from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { ApiError } from "../errors.ts";
import { seededRepos, syntheticGateway } from "../test-support.ts";
import { importScheme, importSources } from "./import-scheme.ts";
import { saveScheme } from "./scheme.ts";

const COURSE = "ial-business-u4";
const SHEET = "ial/Planning/Synthetic Planning.xlsx";
const DOC = "ial/Planning/Synthetic Schedule.docx";
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

async function setup(state: "m2-no-positions" | "m2-draft-pack") {
  const s = await seededRepos(state);
  dirs.push(s.dataDir);
  const gateway = await syntheticGateway({
    [SHEET]: await buildSyntheticPlanningSheet(),
    [DOC]: await buildSyntheticSchedule(),
    "ibdp/Planning/IB.xlsx": new Uint8Array([1]),
    "ial/Planning/Bad.xlsx": new Uint8Array([1, 2, 3]),
  });
  return { ...s, gateway };
}
const refusal = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("not refused");
};

test("the sources are the course's board folder only, sheets and schedules apart", async () => {
  const { repos, gateway } = await setup("m2-no-positions");
  expect(await importSources(gateway, repos, COURSE)).toEqual({
    planning: ["ial/Planning/Bad.xlsx", SHEET],
    schedules: [DOC],
  });
});

test("the preview holds the items, both totals' finding and no change against the stored scheme", async () => {
  const { repos, packs, gateway } = await setup("m2-no-positions");
  const preview = await importScheme(
    { repos, packs, gateway },
    COURSE,
    { planningFile: SHEET, scheduleFile: DOC },
    "2026-11-20",
  );
  expect(preview.items).toEqual(syntheticScheme(COURSE));
  expect(preview.changes).toEqual([]);
  expect(preview.findings.map((f) => f.kind)).toEqual(["total-mismatch"]);
  expect(repos.scheme.items(COURSE)).toEqual(syntheticScheme(COURSE));
  expect(SYNTHETIC_PLANNING_ROWS.length).toBeGreaterThan(0);
});

test("a schedule dated before today comes in as sat", async () => {
  const { repos, packs, gateway } = await setup("m2-no-positions");
  const preview = await importScheme(
    { repos, packs, gateway },
    COURSE,
    { planningFile: SHEET, scheduleFile: DOC },
    "2026-12-01",
  );
  expect(preview.changes).toEqual([
    { id: "a-ch2", title: "20 mark", change: "changed" },
  ]);
});

test("a file outside the course's planning files, an unreadable sheet and an unlocked pack are refused", async () => {
  const { repos, packs, gateway } = await setup("m2-no-positions");
  const ask = (planningFile: string) =>
    importScheme(
      { repos, packs, gateway },
      COURSE,
      { planningFile, scheduleFile: null },
      "2026-11-20",
    );
  expect((await refusal(() => ask("ibdp/Planning/IB.xlsx"))).status).toBe(422);
  const bad = await refusal(() => ask("ial/Planning/Bad.xlsx"));
  expect([bad.status, bad.code]).toEqual([422, "unreadable-planning-file"]);
  const draft = await setup("m2-draft-pack");
  const locked = await refusal(() =>
    importScheme(
      { repos: draft.repos, packs: draft.packs, gateway: draft.gateway },
      COURSE,
      { planningFile: SHEET, scheduleFile: null },
      "2026-11-20",
    ),
  );
  expect(locked.status).toBe(409);
});

const assessmentsOf = (items: { kind: string; id: string }[]) =>
  items.filter((i) => i.kind === "assessment").map((i) => i.id);

test("an import with no schedule keeps every stored assessment, lists none as removed, and accepting it keeps them", async () => {
  const { repos, packs } = await setup("m2-no-positions");
  const stored = repos.scheme.items(COURSE);
  expect(assessmentsOf(stored)).toEqual(["a-ch2", "a-ch3"]);
  // the sheet loses a chapter, so something does change
  const sheet = await buildSyntheticPlanningSheet(
    SYNTHETIC_PLANNING_ROWS.filter((r) => r[0] !== "4 Prices"),
  );
  const g = await syntheticGateway({ [SHEET]: sheet });
  const preview = await importScheme(
    { repos, packs, gateway: g },
    COURSE,
    { planningFile: SHEET, scheduleFile: null },
    "2026-11-20",
  );
  expect(preview.keptAssessments).toBe(2);
  expect(preview.changes).toEqual([
    { id: "ch4", title: "Prices", change: "removed" },
  ]);
  // her assessments are carried through exactly, in the places they had
  expect(preview.items.map((i) => i.id)).toEqual([
    "ch1",
    "ch2",
    "a-ch2",
    "ch3",
    "a-ch3",
  ]);
  expect(preview.items.filter((i) => i.kind === "assessment")).toEqual(
    stored
      .filter((i) => i.kind === "assessment")
      .map((i) => ({
        ...i,
        order: preview.items.find((p) => p.id === i.id)?.order,
      })),
  );
  // accepting is saving the preview's items
  saveScheme(
    repos,
    packs,
    COURSE,
    preview.items,
    repos.scheme.overrides(COURSE),
  );
  expect(assessmentsOf(repos.scheme.items(COURSE))).toEqual(["a-ch2", "a-ch3"]);
});

test("with a schedule, a stored assessment the schedule does not have is listed as removed", async () => {
  const { repos, packs } = await setup("m2-no-positions");
  const g = await syntheticGateway({
    [SHEET]: await buildSyntheticPlanningSheet(),
    [DOC]: await buildSyntheticSchedule([
      ["27 Nov", "Chapters 1-2", "20 mark"],
    ]),
  });
  const preview = await importScheme(
    { repos, packs, gateway: g },
    COURSE,
    { planningFile: SHEET, scheduleFile: DOC },
    "2026-11-20",
  );
  expect(preview.keptAssessments).toBe(0);
  expect(preview.changes).toEqual([
    { id: "a-ch3", title: "12 mark", change: "removed" },
  ]);
  expect(assessmentsOf(preview.items)).toEqual(["a-ch2"]);
});

test("a row she added is kept by a re-import, in its place, and the preview says it is kept", async () => {
  const { repos, packs, gateway } = await setup("m2-no-positions");
  const stored = repos.scheme.items(COURSE);
  const added: SowItem = {
    ...(stored[0] as SowItem),
    id: "revision-mock-revision",
    kind: "revision",
    title: "Mock revision",
    lessons: 2,
    packRefs: [],
    assessment: null,
    provenance: { origin: "teacher", ai: null },
    addedByHer: true,
  };
  const at = stored.findIndex((i) => i.id === "ch2");
  const withRow = [...stored];
  withRow.splice(at + 1, 0, added);
  saveScheme(
    repos,
    packs,
    COURSE,
    withRow.map((i, n) => ({ ...i, order: n + 1 })),
    repos.scheme.overrides(COURSE),
  );
  for (const schedule of [null, DOC]) {
    const preview = await importScheme(
      { repos, packs, gateway },
      COURSE,
      { planningFile: SHEET, scheduleFile: schedule },
      "2026-11-20",
    );
    const ids = preview.items.map((i) => i.id);
    expect(ids[ids.indexOf("ch2") + 1]).toBe("revision-mock-revision");
    expect(preview.items.map((i) => i.order)).toEqual(
      preview.items.map((_, n) => n + 1),
    );
    expect(preview.changes).toContainEqual({
      id: "revision-mock-revision",
      title: "Mock revision",
      change: "kept",
    });
    expect(preview.changes.filter((c) => c.change === "removed")).toEqual([]);
  }
});

/** The stored scheme with her edit on one imported item: hers by provenance, but not created by her. */
async function withEditedAssessment(id: string) {
  const s = await setup("m2-no-positions");
  const stored = s.repos.scheme.items(COURSE);
  saveScheme(
    s.repos,
    s.packs,
    COURSE,
    stored.map((i) =>
      i.id === id
        ? { ...i, title: "Edited", provenance: { origin: "teacher", ai: null } }
        : i,
    ),
    s.repos.scheme.overrides(COURSE),
  );
  return s;
}

test("an edited schedule assessment the schedule drops is removed, not kept", async () => {
  const { repos, packs } = await withEditedAssessment("a-ch3");
  const g = await syntheticGateway({
    [SHEET]: await buildSyntheticPlanningSheet(),
    [DOC]: await buildSyntheticSchedule([
      ["27 Nov", "Chapters 1-2", "20 mark"],
    ]),
  });
  const preview = await importScheme(
    { repos, packs, gateway: g },
    COURSE,
    { planningFile: SHEET, scheduleFile: DOC },
    "2026-11-20",
  );
  expect(preview.changes).toContainEqual({
    id: "a-ch3",
    title: "Edited",
    change: "removed",
  });
  expect(preview.changes.filter((c) => c.change === "kept")).toEqual([]);
  expect(assessmentsOf(preview.items)).toEqual(["a-ch2"]);
});

test("an edited schedule assessment whose chapter changed is removed and added, never duplicated", async () => {
  const { repos, packs } = await withEditedAssessment("a-ch2");
  const g = await syntheticGateway({
    [SHEET]: await buildSyntheticPlanningSheet(),
    [DOC]: await buildSyntheticSchedule([
      ["27 Nov", "Chapters 1-3", "20 mark"],
    ]),
  });
  const preview = await importScheme(
    { repos, packs, gateway: g },
    COURSE,
    { planningFile: SHEET, scheduleFile: DOC },
    "2026-11-20",
  );
  const ids = preview.items.map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).not.toContain("a-ch2");
  expect(preview.changes).toContainEqual({
    id: "a-ch2",
    title: "Edited",
    change: "removed",
  });
  expect(preview.changes.filter((c) => c.change === "kept")).toEqual([]);
});
