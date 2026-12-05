import {
  absence,
  ibWorld,
  paceWorld,
  spreadWorld,
  withDisruptions,
} from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  explainPlacement,
  REVISION_EXPLANATION,
  SPARE_EXPLANATION,
} from "./explain.ts";
import { parseLessonId } from "./lessons.ts";
import type { PlanInputs, PlanSnapshot } from "./plan.ts";
import { sequence } from "./sequence.ts";

// paceWorld, today Monday 9 November 2026 (the freeze horizon runs to Tuesday
// 10 November): 13 1 has c1#1 on 9 Nov P5, c1#2 on Wednesday 11 Nov P2, …,
// c3#1 on 23 Nov P5 (brought forward before a1, which every group can fit) and
// a1 on 27 Nov P6. 13 3 sits a1 on 1 Dec and has one spare lesson before it,
// flex:13 3:cp:a1#1 on 26 Nov P4. ibWorld, today 23 Nov: IB H teaches h2 (needs
// nothing) on 23 Nov, p3 from 30 Nov and h1 (needs k2) on 14 Dec.

function planned(world: PlanInputs = paceWorld()) {
  return { inputs: world, snapshot: sequence(world) };
}

function explainIn(
  plan: { inputs: PlanInputs; snapshot: PlanSnapshot },
  groupId: string,
  lessonId: string,
) {
  return explainPlacement({ ...plan, groupId, lessonId });
}

const pace = planned();
const explain = (groupId: string, lessonId: string) =>
  explainIn(pace, groupId, lessonId);

describe("explainPlacement", () => {
  test("a lesson in scheme order", () =>
    expect(explain("13 1", "c1#2").rule).toBe("scheme-order"));

  test("a brought-forward lesson", () =>
    expect(explain("13 1", "c3#1")).toMatchObject({
      rule: "brought-forward",
      sentence:
        "Everything due before the next assessment fits for every group, so the next lesson was brought forward.",
    }));

  test("13 3's spare lesson gives both counts", () => {
    const e = explain("13 3", "flex:13 3:cp:a1#1");
    expect(e.rule).toBe("spare");
    expect(e.sentence.startsWith(SPARE_EXPLANATION)).toBe(true);
    expect(e.sentence).toContain(
      "13 3 has 9 lessons before the assessment on 27 November; the group with the fewest has 8.",
    );
  });

  test("a spare lesson before a holiday names the holiday", () => {
    const e = explain("13 1", "flex:13 1:cp:block:T1b#1");
    expect(e.rule).toBe("spare");
    // 30 Nov to 21 Dec: 10 lessons after a1's own lesson; 13 3 has the fewest, 8
    expect(e.sentence).toContain(
      "13 1 has 10 lessons before the holiday on 22 December; the group with the fewest has 8.",
    );
  });

  test("a pinned lesson", () => {
    const world = paceWorld();
    world.pins = [
      {
        id: "move:13 1:c3#1",
        groupId: "13 1",
        lessonId: "c3#1",
        kind: "slot",
        slotKey: "13 1|2026-11-30|5",
      },
    ];
    expect(explainIn(planned(world), "13 1", "c3#1")).toMatchObject({
      rule: "pinned",
      sentence: "You put this lesson here.",
    });
  });

  test("a frozen lesson", () =>
    expect(explain("13 1", "c1#1")).toMatchObject({
      rule: "frozen",
      sentence:
        "This is today or the next teaching day, so it does not move when other things change.",
    }));

  test("the assessment itself is anchored on its date", () =>
    expect(explain("13 3", "a1")).toMatchObject({
      rule: "assessment-anchor",
      sentence:
        "The assessment is dated 27 November. This is this group's first lesson on or after that date.",
    }));

  test("an HL lesson", () => {
    const ib = planned(ibWorld());
    expect(explainIn(ib, "IB H", "h1#1")).toMatchObject({
      rule: "hl-eligible",
      sentence:
        "This is the first HL topic in your order whose prerequisites IB S has finished, or that needs none first.",
    });
    // p3 needs nothing first
    expect(explainIn(ib, "IB H", "p3#1").rule).toBe("hl-eligible");
  });

  test("an HL topic part-way through carries on", () =>
    expect(explainIn(planned(ibWorld()), "IB H", "h1#2")).toMatchObject({
      rule: "hl-in-progress",
      sentence: "This carries on h1, which IB H is part-way through.",
    }));

  test("an HL spare lesson says nothing is ready", () => {
    const e = explainIn(planned(ibWorld()), "IB H", "flex:IB H:cp:block:T1b#1");
    expect(e).toMatchObject({
      rule: "hl-spare",
      sentence: `${SPARE_EXPLANATION} Nothing is ready to teach in this lesson yet.`,
    });
  });

  test("a lesson of the revision block", () => {
    const block = pace.snapshot.placements.find(
      (p) => p.groupId === "13 1" && p.purpose === "revision",
    );
    expect(block).toBeDefined();
    expect(explain("13 1", block?.lessonId ?? "")).toMatchObject({
      rule: "revision",
      sentence: REVISION_EXPLANATION,
    });
  });

  test("a spare lesson she named keeps its slot", () => {
    const world = paceWorld();
    world.flexEdits = [
      { slotKey: "13 1|2026-12-09|2", title: "Mock feedback", purpose: null },
    ];
    expect(
      explainIn(planned(world), "13 1", "flex:13 1|2026-12-09|2"),
    ).toMatchObject({
      rule: "edited-spare",
      sentence: "You named this spare lesson, so it keeps this slot.",
    });
  });

  test("merged, homework and declared lessons", () => {
    const world = paceWorld();
    world.merges = [
      { id: "merge:13 1:c3#3", groupId: "13 1", first: "c3#3", second: "c3#4" },
    ];
    world.homework = [{ groupId: "13 3", lessonId: "c3#2" }];
    world.positions = world.positions.map((p) =>
      p.groupId === "13 5" ? { ...p, nextLessonId: "c2#1" } : p,
    );
    const plan = planned(world);
    expect(explainIn(plan, "13 1", "c3#4")).toMatchObject({
      rule: "merged",
      sentence: "You merged this lesson with the one before it.",
    });
    expect(explainIn(plan, "13 3", "c3#2")).toMatchObject({
      rule: "homework",
      sentence: "You set this as homework, so it takes no lesson.",
    });
    expect(explainIn(plan, "13 5", "c1#1")).toMatchObject({
      rule: "declared",
      sentence:
        "You said this was taught before you started using the planner.",
    });
  });

  test("cover work, and a lesson she chose for the cover slot", () => {
    // her absence gives 13 1 cover on Wednesday 18 November, period 2
    const world = withDisruptions(paceWorld(), [absence()]);
    expect(explainIn(planned(world), "13 1", "c2#2")).toMatchObject({
      rule: "cover",
      sentence: "You were absent. The class did this lesson as cover work.",
    });
    world.coverChoices = [
      { slotKey: "13 1|2026-11-18|2", choice: "swap", swapLessonId: "c3#2" },
    ];
    const swapped = planned(world);
    expect(
      swapped.snapshot.placements.find(
        (p) => p.groupId === "13 1" && p.lessonId === "c3#2",
      )?.slotKey,
    ).toBe("13 1|2026-11-18|2");
    expect(explainIn(swapped, "13 1", "c3#2")).toMatchObject({
      rule: "swapped-in",
      sentence: "You chose this lesson for the cover slot.",
    });
  });

  test("a lesson in the past", () => {
    const later = { ...pace.inputs, today: "2026-11-16" };
    expect(
      explainPlacement({
        snapshot: pace.snapshot,
        inputs: later,
        groupId: "13 1",
        lessonId: "c1#2",
      }),
    ).toMatchObject({ rule: "history", sentence: "This is in the past." });
  });

  test("an extra lesson gives the reason it was given", () => {
    const plan = planned(spreadWorld());
    const extra = plan.snapshot.placements.find(
      (p) => parseLessonId(p.lessonId).kind === "extra",
    );
    expect(extra).toBeDefined();
    const e = explainIn(plan, extra?.groupId ?? "", extra?.lessonId ?? "");
    expect(e.rule).toBe("extra");
    expect(e.sentence).toMatch(/^Extra lesson: .+/);
  });

  test("the inputs name the week label and say it comes from the calendar", () =>
    expect(explain("13 1", "c1#2").inputs).toContainEqual({
      label: "Date",
      value: "Wednesday 11 November 2026, Week 2 (from the school calendar)",
    }));

  test("the inputs give the timetable cell and the lesson's place in the scheme", () => {
    const { inputs } = explain("13 1", "c1#2");
    expect(inputs.map((i) => i.label)).toEqual([
      "Date",
      "Timetable",
      "Scheme of work",
    ]);
    expect(inputs[1]?.value).toMatch(/^13 1, period 2/);
    expect(inputs[2]?.value).toBe(
      "c1, lesson 2 of 3: topic 1 of 4 in your scheme of work",
    );
  });

  test("a lesson the plan does not place is refused", () =>
    expect(() => explain("13 1", "c9#1")).toThrow(/not in the plan/));

  test("every placement in the snapshot has an explanation", () => {
    const worlds = [
      pace,
      planned(ibWorld()),
      planned(spreadWorld()),
      planned(withDisruptions(paceWorld(), [absence()])),
    ];
    for (const plan of worlds) {
      for (const p of plan.snapshot.placements) {
        const e = explainIn(plan, p.groupId, p.lessonId);
        expect(e.sentence, `${p.groupId} ${p.lessonId}`).not.toBe("");
        expect(e.inputs.length).toBe(3);
      }
      for (const a of plan.snapshot.assessments)
        expect(explainIn(plan, a.groupId, a.itemId).sentence).not.toBe("");
    }
  });
});
