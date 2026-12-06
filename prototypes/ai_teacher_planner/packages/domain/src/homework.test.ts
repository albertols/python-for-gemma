import fc from "fast-check";
import { expect, test } from "vitest";
import {
  HOMEWORK_TEXT_LIMIT,
  type Homework,
  type HomeworkPlacement,
  type HomeworkSlot,
  homeworkTextIssue,
  homeworkToCheck,
  resolveHomework,
} from "./homework.ts";
import { slotKey } from "./slots.ts";

const G = "13 1";
const OTHER = "13 3";

const slot = (
  date: string,
  period: number,
  over: Partial<HomeworkSlot> = {},
): HomeworkSlot => ({
  key: slotKey(over.groupId ?? G, date, period as 1),
  groupId: G,
  date,
  period: period as 1,
  status: "open",
  ...over,
});

const placed = (
  lessonId: string,
  key: string | null,
  over: Partial<HomeworkPlacement> = {},
): HomeworkPlacement => ({
  groupId: G,
  lessonId,
  slotKey: key,
  state: "planned",
  viaCover: false,
  ...over,
});

const homework = (over: Partial<Homework> = {}): Homework => ({
  id: "hw1",
  courseId: "ial-business-u4",
  groupId: G,
  lessonId: "ch3#2",
  setInSlotKey: slotKey(G, "2026-11-23", 2),
  text: "Read pages 40 to 42",
  due: { kind: "next-lesson" },
  checkedAt: null,
  createdAt: "2026-11-20T09:00:00.000Z",
  ...over,
});

// 13 1 is taught Mon 23 (p2), Tue 24 (p1 and p2, a double), Thu 26 (p3), Mon 30 (p2) and Wed 2 Dec (p4)
const SLOTS: HomeworkSlot[] = [
  slot("2026-11-23", 2),
  slot("2026-11-24", 1),
  slot("2026-11-24", 2),
  slot("2026-11-25", 1, { groupId: OTHER }),
  slot("2026-11-26", 3),
  slot("2026-11-30", 2),
  slot("2026-12-02", 4),
];
const IN_MONDAY = placed("ch3#2", slotKey(G, "2026-11-23", 2));

const one = (
  hw: Homework,
  placements: HomeworkPlacement[] = [IN_MONDAY],
  slots: HomeworkSlot[] = SLOTS,
  today = "2026-11-20",
) => {
  const [r, ...rest] = resolveHomework({
    homework: [hw],
    placements,
    slots,
    today,
  });
  expect(rest).toEqual([]);
  if (!r) throw new Error("no reminder");
  return r;
};

test("due next lesson: checked in the group's first lesson on the next day she teaches them", () => {
  const r = one(homework());
  expect(r.setIn).toEqual({
    slotKey: slotKey(G, "2026-11-23", 2),
    date: "2026-11-23",
  });
  // the double on Tuesday: its first period, once
  expect(r.checkIn).toEqual({
    slotKey: slotKey(G, "2026-11-24", 1),
    date: "2026-11-24",
  });
  expect(r.status).toBe("upcoming");
});

test("a second lesson the same day is not the next lesson: homework set in a double's first period is checked on a later day", () => {
  const r = one(homework(), [placed("ch3#2", slotKey(G, "2026-11-24", 1))]);
  expect(r.checkIn?.date).toBe("2026-11-26");
});

test("another group's lessons never count", () => {
  const r = one(homework(), [placed("ch3#2", slotKey(G, "2026-11-24", 2))]);
  // 13 3 is taught on Wednesday 25; 13 1 next on Thursday 26
  expect(r.checkIn?.date).toBe("2026-11-26");
});

test("a cancelled lesson, a cover lesson and a holiday are skipped: the next day she teaches the group", () => {
  const slots = SLOTS.map((s) =>
    s.date === "2026-11-24"
      ? { ...s, status: "cancelled" as const }
      : s.date === "2026-11-26"
        ? { ...s, status: "cover" as const }
        : s,
  );
  // the week of 30 Nov is a holiday: it has no slots at all
  const holiday = slots.filter((s) => s.date !== "2026-11-30");
  expect(one(homework(), [IN_MONDAY], holiday).checkIn?.date).toBe(
    "2026-12-02",
  );
});

test("a lesson taught under cover on an open slot (her cover choice, or logged as cover) is not hers: skipped", () => {
  const tuesday = slotKey(G, "2026-11-24", 1);
  const tuesday2 = slotKey(G, "2026-11-24", 2);
  const viaCover = [
    IN_MONDAY,
    placed("ch3#3", tuesday, { viaCover: true }),
    placed("ch3#4", tuesday2, { viaCover: true }),
  ];
  expect(one(homework(), viaCover).checkIn?.date).toBe("2026-11-26");
  const logged = [
    IN_MONDAY,
    placed("ch3#3", tuesday, { state: "cover" }),
    placed("ch3#4", tuesday2, { state: "cover" }),
  ];
  expect(one(homework(), logged).checkIn?.date).toBe("2026-11-26");
});

test("due on a date: that day when she teaches the group then; otherwise the next day she does", () => {
  const onThursday = one(
    homework({ due: { kind: "date", date: "2026-11-26" } }),
  );
  expect(onThursday.checkIn).toEqual({
    slotKey: slotKey(G, "2026-11-26", 3),
    date: "2026-11-26",
  });
  // Friday 27 and the weekend have no lesson with 13 1: Monday 30
  const onFriday = one(homework({ due: { kind: "date", date: "2026-11-27" } }));
  expect(onFriday.checkIn?.date).toBe("2026-11-30");
  // a date needs no lesson to be placed: it is checked even when the lesson is off the plan
  const offPlan = one(
    homework({ due: { kind: "date", date: "2026-11-27" } }),
    [],
  );
  expect(offPlan.setIn).toBeNull();
  expect(offPlan.checkIn?.date).toBe("2026-11-30");
});

test("a date on or before the day it was set in is checked in the next lesson, never in the lesson it was set in", () => {
  for (const date of ["2026-11-23", "2026-11-20"])
    expect(one(homework({ due: { kind: "date", date } })).checkIn?.date).toBe(
      "2026-11-24",
    );
});

test("the reminder follows the lesson it was set in when that lesson moves on the board", () => {
  const before = one(homework());
  expect(before.checkIn?.date).toBe("2026-11-24");
  // she moved ch3#2 to Thursday 26: a new head plan places it there
  const after = one(homework(), [placed("ch3#2", slotKey(G, "2026-11-26", 3))]);
  expect(after.setIn?.date).toBe("2026-11-26");
  expect(after.checkIn?.date).toBe("2026-11-30");
});

test("half done, carried on in the next lesson: homework is checked after the card she set it on", () => {
  const half = slotKey(G, "2026-11-23", 2);
  const continued = slotKey(G, "2026-11-24", 1);
  const plan = [
    placed("ch3#2", continued),
    placed("ch3#2", half, { state: "half" }),
  ];
  // set on the "(continued)" card: checked in the lesson after it, never on that card
  const onContinued = one(homework({ setInSlotKey: continued }), plan);
  expect(onContinued.setIn?.slotKey).toBe(continued);
  expect(onContinued.checkIn?.date).toBe("2026-11-26");
  // set on the half-done card: checked in the next lesson, the continued one
  const onHalf = one(homework({ setInSlotKey: half }), plan);
  expect(onHalf.setIn?.slotKey).toBe(half);
  expect(onHalf.checkIn?.slotKey).toBe(continued);
});

test("Not finished, taught again later: the check comes after the lesson it was set in", () => {
  const first = slotKey(G, "2026-11-23", 2);
  const again = slotKey(G, "2026-11-30", 2);
  const plan = [
    placed("ch3#2", first, { state: "skipped" }),
    placed("ch3#2", again),
  ];
  // set on the lesson taught again: never before it
  expect(one(homework({ setInSlotKey: again }), plan).checkIn?.date).toBe(
    "2026-12-02",
  );
  // set on the first time: after that one
  expect(one(homework({ setInSlotKey: first }), plan).checkIn?.date).toBe(
    "2026-11-24",
  );
});

test("the slot it was set in is gone (the lesson moved): the lesson's last placement", () => {
  const r = one(homework({ setInSlotKey: slotKey(G, "2026-11-23", 2) }), [
    placed("ch3#2", slotKey(G, "2026-11-24", 1), { state: "half" }),
    placed("ch3#2", slotKey(G, "2026-11-26", 3)),
  ]);
  expect(r.setIn?.date).toBe("2026-11-26");
  expect(r.checkIn?.date).toBe("2026-11-30");
});

test("a spare lesson (exam practice, the revision block) is keyed by its slot: its id may change on a re-plan", () => {
  const spareSlot = slotKey(G, "2026-11-26", 3);
  const hw = homework({
    lessonId: "flex:13 1:a-ch3#1",
    setInSlotKey: spareSlot,
  });
  // re-planned: the spare on that slot is renumbered
  const renumbered = one(hw, [placed("flex:13 1:a-ch3#2", spareSlot)]);
  expect(renumbered.setIn).toEqual({ slotKey: spareSlot, date: "2026-11-26" });
  expect(renumbered.checkIn?.date).toBe("2026-11-30");
  // the same due-day rules: a date with no lesson goes to the next day she teaches them
  const byDate = one({ ...hw, due: { kind: "date", date: "2026-11-28" } }, []);
  expect(byDate.checkIn?.date).toBe("2026-11-30");
  // her edited spare, flex:{slotKey}, too
  expect(one({ ...hw, lessonId: `flex:${spareSlot}` }, []).checkIn?.date).toBe(
    "2026-11-30",
  );
});

test("another group's placement of the same lesson is not where it was set", () => {
  const r = one(homework(), [
    placed("ch3#2", slotKey(OTHER, "2026-11-25", 1), { groupId: OTHER }),
    IN_MONDAY,
  ]);
  expect(r.setIn?.date).toBe("2026-11-23");
});

test("status: upcoming before the day, due on it, overdue after it until checked, checked once checked", () => {
  const at = (today: string, hw = homework()) =>
    one(hw, [IN_MONDAY], SLOTS, today).status;
  expect(at("2026-11-23")).toBe("upcoming");
  expect(at("2026-11-24")).toBe("due");
  expect(at("2026-11-25")).toBe("overdue");
  expect(
    at("2026-11-24", homework({ checkedAt: "2026-11-24T10:00:00.000Z" })),
  ).toBe("checked");
});

test("never lost: a lesson off the plan, or no lesson with the group after it, is 'no-lesson' and still to check", () => {
  const offPlan = one(homework(), []);
  expect(offPlan.setIn).toBeNull();
  expect(offPlan.checkIn).toBeNull();
  expect(offPlan.status).toBe("no-lesson");
  const last = one(homework(), [placed("ch3#2", slotKey(G, "2026-12-02", 4))]);
  expect(last.checkIn).toBeNull();
  expect(last.status).toBe("no-lesson");
  const set: Homework[] = [homework(), homework({ id: "hw2" })];
  const all = resolveHomework({
    homework: set,
    placements: [],
    slots: SLOTS,
    today: "2026-11-20",
  });
  expect(homeworkToCheck(all).map((r) => r.homework.id)).toEqual([
    "hw1",
    "hw2",
  ]);
});

test("to check on a day: due and overdue ones, never upcoming or checked ones, each once, oldest due first", () => {
  const set = [
    homework({ id: "later", due: { kind: "date", date: "2026-11-30" } }),
    homework({ id: "today" }),
    homework({ id: "overdue", due: { kind: "date", date: "2026-11-23" } }),
    homework({ id: "done", checkedAt: "2026-11-24T08:00:00.000Z" }),
  ];
  const all = resolveHomework({
    homework: set,
    placements: [IN_MONDAY],
    slots: SLOTS,
    today: "2026-11-24",
  });
  expect(homeworkToCheck(all).map((r) => r.homework.id)).toEqual([
    "overdue",
    "today",
  ]);
});

test("the text: something, at most 200 characters", () => {
  expect(homeworkTextIssue("  ")).toBe("Write what the homework is.");
  expect(homeworkTextIssue("a".repeat(HOMEWORK_TEXT_LIMIT))).toBeNull();
  expect(homeworkTextIssue("a".repeat(HOMEWORK_TEXT_LIMIT + 1))).toBe(
    "Homework can be at most 200 characters.",
  );
});

test("property: each homework has one reminder, checked in the first lesson she teaches the group after the day it was set in and from its date (or none)", () => {
  const dates = Array.from(
    { length: 20 },
    (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`,
  );
  const anySlot = fc.record({
    date: fc.constantFrom(...dates),
    period: fc.integer({ min: 1, max: 6 }),
    groupId: fc.constantFrom(G, OTHER),
    status: fc.constantFrom("open", "open", "cancelled", "cover"),
  });
  fc.assert(
    fc.property(
      fc.uniqueArray(anySlot, {
        selector: (s) => `${s.groupId}|${s.date}|${s.period}`,
        maxLength: 40,
      }),
      fc.constantFrom(...dates),
      fc.constantFrom(...dates),
      fc.boolean(),
      (raw, setOn, dueOn, byDate) => {
        const slots = raw.map((s) =>
          slot(s.date, s.period, {
            groupId: s.groupId,
            status: s.status as HomeworkSlot["status"],
          }),
        );
        const hw = homework({
          setInSlotKey: slotKey(G, setOn, 1),
          due: byDate ? { kind: "date", date: dueOn } : { kind: "next-lesson" },
        });
        const reminders = resolveHomework({
          homework: [hw],
          placements: [placed("ch3#2", slotKey(G, setOn, 1))],
          slots,
          today: "2026-11-10",
        });
        expect(reminders).toHaveLength(1);
        const r = reminders[0];
        if (!r?.checkIn) return;
        const s = slots.find((x) => x.key === r.checkIn?.slotKey);
        expect(s?.groupId).toBe(G);
        expect(s?.status).toBe("open");
        // never on the day it was set in; by date, not before the date
        expect((s?.date ?? "") > setOn).toBe(true);
        if (byDate) expect((s?.date ?? "") >= dueOn).toBe(true);
        // the first such lesson: none of hers comes between
        const earlier = slots.filter(
          (x) =>
            x.groupId === G &&
            x.status === "open" &&
            x.date > setOn &&
            (!byDate || x.date >= dueOn) &&
            (x.date < (s?.date ?? "") ||
              (x.date === s?.date && x.period < (s?.period ?? 0))),
        );
        expect(earlier).toEqual([]);
      },
    ),
    { numRuns: 200 },
  );
});
