import {
  paceWorldOn,
  SEED_TIMETABLE,
  shortWorld,
  withDisruptions,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import { type CatchUpKind, catchUpOptions } from "./catchup.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { freshOnHead } from "./revisions.ts";
import type { SowItem } from "./scheme.ts";
import { sequence } from "./sequence.ts";
import type { Disruption } from "./slots.ts";

const GROUPS = ["13 1", "13 3", "13 5"];

/** One period of one group cancelled by her. */
const cancel = (key: string): Disruption => {
  const [groupId = "", date = "", period = "0"] = key.split("|");
  return {
    id: `c:${key}`,
    scope: { kind: "group", groupId },
    from: date,
    to: date,
    periods: [Number(period) as 1],
    effect: "cancelled",
    reason: "Cancelled",
    source: "teacher",
  };
};

/** The head she accepted before anything was cancelled, and today's inputs with `cancelled`. */
function setUp(world: PlanInputs, cancelled: string[]) {
  const head = sequence(world);
  const inputs = withDisruptions(world, cancelled.map(cancel));
  return { head, inputs };
}

function optionsFor(
  head: PlanSnapshot,
  inputs: PlanInputs,
  groupId = "13 3",
  checkpointId = "cp:a1",
) {
  return catchUpOptions({
    planId: inputs.courseId,
    baseRevisionId: "r:head",
    head,
    inputs,
    timetable: SEED_TIMETABLE,
    groupId,
    checkpointId,
  });
}

/** shortWorld with 13 3's lesson on 17 November, period 5, cancelled: 13 3 is one short, [c2#3]. */
const one = () => setUp(shortWorld(), ["13 3|2026-11-17|5"]);
/** Also 19 November, period 3: 13 3 is two short, [c2#2, c2#3]. */
const two = () =>
  setUp(shortWorld(), ["13 3|2026-11-17|5", "13 3|2026-11-19|3"]);

function pick(list: ReturnType<typeof optionsFor>, kind: CatchUpKind) {
  const o = list.find((x) => x.kind === kind);
  if (!o) throw new Error(`no ${kind} option`);
  return o;
}
const option = (kind: CatchUpKind) => {
  const { head, inputs } = one();
  return pick(optionsFor(head, inputs), kind);
};
const option2 = (kind: CatchUpKind) => {
  const { head, inputs } = two();
  return pick(optionsFor(head, inputs), kind);
};

const placementOf = (s: PlanSnapshot, group: string, lesson: string) =>
  s.placements.find((p) => p.groupId === group && p.lessonId === lesson);
/** `date|period` of a slot key, which sorts in slot order (periods are 1 to 6). */
const when = (key: string | null | undefined) =>
  key ? key.slice(key.indexOf("|") + 1) : "";
const ofGroup = (s: PlanSnapshot, g: string) =>
  s.placements.filter((p) => p.groupId === g);

describe("catch-up options for a group one lesson short", () => {
  test("they come in the table's order, and nothing offers a buffer the scheme does not have", () => {
    const { head, inputs } = one();
    expect(optionsFor(head, inputs).map((o) => o.kind)).toEqual([
      "condense",
      "homework",
      "hold-others",
      "wait",
    ]);
  });

  test("condense merges 13 3's last two lessons due and nobody is short", () => {
    const o = option("condense");
    expect(o.title).toBe("Condense two lessons into one");
    expect(o.change).toMatchObject({
      kind: "decisions",
      courseId: "ial-business-u4",
      merges: [{ groupId: "13 3", first: "c2#2", second: "c2#3" }],
    });
    expect([o.shortBefore, o.shortAfter]).toEqual([1, 0]);
    expect(o.proposal?.candidate.overflow).toEqual([]);
    expect(
      placementOf(o.proposal?.candidate as PlanSnapshot, "13 3", "c2#3"),
    ).toMatchObject({ mergedInto: "c2#2" });
  });

  test("homework sets c2#3 as homework for 13 3 only", () => {
    const o = option("homework");
    expect(o.title).toBe("Set one lesson as flipped work or homework");
    expect(o.change).toEqual({
      kind: "decisions",
      courseId: "ial-business-u4",
      homework: [{ groupId: "13 3", lessonId: "c2#3" }],
    });
    expect([o.shortBefore, o.shortAfter]).toEqual([1, 0]);
    const candidate = o.proposal?.candidate as PlanSnapshot;
    expect(placementOf(candidate, "13 3", "c2#3")?.state).toBe("homework");
    expect(placementOf(candidate, "13 1", "c2#3")?.state).toBe("planned");
    expect(placementOf(candidate, "13 5", "c2#3")?.state).toBe("planned");
  });

  test("hold keeps c2#3 until after the assessment for all three, and the others gain a spare lesson", () => {
    const o = option("hold-others");
    expect(o.title).toBe(
      "Keep all groups together: teach it after the assessment",
    );
    expect(o.change).toMatchObject({
      kind: "decisions",
      courseId: "ial-business-u4",
      holds: [{ checkpointId: "cp:a1", firstDeferredLessonId: "c2#3" }],
    });
    expect(o.shortAfter).toBe(0);
    expect(o.detail).toContain("c2 3 of 3");
    expect(o.detail).toContain("13 1");
    expect(o.detail).toContain("13 5");
    expect(o.detail).toContain("1 spare lesson");
    const candidate = o.proposal?.candidate as PlanSnapshot;
    for (const g of GROUPS) {
      const a1 = candidate.assessments.find(
        (a) => a.groupId === g && a.itemId === "a1",
      );
      expect(
        when(placementOf(candidate, g, "c2#3")?.slotKey) > when(a1?.slotKey),
      ).toBe(true);
    }
  });

  test("wait names the date the groups are level again", () => {
    const o = option("wait");
    expect(o.levelAgainOn).toBe("2026-11-26");
    expect([o.change, o.proposal]).toEqual([null, null]);
    expect([o.shortBefore, o.shortAfter]).toEqual([1, 1]);
    expect(o.detail).toContain("26 November 2026");
  });

  test("each option's proposal is the plan the change gives on the head she accepted", () => {
    const { head, inputs } = one();
    for (const o of optionsFor(head, inputs)) {
      if (o.change === null) continue;
      expect(o.proposal?.baseRevisionId).toBe("r:head");
      const change = o.change;
      if (change.kind !== "decisions") throw new Error("not a decision");
      const after: PlanInputs = {
        ...inputs,
        merges: [...inputs.merges, ...(change.merges ?? [])],
        homework: [...inputs.homework, ...(change.homework ?? [])],
        holds: [...inputs.holds, ...(change.holds ?? [])],
      };
      expect(o.proposal?.candidate).toEqual(
        sequence({ ...after, previous: head }),
      );
    }
  });

  test("each option's proposal changes only what its title says", () => {
    const { head, inputs } = one();
    const fresh = freshOnHead(inputs, head);
    const list = optionsFor(head, inputs);
    for (const kind of ["condense", "homework"] as const) {
      const o = pick(list, kind);
      const candidate = o.proposal?.candidate as PlanSnapshot;
      // 13 1 and 13 5 placements are unchanged, and the diff lists only 13 3
      for (const g of ["13 1", "13 5"])
        expect(ofGroup(candidate, g)).toEqual(ofGroup(fresh, g));
      expect(
        o.proposal?.diff.entries.filter((e) => e.groupId !== "13 3"),
      ).toEqual([]);
    }
    // the hold moves c2#3 and what follows it, and gives the others spare lessons
    const hold = pick(list, "hold-others").proposal?.candidate as PlanSnapshot;
    const spares = (s: PlanSnapshot, g: string) =>
      s.placements.filter((p) => p.lessonId.startsWith(`flex:${g}:cp:a1#`))
        .length;
    expect(GROUPS.map((g) => spares(hold, g))).toEqual([2, 0, 1]);
  });

  test("an option keeps the decisions she already made", () => {
    const { head, inputs } = one();
    const earlier = {
      ...inputs,
      merges: [
        { id: "m:mine", groupId: "13 1", first: "c3#1", second: "c3#2" },
      ],
    };
    const o = pick(optionsFor(head, earlier), "condense");
    const candidate = o.proposal?.candidate as PlanSnapshot;
    expect(placementOf(candidate, "13 1", "c3#2")?.mergedInto).toBe("c3#1");
    expect(placementOf(candidate, "13 3", "c2#3")?.mergedInto).toBe("c2#2");
  });
});

describe("use-buffer", () => {
  const buffer = (order: number): SowItem => ({
    ...(shortWorld().items.find((i) => i.id === "c3") as SowItem),
    id: "b1",
    order,
    kind: "buffer",
    lessons: 1,
    title: "Catch-up buffer",
  });
  const long = (): SowItem => ({
    ...(shortWorld().items.find((i) => i.id === "c3") as SowItem),
    id: "c5",
    order: 6,
    lessons: 20,
    title: "c5",
  });

  test("use-buffer is offered only when a buffer comes before the next checkpoint", () => {
    // b1 right after a1: its lesson lies before the end of block T1b
    const near = shortWorld();
    near.items = [...near.items, buffer(3.5)];
    const a = setUp(near, ["13 3|2026-11-17|5"]);
    const o = pick(optionsFor(a.head, a.inputs), "use-buffer");
    expect(o.title).toBe("Use the buffer lesson");
    expect([o.change, o.proposal]).toEqual([null, null]);
    // 13 3's buffer lesson is planned on 1 December: that is the date, not the block's end
    expect(
      placementOf(freshOnHead(a.inputs, a.head), "13 3", "b1#1")?.slotKey,
    ).toBe("13 3|2026-12-01|5");
    expect(o.detail).toBe(
      "The Catch-up buffer lesson on 1 December 2026 absorbs it; 13 3 is level again by then.",
    );
    expect(o.levelAgainOn).toBe("2026-12-01");
    expect(optionsFor(a.head, a.inputs).map((x) => x.kind)).toEqual([
      "condense",
      "homework",
      "hold-others",
      "use-buffer",
      "wait",
    ]);

    // b1 after twenty more lessons: it lies after the end of block T1b
    const far = shortWorld();
    far.items = [...far.items, long(), buffer(7)];
    const b = setUp(far, ["13 3|2026-11-17|5"]);
    expect(
      optionsFor(b.head, b.inputs).some((x) => x.kind === "use-buffer"),
    ).toBe(false);
  });
});

describe("options are offered only when they help", () => {
  test("condense merges only consecutive lessons: never two around one she pinned", () => {
    const { head, inputs } = one();
    // c2#2 pinned where the plan has it: due runs c1#1..c1#4, c2#1, c2#3
    const pinned: PlanInputs = {
      ...inputs,
      pins: [
        {
          id: "p:mine",
          groupId: "13 3",
          lessonId: "c2#2",
          kind: "slot",
          slotKey: "13 3|2026-11-24|5",
        },
      ],
    };
    const o = pick(optionsFor(head, pinned), "condense");
    expect(o.change).toMatchObject({
      merges: [{ groupId: "13 3", first: "c1#3", second: "c1#4" }],
    });
    expect(o.shortAfter).toBe(0);
  });

  test("hold-others is not offered when the hold cannot close the gap (the lesson is carried from an earlier checkpoint)", () => {
    // a2 straight after a1: 13 3 has no lesson between them, so c2#3,
    // short at a1, is carried and still short at a2. A hold at a2 from a
    // carried lesson changes nothing.
    const world = shortWorld();
    const a1 = world.items.find((i) => i.id === "a1") as SowItem;
    world.items = [
      ...world.items,
      {
        ...a1,
        id: "a2",
        order: 3.5,
        title: "a2",
        assessment: a1.assessment
          ? { ...a1.assessment, date: "2026-11-26" }
          : null,
      },
    ];
    const { head, inputs } = setUp(world, ["13 3|2026-11-17|5"]);
    expect(freshOnHead(inputs, head).overflow).toContainEqual({
      checkpointId: "cp:a2",
      groupId: "13 3",
      lessonIds: ["c2#3"],
    });
    const list = optionsFor(head, inputs, "13 3", "cp:a2");
    expect(list.some((o) => o.kind === "hold-others")).toBe(false);
    for (const o of list)
      if (o.change !== null) expect(o.shortAfter).toBeLessThan(o.shortBefore);
  });
});

describe("groups that are not short, and groups two short", () => {
  test("a group that is not short gets only 'wait', with no date", () => {
    const { head, inputs } = one();
    const list = optionsFor(head, inputs, "13 1");
    expect(list.map((o) => o.kind)).toEqual(["wait"]);
    expect(list[0]).toMatchObject({
      change: null,
      proposal: null,
      shortBefore: 0,
      shortAfter: 0,
      levelAgainOn: null,
    });
  });

  test("a group or checkpoint the plan does not have gets no options", () => {
    const { head, inputs } = one();
    expect(optionsFor(head, inputs, "11D")).toEqual([]);
    expect(optionsFor(head, inputs, "13 3", "cp:nope")).toEqual([]);
  });

  test("two lessons short: condense and homework each close one, and say so", () => {
    expect(option2("condense").shortAfter).toBe(1);
    const condense = option2("condense");
    expect(condense.change).toMatchObject({
      merges: [{ groupId: "13 3", first: "c2#1", second: "c2#2" }],
    });
    expect([condense.shortBefore, condense.shortAfter]).toEqual([2, 1]);
    expect(condense.detail).toContain("1 lesson short");
    const homework = option2("homework");
    expect(homework.change).toMatchObject({
      homework: [{ groupId: "13 3", lessonId: "c2#3" }],
    });
    expect([homework.shortBefore, homework.shortAfter]).toEqual([2, 1]);
    expect(homework.detail).toContain("1 lesson short");
  });
});

describe("one group against the department's dates (11D, M6 Task 6.2)", () => {
  /** 13 1 alone, as 11D is, with c1 at 7 lessons: 10 due before a1 and 8 slots, so 2 short. */
  const alone = () => {
    const w = paceWorldOn("ial-business-u4", ["13 1"]);
    return setUp(
      {
        ...w,
        items: w.items.map((i) => (i.id === "c1" ? { ...i, lessons: 7 } : i)),
      },
      [],
    );
  };

  test("catch-up options for a single group leave out 'hold-others'", () => {
    const { head, inputs } = alone();
    const options = optionsFor(head, inputs, "13 1");
    expect(options.map((o) => o.kind)).toEqual([
      "condense",
      "homework",
      "wait",
    ]);
    expect(options[0]?.shortBefore).toBe(2);
  });

  test("'wait' measures one group against the department's dates, not other groups", () => {
    const { head, inputs } = alone();
    const wait = pick(optionsFor(head, inputs, "13 1"), "wait");
    expect(wait.levelAgainOn).not.toBeNull();
    expect(wait.detail).toContain("level with the department's dates");
    expect(wait.detail).not.toContain("other groups");
  });
});
