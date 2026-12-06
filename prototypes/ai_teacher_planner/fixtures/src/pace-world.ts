import {
  buildSlots,
  type Disruption,
  type DisruptionInput,
  type PlanInputs,
  type SowItem,
  TEACHER,
  teachingBlocks,
  toCalendarDays,
} from "@planner/domain";
import { SEED_GROUPS, SEED_TERMS, SEED_TIMETABLE } from "./seed.ts";
import { syntheticRows } from "./synthetic-calendar-model.ts";

const COURSE = "ial-business-u4";
const TODAY = "2026-11-09";
const GROUPS = ["13 1", "13 3", "13 5"];

const base: Omit<SowItem, "id" | "order" | "kind" | "lessons"> = {
  courseId: COURSE,
  title: "",
  track: "core",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: null,
  provenance: TEACHER,
};
const teaching = (id: string, order: number, lessons: number): SowItem => ({
  ...base,
  id,
  order,
  kind: "teaching",
  lessons,
  title: id,
});

/**
 * The small world that Tasks 2.2 to 2.5 plan in: the synthetic year, the seed
 * timetable and the three Year 13 groups, with no disruptions. The scheme is
 * c1 (3), c2 (3), a1 (assessment on 27 Nov), c3 (4), c4 (2), and every group
 * stands at c1#1 on 9 Nov 2026. A new object each call, so a test may change it.
 */
export function paceWorld(): PlanInputs {
  const days = calendarDays();
  const groups = SEED_GROUPS.filter((g) => GROUPS.includes(g.id));
  const slots = buildSlots({
    days,
    timetables: [SEED_TIMETABLE],
    groups,
    disruptions: [],
  });
  const items: SowItem[] = [
    teaching("c1", 1, 3),
    teaching("c2", 2, 3),
    {
      ...base,
      id: "a1",
      order: 3,
      kind: "assessment",
      lessons: 0,
      title: "a1",
      assessment: {
        date: "2026-11-27",
        type: "Test",
        marks: 30,
        durationMinutes: 45,
        slotUse: "whole",
        status: "planned",
        covers: ["c1", "c2"],
      },
    },
    teaching("c3", 4, 4),
    teaching("c4", 5, 2),
  ];
  return {
    courseId: COURSE,
    today: TODAY,
    groups,
    slots,
    blocks: teachingBlocks(days, SEED_TERMS),
    items,
    overrides: [],
    positions: groups.map((g) => ({
      groupId: g.id,
      nextLessonId: "c1#1",
      doneItemIds: [],
      asOf: TODAY,
    })),
    log: [],
    pins: [],
    merges: [],
    coverChoices: [],
    homework: [],
    holds: [],
    flexEdits: [],
    previous: null,
    exams: [],
    revisionWeeks: 2,
    drafting: null,
    spread: null,
  };
}

/**
 * paceWorld's scheme planned for another course's groups (M3): only the IAL
 * course has a plan in the API, so engine tests that need the IB or IGCSE plan
 * build it with this, for example `paceWorldOn("ib-business", ["IB S", "IB H"])`.
 * Every group takes the core track, so IB H teaches the same items.
 */
export function paceWorldOn(courseId: string, groupIds: string[]): PlanInputs {
  const w = paceWorld();
  const groups = SEED_GROUPS.filter((g) => groupIds.includes(g.id)).map(
    (g) => ({ ...g, track: "core" as const }),
  );
  return {
    ...w,
    courseId,
    groups,
    items: w.items.map((i) => ({ ...i, courseId })),
    positions: groups.map((g) => ({
      groupId: g.id,
      nextLessonId: "c1#1",
      doneItemIds: [],
      asOf: TODAY,
    })),
  };
}

const calendarDays = () => toCalendarDays(syntheticRows(), SEED_TERMS);

/**
 * The same world with its slots rebuilt from the synthetic calendar, the seed
 * terms and the seed timetable with these disruptions. Like paceWorld's own,
 * the slots hold every group's timetable, not only the world's groups.
 */
export function withDisruptions(
  world: PlanInputs,
  disruptions: readonly Disruption[],
): PlanInputs {
  return {
    ...world,
    slots: buildSlots({
      days: calendarDays(),
      timetables: [SEED_TIMETABLE],
      groups: world.groups,
      disruptions,
    }),
  };
}

/**
 * Her absence from Tuesday 17 to Thursday 19 November 2026, with cover. It
 * touches 13 1 once (18 Nov P2), 13 3 three times (17 Nov P5, 19 Nov P3 and P4)
 * and 13 5 twice (17 Nov P1, 19 Nov P6).
 */
export const ABSENCE: Disruption = {
  id: "abs",
  scope: { kind: "teacher" },
  from: "2026-11-17",
  to: "2026-11-19",
  periods: null,
  effect: "cover",
  reason: "Absent",
  source: "teacher",
};

/** A fresh copy of `ABSENCE`. */
export function absence(): Disruption {
  return { ...ABSENCE, scope: { ...ABSENCE.scope } };
}

/** `ABSENCE` as she enters it (M3 Task 3.3): the input of an `add-disruption` change. */
export function absenceInput(): DisruptionInput {
  return {
    scope: "teacher",
    from: ABSENCE.from,
    to: ABSENCE.to,
    periods: null,
    effect: "cover",
    reason: ABSENCE.reason,
  };
}

/**
 * paceWorld with a1 on 26 November 2026 and c1 at 4 lessons, so 7 lessons are
 * due before a1. The slots before each group's a1 slot are 8, 7 and 7 for
 * 13 1, 13 3 and 13 5: 13 1 has one spare lesson, 13 3 and 13 5 have none.
 */
export function shortWorld(): PlanInputs {
  const w = paceWorld();
  w.items = w.items.map((i) => {
    if (i.id === "c1") return { ...i, lessons: 4 };
    if (i.id === "a1" && i.assessment)
      return { ...i, assessment: { ...i.assessment, date: "2026-11-26" } };
    return i;
  });
  return w;
}
