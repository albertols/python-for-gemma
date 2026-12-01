import {
  type CurriculumPack,
  IMPORTED,
  type SowItem,
  TEACHER,
} from "@planner/domain";
import { syntheticPack } from "@planner/fixtures";
import { expect, test } from "vitest";
import { packToItems } from "./to-items.ts";

const COURSE = "ib-business";

/**
 * An INVENTED pack: u1 and u2 in scope, u3 out of scope. ch2.3 is HL-only, and so is
 * ch1.3; ch1.4 is flagged HL-only but links a core point, so it is core.
 */
function pack(): CurriculumPack {
  const point = (id: string, unitId: string, level: "core" | "hl-only") => ({
    id,
    unitId,
    code: id,
    title: `Invented point ${id}`,
    level,
    page: null,
  });
  const chapter = (
    unitId: string,
    number: string,
    specPointIds: string[],
    hlOnly = false,
  ) => ({
    id: `ch${number}`,
    unitId,
    number,
    title: `Invented topic ${number}`,
    specPointIds,
    hlOnly,
    page: null,
  });
  return {
    ...syntheticPack(),
    courseId: COURSE,
    units: [
      { id: "u1", code: "1", title: "Unit one", inScope: true },
      { id: "u2", code: "2", title: "Unit two", inScope: true },
      { id: "u3", code: "3", title: "Unit three", inScope: false },
    ],
    specPoints: [
      point("p1", "u1", "core"),
      point("p2", "u1", "hl-only"),
      point("p3", "u2", "core"),
      point("p4", "u2", "hl-only"),
      point("p5", "u3", "core"),
    ],
    chapters: [
      chapter("u1", "1.1", ["p1"]),
      chapter("u1", "1.2", ["p1"]),
      chapter("u2", "2.1", ["p3"]),
      chapter("u2", "2.2", ["p3"]),
      chapter("u1", "1.3", ["p2"], true),
      chapter("u2", "2.3", ["p4"], true),
      chapter("u1", "1.4", ["p1", "p2"], true),
      chapter("u3", "3.1", ["p5"]),
    ],
  };
}

const ids = (items: readonly SowItem[]) => items.map((i) => i.id);
const byId = (items: readonly SowItem[], id: string): SowItem => {
  const found = items.find((i) => i.id === id);
  if (!found) throw new Error(`no item ${id}`);
  return found;
};

test("items follow her unit order, then the pack's order", () => {
  const items = packToItems(pack(), COURSE, ["u2", "u1"]);
  expect(ids(items.filter((i) => i.track === "core"))).toEqual([
    "ch2.1",
    "ch2.2",
    "ch1.1",
    "ch1.2",
    "ch1.4",
  ]);
  expect(items.map((i) => i.order)).toEqual(items.map((_, n) => n + 1));
});

test("an HL-only chapter becomes an hl item, after the core items, in the HL unit order", () => {
  const items = packToItems(pack(), COURSE, ["u2", "u1"]);
  // by default the HL order follows her unit order
  expect(ids(items)).toEqual([
    "ch2.1",
    "ch2.2",
    "ch1.1",
    "ch1.2",
    "ch1.4",
    "ch2.3",
    "ch1.3",
  ]);
  expect(byId(items, "ch2.3").track).toBe("hl");
  expect(byId(items, "ch1.3").track).toBe("hl");
  // flagged HL-only, but it links a core point: everyone is taught it
  expect(byId(items, "ch1.4").track).toBe("core");
  expect(
    ids(packToItems(pack(), COURSE, ["u2", "u1"], ["u1", "u2"])).slice(-2),
  ).toEqual(["ch1.3", "ch2.3"]);
});

test("HL topics of in-scope units she left out of the core order still come, after the HL units she ordered", () => {
  const items = packToItems(pack(), COURSE, ["u1"]);
  expect(ids(items)).toEqual(["ch1.1", "ch1.2", "ch1.4", "ch1.3", "ch2.3"]);
  expect(ids(packToItems(pack(), COURSE, ["u1"], ["u2"]))).toEqual([
    "ch1.1",
    "ch1.2",
    "ch1.4",
    "ch2.3",
  ]);
});

test("out-of-scope units give no items", () => {
  const items = packToItems(pack(), COURSE, ["u3", "u1"], ["u3"]);
  expect(items.some((i) => i.id === "ch3.1")).toBe(false);
  expect(ids(items)).toEqual(["ch1.1", "ch1.2", "ch1.4"]);
});

test("each item is a teaching item named and linked after its pack chapter, with no count yet and origin import", () => {
  const [first] = packToItems(pack(), COURSE, ["u1"]);
  expect(first).toEqual({
    id: "ch1.1",
    courseId: COURSE,
    order: 1,
    kind: "teaching",
    title: "Invented topic 1.1",
    lessons: 0,
    track: "core",
    packRefs: ["ch1.1"],
    prerequisites: [],
    availableFrom: null,
    note: null,
    assessment: null,
    provenance: IMPORTED,
  } satisfies SowItem);
});

test("building again keeps her count, track, order, prerequisites and available-from date", () => {
  const first = packToItems(pack(), COURSE, ["u1", "u2"]);
  // she moved ch2.1 first, gave counts, made ch1.2 HL with a prerequisite and a date
  const mine = first
    .map((i) =>
      i.id === "ch1.2"
        ? {
            ...i,
            lessons: 3,
            track: "hl" as const,
            prerequisites: ["ch1.1"],
            availableFrom: "2027-02-01",
            note: "her note",
            provenance: TEACHER,
          }
        : i.id === "ch1.1"
          ? { ...i, lessons: 2 }
          : i,
    )
    .sort((a, b) => (a.id === "ch2.1" ? -1 : b.id === "ch2.1" ? 1 : 0))
    .map((i, n) => ({ ...i, order: n + 1 }));
  const again = packToItems(pack(), COURSE, ["u1", "u2"], undefined, mine);
  expect(again).toEqual(mine);
});

test("building again adds a new chapter after the one before it, drops a chapter whose unit she left out, and keeps her own items after the pack items", () => {
  const stored = packToItems(pack(), COURSE, ["u1"]).filter(
    (i) => i.id !== "ch1.2",
  );
  const project: SowItem = {
    ...byId(stored, "ch1.1"),
    id: "project-1",
    title: "IA preparation",
    kind: "project",
    lessons: 6,
    packRefs: [],
    availableFrom: "2027-02-01",
    provenance: TEACHER,
  };
  const withProject = [...stored, project].map((i, n) => ({
    ...i,
    order: n + 1,
  }));
  // ch1.2 is new again; u2 now in the core order; ch1.3 dropped by an HL order without u1
  const again = packToItems(pack(), COURSE, ["u1", "u2"], ["u2"], withProject);
  expect(ids(again)).toEqual([
    "ch1.1",
    "ch1.2",
    "ch1.4",
    "ch2.1",
    "ch2.2",
    "ch2.3",
    "project-1",
  ]);
  expect(byId(again, "project-1")).toEqual({ ...project, order: 7 });
  expect(again.map((i) => i.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

test("on a first build her own items in the scheme come after the pack items", () => {
  const own: SowItem = {
    ...packToItems(pack(), COURSE, ["u1"])[0],
    id: "project-1",
    order: 1,
    kind: "project",
    title: "IA preparation",
    packRefs: [],
    provenance: TEACHER,
  } as SowItem;
  expect(ids(packToItems(pack(), COURSE, ["u2"], [], [own]))).toEqual([
    "ch2.1",
    "ch2.2",
    "project-1",
  ]);
});

test("building again keeps her own items that link a chapter: only a pack topic the build no longer makes is dropped", () => {
  const stored = packToItems(pack(), COURSE, ["u1", "u2"]);
  const linkedProject: SowItem = {
    ...byId(stored, "ch1.1"),
    id: "project-ia",
    title: "IA preparation",
    kind: "project",
    lessons: 6,
    packRefs: ["ch1.1"],
    provenance: TEACHER,
  };
  const subTopic: SowItem = {
    ...byId(stored, "ch2.3"),
    id: "teaching-1",
    title: "HL sub-topic she typed",
    lessons: 2,
    packRefs: ["ch2.3"],
    provenance: TEACHER,
  };
  const mine = [...stored, linkedProject, subTopic].map((i, n) => ({
    ...i,
    order: n + 1,
  }));
  // u2 left out of both orders: its pack topics go, her items linked to its chapters stay
  const again = packToItems(pack(), COURSE, ["u1"], ["u1"], mine);
  expect(ids(again)).toEqual([
    "ch1.1",
    "ch1.2",
    "ch1.4",
    "ch1.3",
    "project-ia",
    "teaching-1",
  ]);
  expect(byId(again, "project-ia")).toEqual({ ...linkedProject, order: 5 });
  expect(byId(again, "teaching-1")).toEqual({ ...subTopic, order: 6 });
});
