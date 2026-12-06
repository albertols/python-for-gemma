import {
  type CurriculumPack,
  packIssues,
  unmappedSpecPoints,
} from "@planner/domain";

/** "A", "A and B", "A, B and C": the units she must still check, by name, never a count alone. */
const nameList = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
const points = (n: number) => (n === 1 ? "1 point is" : `${n} points are`);

/**
 * Why the pack cannot be locked yet, one sentence each; empty when it can. The same rules the
 * API enforces on lock (broken references, in-scope points no chapter links to), plus her review:
 * every in-scope unit marked as checked.
 */
export function lockBlockers(
  pack: CurriculumPack,
  checkedUnitIds: ReadonlySet<string>,
): string[] {
  const reasons = [...packIssues(pack)];
  const unmapped = unmappedSpecPoints(pack);
  if (unmapped.length > 0)
    reasons.push(
      `${points(unmapped.length)} not linked to a chapter: ${unmapped.map((p) => p.code).join(", ")}.`,
    );
  const unchecked = pack.units
    .filter((u) => u.inScope && !checkedUnitIds.has(u.id))
    .map((u) => (/^\d+$/.test(u.code) ? `Unit ${u.code}` : u.code));
  if (unchecked.length > 0)
    reasons.push(
      `${nameList(unchecked)} ${unchecked.length === 1 ? "is" : "are"} not marked as checked.`,
    );
  return reasons;
}

const mapChapter = (
  pack: CurriculumPack,
  chapterId: string,
  change: (ids: string[]) => string[],
): CurriculumPack => ({
  ...pack,
  chapters: pack.chapters.map((c) =>
    c.id === chapterId ? { ...c, specPointIds: change(c.specPointIds) } : c,
  ),
});

/**
 * Linking a chapter to a point also files it: a chapter with no link before takes the point's
 * unit, and it is marked higher level only once every point it links is. She can change both by hand.
 */
export const withLink = (
  pack: CurriculumPack,
  chapterId: string,
  specPointId: string,
): CurriculumPack => {
  const point = pack.specPoints.find((p) => p.id === specPointId);
  const linked = mapChapter(pack, chapterId, (ids) =>
    ids.includes(specPointId) ? ids : [...ids, specPointId],
  );
  return {
    ...linked,
    chapters: linked.chapters.map((c) => {
      if (c.id !== chapterId || !point) return c;
      const hadNone =
        pack.chapters.find((o) => o.id === chapterId)?.specPointIds.length ===
        0;
      const everyHl = c.specPointIds.every(
        (id) => pack.specPoints.find((p) => p.id === id)?.level === "hl-only",
      );
      return {
        ...c,
        unitId: hadNone ? point.unitId : c.unitId,
        hlOnly: c.hlOnly || everyHl,
      };
    }),
  };
};

const mapOne = (
  pack: CurriculumPack,
  chapterId: string,
  change: Partial<
    Pick<CurriculumPack["chapters"][number], "unitId" | "hlOnly">
  >,
): CurriculumPack => ({
  ...pack,
  chapters: pack.chapters.map((c) =>
    c.id === chapterId ? { ...c, ...change } : c,
  ),
});

export const withChapterUnit = (
  pack: CurriculumPack,
  chapterId: string,
  unitId: string,
): CurriculumPack => mapOne(pack, chapterId, { unitId });

export const withChapterHl = (
  pack: CurriculumPack,
  chapterId: string,
  hlOnly: boolean,
): CurriculumPack => mapOne(pack, chapterId, { hlOnly });

export const withoutLink = (
  pack: CurriculumPack,
  chapterId: string,
  specPointId: string,
): CurriculumPack =>
  mapChapter(pack, chapterId, (ids) => ids.filter((id) => id !== specPointId));

export const withUnitScope = (
  pack: CurriculumPack,
  unitId: string,
  inScope: boolean,
): CurriculumPack => ({
  ...pack,
  units: pack.units.map((u) => (u.id === unitId ? { ...u, inScope } : u)),
});

/** A corrected title is trimmed; an empty one is refused and the pack comes back unchanged. */
export function withUnitTitle(
  pack: CurriculumPack,
  unitId: string,
  title: string,
): CurriculumPack {
  const t = title.trim();
  if (t === "") return pack;
  return {
    ...pack,
    units: pack.units.map((u) => (u.id === unitId ? { ...u, title: t } : u)),
  };
}

export function withPointTitle(
  pack: CurriculumPack,
  specPointId: string,
  title: string,
): CurriculumPack {
  const t = title.trim();
  if (t === "") return pack;
  return {
    ...pack,
    specPoints: pack.specPoints.map((p) =>
      p.id === specPointId ? { ...p, title: t } : p,
    ),
  };
}
