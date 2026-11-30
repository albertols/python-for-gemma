import type {
  ExtraReason,
  ExtraTimeRow,
  IsoDate,
  PlanInputs,
  Provenance,
  SowItem,
} from "@planner/domain";
import { TEACHER } from "@planner/domain";
import { ruleWorld } from "./rule-world.ts";

const COURSE = "ial-business-u4";
const TODAY = "2026-11-30";

const base: Omit<SowItem, "id" | "order" | "kind" | "lessons" | "title"> = {
  courseId: COURSE,
  track: "core",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: null,
  provenance: TEACHER,
};
const topic = (n: number, lessons: number): SowItem => ({
  ...base,
  id: `c${n}`,
  order: n,
  kind: "teaching",
  lessons,
  title: `Topic ${n}`,
});

/** A synthetic AI run: no real model, no real page. */
const ai = (sources: ExtraReason["sources"]): Provenance => ({
  origin: "ai",
  ai: {
    runId: "run-spread-fixture",
    provider: "fake",
    model: "fake",
    skillId: "planner-rank-extra-time",
    at: "2026-11-30T09:00:00.000Z",
    sources,
    review: "accepted",
  },
});
const reason = (
  kind: ExtraReason["kind"],
  text: string,
  sources: ExtraReason["sources"] = [],
): ExtraReason => ({ kind, text, sources });
const row = (
  itemId: string,
  priority: ExtraTimeRow["priority"],
  cap: ExtraTimeRow["cap"],
  reasons: ExtraReason[],
): ExtraTimeRow => ({
  itemId,
  priority,
  cap,
  reasons,
  note: null,
  provenance: ai(reasons.flatMap((r) => r.sources)),
});

/** A new copy each call, so a test may change the rows it is given. */
function spreadRows(): ExtraTimeRow[] {
  const models = () => reason("applies-models", "applies the invented mix");
  const broad = () => reason("broad-content", "covers many invented points");
  return [
    row("c28", 1, 2, [reason("applies-models", "applies two invented models")]),
    row("c29", 1, 2, [
      reason("applies-models", "applies an invented matrix"),
      reason("often-examined", "set in most invented past papers", [
        {
          url: "https://example.org/invented-report",
          title: "Invented report",
          opened: true,
        },
      ]),
    ]),
    row("c30", 2, 1, [
      reason("often-examined", "asked about in invented reports", [
        {
          url: "https://example.org/invented-list",
          title: "Invented list",
          opened: false,
        },
      ]),
    ]),
    row("c32", 2, 1, [models()]),
    row("c33", 2, 1, [models()]),
    row("c34", 2, 1, [models()]),
    row("c27", 3, 1, [broad()]),
    row("c31", 3, 1, [broad()]),
  ];
}

/**
 * A synthetic "Needs more time" list for `spreadWorld` (`ai` provenance, review
 * `accepted`): Topic 28 and 29 first, up to 2 each; Topic 30, 32, 33 and 34
 * next, 1 each; Topic 27 and 31 last, 1 each. c30's only source was not opened.
 */
export const SPREAD_ROWS: ExtraTimeRow[] = spreadRows();

/**
 * The world M2c spreads extra lessons in: `ruleWorld` (30 Nov 2026, the Year 13
 * mocks, WBS14 on 1 Jun, two revision weeks, her report rule) with Unit 4's
 * scheme from Topic 27 to Topic 34 after c1, c2 and a1 (sat on 24 Nov).
 * Assessment 30 (20 marks, 30 minutes, a whole lesson, covering Topic 27 to 30)
 * is planned on `a30` (8 Mar by default; null leaves it out of the scheme).
 * Every group is at c27#1 with c1 and c2 done. The spread is `rows` (default
 * `SPREAD_ROWS`) with `buffer` (default 2). Its plan drafts nothing: Report 2 is
 * covered by a1, Report 3 is the mocks and Report 4 by a30. A new object each call.
 */
export function spreadWorld(
  options: {
    a30?: IsoDate | null;
    buffer?: number;
    rows?: ExtraTimeRow[];
  } = {},
): PlanInputs {
  const w = ruleWorld();
  const kept = w.items.filter((i) => ["c1", "c2", "a1"].includes(i.id));
  const a30Date = options.a30 === undefined ? "2027-03-08" : options.a30;
  const a30: SowItem[] =
    a30Date === null
      ? []
      : [
          {
            ...base,
            id: "a30",
            order: 30.5,
            kind: "assessment",
            lessons: 0,
            title: "Assessment 30",
            assessment: {
              date: a30Date,
              type: "Test",
              marks: 20,
              durationMinutes: 30,
              slotUse: "whole",
              status: "planned",
              covers: ["c27", "c28", "c29", "c30"],
            },
          },
        ];
  return {
    ...w,
    items: [
      ...kept,
      topic(27, 4),
      topic(28, 5),
      topic(29, 5),
      topic(30, 5),
      ...a30,
      topic(31, 4),
      topic(32, 5),
      topic(33, 5),
      topic(34, 4),
    ],
    positions: w.groups.map((g) => ({
      groupId: g.id,
      nextLessonId: "c27#1",
      doneItemIds: ["c1", "c2"],
      asOf: TODAY,
    })),
    spread: {
      rows: options.rows ?? spreadRows(),
      buffer: options.buffer ?? 2,
    },
  };
}
