import { syntheticPack } from "@planner/fixtures";
import { expect, test } from "vitest";
import {
  lockBlockers,
  withChapterHl,
  withChapterUnit,
  withLink,
  withoutLink,
  withPointTitle,
  withUnitScope,
  withUnitTitle,
} from "./pack-review.ts";

/** The draft the browser tests start from: spec point sp5 (1.5) is linked to no chapter. */
const draft = () => {
  const pack = syntheticPack();
  return {
    ...pack,
    chapters: pack.chapters.map((c) =>
      c.id === "ch5" ? { ...c, specPointIds: [] } : c,
    ),
  };
};
const CHECKED = new Set(["u1"]);

test("one unlinked point blocks the lock, in words, and says which", () => {
  expect(lockBlockers(draft(), CHECKED)).toEqual([
    "1 point is not linked to a chapter: 1.5.",
  ]);
});

test("several unlinked points are counted and listed by code", () => {
  const pack = draft();
  pack.chapters = pack.chapters.map((c) =>
    c.id === "ch4" ? { ...c, specPointIds: [] } : c,
  );
  expect(lockBlockers(pack, CHECKED)).toEqual([
    "2 points are not linked to a chapter: 1.4, 1.5.",
  ]);
});

test("an in-scope unit that is not checked blocks the lock; an out-of-scope one does not", () => {
  const pack = syntheticPack();
  expect(lockBlockers(pack, new Set())).toEqual([
    "U1 is not marked as checked.",
  ]);
  expect(lockBlockers(pack, CHECKED)).toEqual([]);
});

test("the blocker names the units, never a count alone", () => {
  const pack = syntheticPack();
  pack.units = [
    { id: "a", code: "2", title: "Two", inScope: true },
    { id: "b", code: "Unit 5", title: "Five", inScope: true },
    { id: "c", code: "9", title: "Nine", inScope: true },
    { id: "d", code: "3", title: "Three", inScope: false },
  ];
  pack.specPoints = [];
  pack.chapters = [];
  expect(lockBlockers(pack, new Set(["c"]))).toEqual([
    "Unit 2 and Unit 5 are not marked as checked.",
  ]);
  expect(lockBlockers(pack, new Set())).toEqual([
    "Unit 2, Unit 5 and Unit 9 are not marked as checked.",
  ]);
});

test("a unit marked out of scope no longer needs a check or links, and its points stop counting", () => {
  const out = withUnitScope(draft(), "u1", false);
  expect(lockBlockers(out, new Set())).toEqual([]);
});

test("broken references are blockers too, in the pack's own sentences", () => {
  const pack = syntheticPack();
  pack.chapters = pack.chapters.map((c) =>
    c.id === "ch1" ? { ...c, specPointIds: ["sp1", "sp2", "nope"] } : c,
  );
  expect(lockBlockers(pack, CHECKED)).toEqual([
    "Chapter ch1 links to spec point nope, which does not exist.",
  ]);
});

test("adding a link makes the point mapped, once, and leaves the original alone", () => {
  const before = draft();
  const after = withLink(before, "ch5", "sp5");
  expect(after.chapters.find((c) => c.id === "ch5")?.specPointIds).toEqual([
    "sp5",
  ]);
  expect(withLink(after, "ch5", "sp5")).toEqual(after);
  expect(before.chapters.find((c) => c.id === "ch5")?.specPointIds).toEqual([]);
  expect(lockBlockers(after, CHECKED)).toEqual([]);
});

test("removing a link unmaps the point", () => {
  const after = withoutLink(syntheticPack(), "ch5", "sp5");
  expect(lockBlockers(after, CHECKED)).toEqual([
    "1 point is not linked to a chapter: 1.5.",
  ]);
});

test("a corrected title is trimmed, and an empty one is refused (the old title stays)", () => {
  const pack = syntheticPack();
  expect(
    withUnitTitle(pack, "u1", "  Markets and prices ").units[0]?.title,
  ).toBe("Markets and prices");
  expect(withUnitTitle(pack, "u1", "   ")).toBe(pack);
  expect(
    withPointTitle(pack, "sp2", "Elasticity").specPoints.find(
      (p) => p.id === "sp2",
    )?.title,
  ).toBe("Elasticity");
  expect(withPointTitle(pack, "sp2", "")).toBe(pack);
});

/** An invented pack where chapter chA is in no unit link yet, and sp-hl is higher level only in u2. */
const unfiled = () => {
  const pack = syntheticPack();
  return {
    ...pack,
    specPoints: [
      ...pack.specPoints,
      {
        id: "sp-hl",
        unitId: "u2",
        code: "2.9",
        title: "Invented HL point",
        level: "hl-only" as const,
        page: 30,
      },
    ],
    chapters: [
      ...pack.chapters,
      {
        id: "chA",
        unitId: "u1",
        number: "A",
        title: "Invented chapter A",
        specPointIds: [],
        hlOnly: false,
        page: 200,
      },
    ],
  };
};
const chapterA = (pack: ReturnType<typeof unfiled>) =>
  pack.chapters.find((c) => c.id === "chA");

test("a chapter with no link takes the unit of the first point it is linked to, and higher level only when that point is", () => {
  const out = withLink(unfiled(), "chA", "sp-hl");
  expect(chapterA(out)?.unitId).toBe("u2");
  expect(chapterA(out)?.hlOnly).toBe(true);
});

test("a chapter that already had a link keeps its unit when another point is linked", () => {
  const first = withLink(unfiled(), "chA", "sp3");
  const out = withLink(first, "chA", "sp-hl");
  expect(chapterA(out)?.unitId).toBe("u1");
  // a core point is still linked, so it is not higher level only
  expect(chapterA(out)?.hlOnly).toBe(false);
});

test("she can change a chapter's unit and its higher level only mark by hand", () => {
  const linked = withLink(unfiled(), "chA", "sp-hl");
  expect(chapterA(withChapterUnit(linked, "chA", "u1"))?.unitId).toBe("u1");
  expect(chapterA(withChapterHl(linked, "chA", false))?.hlOnly).toBe(false);
});

test("a wrong unit or a missing higher level only mark blocks the lock, in the pack's sentence", () => {
  const pack = withChapterHl(withLink(unfiled(), "chA", "sp-hl"), "chA", false);
  const wrongUnit = withChapterUnit(pack, "chA", "u1");
  expect(lockBlockers(wrongUnit, CHECKED)).toEqual([
    "Chapter chA is filed under unit U1, but the spec points it links to are in unit U2.",
    "Chapter chA links only to higher level only spec points, so it must be marked higher level only.",
  ]);
});
