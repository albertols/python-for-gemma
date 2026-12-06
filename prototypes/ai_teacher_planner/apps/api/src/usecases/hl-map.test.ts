import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPrompt, getSkill, type SkillId } from "@planner/ai";
import { FakeAiProvider } from "@planner/ai/fake";
import type { SowItem } from "@planner/domain";
import { FAKE_AI_OUTPUTS } from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { ApiError } from "../errors.ts";
import { createRepos } from "../repos/sqlite/index.ts";
import { createPackStore } from "../repos/sqlite/pack-store.ts";
import { migratedDb, testConfig } from "../test-support.ts";
import { type AiItem, type JobContext, whenIdle } from "./ai-jobs.ts";
import { firstRun } from "./first-run.ts";
import {
  HL_MAP_KIND,
  hlMapView,
  lockHlMap,
  proposeHlMap,
  registerHlMapHandler,
  saveHlPrerequisites,
  unlockHlMap,
} from "./hl-map.ts";
import { reviewItem } from "./review-item.ts";
import { saveScheme } from "./scheme.ts";
import { IB_COURSE, seedHlMap } from "./seed-m4.ts";

const SKILL = "planner-hl-prerequisites" as const;
const NOW = new Date("2026-11-25T10:00:00Z");
const TEACHER = { role: "teacher" } as const;
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

type Link = { hlItemId: string; prerequisiteItemIds: string[]; reason: string };

/**
 * The seeded IB scheme for the map: core k1, k2, k3 (chapters 1 to 3), HL h1 (chapter 6), h2 and
 * p3 "Paper 3 preparation" (no chapter), none of them needing anything yet. The fake answers
 * `links` when given, else the planner's own fake (h1 needs k2; h2 and p3 nothing).
 */
async function world(links?: Link[]) {
  registerHlMapHandler();
  const db = migratedDb();
  const repos = createRepos(db);
  firstRun(repos);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hl-map-"));
  dirs.push(dir);
  const packs = createPackStore(db, dir);
  await seedHlMap(repos, packs, () => NOW);
  const ai = new FakeAiProvider(
    links
      ? { [SKILL]: { links } }
      : (FAKE_AI_OUTPUTS as Partial<Record<SkillId, unknown>>),
  );
  const ctx: JobContext = { repos, ai, now: () => NOW, config: testConfig };
  return { ctx, repos, packs, ai };
}

async function proposed(w: Awaited<ReturnType<typeof world>>) {
  const run = proposeHlMap(w.ctx, w.packs, IB_COURSE);
  await whenIdle(w.ctx);
  const done = w.repos.ai.getRun(run.id);
  expect(done?.status, done?.failure ?? "").toBe("done");
  return done;
}

const mapItems = (w: { repos: JobContext["repos"] }): AiItem[] =>
  w.repos.ai.listItems().filter((i) => i.kind === HL_MAP_KIND);
const itemFor = (w: { repos: JobContext["repos"] }, target: string) => {
  const found = mapItems(w).findLast((i) => i.target === target);
  if (!found) throw new Error(`no suggestion for ${target}`);
  return found;
};
const stored = (w: { repos: JobContext["repos"] }, id: string): SowItem => {
  const found = w.repos.scheme.items(IB_COURSE).find((i) => i.id === id);
  if (!found) throw new Error(`no item ${id}`);
  return found;
};
async function refusal(p: Promise<unknown> | (() => unknown)) {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("it was not refused");
}

test("one reviewable item per HL topic, with its reason", async () => {
  const w = await world([
    {
      hlItemId: "h1",
      prerequisiteItemIds: ["k2", "h2", "zz", "k2"],
      reason: "Debt and equity financing is read from the final accounts.",
    },
    { hlItemId: "h2", prerequisiteItemIds: [], reason: "Stands alone." },
    { hlItemId: "p3", prerequisiteItemIds: [], reason: "Revision." },
    { hlItemId: "h2", prerequisiteItemIds: ["k1"], reason: "Twice." },
    { hlItemId: "k1", prerequisiteItemIds: ["k2"], reason: "Not HL." },
  ]);
  const run = await proposed(w);
  const items = mapItems(w);
  expect(items.map((i) => i.target)).toEqual(["h1", "h2", "p3"]);
  expect(items.every((i) => i.review === "suggested")).toBe(true);
  expect(items.every((i) => i.courseId === IB_COURSE)).toBe(true);
  expect(items[0]?.data).toEqual({
    hlItemId: "h1",
    title: "Invented chapter 6",
    prerequisiteItemIds: ["k2"],
    reason: "Debt and equity financing is read from the final accounts.",
  });
  // what was dropped is counted, never repeated in the model's words
  expect(run?.note).toBe(
    "2 prerequisites were left out: they are not core topics of this scheme. 2 suggestions were left out: they were not for an HL topic of this scheme, or repeated one.",
  );

  const view = hlMapView(w.repos, w.packs, IB_COURSE);
  expect(view.topics.map((t) => [t.id, t.code, t.title])).toEqual([
    ["h1", "6", "Invented chapter 6"],
    ["h2", "", "Invented HL extension"],
    ["p3", "", "Paper 3 preparation"],
  ]);
  expect(view.waiting).toBe(3);
  expect(view.topics[0]?.suggestion).toMatchObject({
    review: "suggested",
    prerequisiteItemIds: ["k2"],
    reason: "Debt and equity financing is read from the final accounts.",
    provenance: { origin: "ai", ai: { skillId: SKILL, review: "suggested" } },
  });
  expect(view.coreItems.map((c) => [c.id, c.code])).toEqual([
    ["k1", "1"],
    ["k2", "2"],
    ["k3", "3"],
  ]);
  // nothing in the scheme changed yet
  expect(stored(w, "h1").prerequisites).toEqual([]);
});

test("accepting sets the prerequisites and records AI provenance; editing records her version", async () => {
  const w = await world();
  await proposed(w);
  const before = stored(w, "h1");

  await reviewItem(w.ctx, TEACHER, itemFor(w, "h1").id, { state: "accepted" });
  const h1 = stored(w, "h1");
  expect(h1.prerequisites).toEqual(["k2"]);
  expect(h1.prerequisitesProvenance).toMatchObject({
    origin: "ai",
    ai: { skillId: SKILL, review: "accepted", provider: "fake" },
  });
  // the item's own provenance (who made the topic) is untouched
  expect(h1.provenance).toEqual(before.provenance);

  await reviewItem(w.ctx, TEACHER, itemFor(w, "h2").id, {
    state: "edited",
    data: { prerequisiteItemIds: ["k1", "k3"] },
  });
  const h2 = stored(w, "h2");
  expect(h2.prerequisites).toEqual(["k1", "k3"]);
  expect(h2.prerequisitesProvenance?.ai?.review).toBe("edited");

  await reviewItem(w.ctx, TEACHER, itemFor(w, "p3").id, { state: "rejected" });
  expect(stored(w, "p3").prerequisites).toEqual([]);
  expect(stored(w, "p3").prerequisitesProvenance).toBeUndefined();

  const view = hlMapView(w.repos, w.packs, IB_COURSE);
  // only p3 is left: rejecting Claude's suggestion is not an answer for the topic
  expect(view.waiting).toBe(1);
  expect(
    view.topics.map((t) => [t.id, t.prerequisites, t.suggestion?.review]),
  ).toEqual([
    ["h1", ["k2"], "accepted"],
    ["h2", ["k1", "k3"], "edited"],
    ["p3", [], "rejected"],
  ]);

  // her own edit on the map: hers, not the AI's
  saveHlPrerequisites(w.repos, IB_COURSE, "h1", ["k1"]);
  expect(stored(w, "h1").prerequisites).toEqual(["k1"]);
  expect(stored(w, "h1").prerequisitesProvenance).toEqual({
    origin: "teacher",
    ai: null,
  });
  // an edit naming something that is not a core topic is refused with the scheme's sentence
  const bad = await refusal(() =>
    saveHlPrerequisites(w.repos, IB_COURSE, "h1", ["h2"]),
  );
  expect(bad.status).toBe(422);
  expect(bad.issues).toEqual([
    '"h1" needs "h2" first, and only core topics can be needed first.',
  ]);
});

test("a suggestion that would make a loop is refused at review with the loop named", async () => {
  const w = await world([
    { hlItemId: "h1", prerequisiteItemIds: ["k1"], reason: "Needs k1." },
  ]);
  await proposed(w);
  // since the suggestion, she moved h1 to the core track and made k1 need it
  const items = w.repos.scheme
    .items(IB_COURSE)
    .map((i) =>
      i.id === "h1"
        ? { ...i, track: "core" as const }
        : i.id === "k1"
          ? { ...i, prerequisites: ["h1"] }
          : i,
    );
  saveScheme(w.repos, w.packs, IB_COURSE, items, []);

  const id = itemFor(w, "h1").id;
  const e = await refusal(
    reviewItem(w.ctx, TEACHER, id, { state: "accepted" }),
  );
  expect(e.status).toBe(422);
  expect(e.issues).toEqual(["These topics need each other in a loop: k1, h1."]);
  // nothing was stored and the suggestion still waits
  expect(stored(w, "h1").prerequisites).toEqual([]);
  expect(w.repos.ai.getItem(id)?.review).toBe("suggested");
});

test("the map cannot be locked while a suggestion is unreviewed", async () => {
  const w = await world();
  await proposed(w);
  const e = await refusal(() => lockHlMap(w.repos, IB_COURSE, NOW));
  expect(e.status).toBe(409);
  expect(e.code).toBe("unreviewed");
  expect(e.message).toBe(
    "Review every topic before you lock the map: 3 are waiting (Invented chapter 6, Invented HL extension, Paper 3 preparation).",
  );
  expect(hlMapView(w.repos, w.packs, IB_COURSE).lockedAt).toBeNull();

  for (const target of ["h1", "h2", "p3"])
    await reviewItem(w.ctx, TEACHER, itemFor(w, target).id, {
      state: target === "p3" ? "rejected" : "accepted",
    });
  // a rejected suggestion is not a review of the topic: she sets p3 herself
  saveHlPrerequisites(w.repos, IB_COURSE, "p3", ["k1"]);
  lockHlMap(w.repos, IB_COURSE, NOW);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).lockedAt).toBe(
    NOW.toISOString(),
  );
});

test("a topic nobody has reviewed waits: it counts, blocks the lock and is named", async () => {
  // the seeded scheme has three HL topics and no suggestion at all (as after items are added late)
  const w = await world();
  const view = hlMapView(w.repos, w.packs, IB_COURSE);
  expect(view.topics.map((t) => [t.id, t.reviewed])).toEqual([
    ["h1", false],
    ["h2", false],
    ["p3", false],
  ]);
  expect(view.waiting).toBe(3);
  const e = await refusal(() => lockHlMap(w.repos, IB_COURSE, NOW));
  expect([e.status, e.code, e.message]).toEqual([
    409,
    "unreviewed",
    "Review every topic before you lock the map: 3 are waiting (Invented chapter 6, Invented HL extension, Paper 3 preparation).",
  ]);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).lockedAt).toBeNull();
});

test("an empty list set by her is a review, and so is an accepted or edited suggestion, even an empty one", async () => {
  const w = await world([
    { hlItemId: "h1", prerequisiteItemIds: [], reason: "Nothing." },
    { hlItemId: "h2", prerequisiteItemIds: ["k1"], reason: "One." },
  ]);
  await proposed(w);
  await reviewItem(w.ctx, TEACHER, itemFor(w, "h1").id, { state: "accepted" });
  await reviewItem(w.ctx, TEACHER, itemFor(w, "h2").id, {
    state: "edited",
    data: {
      hlItemId: "h2",
      title: "Invented HL extension",
      prerequisiteItemIds: [],
      reason: "",
    },
  });
  // p3 got no suggestion; she says it needs nothing first
  expect(hlMapView(w.repos, w.packs, IB_COURSE).waiting).toBe(1);
  saveHlPrerequisites(w.repos, IB_COURSE, "p3", []);
  const view = hlMapView(w.repos, w.packs, IB_COURSE);
  expect(view.topics.map((t) => [t.id, t.reviewed])).toEqual([
    ["h1", true],
    ["h2", true],
    ["p3", true],
  ]);
  expect(view.topics[2]?.prerequisitesProvenance?.origin).toBe("teacher");
  expect(view.waiting).toBe(0);
  lockHlMap(w.repos, IB_COURSE, NOW);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).lockedAt).not.toBeNull();
});

test("a rejected suggestion leaves the topic unreviewed until she sets it herself", async () => {
  const w = await world();
  await proposed(w);
  for (const t of ["h1", "h2", "p3"])
    await reviewItem(w.ctx, TEACHER, itemFor(w, t).id, { state: "rejected" });
  expect(hlMapView(w.repos, w.packs, IB_COURSE).waiting).toBe(3);
  await expect(
    refusal(() => lockHlMap(w.repos, IB_COURSE, NOW)),
  ).resolves.toMatchObject({
    code: "unreviewed",
  });
  for (const t of ["h1", "h2", "p3"])
    saveHlPrerequisites(w.repos, IB_COURSE, t, []);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).waiting).toBe(0);
});

test("asking again also covers a topic added after the first map", async () => {
  const w = await world([
    { hlItemId: "h4", prerequisiteItemIds: ["k1"], reason: "Late." },
  ]);
  await proposed(w);
  const added: SowItem = {
    ...stored(w, "h2"),
    id: "h4",
    title: "A late HL topic",
  };
  saveScheme(
    w.repos,
    w.packs,
    IB_COURSE,
    [...w.repos.scheme.items(IB_COURSE), added],
    [],
  );
  await proposed(w);
  expect(itemFor(w, "h4").review).toBe("suggested");
});

test("a locked map refuses edits until unlocked", async () => {
  const w = await world();
  for (const t of ["h1", "h2", "p3"])
    saveHlPrerequisites(w.repos, IB_COURSE, t, []);
  lockHlMap(w.repos, IB_COURSE, NOW);

  const put = await refusal(() =>
    saveHlPrerequisites(w.repos, IB_COURSE, "h1", ["k2"]),
  );
  expect([put.status, put.code]).toEqual([409, "map-locked"]);
  const ask = await refusal(() => proposeHlMap(w.ctx, w.packs, IB_COURSE));
  expect([ask.status, ask.code]).toEqual([409, "map-locked"]);
  // the scheme screen cannot change a prerequisite behind the lock either...
  const items = w.repos.scheme.items(IB_COURSE);
  const scheme = await refusal(() =>
    saveScheme(
      w.repos,
      w.packs,
      IB_COURSE,
      items.map((i) => (i.id === "h2" ? { ...i, prerequisites: ["k1"] } : i)),
      [],
    ),
  );
  expect([scheme.status, scheme.code]).toEqual([409, "map-locked"]);
  // ...but every other edit of the scheme still goes through
  saveScheme(
    w.repos,
    w.packs,
    IB_COURSE,
    items.map((i) => (i.id === "h2" ? { ...i, lessons: 3 } : i)),
    [],
  );
  expect(stored(w, "h2").lessons).toBe(3);
  expect(stored(w, "h2").prerequisites).toEqual([]);

  unlockHlMap(w.repos, IB_COURSE);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).lockedAt).toBeNull();
  saveHlPrerequisites(w.repos, IB_COURSE, "h1", ["k2"]);
  expect(stored(w, "h1").prerequisites).toEqual(["k2"]);
});

test("the model is sent codes and titles only", async () => {
  const w = await world();
  // things the model must never see: her notes, counts, dates and the course
  const items = w.repos.scheme.items(IB_COURSE).map((i) => ({
    ...i,
    note: `A private note about ${i.id}`,
    availableFrom: i.track === "hl" ? "2027-01-04" : null,
  }));
  saveScheme(w.repos, w.packs, IB_COURSE, items, []);
  await proposed(w);

  const call = w.ai.calls[0];
  expect(call?.skillId).toBe(SKILL);
  const skill = getSkill(SKILL);
  const clean = skill.input.parse(call?.input);
  expect(clean).toEqual({
    hlItems: [
      { id: "h1", code: "6", title: "Invented chapter 6" },
      { id: "h2", code: "", title: "Invented HL extension" },
      { id: "p3", code: "", title: "Paper 3 preparation" },
    ],
    coreItems: [
      { id: "k1", code: "1", title: "Invented chapter 1" },
      { id: "k2", code: "2", title: "Invented chapter 2" },
      { id: "k3", code: "3", title: "Invented chapter 3" },
    ],
  });
  const prompt = buildPrompt(skill, "SKILL", call?.input, call?.text ?? null);
  for (const secret of [
    "private note",
    "2027-01-04",
    IB_COURSE,
    "IB H",
    '"lessons"',
  ])
    expect(prompt, secret).not.toContain(secret);
  expect(call?.text).toBeNull();
  expect(call?.attachments).toEqual([]);
});

test("asking again sets the older waiting suggestions aside, so the map cannot lock while one still waits", async () => {
  // the review's sequence: ask twice, reject the newest suggestions, then lock
  const w = await world();
  await proposed(w);
  const first = mapItems(w);
  const second = await proposed(w);
  // the first run's suggestions were replaced by the second's, and the note says so
  for (const old of first)
    expect(w.repos.ai.getItem(old.id)?.review, old.target).toBe("rejected");
  expect(second?.note).toBe(
    "3 older suggestions were set aside: this map replaced them.",
  );
  const pending = w.repos.ai
    .listItems({ review: "suggested" })
    .filter((i) => i.kind === HL_MAP_KIND);
  expect(pending.map((i) => i.runId)).toEqual([
    second?.id,
    second?.id,
    second?.id,
  ]);
  for (const target of ["h1", "h2", "p3"])
    await reviewItem(w.ctx, TEACHER, itemFor(w, target).id, {
      state: "rejected",
    });
  // no suggestion waits; the rejected topics still need her own answer
  for (const target of ["h1", "h2", "p3"])
    saveHlPrerequisites(w.repos, IB_COURSE, target, []);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).waiting).toBe(0);
  lockHlMap(w.repos, IB_COURSE, NOW);
  expect(hlMapView(w.repos, w.packs, IB_COURSE).lockedAt).not.toBeNull();
});

test("the lock counts every waiting map suggestion of the course, even one whose topic left the map", async () => {
  const w = await world();
  await proposed(w);
  for (const target of ["h1", "p3"])
    await reviewItem(w.ctx, TEACHER, itemFor(w, target).id, {
      state: "accepted",
    });
  // h2 moved to the core track: it is no longer on the map, but its suggestion still waits
  saveScheme(
    w.repos,
    w.packs,
    IB_COURSE,
    w.repos.scheme
      .items(IB_COURSE)
      .map((i) => (i.id === "h2" ? { ...i, track: "core" as const } : i)),
    [],
  );
  const view = hlMapView(w.repos, w.packs, IB_COURSE);
  expect(view.topics.map((t) => t.id)).toEqual(["h1", "p3"]);
  expect(view.waiting).toBe(1);
  const e = await refusal(() => lockHlMap(w.repos, IB_COURSE, NOW));
  expect([e.status, e.code, e.message]).toEqual([
    409,
    "unreviewed",
    "Review every topic before you lock the map: 1 is waiting.",
  ]);
});
