import type { CoverageData } from "../../api/queries.ts";

export type CoverageRowData = CoverageData["rows"][number];
export type CoverageUnit = CoverageData["units"][number];

/** The state in words. A note the engine gives ("HL only (IB H)", "Not in this year's scheme") is shown as given. */
export function stateWords(row: CoverageRowData): string {
  switch (row.state) {
    case "taught":
      return "Taught";
    case "partial":
      return "Partly taught";
    case "not-started":
      return "Not started";
    case "unmapped":
      return "Not linked to a chapter";
    case "not-in-scheme":
      return row.note ?? "Not in your scheme";
    case "out-of-scope":
      return row.note ?? "Taught in another year";
  }
}

/** Each basis in her words: where the planner's "taught" comes from (M6 gate wording). */
const EVIDENCE = {
  declared: "the position you entered",
  assumed: "assumed from the plan",
  logged: "your check-in answers",
  cover: "taught under cover",
  homework: "set as homework",
} as const;

/** How the delivered lessons were delivered; "none yet" before anything is; null where no lesson is read. */
export function evidenceWords(row: CoverageRowData): string | null {
  if (row.basis.length > 0) return row.basis.map((b) => EVIDENCE[b]).join(", ");
  return row.state === "not-started" || row.state === "partial"
    ? "none yet"
    : null;
}

export const FILTERS = [
  { id: "all", label: "Everything" },
  { id: "gaps", label: "Gaps only" },
  { id: "flagged", label: "Flagged only" },
] as const;
export type CoverageFilter = (typeof FILTERS)[number]["id"];

const GAPS = new Set<CoverageRowData["state"]>([
  "not-started",
  "partial",
  "not-in-scheme",
]);

export function filterRows(
  rows: readonly CoverageRowData[],
  filter: CoverageFilter,
): CoverageRowData[] {
  if (filter === "gaps") return rows.filter((r) => GAPS.has(r.state));
  if (filter === "flagged") return rows.filter((r) => r.flag !== null);
  return [...rows];
}

/** The units in pack order, each with its rows; a unit with no row left is not shown. */
export function treeOf(
  units: readonly CoverageUnit[],
  rows: readonly CoverageRowData[],
): { unit: CoverageUnit; rows: CoverageRowData[] }[] {
  return units
    .map((unit) => ({ unit, rows: rows.filter((r) => r.unitId === unit.id) }))
    .filter((u) => u.rows.length > 0);
}
