import {
  type CourseId,
  type CurriculumPack,
  IMPORTED,
  type PackChapter,
  type SowItem,
} from "@planner/domain";

/** A chapter is HL only when the pack flags it and none of its points is core: a core point means everyone is taught it. */
function isHlChapter(pack: CurriculumPack, chapter: PackChapter): boolean {
  if (!chapter.hlOnly) return false;
  const level = new Map(pack.specPoints.map((p) => [p.id, p.level]));
  return !chapter.specPointIds.some((id) => level.get(id) === "core");
}

/** `order` without repeats or unknown units, then (when `rest` is given) the other in-scope units in pack order. */
function unitsIn(
  pack: CurriculumPack,
  order: readonly string[],
  rest: boolean,
): string[] {
  const inScope = pack.units.filter((u) => u.inScope).map((u) => u.id);
  const chosen = [...new Set(order)].filter((id) => inScope.includes(id));
  return rest
    ? [...chosen, ...inScope.filter((id) => !chosen.includes(id))]
    : chosen;
}

/**
 * The scheme of work the locked pack gives: one teaching item per chapter of an in-scope unit.
 * Core items come first, from the chapters that are not HL only, unit by unit in `unitOrder`
 * and then in pack order; HL items follow, from the HL-only chapters, unit by unit in
 * `hlUnitOrder` (by default `unitOrder`, then the other in-scope units). An item takes its
 * chapter's id and title, links that chapter, has no count yet (0, "not set") and origin `import`.
 *
 * Building again over `stored` keeps her work: an item already there keeps everything she
 * set (count, track, order, prerequisites, available-from date, note), taking only the
 * chapter's title and link from the pack; a new chapter goes after the one before it in the
 * built order; a stored item named after a pack chapter that the build no longer makes is
 * dropped; every other item is hers (a project, an assessment, a sub-topic she typed, linked
 * to a chapter or not) and stays where it is, after the pack items on a first build.
 */
export function packToItems(
  pack: CurriculumPack,
  courseId: CourseId,
  unitOrder: readonly string[],
  hlUnitOrder?: readonly string[],
  stored: readonly SowItem[] = [],
): SowItem[] {
  const core = unitsIn(pack, unitOrder, false);
  const hl =
    hlUnitOrder === undefined
      ? unitsIn(pack, unitOrder, true)
      : unitsIn(pack, hlUnitOrder, false);
  const chaptersOf = (units: string[], wantHl: boolean) =>
    units.flatMap((unitId) =>
      pack.chapters.filter(
        (c) => c.unitId === unitId && isHlChapter(pack, c) === wantHl,
      ),
    );
  const built = [
    ...chaptersOf(core, false).map((c) => ({ c, track: "core" as const })),
    ...chaptersOf(hl, true).map((c) => ({ c, track: "hl" as const })),
  ].map(
    ({ c, track }): SowItem => ({
      id: c.id,
      courseId,
      order: 0,
      kind: "teaching",
      title: c.title,
      lessons: 0,
      track,
      packRefs: [c.id],
      prerequisites: [],
      availableFrom: null,
      note: null,
      assessment: null,
      provenance: IMPORTED,
    }),
  );

  const builtIds = new Set(built.map((i) => i.id));
  // the build owns the items named after a pack chapter: one it no longer makes goes;
  // every other item is hers and stays, whatever chapter she linked it to
  const chapterIds = new Set(pack.chapters.map((c) => c.id));
  const items = stored.filter(
    (i) => builtIds.has(i.id) || !chapterIds.has(i.id),
  );
  built.forEach((fresh, at) => {
    const here = items.findIndex((i) => i.id === fresh.id);
    if (here >= 0) {
      const mine = items[here] as SowItem;
      const next = { ...mine, title: fresh.title, packRefs: fresh.packRefs };
      items[here] = JSON.stringify(next) === JSON.stringify(mine) ? mine : next;
      return;
    }
    const earlier = new Set(built.slice(0, at).map((i) => i.id));
    const after = items.findLastIndex((i) => earlier.has(i.id));
    const firstPackItem = items.findIndex((i) => builtIds.has(i.id));
    items.splice(after >= 0 ? after + 1 : Math.max(0, firstPackItem), 0, fresh);
  });
  return items.map((item, n) =>
    item.order === n + 1 ? item : { ...item, order: n + 1 },
  );
}
