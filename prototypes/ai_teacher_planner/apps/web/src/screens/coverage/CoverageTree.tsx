import type { ReactNode } from "react";
import type { CoverageData } from "../../api/queries.ts";
import { cn } from "../../lib/utils.ts";
import { WarnIcon } from "../hl/icons.tsx";
import {
  type CoverageRowData,
  type CoverageUnit,
  evidenceWords,
  stateWords,
} from "./coverage-model.ts";

/** The icon beside the state: the words carry the meaning, the icon helps the eye. */
function StateIcon({ state }: { state: CoverageRowData["state"] }) {
  const shape =
    state === "taught" ? (
      <>
        <circle cx="8" cy="8" r="6" />
        <path d="m5 8 2 2 4-4" />
      </>
    ) : state === "partial" ? (
      <>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 2a6 6 0 0 1 0 12Z" fill="currentColor" />
      </>
    ) : state === "not-started" ? (
      <circle cx="8" cy="8" r="6" />
    ) : state === "unmapped" ? (
      <>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 5v4M8 11v.01" />
      </>
    ) : (
      <path d="M3 8h10" />
    );
  return (
    <svg
      data-icon={state}
      aria-hidden="true"
      focusable="false"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="shrink-0"
    >
      {shape}
    </svg>
  );
}

/** One specification point: code, title, its state, the evidence, the assessment, the flag. */
export function PointRow({
  row,
  groupId,
}: {
  row: CoverageRowData;
  groupId: string;
}) {
  const evidence = evidenceWords(row);
  const quiet = row.state === "out-of-scope" || row.state === "not-in-scheme";
  return (
    <li
      data-spec-point=""
      data-code={row.code}
      data-state={row.state}
      className="space-y-1 rounded-md border border-border bg-card p-3 text-card-foreground"
    >
      <p className="font-medium">
        <span>{row.code}</span> <span>{row.title}</span>
        {row.level === "hl-only" ? (
          <span className="text-muted-foreground"> (higher level)</span>
        ) : null}
      </p>
      <p
        className={cn(
          "flex items-center gap-2",
          quiet && "text-muted-foreground",
        )}
      >
        <StateIcon state={row.state} />
        <span>{stateWords(row)}</span>
      </p>
      {evidence === null ? null : <p>Evidence: {evidence}</p>}
      {row.readFrom !== null && row.readFrom !== groupId ? (
        <p className="text-muted-foreground">
          Read from {row.readFrom}'s lessons.
        </p>
      ) : null}
      {row.assessedBy.map((a) => (
        <p key={a.itemId}>{a.text}</p>
      ))}
      {row.comingAssessment === null ? null : (
        <p>{row.comingAssessment.text}</p>
      )}
      {row.flag === null ? null : (
        <p className="flex items-center gap-2 font-semibold text-danger">
          <WarnIcon name="flag" />
          <span>Taught, never assessed</span>
        </p>
      )}
    </li>
  );
}

function Points({
  rows,
  groupId,
}: {
  rows: readonly CoverageRowData[];
  groupId: string;
}): ReactNode {
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <PointRow key={r.specPointId} row={r} groupId={groupId} />
      ))}
    </ul>
  );
}

/**
 * The specification as units and points. A unit taught in another year is
 * collapsed, with those words in its summary, and opens with the keyboard.
 */
export function CoverageTree({
  tree,
  groupId,
}: {
  tree: readonly { unit: CoverageUnit; rows: CoverageRowData[] }[];
  groupId: string;
}) {
  const noRows = (data: readonly unknown[]) => data.length === 0;
  if (noRows(tree))
    return <p className="text-muted-foreground">No points to show.</p>;
  return (
    <div className="space-y-6">
      {tree.map(({ unit, rows }) =>
        unit.inScope ? (
          <section
            key={unit.id}
            aria-labelledby={`unit-${unit.id}`}
            className="space-y-2"
          >
            <h3 id={`unit-${unit.id}`} className="text-lg font-semibold">
              {unit.code} {unit.title}
            </h3>
            <Points rows={rows} groupId={groupId} />
          </section>
        ) : (
          <details key={unit.id} className="space-y-2">
            <summary className="cursor-pointer text-lg font-semibold">
              {unit.code} {unit.title}: Taught in another year
            </summary>
            <div className="mt-2">
              <Points rows={rows} groupId={groupId} />
            </div>
          </details>
        ),
      )}
    </div>
  );
}

export type { CoverageData };
