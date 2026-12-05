import type { SpansData } from "../../api/queries.ts";
import { groupColour } from "../../theme/group-colours.ts";
import { spanWords } from "./view-model.ts";

/**
 * One course's scheme as a table: a row for each item, a column for each
 * group, and in each cell when the group covers the item and how much of it
 * is taught. A word, "Declared", stands for items taught before she began.
 * The table keeps a width that reads, so on a phone it scrolls inside its
 * own frame (a region she can reach with the keyboard).
 */
export function UnitPanel({
  courseTitle,
  data,
  groups,
  colours,
}: {
  courseTitle: string;
  data: SpansData;
  /** The groups shown; null for all of them. */
  groups: ReadonlySet<string> | null;
  colours: ReadonlyMap<string, string>;
}) {
  const shown = (id: string) => !groups || groups.has(id);
  const columns = [
    ...new Set(data.items.flatMap((i) => i.spans.map((s) => s.groupId))),
  ]
    .filter(shown)
    .sort();
  const heading = `${courseTitle}: when each group covers each chapter`;
  return (
    <section aria-labelledby="board-unit" className="min-w-0">
      <h2 id="board-unit" className="mb-2 text-lg font-semibold">
        {heading}
      </h2>
      {data.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-muted-foreground">
          This course has no chapters in its plan yet.
        </p>
      ) : columns.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-muted-foreground">
          None of the groups you chose teach this course.
        </p>
      ) : (
        <section
          aria-label={`${courseTitle}, scrolls sideways on a narrow screen`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrolling frame takes the focus so the keyboard can scroll it
          tabIndex={0}
          className="overflow-x-auto"
        >
          <table className="w-full min-w-[34rem] border-collapse">
            <caption className="sr-only">{heading}</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="border border-border bg-card px-2 py-1 text-left text-sm font-semibold"
                >
                  Chapter
                </th>
                {columns.map((g) => (
                  <th
                    key={g}
                    scope="col"
                    className="border border-border bg-card px-2 py-1 text-left text-sm font-semibold"
                    style={{
                      borderTop: `6px solid ${groupColour(colours.get(g) ?? "g1").bg}`,
                    }}
                  >
                    {g}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.itemId} data-item={item.itemId}>
                  <th
                    scope="row"
                    className="border border-border bg-card px-2 py-1 text-left text-sm font-medium"
                  >
                    {item.title}
                  </th>
                  {columns.map((g) => {
                    const span = item.spans.find((s) => s.groupId === g);
                    if (!span)
                      return (
                        <td
                          key={g}
                          data-group={g}
                          className="border border-border bg-muted px-2 py-1 text-sm text-muted-foreground"
                        >
                          Not taught
                        </td>
                      );
                    const words = spanWords(span);
                    return (
                      <td
                        key={g}
                        data-group={g}
                        data-declared={span.declared || undefined}
                        className="border border-border bg-card px-2 py-1 text-sm text-card-foreground"
                      >
                        <span className="block font-medium">{words.dates}</span>
                        {words.taught ? (
                          <span className="block text-xs text-muted-foreground">
                            {words.taught}
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  );
}
