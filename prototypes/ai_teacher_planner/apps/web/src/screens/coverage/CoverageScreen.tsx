import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiError } from "../../api/client.ts";
import { type CoverageData, useCourses, useCoverage } from "../../api/queries.ts";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import {
  type CoverageFilter,
  FILTERS,
  filterRows,
  treeOf,
} from "./coverage-model.ts";
import {
  CoverageSummary,
  FilterChooser,
  GroupChooser,
} from "./CoverageSummary.tsx";
import { CoverageTree } from "./CoverageTree.tsx";

/** Said while a course's pack is still a draft: numbers on unreviewed links would mislead. */
export const PACK_FIRST = "Review and lock the pack for this course first.";

const isFilter = (v: string | null): v is CoverageFilter =>
  FILTERS.some((f) => f.id === v);

function Body({
  data,
  filter,
  courseId,
}: {
  data: CoverageData;
  filter: CoverageFilter;
  courseId: string;
}) {
  const rows = filterRows(data.rows, filter);
  const tree = treeOf(
    data.units,
    // a unit taught in another year has no gap and nothing flagged
    filter === "all" ? rows : rows.filter((r) => r.state !== "out-of-scope"),
  );
  return (
    <div className="space-y-6">
      {data.note === null ? null : (
        <p role="status" className="rounded-md border-l-4 border-border bg-muted p-3 font-medium">
          {data.note}{" "}
          <Link
            to={`/setup/courses/${courseId}/pack`}
            className="text-link underline"
          >
            Open the pack review
          </Link>
        </p>
      )}
      <CoverageSummary data={data} />
      <CoverageTree tree={tree} groupId={data.groupId} />
    </div>
  );
}

/**
 * Coverage for one course and one group (spec 10.11): where each point of the
 * locked specification stands, on what evidence, and which assessment covers
 * it. Never averaged over groups: a group is always chosen.
 */
export function CoverageScreen() {
  const { courseId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const courses = useCourses();
  const course = courses.data?.find((c) => c.id === courseId);
  const groupIds = course?.groups.map((g) => g.id) ?? [];
  const asked = params.get("group");
  const groupId =
    asked !== null && groupIds.includes(asked) ? asked : (groupIds[0] ?? "");
  const filterParam = params.get("show");
  const filter: CoverageFilter = isFilter(filterParam) ? filterParam : "all";
  const coverage = useCoverage(courseId, groupId);
  const title = course?.title ?? courseId;
  const change = (key: string, value: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );
  const planned = (courses.data ?? []).filter((c) => c.hasPlan);
  const err = coverage.error;
  return (
    <section aria-labelledby="coverage-title" className="space-y-6">
      <h1 id="coverage-title" className="text-2xl font-semibold">
        Coverage: {title}
      </h1>
      <p className="text-muted-foreground">
        How much of the specification a group has been taught, and on what
        evidence. See{" "}
        <Link to="/assessments" className="text-link underline">
          Assessments
        </Link>{" "}
        for when each group sits them.
      </p>
      <div className="flex flex-wrap items-end gap-6">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Course
          <select
            value={courseId}
            onChange={(e) => navigate(`/coverage/${e.target.value}`)}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-base text-card-foreground"
          >
            {planned.some((c) => c.id === courseId) ? null : (
              <option value={courseId}>{title}</option>
            )}
            {planned.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        {groupIds.length > 0 ? (
          <GroupChooser
            groupIds={groupIds}
            chosen={groupId}
            onChoose={(id) => change("group", id)}
          />
        ) : null}
        <FilterChooser chosen={filter} onChoose={(f) => change("show", f)} />
      </div>
      {err instanceof ApiError && err.code === "pack-not-locked" ? (
        <div className="space-y-2 rounded-lg border border-border bg-card p-4">
          <h2 className="text-lg font-semibold">Review and lock the pack first</h2>
          <p>{err.message}</p>
          <Link
            to={`/setup/courses/${courseId}/pack`}
            className="text-link underline"
          >
            Open the pack review
          </Link>
        </div>
      ) : err instanceof ApiError && err.status === 404 ? (
        <EmptyState title="There is no plan yet">
          Coverage reads an accepted plan. Accept one first, then come back.
        </EmptyState>
      ) : err ? (
        <ErrorState
          message={`Coverage could not be worked out: ${err.message}`}
        />
      ) : courses.isPending || (groupId !== "" && !coverage.data) ? (
        <Loading what="coverage" />
      ) : coverage.data ? (
        <Body data={coverage.data} filter={filter} courseId={courseId} />
      ) : null}
    </section>
  );
}

/** /coverage: the courses, each with a link to its coverage when it has a plan. */
export function CoverageCourses() {
  const courses = useCourses();
  return (
    <section aria-labelledby="coverage-courses-title">
      <h1 id="coverage-courses-title" className="text-2xl font-semibold">
        Coverage
      </h1>
      {courses.error ? (
        <div className="mt-6">
          <ErrorState message="The courses could not be loaded." />
        </div>
      ) : !courses.data ? (
        <div className="mt-6">
          <Loading what="the courses" />
        </div>
      ) : (
        <ul className="mt-6 space-y-2">
          {courses.data.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1"
            >
              <span className="font-medium">{c.title}</span>
              {c.hasPlan ? (
                <Link to={`/coverage/${c.id}`} className="text-link underline">
                  Open coverage
                  <span className="sr-only"> for {c.title}</span>
                </Link>
              ) : (
                <span className="text-muted-foreground">No plan yet.</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
