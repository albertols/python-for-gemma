/**
 * Splitting her unit totals: she types how many lessons each unit has, and the
 * lesson-count skill in "split" mode proposes a count for each topic of the unit.
 * A split is used only when it is exact: every topic of the unit gets at least one
 * lesson and the unit's counts add up to its total. Anything else is refused whole.
 */

/**
 * A unit has a total for its core topics, stored under the unit id, and may have one for its
 * HL-only topics, stored under the unit id with this ending ("u1:hl"). Each track's topics
 * are split against their own total.
 */
export const HL_TOTAL_SUFFIX = ":hl";

/** The key a topic's lessons count under: its unit for a core topic, the unit's HL total for an HL one. */
export function totalKey(unitId: string, track: "core" | "hl"): string {
  return track === "hl" ? `${unitId}${HL_TOTAL_SUFFIX}` : unitId;
}

/** The pack unit a total's key belongs to. */
export function unitOfTotalKey(key: string): string {
  return key.endsWith(HL_TOTAL_SUFFIX)
    ? key.slice(0, -HL_TOTAL_SUFFIX.length)
    : key;
}

/**
 * Why a split cannot be used, one sentence each; empty when it can. Each total (a unit's,
 * or a unit's HL total: `unitOf` gives the key) is checked on the topics `unitOf` puts in it: a topic with no suggestion or
 * with 0 is refused, and so is a unit whose suggestions do not add up to its total.
 * Only the first suggestion for a topic counts; topics in no unit with a total, and
 * suggestions for items that do not exist, are no part of any total.
 */
export function splitIsValid(
  suggestions: readonly { itemId: string; lessons: number }[],
  items: readonly { id: string; title?: string }[],
  unitTotals: Readonly<Record<string, number>>,
  unitOf: (itemId: string) => string,
  /** How a unit is named in the sentences; its id by default. */
  unitName: (unitId: string) => string = (unitId) => unitId,
): string[] {
  const first = new Map<string, number>();
  for (const s of suggestions)
    if (!first.has(s.itemId)) first.set(s.itemId, s.lessons);
  const problems: string[] = [];
  const units = [...new Set(items.map((i) => unitOf(i.id)))].filter((u) =>
    Object.hasOwn(unitTotals, u),
  );
  for (const unit of units) {
    const total = unitTotals[unit] as number;
    const before = problems.length;
    let sum = 0;
    for (const item of items.filter((i) => unitOf(i.id) === unit)) {
      const name = item.title ?? item.id;
      const unitText = unitName(unit);
      const lessons = first.get(item.id);
      if (lessons === undefined)
        problems.push(
          `"${name}" in unit ${unitText} was given no number of lessons.`,
        );
      else if (lessons <= 0)
        problems.push(`"${name}" in unit ${unitText} was given no lessons.`);
      else sum += lessons;
    }
    // a topic already refused says why the unit cannot add up
    if (problems.length === before && sum !== total)
      problems.push(
        `The lessons for unit ${unitName(unit)} add up to ${sum}, not its total of ${total}.`,
      );
  }
  return problems;
}
