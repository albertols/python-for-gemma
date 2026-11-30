import {
  draftsOf,
  freezeHorizonEnd,
  type PlanSnapshot,
  parseLessonId,
  sequence,
  slotDate,
} from "@planner/domain";
import { expect, test } from "vitest";
import { ruleWorld } from "./rule-world.ts";
import { SPREAD_ROWS, spreadWorld } from "./spread-world.ts";

const GROUPS = ["13 1", "13 3", "13 5"];

/** The group's last lesson of a scheme item (her own or an extra), as "MM-DD Pn". */
function lastContent(s: PlanSnapshot): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of GROUPS) {
    const keys = s.placements
      .filter(
        (p) =>
          p.groupId === g &&
          p.state === "planned" &&
          p.slotKey !== null &&
          parseLessonId(p.lessonId).kind !== "spare",
      )
      .map((p) => p.slotKey ?? "")
      .sort(
        (a, b) =>
          slotDate(a).localeCompare(slotDate(b)) ||
          Number(a.split("|")[2]) - Number(b.split("|")[2]),
      );
    const last = keys.at(-1) ?? "";
    out[g] = `${slotDate(last)} P${last.split("|")[2]}`;
  }
  return out;
}

test("the scheme is c1, c2, a1, Topic 27 to 30, Assessment 30, Topic 31 to 34", () => {
  const w = spreadWorld();
  expect(w.items.map((i) => [i.id, i.order, i.kind, i.lessons])).toEqual([
    ["c1", 1, "teaching", 3],
    ["c2", 2, "teaching", 3],
    ["a1", 3, "assessment", 0],
    ["c27", 27, "teaching", 4],
    ["c28", 28, "teaching", 5],
    ["c29", 29, "teaching", 5],
    ["c30", 30, "teaching", 5],
    ["a30", 30.5, "assessment", 0],
    ["c31", 31, "teaching", 4],
    ["c32", 32, "teaching", 5],
    ["c33", 33, "teaching", 5],
    ["c34", 34, "teaching", 4],
  ]);
  expect(
    w.items
      .filter((i) => i.order >= 27 && i.kind === "teaching")
      .map((i) => i.title),
  ).toEqual([27, 28, 29, 30, 31, 32, 33, 34].map((n) => `Topic ${n}`));
  expect(w.items.find((i) => i.id === "a1")?.assessment).toMatchObject({
    date: "2026-11-24",
    status: "sat",
  });
});

test("Assessment 30 is 20 marks, 30 minutes, a whole lesson on 8 March, covering Topic 27 to 30", () => {
  const a30 = spreadWorld().items.find((i) => i.id === "a30");
  expect(a30?.title).toBe("Assessment 30");
  expect(a30?.assessment).toEqual({
    date: "2027-03-08",
    type: "Test",
    marks: 20,
    durationMinutes: 30,
    slotUse: "whole",
    status: "planned",
    covers: ["c27", "c28", "c29", "c30"],
  });
  expect(
    spreadWorld({ a30: "2027-03-01" }).items.find((i) => i.id === "a30")
      ?.assessment?.date,
  ).toBe("2027-03-01");
  expect(spreadWorld({ a30: null }).items.some((i) => i.id === "a30")).toBe(
    false,
  );
});

test("every group is at Topic 27's first lesson, with c1 and c2 done", () =>
  expect(
    spreadWorld().positions.map((p) => [
      p.groupId,
      p.nextLessonId,
      p.doneItemIds,
      p.asOf,
    ]),
  ).toEqual(GROUPS.map((g) => [g, "c27#1", ["c1", "c2"], "2026-11-30"])));

test("the rest is ruleWorld: today, slots, exams, revision weeks and her rule", () => {
  const w = spreadWorld();
  const r = ruleWorld();
  expect(w.today).toBe("2026-11-30");
  expect(w.slots).toEqual(r.slots);
  expect(w.exams).toEqual(r.exams);
  expect(w.revisionWeeks).toBe(2);
  expect(w.drafting).toEqual(r.drafting);
});

test("the spread is SPREAD_ROWS with a buffer of 2, unless told otherwise", () => {
  expect(spreadWorld().spread).toEqual({ rows: SPREAD_ROWS, buffer: 2 });
  const rows = SPREAD_ROWS.slice(0, 2);
  expect(spreadWorld({ buffer: 4, rows }).spread).toEqual({ rows, buffer: 4 });
});

test("SPREAD_ROWS: priorities, caps and reasons as the plan's table", () => {
  expect(
    SPREAD_ROWS.map((r) => [
      r.itemId,
      r.priority,
      r.cap,
      r.reasons.map((x) => x.kind),
    ]),
  ).toEqual([
    ["c28", 1, 2, ["applies-models"]],
    ["c29", 1, 2, ["applies-models", "often-examined"]],
    ["c30", 2, 1, ["often-examined"]],
    ["c32", 2, 1, ["applies-models"]],
    ["c33", 2, 1, ["applies-models"]],
    ["c34", 2, 1, ["applies-models"]],
    ["c27", 3, 1, ["broad-content"]],
    ["c31", 3, 1, ["broad-content"]],
  ]);
  const c29 = SPREAD_ROWS.find((r) => r.itemId === "c29");
  expect(c29?.reasons[1]?.sources).toEqual([
    {
      url: "https://example.org/invented-report",
      title: "Invented report",
      opened: true,
    },
  ]);
  const c30 = SPREAD_ROWS.find((r) => r.itemId === "c30");
  expect(c30?.reasons[0]?.sources.map((s) => [s.url, s.opened])).toEqual([
    ["https://example.org/invented-list", false],
  ]);
  for (const r of SPREAD_ROWS) {
    expect(r.provenance.origin).toBe("ai");
    expect(r.provenance.ai?.review).toBe("accepted");
    expect(r.note).toBeNull();
  }
});

test("its plan without extras: drafts nothing, nothing short, and the measured dates", () => {
  const w = spreadWorld();
  const s = sequence({ ...w, spread: null });
  expect(draftsOf(s)).toEqual([]);
  expect(s.overflow).toEqual([]);
  expect(freezeHorizonEnd(w.today, w.slots)).toBe("2026-12-01");
  expect(lastContent(s)).toEqual({
    "13 1": "2027-04-21 P2",
    "13 3": "2027-04-22 P3",
    "13 5": "2027-04-20 P1",
  });
  expect(
    s.assessments
      .filter((a) => a.itemId === "a30")
      .map((a) => [a.groupId, a.slotKey]),
  ).toEqual([
    ["13 1", "13 1|2027-03-08|5"],
    ["13 3", "13 3|2027-03-09|5"],
    ["13 5", "13 5|2027-03-08|6"],
  ]);
  expect(
    s.checkpoints.find((c) => c.kind === "revision")?.perGroupDate,
  ).toEqual({
    "13 1": "2027-05-24",
    "13 3": "2027-05-18",
    "13 5": "2027-05-25",
  });
});

test("a new object each call", () => {
  const w = spreadWorld();
  w.items.pop();
  w.spread?.rows.pop();
  w.spread?.rows[0]?.reasons.pop();
  expect(spreadWorld().items.length).toBe(12);
  expect(spreadWorld().spread?.rows.length).toBe(8);
  expect(SPREAD_ROWS.length).toBe(8);
  expect(SPREAD_ROWS[0]?.reasons.length).toBe(1);
});
