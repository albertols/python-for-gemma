import { Link } from "react-router";
import type { AssessmentsData } from "../../api/queries.ts";
import {
  type WarningNames,
  warningItem,
  warningSentence,
} from "./assessments-model.ts";

/** The link to the scheme row of the assessment a warning is about; a warning about a term goes to the scheme. */
export function schemeLink(courseId: string, itemId: string | null): string {
  return itemId === null || itemId.startsWith("draft:")
    ? `/scheme/${courseId}`
    : `/scheme/${courseId}#item-${encodeURIComponent(itemId)}`;
}

/**
 * Every warning as one sentence, each with a link to the scheme. A course
 * with no plan has no warnings; it says so, so the quiet is not mistaken for
 * "all is well".
 */
export function WarningsPanel({
  data,
  names,
}: {
  data: AssessmentsData;
  names: WarningNames;
}) {
  const courseOf = (groupId: string) =>
    data.courses.find((c) => c.groupIds.includes(groupId))?.courseId ?? "";
  const unplanned = data.courses.filter((c) => !c.hasPlan);
  return (
    <section
      aria-labelledby="warnings-title"
      className="space-y-3 rounded-lg border border-border bg-card p-4"
    >
      <h2 id="warnings-title" className="text-lg font-semibold">
        Warnings
      </h2>
      {data.warnings.length === 0 ? (
        <p>Nothing to warn about.</p>
      ) : (
        <ul className="list-disc space-y-2 pl-5">
          {data.warnings.map((w) => {
            const sentence = warningSentence(w, names);
            return (
              <li key={`${w.kind}-${w.groupId}-${sentence}`}>
                {sentence}.{" "}
                <Link
                  to={schemeLink(courseOf(w.groupId), warningItem(w))}
                  className="text-link underline"
                >
                  Open in the scheme
                  <span className="sr-only">: {sentence}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {unplanned.length === 0 ? null : (
        <p className="text-muted-foreground">
          {unplanned.map((c) => c.title).join(" and ")}{" "}
          {unplanned.length === 1 ? "has" : "have"} no plan yet, so{" "}
          {unplanned.length === 1 ? "its groups have" : "their groups have"} no
          warnings.
        </p>
      )}
    </section>
  );
}
