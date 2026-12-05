import type { CurriculumPack, SowItem } from "@planner/domain";
import { useState } from "react";
import { ApiError } from "../../api/client.ts";
import { type AiItemView, useReviewItem } from "../../api/jobs.ts";
import { useSaveUnitTotals } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { totalKeyOf, unitLessons } from "./scheme-model.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";

const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The planner could not be reached.";

/** A whole number from 1 to 999, or null for an empty field; undefined when the text is neither. */
function totalOf(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : undefined;
}

/**
 * "Lessons per unit": the total she gives each unit of the pack, what her topics add up to
 * now, and the split suggestions waiting for each total, which she can accept all at once.
 * For a course with an HL group each unit has two totals, one row each: its core topics
 * (taught to every group) and its HL-only topics (the HL group's own lessons), stored under
 * the unit id and the unit id with ":hl". The totals are saved on their own; the split itself
 * is asked for beside "Suggest lesson counts".
 */
export function UnitTotalsPanel({
  courseId,
  pack,
  items,
  unitTotals,
  waiting,
  trackNames = null,
  locked,
  onReviewed,
}: {
  courseId: string;
  pack: CurriculumPack;
  /** The stored scheme: what the topics add up to is the saved count. */
  items: readonly SowItem[];
  unitTotals: Readonly<Record<string, number>>;
  /** Lesson-count suggestions of this course waiting for her review. */
  waiting: readonly AiItemView[];
  /** For a course with an HL group, who is taught each track ("IB S and IB H", "IB H"). */
  trackNames?: { core: string; hl: string } | null;
  /** Her unsaved scheme edits would be mixed up with the stored scheme a review changes. */
  locked: boolean;
  onReviewed: () => void;
}) {
  const rows = pack.units
    .filter((u) => u.inScope)
    .flatMap((u) => {
      const unit = `Unit ${u.code}: ${u.title}`;
      return trackNames
        ? [
            { key: u.id, label: `${unit} (${trackNames.core})` },
            { key: `${u.id}:hl`, label: `${unit} (${trackNames.hl} only)` },
          ]
        : [{ key: u.id, label: unit }];
    });
  const [text, setText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      rows.map((r) => [
        r.key,
        unitTotals[r.key] === undefined ? "" : String(unitTotals[r.key]),
      ]),
    ),
  );
  const save = useSaveUnitTotals(courseId);
  const review = useReviewItem();
  const [accepting, setAccepting] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const have = unitLessons(items, pack);
  const parsed = rows.map((r) => ({ r, total: totalOf(text[r.key] ?? "") }));
  const invalid = parsed.some((p) => p.total === undefined);
  const next = Object.fromEntries(
    parsed.flatMap(({ r, total }) =>
      typeof total === "number" ? [[r.key, total]] : [],
    ),
  );
  const changed = JSON.stringify(next) !== JSON.stringify({ ...unitTotals });
  const keyOfTarget = new Map(
    items.map((i) => [i.id, totalKeyOf(i, pack)] as const),
  );

  const acceptAll = async (unitId: string, list: readonly AiItemView[]) => {
    setAccepting(unitId);
    setFailure(null);
    try {
      // one at a time: each review rewrites the stored scheme
      for (const item of list)
        await review.mutateAsync({ id: item.id, state: "accepted" });
    } catch (e) {
      setFailure(messageOf(e));
    } finally {
      setAccepting(null);
      onReviewed();
    }
  };

  return (
    <section aria-labelledby="unit-totals-title" className="space-y-3">
      <h2 id="unit-totals-title" className="text-lg font-semibold">
        Lessons per unit
      </h2>
      <p className="text-sm text-muted-foreground">
        How many lessons each unit gets. "Split the unit totals" asks the AI to
        share each total across the unit's topics; you review every number.
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Lessons per unit</caption>
          <thead className="bg-muted">
            <tr>
              <th scope="col" className="p-2">
                Unit
              </th>
              <th scope="col" className="p-2">
                Lessons for the unit
              </th>
              <th scope="col" className="p-2">
                Your topics add up to
              </th>
              <th scope="col" className="p-2">
                Suggestions
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label }) => {
              const total = unitTotals[key];
              const sum = have[key] ?? 0;
              const mine = waiting.filter(
                (w) => keyOfTarget.get(w.target) === key,
              );
              return (
                <tr
                  key={key}
                  aria-label={label}
                  className="border-t border-border"
                >
                  <th scope="row" className="p-2 font-medium">
                    {label}
                  </th>
                  <td className="p-2">
                    <input
                      type="number"
                      min={1}
                      max={999}
                      step={1}
                      aria-label={`Lessons for ${label}`}
                      value={text[key] ?? ""}
                      placeholder="not set"
                      className={`${FIELD} w-24`}
                      onChange={(e) =>
                        setText((t) => ({ ...t, [key]: e.target.value }))
                      }
                    />
                  </td>
                  <td className="p-2">
                    {total === undefined
                      ? `${sum} lessons (no total yet)`
                      : `${sum} of ${total} lessons`}
                    {total !== undefined && sum !== total ? (
                      <span className="block text-sm text-muted-foreground">
                        {sum < total
                          ? `${total - sum} still to give`
                          : `${sum - total} more than the total`}
                      </span>
                    ) : null}
                  </td>
                  <td className="p-2">
                    {mine.length === 0 ? (
                      <span className="text-muted-foreground">None</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span>
                          {mine.length === 1
                            ? "1 suggestion"
                            : `${mine.length} suggestions`}{" "}
                          to review
                        </span>
                        <Button
                          type="button"
                          className="px-2 py-1"
                          disabled={locked || accepting !== null}
                          onClick={() => void acceptAll(key, mine)}
                        >
                          Accept all for this unit
                          <span className="sr-only"> ({label})</span>
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={!changed || invalid || save.isPending}
          onClick={() => save.mutate(next)}
        >
          Save lessons per unit
        </Button>
        {invalid ? (
          <span role="alert" className="text-danger">
            A unit's lessons are a whole number from 1 to 999, or empty.
          </span>
        ) : null}
        {save.error ? (
          <span role="alert" className="text-danger">
            {messageOf(save.error)}
          </span>
        ) : null}
        {locked && waiting.length > 0 ? (
          <span className="text-sm text-muted-foreground">
            Save or discard your changes before you review suggestions.
          </span>
        ) : null}
      </div>
      {failure ? (
        <p role="alert" className="text-danger">
          {failure}
        </p>
      ) : null}
    </section>
  );
}
