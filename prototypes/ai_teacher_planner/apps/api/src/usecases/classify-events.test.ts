import {
  buildPrompt,
  type ClassifyCalendarEventsInput,
  getSkill,
} from "@planner/ai";
import { FakeAiProvider } from "@planner/ai/fake";
import {
  type CalendarRow,
  type EventClassification,
  TEACHER_PRINCIPAL,
} from "@planner/domain";
import { FAKE_AI_OUTPUTS } from "@planner/fixtures";
import { expect, test } from "vitest";
import { createApp } from "../app.ts";
import { ApiError } from "../errors.ts";
import { createRepos } from "../repos/sqlite/index.ts";
import {
  fakeGateway,
  migratedDb,
  syntheticGateway,
  testConfig,
} from "../test-support.ts";
import {
  getItemHandler,
  type JobContext,
  registerItemHandler,
  whenIdle,
} from "./ai-jobs.ts";
import {
  EVENT_SUGGESTION_KIND,
  eventSuggestionHandler,
  NOTHING_TO_ASK,
  openCandidates,
  registerEventSuggestionHandler,
  suggestEventClassifications,
} from "./classify-events.ts";
import { firstRun } from "./first-run.ts";
import { importCalendar } from "./import-calendar.ts";
import { reviewItem } from "./review-item.ts";

const SKILL = "planner-classify-calendar-events" as const;
const NOW = new Date("2026-11-24T10:00:00Z");
const TEACHER = { role: "teacher" } as const;

type Suggestion = {
  wordingKey: string;
  category: string;
  suggestion: "cancels" | "no-effect" | "unsure";
  reason: string;
};
const says = (
  wordingKey: string,
  suggestion: Suggestion["suggestion"] = "unsure",
  category = "other",
): Suggestion => ({
  wordingKey,
  category,
  suggestion,
  reason: `reason for ${wordingKey}`,
});

/**
 * The synthetic year. Its events marked "not sure" with no confirmation are "First day of term
 * for students" and "HOLIDAY?????" on the whole-school calendar, and "Geography trip" for Year 12.
 */
async function world(fixture: unknown = { suggestions: [] }) {
  registerEventSuggestionHandler();
  const repos = createRepos(migratedDb());
  firstRun(repos);
  await importCalendar({
    gateway: await syntheticGateway(),
    repos,
    now: () => NOW,
  });
  const ai = new FakeAiProvider({ [SKILL]: fixture });
  const ctx: JobContext = { repos, ai, now: () => NOW, config: testConfig };
  return { ctx, repos, ai };
}
type World = Awaited<ReturnType<typeof world>>;

async function run(w: World) {
  const started = suggestEventClassifications(w.ctx);
  await whenIdle(w.ctx);
  return w.repos.ai.getRun(started.id);
}

const sentTo = (w: World, call = 0) =>
  getSkill(SKILL).input.parse(
    w.ai.calls[call]?.input,
  ) as ClassifyCalendarEventsInput;

const confirm = (
  w: World,
  id: string,
  wordingKey: string,
  yearGroup: EventClassification["yearGroup"],
) =>
  w.repos.events.upsert(
    {
      id,
      wordingKey,
      yearGroup,
      onlyDates: null,
      decision: "no-effect",
      groupIds: null,
      periods: null,
      until: null,
      provenance: "teacher",
    },
    NOW.toISOString(),
  );

/** Rewrites the stored calendar rows, keeping the import's file record. */
function rewriteRows(w: World, edit: (rows: CalendarRow[]) => CalendarRow[]) {
  const latest = w.repos.calendar.latestImport();
  if (!latest) throw new Error("no import");
  const { id: _id, ...file } = latest;
  w.repos.calendar.replaceCalendar({
    file,
    rows: edit(w.repos.calendar.rows()),
    windows: w.repos.calendar.windows(),
    evenings: w.repos.calendar.evenings(),
  });
}

test("the input sent to the model holds event text for Years 11 to 13 and the school column only", async () => {
  const w = await world();
  // text in every other place a row can hold it: none of it may reach the model
  rewriteRows(w, (rows) =>
    rows.map((r) =>
      r.date === "2026-12-02"
        ? {
            ...r,
            afterSchool: "After-school club fair",
            datesOfImportance: "Diwali celebration",
            byYear: {
              ...r.byYear,
              9: {
                events: "Year 9 museum visit",
                communication: null,
                assessments: null,
                assessmentsALevel: null,
                assessmentsIb: null,
              },
              12: {
                events: "Geography trip",
                communication: "Letters home about the trip",
                assessments: "IGCSE paper in the wrong column",
                assessmentsALevel: "A level paper in the wrong column",
                assessmentsIb: null,
              },
            },
          }
        : r,
    ),
  );
  await run(w);
  expect(sentTo(w)).toEqual({
    candidates: [
      {
        wordingKey: "first day of term for students",
        text: "First day of term for students",
        yearGroup: null,
        column: "secondary",
      },
      {
        wordingKey: "geography trip",
        text: "Geography trip",
        yearGroup: 12,
        column: "events",
      },
      {
        wordingKey: "holiday?????",
        text: "HOLIDAY?????",
        yearGroup: null,
        column: "secondary",
      },
    ],
  });
  const prompt = buildPrompt(getSkill(SKILL), "S", w.ai.calls[0]?.input, null);
  // no dates, no other columns or years, no rows, and nothing the pre-sort already settled
  for (const leak of [
    "2026-",
    "2027-",
    "After-school",
    "Diwali",
    "Year 9",
    "Letters home",
    "wrong column",
    "Mock exams",
    "Staff training",
    "Study leave",
    "synthetic-",
    "W1",
    "W2",
  ])
    expect(prompt, leak).not.toContain(leak);
});

test("an event she has already confirmed is not asked about", async () => {
  const w = await world();
  confirm(w, "c1", "geography trip", 12);
  await run(w);
  expect(sentTo(w).candidates.map((c) => c.wordingKey)).toEqual([
    "first day of term for students",
    "holiday?????",
  ]);
});

test("with nothing marked not sure left, the job is refused with 409 and no run starts", async () => {
  const w = await world();
  confirm(w, "c1", "geography trip", 12);
  confirm(w, "c2", "first day of term for students", null);
  confirm(w, "c3", "holiday?????", null);
  const refusal = (() => {
    try {
      suggestEventClassifications(w.ctx);
    } catch (e) {
      return e;
    }
  })();
  expect(refusal).toBeInstanceOf(ApiError);
  expect(refusal).toMatchObject({
    status: 409,
    code: "nothing-to-ask",
    message: NOTHING_TO_ASK,
  });
  expect(NOTHING_TO_ASK).toBe(
    "There are no events marked not sure left to ask about.",
  );
  expect(w.repos.ai.listRuns()).toEqual([]);
});

test("each suggestion becomes one event-suggestion item, targeted at that wording in that year, and nothing is classified", async () => {
  const w = await world({
    suggestions: [
      says("geography trip", "unsure", "trip"),
      says("holiday?????", "cancels"),
    ],
  });
  const done = await run(w);
  expect(done?.status).toBe("done");
  expect(done?.note).toBeNull();
  expect(
    w.repos.ai.listItems().map((i) => ({
      kind: i.kind,
      target: i.target,
      courseId: i.courseId,
      review: i.review,
      data: i.data,
    })),
  ).toEqual([
    {
      kind: EVENT_SUGGESTION_KIND,
      target: "12|geography trip",
      courseId: null,
      review: "suggested",
      data: {
        wordingKey: "geography trip",
        text: "Geography trip",
        yearGroup: 12,
        category: "trip",
        suggestion: "unsure",
        reason: "reason for geography trip",
      },
    },
    {
      kind: EVENT_SUGGESTION_KIND,
      target: "school|holiday?????",
      courseId: null,
      review: "suggested",
      data: {
        wordingKey: "holiday?????",
        text: "HOLIDAY?????",
        yearGroup: null,
        category: "other",
        suggestion: "cancels",
        reason: "reason for holiday?????",
      },
    },
  ]);
  expect(EVENT_SUGGESTION_KIND).toBe("event-suggestion");
  expect(w.repos.events.list()).toEqual([]);
});

test("one wording asked for two years gets an item for each year", async () => {
  const w = await world({ suggestions: [says("geography trip")] });
  // the same trip is listed for Year 13 too on the same day
  rewriteRows(w, (rows) =>
    rows.map((r) =>
      r.date === "2026-12-02"
        ? {
            ...r,
            byYear: {
              ...r.byYear,
              13: {
                events: "Geography  trip",
                communication: null,
                assessments: null,
                assessmentsALevel: null,
                assessmentsIb: null,
              },
            },
          }
        : r,
    ),
  );
  await run(w);
  expect(
    sentTo(w)
      .candidates.filter((c) => c.wordingKey === "geography trip")
      .map((c) => c.yearGroup),
  ).toEqual([12, 13]);
  expect(w.repos.ai.listItems().map((i) => i.target)).toEqual([
    "12|geography trip",
    "13|geography trip",
  ]);
});

test("one wording unsure in two cells of one year is asked about once, so one run makes one item per target", () => {
  const trip = (column: "events" | "assessments") => ({
    wordingKey: "geography trip",
    text: "Geography trip",
    column,
    yearGroup: 12 as const,
    dates: ["2026-12-02"],
    presort: {
      category: "trip" as const,
      suggestion: "unsure" as const,
      rule: "trip",
    },
  });
  const open = openCandidates([trip("events"), trip("assessments")], []);
  expect(open.map((c) => [c.yearGroup, c.wordingKey, c.column])).toEqual([
    [12, "geography trip", "events"],
  ]);
});

test("a suggestion for a wording that was not asked about, or a repeated one, is left out and counted in the run's note", async () => {
  const w = await world({
    suggestions: [
      says("mock exams", "cancels"),
      says("geography trip"),
      says("geography trip", "cancels"),
      says("sports day"),
    ],
  });
  const done = await run(w);
  expect(done?.status).toBe("done");
  expect(
    w.repos.ai
      .listItems()
      .map((i) => [i.target, (i.data as Suggestion).suggestion]),
  ).toEqual([["12|geography trip", "unsure"]]);
  expect(done?.note).toBe(
    "3 suggestions were left out: they did not match an event that was asked about.",
  );
  const one = await world({
    suggestions: [says("sports day"), says("geography trip")],
  });
  expect((await run(one))?.note).toBe(
    "1 suggestion was left out: it did not match an event that was asked about.",
  );
});

test("asking again gives items with the same target, so the newest can replace the older one", async () => {
  const w = await world({ suggestions: [says("geography trip")] });
  await run(w);
  await run(w);
  const items = w.repos.ai.listItems();
  expect(items.map((i) => i.target)).toEqual([
    "12|geography trip",
    "12|geography trip",
  ]);
  expect(new Set(items.map((i) => i.runId)).size).toBe(2);
});

test("accepting a suggestion stores nothing in her confirmations; it only marks the suggestion reviewed", async () => {
  const w = await world({
    suggestions: [says("geography trip", "cancels", "trip")],
  });
  await run(w);
  const [item] = w.repos.ai.listItems();
  if (!item) throw new Error("no item");
  const reviewed = await reviewItem(w.ctx, TEACHER, item.id, {
    state: "accepted",
  });
  expect(reviewed.review).toBe("accepted");
  expect(w.repos.events.list()).toEqual([]);
  expect(w.repos.disruptions.list()).toEqual([]);
});

test("an edit may change the suggestion, category and reason, never which event it is about, and must keep the shape", async () => {
  const w = await world({
    suggestions: [says("geography trip", "unsure", "trip")],
  });
  await run(w);
  const [item] = w.repos.ai.listItems();
  if (!item) throw new Error("no item");
  const data = item.data as Record<string, unknown>;
  for (const bad of [
    { suggestion: "maybe" },
    { category: "sports" },
    { reason: "" },
    { reason: "x".repeat(201) },
    { wordingKey: "mock exams" },
    { yearGroup: 13 },
    { text: "Something else" },
  ]) {
    const refusal = await reviewItem(w.ctx, TEACHER, item.id, {
      state: "edited",
      data: { ...data, ...bad },
    }).catch((e: unknown) => e);
    expect(refusal, JSON.stringify(bad)).toBeInstanceOf(ApiError);
    expect(refusal, JSON.stringify(bad)).toMatchObject({ status: 422 });
    expect(w.repos.ai.getItem(item.id)?.review).toBe("suggested");
  }
  const edited = await reviewItem(w.ctx, TEACHER, item.id, {
    state: "edited",
    data: { ...data, suggestion: "no-effect", reason: "Only a few go." },
  });
  expect(edited.review).toBe("edited");
  expect(edited.data).toMatchObject({
    suggestion: "no-effect",
    reason: "Only a few go.",
  });
  expect(w.repos.events.list()).toEqual([]);
});

test("reviewing needs the report-calendar resource", async () => {
  const w = await world({ suggestions: [says("geography trip")] });
  await run(w);
  const [item] = w.repos.ai.listItems();
  if (!item) throw new Error("no item");
  expect(eventSuggestionHandler.resource).toBe("report-calendar");
  const refusal = await reviewItem(
    w.ctx,
    { role: "head-of-department" },
    item.id,
    {
      state: "accepted",
    },
  ).catch((e: unknown) => e);
  expect(refusal).toMatchObject({ status: 403 });
  expect(w.repos.ai.getItem(item.id)?.review).toBe("suggested");
});

test("the fake AI's canned answer for the running app suggests on the synthetic Geography trip", async () => {
  const w = await world(FAKE_AI_OUTPUTS[SKILL]);
  const done = await run(w);
  expect(done?.status).toBe("done");
  expect(done?.note).toBeNull();
  expect(w.repos.ai.listItems().map((i) => i.target)).toEqual([
    "12|geography trip",
  ]);
});

test("registerEventSuggestionHandler makes the event-suggestion handler the one that reviews use", () => {
  registerEventSuggestionHandler();
  expect(getItemHandler(SKILL)).toBe(eventSuggestionHandler);
});

test("the app registers the event-suggestion handler where it is built", () => {
  registerItemHandler(SKILL, { ...eventSuggestionHandler });
  createApp({
    ai: null,
    config: testConfig,
    db: migratedDb(),
    now: () => NOW,
    gateway: fakeGateway({}),
    principal: TEACHER_PRINCIPAL,
  });
  expect(getItemHandler(SKILL)).toBe(eventSuggestionHandler);
});
