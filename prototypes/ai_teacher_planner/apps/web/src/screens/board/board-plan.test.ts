import {
  ENGINE,
  type PlanInputs,
  type Slot,
  sequence,
  toCalendarDays,
} from "@planner/domain";
import {
  paceWorld,
  SEED_TIMETABLE,
  SYNTHETIC_TERMS,
  syntheticRows,
} from "@planner/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { AssessmentView, PlacementView } from "../../api/queries.ts";
import { DraftAnswered } from "../../components/DraftWhy.tsx";
import { ExtraWhy } from "../../components/ExtraWhy.tsx";
import { LessonCard, spareWordsOf } from "../../components/LessonCard.tsx";
import {
  DRAFT_LABEL,
  extraWhy,
  MAKE_IT_MINE,
  NOT_THIS_TIME,
  REVISION_EXPLANATION,
  SPARE_EXPLANATION,
  STATE_LABEL,
  WHY_HERE,
} from "../../lib/plan-words.ts";
import { OpenLostLesson } from "../today/CancelLessonsDialog.tsx";
import { boardFor } from "./board-model.ts";
import {
  type CardModel,
  cardsFor,
  clipKey,
  declaredBand,
  declaredFor,
  describeCard,
  withClips,
} from "./board-plan.ts";
import { OpenLessonDrawer } from "./LessonDrawer.tsx";
import { OpenMoveLesson } from "./MoveDialog.tsx";
import { prefillOf, SlotCell } from "./SlotCell.tsx";

const days = toCalendarDays(syntheticRows(), SYNTHETIC_TERMS);
const FORTNIGHT = { w1: "2026-11-16", w2: "2026-11-23", breakBefore: false };

/** What GET /api/placements would answer for the plan of `world`: titles are the item ids. */
function viewsOf(world: PlanInputs): {
  placements: PlacementView[];
  assessments: AssessmentView[];
} {
  const snapshot = sequence(world);
  const items = new Map(world.items.map((i) => [i.id, i]));
  const parts = (slotKey: string) => {
    const [, date = "", period = "0"] = slotKey.split("|");
    return { date, period: Number(period) };
  };
  const placements = snapshot.placements.flatMap((p): PlacementView[] => {
    if (p.slotKey === null) return [];
    const where = { courseId: world.courseId, ...parts(p.slotKey) };
    if (p.lessonId.startsWith("flex:"))
      return [
        {
          ...p,
          ...where,
          itemId: null,
          index: null,
          of: null,
          title: "Spare lesson",
          kind: "flex",
          provenance: ENGINE,
          purpose: null,
          purposeFrom: null,
          inRevisionBlock: false,
          extra: null,
        },
      ];
    const [itemId = "", n = "0"] = p.lessonId.split("#");
    const item = items.get(itemId);
    return [
      {
        ...p,
        ...where,
        itemId,
        index: Number(n),
        of: item?.lessons ?? null,
        title: item?.title ?? itemId,
        kind: item?.kind ?? "teaching",
        provenance: item?.provenance ?? ENGINE,
        purpose: null,
        purposeFrom: null,
        inRevisionBlock: false,
        extra: null,
      },
    ];
  });
  const assessments = snapshot.assessments.map(
    (a): AssessmentView => ({
      ...a,
      courseId: world.courseId,
      ...parts(a.slotKey),
      title: items.get(a.itemId)?.title ?? a.itemId,
      provenance: ENGINE,
      draft: null,
    }),
  );
  return { placements, assessments };
}
const cardsOf = (world: PlanInputs) => {
  const v = viewsOf(world);
  return cardsFor(v.placements, v.assessments);
};
const planCards = cardsOf(paceWorld());
const card = (slotKey: string) => planCards.get(slotKey);
const cellAt = (
  board: ReturnType<typeof boardFor>,
  date: string,
  period: number,
) =>
  [...(board.w1?.days ?? []), ...(board.w2?.days ?? [])]
    .find((d) => d.date === date)
    ?.cells.find((c) => c.period === period);
const html = (cell: ReturnType<typeof cellAt>) => {
  if (!cell) throw new Error("no such cell");
  return renderToStaticMarkup(
    createElement(SlotCell, { cell, colour: "g1", reason: null }),
  );
};
/** The text of the element the cell's aria-describedby points at. */
function described(markup: string): string {
  const id = /aria-describedby="([^"]+)"/.exec(markup)?.[1];
  if (!id) return "";
  const at = markup.indexOf(`id="${id}"`);
  const open = markup.indexOf(">", at) + 1;
  return markup.slice(open, markup.indexOf("</span>", open));
}

test("an in-lesson assessment is a chip on the lesson's card, a whole-slot one is its own card", () => {
  // a1 is whole-slot: 13 1 sits it on Friday 27 November, period 6, and no lesson is there
  expect(card("13 1|2026-11-27|6")).toMatchObject({
    kind: "assessment",
    title: "a1",
    lessonIds: [],
    assessment: { title: "a1", slotUse: "whole" },
  });
  const world = paceWorld();
  world.items = world.items.map((i) =>
    i.assessment
      ? { ...i, assessment: { ...i.assessment, slotUse: "in-lesson" as const } }
      : i,
  );
  const v = viewsOf(world);
  const at = v.assessments.find((a) => a.groupId === "13 1")?.slotKey ?? "";
  const lesson = v.placements.find((p) => p.slotKey === at);
  expect(lesson?.kind).toBe("teaching");
  const onLesson = cardsFor(v.placements, v.assessments).get(at);
  expect(onLesson).toMatchObject({
    kind: "teaching",
    title: lesson?.title,
    lessonIds: [lesson?.lessonId],
    assessment: { title: "a1", slotUse: "in-lesson" },
  });
});

test("a spare lesson's card says Spare lesson", () =>
  expect(card("13 3|2026-11-26|4")).toMatchObject({
    kind: "flex",
    title: "Spare lesson",
  }));

test("a content lesson's card names the item and which lesson of it this is", () => {
  const first = [...planCards.values()].filter(
    (c) => c.groupId === "13 1" && c.lessonIds.includes("c1#1"),
  );
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({
    kind: "teaching",
    title: "c1",
    sub: "1 of 3",
    state: "planned",
    lessonIds: ["c1#1"],
  });
  expect(first[0]?.slotKey.startsWith("13 1|2026-11-09|")).toBe(true);
});

test("a merged pair is one card naming both lessons", () => {
  const world = paceWorld();
  world.merges = [{ id: "m1", groupId: "13 1", first: "c1#2", second: "c1#3" }];
  const cards = [...cardsOf(world).values()].filter(
    (c) => c.groupId === "13 1" && c.lessonIds.includes("c1#3"),
  );
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({
    title: "c1",
    sub: "2 and 3 of 3",
    lessonIds: ["c1#2", "c1#3"],
  });
});

test("a double joins only when both periods hold the same card, or both hold none", () => {
  // 13 3's double on Thursday 19 November, periods 3 and 4
  const { slots } = paceWorld();
  const at = (cards: ReadonlyMap<string, CardModel> | undefined) =>
    cellAt(
      boardFor(FORTNIGHT, days, slots, [SEED_TIMETABLE], () => [], { cards }),
      "2026-11-19",
      3,
    );
  expect(at(undefined)?.joinsNext).toBe(true);
  expect(at(new Map())?.joinsNext).toBe(true);
  // the plan puts two different lessons there
  const p3 = planCards.get("13 3|2026-11-19|3");
  const p4 = planCards.get("13 3|2026-11-19|4");
  expect(p3?.lessonIds).not.toEqual(p4?.lessonIds);
  expect(at(planCards)?.joinsNext).toBe(false);
  // two periods of one lesson: the same card on both
  if (!p3) throw new Error("no lesson on 19 Nov P3");
  const one = new Map([
    ["13 3|2026-11-19|3", p3],
    ["13 3|2026-11-19|4", { ...p3, slotKey: "13 3|2026-11-19|4" }],
  ]);
  expect(at(one)?.joinsNext).toBe(true);
  // one card and one empty cell
  expect(at(new Map([["13 3|2026-11-19|3", p3]]))?.joinsNext).toBe(false);
});

test("a head placement on a cancelled slot is drawn as cancelled", () => {
  const world = paceWorld();
  const key = "13 1|2026-11-18|2";
  const lesson = card(key);
  expect(lesson?.kind).toBe("teaching");
  // she cancelled the lesson after the plan was accepted: the plan has not moved
  const slots = world.slots.map(
    (s): Slot =>
      s.key === key
        ? {
            ...s,
            status: "cancelled",
            reasons: [{ disruptionId: "d1", text: "Trip", source: "teacher" }],
          }
        : s,
  );
  const cell = cellAt(
    boardFor(FORTNIGHT, days, slots, [SEED_TIMETABLE], () => [], {
      cards: planCards,
    }),
    "2026-11-18",
    2,
  );
  expect(cell?.card?.lessonIds).toEqual(lesson?.lessonIds);
  const out = html(cell);
  expect(out).toContain('data-status="cancelled"');
  expect(out).toContain("Cancelled");
  expect(out).toContain(`${lesson?.title} · ${lesson?.sub}`);
  expect(described(out)).toBe(
    `${lesson?.title}, ${lesson?.sub}, cancelled, not moved until you accept a new plan`,
  );
});

/** paceWorld's slots with one slot hit after the plan was accepted. */
function hitSlots(key: string, status: "cancelled" | "cover", text: string) {
  return paceWorld().slots.map(
    (s): Slot =>
      s.key === key
        ? {
            ...s,
            status,
            reasons: [{ disruptionId: "d1", text, source: "teacher" }],
          }
        : s,
  );
}

test("a stranded lesson's card says it needs a decision; the others do not", () => {
  const key = "13 1|2026-11-18|2";
  const v = viewsOf(paceWorld());
  const cards = cardsFor(v.placements, v.assessments, new Set([key]));
  expect(cards.get(key)?.stranded).toBe(true);
  expect(
    [...cards.values()].filter((c) => c.stranded).map((c) => c.slotKey),
  ).toEqual([key]);
  // without the set, nothing is stranded
  expect([...planCards.values()].some((c) => c.stranded)).toBe(false);
});

test("a stranded lesson on a cancelled slot is drawn as needing a decision", () => {
  const key = "13 1|2026-11-18|2";
  const v = viewsOf(paceWorld());
  const cards = cardsFor(v.placements, v.assessments, new Set([key]));
  const lesson = cards.get(key);
  const cell = cellAt(
    boardFor(
      FORTNIGHT,
      days,
      hitSlots(key, "cancelled", "Trip"),
      [SEED_TIMETABLE],
      () => [],
      { cards },
    ),
    "2026-11-18",
    2,
  );
  const out = html(cell);
  expect(out).toContain("Needs a decision");
  expect(described(out)).toBe(
    `${lesson?.title}, ${lesson?.sub}, cancelled, Needs a decision: not moved until you accept a new plan`,
  );
});

test("a stranded lesson on a cover slot says the class had cover and needs a decision", () => {
  const key = "13 1|2026-11-18|2";
  const v = viewsOf(paceWorld());
  const cards = cardsFor(v.placements, v.assessments, new Set([key]));
  const lesson = cards.get(key) as CardModel;
  expect(describeCard(lesson, "cover")).toBe(
    `${lesson.title}, ${lesson.sub}, cover, Needs a decision: choose what the class did in the cover lesson`,
  );
  const cell = cellAt(
    boardFor(
      FORTNIGHT,
      days,
      hitSlots(key, "cover", "Absent"),
      [SEED_TIMETABLE],
      () => [],
      { cards },
    ),
    "2026-11-18",
    2,
  );
  expect(html(cell)).toContain("Needs a decision");
  // the same lesson, not stranded, on a cover slot reads as before
  expect(describeCard({ ...lesson, stranded: false }, "cover")).toBe(
    `${lesson.title}, ${lesson.sub}, planned`,
  );
});

test("on the board a lesson's cell has a menu that opens A lesson was lost; without the board it has none", () => {
  const cell = cellAt(
    boardFor(FORTNIGHT, days, paceWorld().slots, [SEED_TIMETABLE], () => [], {
      cards: planCards,
    }),
    "2026-11-18",
    2,
  );
  if (!cell) throw new Error("no such cell");
  const onBoard = renderToStaticMarkup(
    createElement(
      OpenLostLesson.Provider,
      { value: () => {} },
      createElement(SlotCell, { cell, colour: "g1", reason: null }),
    ),
  );
  expect(onBoard).toContain("Lesson menu");
  expect(onBoard).toContain('aria-expanded="false"');
  // a picture or a test without the board's dialog draws no menu
  expect(html(cell)).not.toContain("Lesson menu");
});

test("with the board's drawer, a card has two focus stops: its title as a button and its menu, whose first item opens the drawer", () => {
  const cell = cellAt(
    boardFor(FORTNIGHT, days, paceWorld().slots, [SEED_TIMETABLE], () => [], {
      cards: planCards,
    }),
    "2026-11-18",
    2,
  );
  if (!cell?.card) throw new Error("no such cell");
  const out = renderToStaticMarkup(
    createElement(
      OpenLostLesson.Provider,
      { value: () => {} },
      createElement(
        OpenMoveLesson.Provider,
        { value: { today: "2026-11-09", open: () => {} } },
        createElement(
          OpenLessonDrawer.Provider,
          { value: { open: () => {} } },
          createElement(SlotCell, { cell, colour: "g1", reason: null }),
        ),
      ),
    ),
  );
  // its name holds the words it shows, so a voice command by what is on screen works
  expect(out).toContain(
    `aria-label="Open ${cell.card.title} · ${cell.card.sub}"`,
  );
  expect(out).toContain("data-title-stop");
  expect(out).toContain("Lesson menu");
  // the cell says which lessons it holds, so the board can find one again after a move
  expect(out).toContain(`data-lessons="${cell.card.lessonIds.join(" ")}"`);
  expect(out).toContain('data-group="13 1"');
  // without the board's dialogs (Today, a picture) the title is plain text, as before
  expect(html(cell)).not.toContain("data-title-stop");
  // without the drawer, the title opens nothing, so it is not a button
  const noDrawer = renderToStaticMarkup(
    createElement(
      OpenMoveLesson.Provider,
      { value: { today: "2026-11-09", open: () => {} } },
      createElement(SlotCell, { cell, colour: "g1", reason: null }),
    ),
  );
  expect(noDrawer).toContain("Lesson menu");
  expect(noDrawer).not.toContain("data-title-stop");
});

test("a lesson she pinned says Pinned by you, drawn and described", () => {
  const key = "13 1|2026-11-18|2";
  const card = { ...(planCards.get(key) as CardModel), pinned: true };
  const out = renderToStaticMarkup(
    createElement(LessonCard, { card, status: "open" }),
  );
  expect(out).toContain("Pinned by you");
  expect(describeCard(card, "open")).toContain(", pinned by you");
  expect(
    renderToStaticMarkup(
      createElement(LessonCard, {
        card: { ...card, pinned: false },
        status: "open",
      }),
    ),
  ).not.toContain("Pinned");
});

test("the menu fills the dialog with the lesson's group, day and periods (both of a double)", () => {
  expect(
    prefillOf({
      groupId: "13 3",
      date: "2026-11-26",
      period: 3,
      doublePartner: 4,
      joinsNext: true,
    }),
  ).toEqual({ groupId: "13 3", date: "2026-11-26", periods: [3, 4] });
  expect(
    prefillOf({
      groupId: "13 1",
      date: "2026-11-18",
      period: 2,
      doublePartner: null,
      joinsNext: false,
    }),
  ).toEqual({ groupId: "13 1", date: "2026-11-18", periods: [2] });
});

test("the cell's accessible name is unchanged and the lesson is in aria-describedby", () => {
  const view: PlacementView = {
    courseId: "ial-business-u4",
    groupId: "13 1",
    lessonId: "ch3#2",
    slotKey: "13 1|2027-01-08|6",
    date: "2027-01-08",
    period: 6,
    state: "planned",
    pinned: false,
    mergedInto: null,
    viaCover: false,
    itemId: "ch3",
    index: 2,
    of: 4,
    title: "Markets",
    kind: "teaching",
    provenance: ENGINE,
    purpose: null,
    purposeFrom: null,
    inRevisionBlock: false,
    extra: null,
  };
  const cell = cellAt(
    boardFor(
      { w1: "2027-01-04", w2: "2027-01-11", breakBefore: true },
      days,
      paceWorld().slots,
      [SEED_TIMETABLE],
      () => [],
      { cards: cardsFor([view], []) },
    ),
    "2027-01-08",
    6,
  );
  const out = html(cell);
  expect(out).toContain(
    'aria-label="13 1, Friday 8 January, period 6, room 206"',
  );
  expect(described(out)).toBe("Markets, 2 of 4, planned");
  expect(out).toContain("Markets · 2 of 4");
});

test("every state has its own words, so colour is never the only difference", () => {
  expect(STATE_LABEL).toEqual({
    planned: "Planned",
    assumed: "Assumed taught",
    taught: "Taught",
    cover: "Cover",
    homework: "Set as homework",
    skipped: "Not finished: teach it again",
    half: "Half done: carry on next lesson",
    declared: "Declared",
  });
  expect(new Set(Object.values(STATE_LABEL)).size).toBe(8);
});

test("a spare lesson opens to the explanation of what it is for", () => {
  const { slots } = paceWorld();
  const cell = cellAt(
    boardFor(FORTNIGHT, days, slots, [SEED_TIMETABLE], () => [], {
      cards: planCards,
    }),
    "2026-11-26",
    4,
  );
  const out = html(cell);
  expect(out).toContain(">Spare lesson</button>");
  expect(SPARE_EXPLANATION).toBe(
    "A lesson this group has before the next checkpoint that the other groups do not. Use it for exam practice, support activities or independent study.",
  );
});

test("dates before a group's position show a Declared band naming the topics, not lessons", () => {
  const { slots } = paceWorld();
  const declared = declaredFor([
    {
      courseId: "ial-business-u4",
      groupId: "13 1",
      before: "2026-11-18",
      topics: ["Demand", "Prices"],
    },
  ]);
  const board = boardFor(FORTNIGHT, days, slots, [SEED_TIMETABLE], () => [], {
    declared,
  });
  const before = cellAt(board, "2026-11-16", 5);
  expect(before?.slot?.groupId).toBe("13 1");
  expect(before?.declared).toEqual(["Demand", "Prices"]);
  expect(html(before)).toContain("Declared: Demand, Prices");
  // from the day she gave the position on, nothing is declared
  expect(cellAt(board, "2026-11-18", 2)?.declared).toBeNull();
  // another group is not touched
  expect(cellAt(board, "2026-11-16", 6)?.declared).toBeNull();
});

test("a declared band of several topics reads first to last with a count, and keeps the full list for a reader", () => {
  expect(declaredBand(["Demand"])).toBe("Demand");
  expect(declaredBand(["Demand", "Supply"])).toBe(
    "Supply (and 1 earlier topic)",
  );
  expect(declaredBand(["Demand", "Supply", "Markets", "Prices", "Trade"])).toBe(
    "Trade (and 4 earlier topics)",
  );
  const { slots } = paceWorld();
  const topics = ["Demand", "Supply", "Markets", "Prices", "Trade"];
  const board = boardFor(FORTNIGHT, days, slots, [SEED_TIMETABLE], () => [], {
    declared: declaredFor([
      {
        courseId: "ial-business-u4",
        groupId: "13 1",
        before: "2026-11-18",
        topics,
      },
    ]),
  });
  const out = html(cellAt(board, "2026-11-16", 5));
  // the face: first to last, never a cut-off list that reads as one chapter
  expect(out).toContain(
    '<span class="block truncate" title="Demand, Supply, Markets, Prices, Trade">Trade (and 4 earlier topics)</span>',
  );
  // the description a reader hears: every topic
  expect(out).toContain(
    'hidden="">Declared: Demand, Supply, Markets, Prices, Trade</span>',
  );
});

/** The words drawn in a cell's state line. */
const stateLine = (markup: string) =>
  (/data-state-label="[^"]*">(.*?)<\/span>/.exec(markup)?.[1] ?? "").replace(
    /<!-- -->/g,
    "",
  );

test("each state's words are drawn in the cell, not only told to a reader", () => {
  const { slots } = paceWorld();
  const lesson = card("13 1|2026-11-18|2");
  if (!lesson) throw new Error("no lesson on 18 Nov P2");
  const drawn: Record<string, string> = {};
  for (const state of [
    "planned",
    "assumed",
    "taught",
    "cover",
    "homework",
    "skipped",
    "half",
  ] as const) {
    const cards = new Map([[lesson.slotKey, { ...lesson, state }]]);
    const cell = cellAt(
      boardFor(FORTNIGHT, days, slots, [SEED_TIMETABLE], () => [], { cards }),
      "2026-11-18",
      2,
    );
    drawn[state] = stateLine(html(cell));
  }
  expect(drawn).toEqual({
    planned: "Planned",
    assumed: "Assumed taught",
    taught: "✓ Taught",
    cover: "↔ Cover",
    homework: "⌂ Set as homework",
    skipped: "✕ Not finished: teach it again",
    half: "◐ Half done: carry on next lesson",
  });
});

test("a spare lesson's purpose is on the card's face", () => {
  const view: PlacementView = {
    courseId: "ial-business-u4",
    groupId: "13 3",
    lessonId: "flex:13 3:cp:a1#1",
    slotKey: "13 3|2026-11-26|4",
    date: "2026-11-26",
    period: 4,
    state: "planned",
    pinned: false,
    mergedInto: null,
    viaCover: false,
    itemId: null,
    index: null,
    of: null,
    title: "Spare lesson",
    kind: "flex",
    provenance: ENGINE,
    purpose: "support",
    purposeFrom: null,
    inRevisionBlock: false,
    extra: null,
  };
  const cell = cellAt(
    boardFor(FORTNIGHT, days, paceWorld().slots, [SEED_TIMETABLE], () => [], {
      cards: cardsFor([view], []),
    }),
    "2026-11-26",
    4,
  );
  // the hidden description says it too; the face is what is left without it
  const face = html(cell).replace(
    /<span id="[^"]+" hidden="">[^<]*<\/span>/,
    "",
  );
  expect(face).toContain("Support activities");
  expect(face).toContain(">Spare lesson</button>");
});

test("a spare lesson with the rule's default purpose says Exam practice, and its button still reads Spare lesson", () => {
  const view: PlacementView = {
    courseId: "ial-business-u4",
    groupId: "13 3",
    lessonId: "flex:13 3:cp:a1#1",
    slotKey: "13 3|2026-11-26|4",
    date: "2026-11-26",
    period: 4,
    state: "planned",
    pinned: false,
    mergedInto: null,
    viaCover: false,
    itemId: null,
    index: null,
    of: null,
    title: "Spare lesson",
    kind: "flex",
    provenance: ENGINE,
    purpose: "exam-practice",
    purposeFrom: "rule",
    inRevisionBlock: false,
    extra: null,
  };
  const cell = cellAt(
    boardFor(FORTNIGHT, days, paceWorld().slots, [SEED_TIMETABLE], () => [], {
      cards: cardsFor([view], []),
    }),
    "2026-11-26",
    4,
  );
  const face = html(cell).replace(
    /<span id="[^"]+" hidden="">[^<]*<\/span>/,
    "",
  );
  expect(face).toContain("Exam practice");
  expect(face).toContain(">Spare lesson</button>");
  expect(html(cell)).toContain("Spare lesson, Exam practice, planned");
});

/** A lesson of the revision block as GET /api/placements answers it. */
const revisionView = (over: Partial<PlacementView> = {}): PlacementView => ({
  courseId: "ial-business-u4",
  groupId: "13 3",
  lessonId: "flex:13 3:cp:revision#4",
  slotKey: "13 3|2026-11-26|4",
  date: "2026-11-26",
  period: 4,
  state: "planned",
  pinned: false,
  mergedInto: null,
  viaCover: false,
  itemId: null,
  index: null,
  of: null,
  title: "Revision and exam practice",
  kind: "flex",
  provenance: ENGINE,
  purpose: null,
  purposeFrom: null,
  inRevisionBlock: true,
  extra: null,
  ...over,
});
const revisionCell = (view: PlacementView) =>
  cellAt(
    boardFor(FORTNIGHT, days, paceWorld().slots, [SEED_TIMETABLE], () => [], {
      cards: cardsFor([view], []),
    }),
    "2026-11-26",
    4,
  );

test("a lesson of the revision block reads Revision and exam practice, not Spare lesson", () => {
  const card = cardsFor([revisionView()], []).get("13 3|2026-11-26|4");
  expect(card).toMatchObject({
    kind: "flex",
    title: "Revision and exam practice",
    sub: "",
    revision: true,
  });
  const out = html(revisionCell(revisionView()));
  expect(out).toContain(">Revision and exam practice</button>");
  expect(out).not.toContain("Spare lesson");
  expect(out).not.toContain(SPARE_EXPLANATION);
  if (!card) throw new Error("no card");
  expect(describeCard(card, "open")).toBe(
    "Revision and exam practice, planned",
  );
});

test("her own title for a revision lesson is on its face, with Revision and exam practice under it", () => {
  const card = cardsFor([revisionView({ title: "Mock paper 1" })], []).get(
    "13 3|2026-11-26|4",
  );
  expect(card).toMatchObject({
    title: "Mock paper 1",
    sub: "Revision and exam practice",
  });
});

test("a lesson of the revision block she gave a purpose stays a revision lesson, with her purpose under it", () => {
  const view = revisionView({ purpose: "exam-practice" });
  const card = cardsFor([view], []).get("13 3|2026-11-26|4");
  expect(card).toMatchObject({
    title: "Revision and exam practice",
    sub: "Exam practice",
    revision: true,
  });
  const out = html(revisionCell(view));
  expect(out).toContain(">Revision and exam practice</button>");
  expect(out).not.toContain("Spare lesson");
  // its panel explains the revision block, never "the other groups do not"
  if (!card) throw new Error("no card");
  expect(spareWordsOf(card).explanation).toBe(REVISION_EXPLANATION);
});

test("an ordinary spare lesson she marked for revision stays a spare lesson, with Revision and exam practice under it", () => {
  const view = revisionView({
    lessonId: "flex:13 3:cp:a1#1",
    title: "Spare lesson",
    purpose: "revision",
    inRevisionBlock: false,
  });
  const card = cardsFor([view], []).get("13 3|2026-11-26|4");
  expect(card).toMatchObject({
    title: "Spare lesson",
    sub: "Revision and exam practice",
  });
  expect(card?.revision).toBeFalsy();
  const out = html(revisionCell(view));
  expect(out).toContain(">Spare lesson</button>");
  if (!card) throw new Error("no card");
  expect(spareWordsOf(card)).toEqual({
    word: "Spare lesson",
    explanation: SPARE_EXPLANATION,
  });
});

test("a card carries the number of files attached to its lessons, added up for a merged pair, and none for a spare lesson", () => {
  const world = paceWorld();
  world.merges = [{ id: "m1", groupId: "13 1", first: "c1#2", second: "c1#3" }];
  const cards = cardsOf(world);
  const counts = new Map([
    [clipKey("13 1", "c1#1"), 2],
    [clipKey("13 1", "c1#2"), 1],
    [clipKey("13 1", "c1#3"), 3],
    // the same lesson id in another group is another lesson
    [clipKey("13 3", "c1#1"), 5],
  ]);
  const clipped = withClips(cards, counts);
  const of = (group: string, lesson: string) =>
    [...clipped.values()].find(
      (c) => c.groupId === group && c.lessonIds.includes(lesson),
    );
  expect(of("13 1", "c1#1")?.clips).toBe(2);
  expect(of("13 1", "c1#3")?.clips).toBe(4);
  expect(of("13 3", "c1#1")?.clips).toBe(5);
  expect(of("13 5", "c1#1")?.clips).toBeUndefined();
  expect(clipped.get("13 3|2026-11-26|4")?.clips).toBeUndefined();
  // the paper clip is drawn on the card and told to a reader
  const { slots } = world;
  const board = boardFor(
    { w1: "2026-11-09", w2: "2026-11-16", breakBefore: false },
    days,
    slots,
    [SEED_TIMETABLE],
    () => [],
    { cards: clipped },
  );
  const two = of("13 1", "c1#1");
  const cell = cellAt(
    board,
    two?.slotKey.split("|")[1] ?? "",
    Number(two?.slotKey.split("|")[2]),
  );
  const markup = html(cell);
  expect(markup).toMatch(/data-clips[^>]*>.*2<\/span>/s);
  expect(described(markup)).toMatch(/, 2 files attached$/);
});

const R4 = "13/A level/Report 4: Long";
type DraftBits = NonNullable<AssessmentView["draft"]>;
const draftBits = (over: Partial<DraftBits> = {}): DraftBits => ({
  reportKey: R4,
  reason: "7 days before Report 4 (12 Mar)",
  notice: null,
  state: "planned",
  covers: ["Prices", "Markets"],
  ...over,
});
const draftView = (over: Partial<AssessmentView> = {}): AssessmentView => ({
  groupId: "13 1",
  itemId: "draft:ial-business-u4:13/A level/Report 4: Long",
  slotKey: "13 1|2027-03-05|6",
  slotUse: "whole",
  courseId: "ial-business-u4",
  date: "2027-03-05",
  period: 6,
  title: "Assessment for Report 4",
  provenance: ENGINE,
  draft: draftBits(),
  ...over,
});

test("a whole-lesson draft is its own card, from the rule", () => {
  expect(cardsFor([], [draftView()]).get("13 1|2027-03-05|6")).toMatchObject({
    title: "Assessment for Report 4",
    sub: DRAFT_LABEL,
    kind: "assessment",
    state: "planned",
    rule: {
      courseId: "ial-business-u4",
      reportKey: R4,
      reason: "7 days before Report 4 (12 Mar)",
      notice: null,
      covers: ["Prices", "Markets"],
    },
  });
  expect(DRAFT_LABEL).toBe("Assessment (from your rule)");
});

test("a draft's card takes the draft's state, so a sat draft is outlined as taught", () => {
  const sat = draftView({
    draft: draftBits({ state: "taught" }),
  });
  expect(cardsFor([], [sat]).get("13 1|2027-03-05|6")).toMatchObject({
    state: "taught",
  });
});

test("a draft she made hers is an ordinary assessment card, with no rule", () => {
  const hers = draftView({
    itemId: "a4",
    draft: null,
  });
  const c = cardsFor([], [hers]).get("13 1|2027-03-05|6");
  expect(c?.sub).toBe("Assessment, whole lesson");
  expect(c?.rule).toBeUndefined();
});

test("an in-lesson draft is a chip on its lesson, and the lesson's card carries the rule", () => {
  const lesson: PlacementView = {
    courseId: "ial-business-u4",
    groupId: "13 1",
    lessonId: "ch3#2",
    slotKey: "13 1|2027-03-05|6",
    date: "2027-03-05",
    period: 6,
    state: "planned",
    pinned: false,
    mergedInto: null,
    viaCover: false,
    itemId: "ch3",
    index: 2,
    of: 4,
    title: "Markets",
    kind: "teaching",
    provenance: ENGINE,
    purpose: null,
    purposeFrom: null,
    inRevisionBlock: false,
    extra: null,
  };
  const c = cardsFor([lesson], [draftView({ slotUse: "in-lesson" })]).get(
    "13 1|2027-03-05|6",
  );
  expect(c).toMatchObject({
    title: "Markets",
    kind: "teaching",
    assessment: { title: "Assessment for Report 4", slotUse: "in-lesson" },
    rule: { reportKey: R4 },
  });
});

test("describeCard reads the label and the reason", () => {
  const c = cardsFor([], [draftView()]).get("13 1|2027-03-05|6") as CardModel;
  expect(describeCard(c, "open")).toBe(
    "Assessment for Report 4, Assessment (from your rule), 7 days before Report 4 (12 Mar)",
  );
});

function draftMarkup(card: CardModel, defaultOpen: boolean) {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(LessonCard, { card, status: "open", defaultOpen }),
    ),
  );
}

test("a draft's card says its label, outlines its state, and offers Why is this here? with the reason, notice and covers", () => {
  const c = cardsFor(
    [],
    [
      draftView({
        draft: draftBits({
          notice:
            "No lesson for 13 1 between 26 Feb and 5 Mar; placed on 25 Feb",
        }),
      }),
    ],
  ).get("13 1|2027-03-05|6") as CardModel;
  const closed = draftMarkup(c, false);
  expect(closed).toContain("Assessment for Report 4");
  expect(closed).toContain(DRAFT_LABEL);
  expect(closed).toContain(WHY_HERE);
  expect(closed).not.toContain("7 days before");
  const open = draftMarkup(c, true);
  expect(open).toContain("7 days before Report 4 (12 Mar)");
  expect(open).toContain("placed on 25 Feb");
  expect(open).toContain("Covers Prices and Markets");
  expect(open).toContain(MAKE_IT_MINE);
  expect(open).toContain(NOT_THIS_TIME);
});

test("a draft that is behind her offers no Make it mine or Not this time", () => {
  const gone = cardsFor(
    [],
    [draftView({ draft: draftBits({ state: "assumed" }) })],
  ).get("13 1|2027-03-05|6") as CardModel;
  const open = draftMarkup(gone, true);
  expect(open).toContain("7 days before Report 4 (12 Mar)");
  expect(open).not.toContain(MAKE_IT_MINE);
  expect(open).not.toContain(NOT_THIS_TIME);
});

test("the panel says its buttons answer the report for all groups, and each button names the report", () => {
  const c = cardsFor([], [draftView()]).get("13 1|2027-03-05|6") as CardModel;
  const open = draftMarkup(c, true);
  expect(open).toContain("These answer Report 4 for all your groups");
  expect(open).toContain(
    `${MAKE_IT_MINE}<span class="sr-only"> for Report 4</span>`,
  );
  expect(open).toContain(
    `${NOT_THIS_TIME}<span class="sr-only"> for Report 4</span>`,
  );
});

test("after an answer a status line points to See what changes and to undoing on the scheme of work", () => {
  for (const kind of ["mine", "skip"] as const) {
    const out = renderToStaticMarkup(
      createElement(DraftAnswered, { kind, reportName: "Report 4" }),
    );
    expect(out).toContain('role="status"');
    expect(out).toContain("Report 4");
    expect(out).toContain("See what changes");
    expect(out).toContain("undo");
    expect(out).toContain("scheme of work");
  }
});

// ---- extra lessons (M2c) ----

const EXTRA_REASON =
  "set in most invented past papers; covers four invented points";
/** What GET /api/placements says for 13 1's extra lesson of Prices (2 lessons of its own and 1 extra). */
const extraView: PlacementView = {
  groupId: "13 1",
  lessonId: "x:ch4#1",
  slotKey: "13 1|2026-12-04|6",
  state: "planned",
  pinned: false,
  mergedInto: null,
  viaCover: false,
  courseId: "ial-business-u4",
  date: "2026-12-04",
  period: 6,
  itemId: "ch4",
  index: 3,
  of: 3,
  title: "Prices",
  kind: "teaching",
  provenance: ENGINE,
  purpose: null,
  purposeFrom: null,
  inRevisionBlock: false,
  extra: { n: 1, of: 1, reason: EXTRA_REASON },
};
const EXTRA_SLOT = "13 1|2026-12-04|6";
const extraCard = cardsFor([extraView], []).get(EXTRA_SLOT) as CardModel;

test("an extra's card reads like her lesson", () => {
  expect(extraCard).toMatchObject({
    title: "Prices",
    sub: "3 of 3 · extra",
    kind: "teaching",
    extra: { n: 1, of: 1, reason: EXTRA_REASON },
  });
  // her own lesson of the item has no extra
  const own = cardsFor(
    [
      {
        ...extraView,
        lessonId: "ch4#2",
        slotKey: "13 1|2026-12-02|2",
        index: 2,
        extra: null,
      },
    ],
    [],
  ).get("13 1|2026-12-02|2") as CardModel;
  expect(own.sub).toBe("2 of 3");
  expect(own.extra).toBeUndefined();
  expect(describeCard(extraCard, "open")).toBe(
    `Prices, 3 of 3 · extra, ${extraWhy(EXTRA_REASON)}, planned`,
  );
  expect(extraWhy(EXTRA_REASON)).toBe(`Extra lesson: ${EXTRA_REASON}`);
  expect(describeCard(extraCard, "cancelled")).toBe(
    "Prices, 3 of 3 · extra, cancelled, not moved until you accept a new plan",
  );
});

test("an extra merged with the lesson before it reads both numbers", () => {
  const mine = { ...extraView, lessonId: "ch4#2", index: 2, extra: null };
  const merged = cardsFor(
    [{ ...extraView, mergedInto: "ch4#2" }, mine],
    [],
  ).get(EXTRA_SLOT) as CardModel;
  expect(merged.sub).toBe("2 of 3 and 3 of 3 · extra");
  expect(merged.extra).toMatchObject({ n: 1 });
});

test("an extra's card shows the title, '3 of 3 · extra', and Why is this here? with the reason in its panel", () => {
  const closed = renderToStaticMarkup(
    createElement(LessonCard, { card: extraCard, status: "open" }),
  );
  expect(closed).toContain("Prices");
  expect(closed).toContain("3 of 3 · extra");
  expect(closed).toContain(WHY_HERE);
  expect(closed).not.toContain("Extra lesson:");
  const open = renderToStaticMarkup(
    createElement(LessonCard, {
      card: extraCard,
      status: "open",
      defaultOpen: true,
    }),
  );
  expect(open).toContain(`Extra lesson: ${EXTRA_REASON}`);
  // a lesson of hers has no such button
  const own = cardsFor(
    [
      {
        ...extraView,
        lessonId: "ch4#2",
        slotKey: "13 1|2026-12-02|2",
        index: 2,
        extra: null,
      },
    ],
    [],
  ).get("13 1|2026-12-02|2") as CardModel;
  expect(
    renderToStaticMarkup(
      createElement(LessonCard, { card: own, status: "open" }),
    ),
  ).not.toContain(WHY_HERE);
});

test("the extra's panel is a named disclosure that says whose it is", () => {
  const out = renderToStaticMarkup(
    createElement(ExtraWhy, {
      extra: extraCard.extra as NonNullable<CardModel["extra"]>,
      onLeft: false,
      defaultOpen: true,
    }),
  );
  expect(out).toContain(`Extra lesson: ${EXTRA_REASON}`);
  expect(out).toContain("extra lesson 1 of 1 for this chapter");
});

test("an extra lesson's cell is not clipped, so its Why is this here? panel is not cut off", () => {
  const SLOT = "13 1|2026-11-27|6";
  const at = (card: CardModel) =>
    html(
      cellAt(
        boardFor(
          FORTNIGHT,
          days,
          paceWorld().slots,
          [SEED_TIMETABLE],
          () => [],
          {
            cards: new Map([[SLOT, card]]),
          },
        ),
        "2026-11-27",
        6,
      ),
    );
  const { extra: _, ...own } = { ...extraCard, sub: "2 of 3" };
  const clipped = /<td[^>]*overflow-hidden/;
  expect(at({ ...own, slotKey: SLOT })).toMatch(clipped);
  const open = at({ ...extraCard, slotKey: SLOT });
  expect(open).toContain(WHY_HERE);
  expect(open).not.toMatch(clipped);
});
