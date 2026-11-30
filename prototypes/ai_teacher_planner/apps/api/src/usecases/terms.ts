import type { Term } from "@planner/domain";
import { ApiError } from "../errors.ts";

const byFirstDay = (a: Term, b: Term) =>
  a.firstPupilDay < b.firstPupilDay
    ? -1
    : a.firstPupilDay > b.firstPupilDay
      ? 1
      : 0;

/** Her three terms, sorted by first day, or a 422 that lists every problem. Stores nothing. */
export function checkedTerms(input: readonly Term[]): Term[] {
  const terms = [...input].sort(byFirstDay);
  const problems: string[] = [];
  const ids = new Set(terms.map((t) => t.id));
  if (terms.length !== 3 || ids.size !== 3)
    problems.push("There must be exactly three terms: T1, T2 and T3.");
  for (const t of terms)
    if (t.firstPupilDay > t.lastPupilDay)
      problems.push(
        `${t.id} starts on ${t.firstPupilDay}, after it ends on ${t.lastPupilDay}.`,
      );
  terms.forEach((t, i) => {
    const next = terms[i + 1];
    if (next && t.lastPupilDay >= next.firstPupilDay)
      problems.push(`${t.id} and ${next.id} overlap.`);
  });
  if (problems.length > 0)
    throw new ApiError(
      422,
      "invalid-terms",
      "These terms cannot be saved. Nothing was changed.",
      problems.sort(),
    );
  return terms;
}
