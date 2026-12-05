import {
  buildSlots,
  type PlanInputs,
  type SowItem,
  TEACHER,
  teachingBlocks,
  toCalendarDays,
} from "@planner/domain";
import { SEED_GROUPS, SEED_TERMS, SEED_TIMETABLE } from "./seed.ts";
import { syntheticRows } from "./synthetic-calendar-model.ts";

const COURSE = "ib-business";
const TODAY = "2026-11-23";
const GROUPS = ["IB S", "IB H"];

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
const teaching = (
  id: string,
  order: number,
  lessons: number,
  more: Partial<SowItem> = {},
): SowItem => ({
  ...base,
  id,
  order,
  kind: "teaching",
  lessons,
  title: id,
  ...more,
});

/**
 * The IB world that M4 plans in: the synthetic year, the seed timetable and
 * the two IB groups, IB S (core: Wednesday P5, Thursday P1 and P2) and IB H
 * (hl: Monday P1 and P2), with no disruptions and today 23 Nov 2026.
 *
 * Core items, in order: k1 (3), k2 (4), k3 (3). HL items, in order: h1 (2,
 * needs k2), h2 (2), p3 "Paper 3 preparation" (revision, 4). Each group stands
 * at its first lesson (k1#1, h1#1). The core plan from 23 Nov puts k1 on 25
 * and 26 Nov, k2 on 2, 3, 3 and 9 Dec, k3 on 10, 10 and 16 Dec, so h1 can be
 * taught from Monday 14 Dec. A new object each call, so a test may change it.
 */
export function ibWorld(): PlanInputs {
  const days = toCalendarDays(syntheticRows(), SEED_TERMS);
  const groups = SEED_GROUPS.filter((g) => GROUPS.includes(g.id));
  const slots = buildSlots({
    days,
    timetables: [SEED_TIMETABLE],
    groups,
    disruptions: [],
  });
  const items: SowItem[] = [
    teaching("k1", 1, 3),
    teaching("k2", 2, 4),
    teaching("k3", 3, 3),
    teaching("h1", 4, 2, { track: "hl", prerequisites: ["k2"] }),
    teaching("h2", 5, 2, { track: "hl" }),
    teaching("p3", 6, 4, {
      track: "hl",
      kind: "revision",
      title: "Paper 3 preparation",
    }),
  ];
  return {
    courseId: COURSE,
    today: TODAY,
    groups,
    slots,
    blocks: teachingBlocks(days, SEED_TERMS),
    items,
    overrides: [],
    positions: [
      { groupId: "IB S", nextLessonId: "k1#1", doneItemIds: [], asOf: TODAY },
      { groupId: "IB H", nextLessonId: "h1#1", doneItemIds: [], asOf: TODAY },
    ],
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
