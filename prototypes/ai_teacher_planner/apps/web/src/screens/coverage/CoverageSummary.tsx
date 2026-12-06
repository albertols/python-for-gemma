import type { CoverageData } from "../../api/queries.ts";
import { FILTERS, type CoverageFilter } from "./coverage-model.ts";

const choice =
  "inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium has-[:checked]:ring-2 has-[:checked]:ring-foreground has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2";

/** One group at a time: coverage is never averaged across groups. */
export function GroupChooser({
  groupIds,
  chosen,
  onChoose,
}: {
  groupIds: readonly string[];
  chosen: string;
  onChoose: (id: string) => void;
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
      <legend className="mb-1 text-sm font-medium">Group</legend>
      {groupIds.map((id) => (
        <label key={id} className={choice}>
          <input
            type="radio"
            name="coverage-group"
            value={id}
            checked={id === chosen}
            onChange={() => onChoose(id)}
          />
          {id}
        </label>
      ))}
    </fieldset>
  );
}

export function FilterChooser({
  chosen,
  onChoose,
}: {
  chosen: CoverageFilter;
  onChoose: (f: CoverageFilter) => void;
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
      <legend className="mb-1 text-sm font-medium">Show</legend>
      {FILTERS.map((f) => (
        <label key={f.id} className={choice}>
          <input
            type="radio"
            name="coverage-filter"
            value={f.id}
            checked={f.id === chosen}
            onChange={() => onChoose(f.id)}
          />
          {f.label}
        </label>
      ))}
    </fieldset>
  );
}

/** "Taught 12, partly 3, not started 9, not in your scheme 1", and how many are flagged. */
export function CoverageSummary({ data }: { data: CoverageData }) {
  return (
    <section aria-label="Summary" className="space-y-1">
      <h2 className="text-xl font-semibold">Coverage for {data.groupId}</h2>
      <p className="text-lg font-medium">{data.sentence}</p>
      {data.summary.flagged > 0 ? (
        <p>
          {data.summary.flagged === 1
            ? "1 point was taught and never assessed."
            : `${data.summary.flagged} points were taught and never assessed.`}
        </p>
      ) : null}
      <p className="text-muted-foreground">
        Read from the plan the board shows and the lessons you have logged, for{" "}
        {data.groupId} alone.
      </p>
    </section>
  );
}
