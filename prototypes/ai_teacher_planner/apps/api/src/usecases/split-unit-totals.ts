/**
 * Splitting her unit totals: she types how many lessons each unit has, and the
 * lesson-count skill in "split" mode proposes a count for each topic of the unit.
 * A split is used only when it is exact: every topic of the unit gets at least one
 * lesson and the unit's counts add up to its total. Anything else is refused whole.
 */

/**
 * Why a split cannot be used, one sentence each; empty when it can. Each unit with a
 * total is checked on the topics `unitOf` puts in it: a topic with no suggestion or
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
