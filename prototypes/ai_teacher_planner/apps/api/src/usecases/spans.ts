import { type IsoDate, type ItemSpan, itemSpans } from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, loadPlanInputs } from "./plan-inputs.ts";
import { headsToPlan } from "./preview-change.ts";

/** One item of the scheme with when each group covers it. */
export interface ItemSpansRow {
  itemId: string;
  title: string;
  order: number;
  kind: string;
  spans: Omit<ItemSpan, "itemId">[];
}

/**
 * The unit view (spec 10.10): for each item of the course's scheme, in scheme
 * order, the dates each group covers it from and to, how many lessons are
 * taught of how many, and whether it was declared before she began. Read from
 * the head she sees. 404 when the course has no plan.
 */
export function spansFor(
  repos: Repos,
  packs: PackStore,
  courseId: string,
  today: IsoDate,
): { items: ItemSpansRow[] } {
  courseOrThrow(repos, courseId);
  const head = headsToPlan(repos, packs).find((h) => h.planId === courseId);
  if (!head)
    throw new ApiError(404, "not-found", "This course has no accepted plan.");
  const inputs = loadPlanInputs(repos, packs, courseId, today);
  const spans = itemSpans(
    head.snapshot,
    inputs.items,
    inputs.groups,
    today,
    repos.facts.log([...new Set(inputs.groups.map((g) => g.id))]),
  );
  return {
    items: [...inputs.items]
      .sort((a, b) => a.order - b.order)
      .flatMap((item) => {
        const mine = spans
          .filter((s) => s.itemId === item.id)
          .map(({ itemId: _, ...rest }) => rest);
        return mine.length === 0
          ? []
          : [
              {
                itemId: item.id,
                title: item.title,
                order: item.order,
                kind: item.kind,
                spans: mine,
              },
            ];
      }),
  };
}
