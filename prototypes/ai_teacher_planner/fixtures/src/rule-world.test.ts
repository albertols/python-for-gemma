import { expect, test } from "vitest";
import { paceWorld } from "./pace-world.ts";
import { RULE_REPORTS, ruleWorld } from "./rule-world.ts";

test("paceWorld drafts nothing", () => expect(paceWorld().drafting).toBeNull());

test("the world is pace world on 30 Nov with mocks, one exam and her four reports", () => {
  const w = ruleWorld();
  expect(w.today).toBe("2026-11-30");
  expect(w.positions.map((p) => [p.groupId, p.nextLessonId, p.asOf])).toEqual(
    ["13 1", "13 3", "13 5"].map((g) => [g, "c3#1", "2026-11-30"]),
  );
  expect(w.exams.map((e) => [e.id, e.date, e.groupIds])).toEqual([
    ["x:wbs14", "2027-06-01", ["13 1", "13 3", "13 5"]],
  ]);
  expect(w.revisionWeeks).toBe(2);
  const a1 = w.items.find((i) => i.id === "a1")?.assessment;
  expect([a1?.status, a1?.date]).toEqual(["sat", "2026-11-24"]);
  expect(w.items.some((i) => i.id === "a2")).toBe(false);
  const mocks = w.slots.filter(
    (s) =>
      ["13 1", "13 3", "13 5"].includes(s.groupId) &&
      s.date >= "2027-01-18" &&
      s.date <= "2027-01-29",
  );
  expect(mocks.length).toBeGreaterThan(0);
  expect(mocks.every((s) => s.status === "cancelled")).toBe(true);
  expect(
    w.slots.some((s) => s.date === "2027-02-01" && s.status === "open"),
  ).toBe(true);
});

test("the rule is her defaults, enabled, with her choices", () => {
  const d = ruleWorld().drafting;
  expect(d?.board).toBe("IAL");
  expect(d?.skips).toEqual([]);
  expect(d?.reports).toEqual(RULE_REPORTS);
  expect(d?.rule).toMatchObject({
    courseId: "ial-business-u4",
    enabled: true,
    minDaysBefore: 7,
    maxDaysBefore: 14,
    usualMarks: 20,
    examPractice: true,
  });
  expect(Object.values(d?.rule.choices ?? {})).toEqual([
    "class",
    "class",
    "mocks",
    "class",
  ]);
});

test("her four reports and their deadlines", () =>
  expect(
    RULE_REPORTS.map((r) => [r.name, r.dataDeadline, r.yearGroup, r.programme]),
  ).toEqual([
    ["Report 1: Short", "2026-10-15", 13, "A level"],
    ["Report 2: Short", "2026-12-09", 13, "A level"],
    ["Report 3: Long", "2027-02-23", 13, "A level"],
    ["Report 4: Long", "2027-03-12", 13, "A level"],
  ]));

test("her case adds C35 as a planned whole-lesson assessment", () => {
  const a2 = ruleWorld({ herCase: true }).items.find((i) => i.id === "a2");
  expect(a2).toMatchObject({ order: 6, kind: "assessment", lessons: 0 });
  expect(a2?.assessment).toEqual({
    date: "2027-03-01",
    type: "Test",
    marks: 20,
    durationMinutes: 30,
    slotUse: "whole",
    status: "planned",
    covers: ["c3", "c4"],
  });
});

test("a new object each call", () => {
  const w = ruleWorld();
  w.items.pop();
  expect(ruleWorld().items.length).toBe(paceWorld().items.length);
});

test("extra disruptions cancel her lessons beside the mocks", () => {
  const w = ruleWorld({
    disruptions: [
      {
        id: "t:leave",
        scope: { kind: "year", yearGroup: 13 },
        from: "2027-05-11",
        to: "2027-06-29",
        periods: null,
        effect: "cancelled",
        reason: "Study leave",
        source: "teacher",
      },
    ],
  });
  const at = (from: string, to: string) =>
    w.slots.filter(
      (s) =>
        ["13 1", "13 3", "13 5"].includes(s.groupId) &&
        s.date >= from &&
        s.date <= to,
    );
  expect(at("2027-05-11", "2027-06-29").length).toBeGreaterThan(0);
  expect(
    at("2027-05-11", "2027-06-29").every((s) => s.status === "cancelled"),
  ).toBe(true);
  expect(
    at("2027-01-18", "2027-01-29").every((s) => s.status === "cancelled"),
  ).toBe(true);
  expect(at("2027-05-10", "2027-05-10").every((s) => s.status === "open")).toBe(
    true,
  );
});
