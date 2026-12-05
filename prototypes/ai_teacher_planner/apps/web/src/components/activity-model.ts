import type { AiItemView, AiRunView } from "../api/jobs.ts";

export type ActivityFilter = "all" | "waiting";

export interface ShownRun {
  run: AiRunView;
  items: AiItemView[];
}

/** The runs the drawer lists. "Waiting for review" keeps only the items she has not decided, and the runs that hold them. */
export function showRuns(
  filter: ActivityFilter,
  runs: readonly AiRunView[],
  items: readonly AiItemView[],
): ShownRun[] {
  return runs
    .map((run) => ({
      run,
      items: items.filter(
        (i) =>
          i.runId === run.id && (filter === "all" || i.review === "suggested"),
      ),
    }))
    .filter((s) => filter === "all" || s.items.length > 0);
}

/** The screen where an item is reviewed, so she can read it in its place. */
export function reviewLink(
  item: AiItemView,
): { to: string; label: string } | null {
  const course = item.courseId;
  switch (item.kind) {
    case "lesson-count":
    case "extra-time-list":
      return {
        to: course ? `/scheme/${course}` : "/scheme",
        label: "Review in Scheme of work",
      };
    case "hl-prerequisites":
      return course
        ? {
            to: `/setup/courses/${course}/hl-map`,
            label: "Review in Prerequisite map",
          }
        : { to: "/setup/courses", label: "Review in Prerequisite map" };
    case "curriculum-pack":
      return course
        ? {
            to: `/setup/courses/${course}/pack`,
            label: "Review in Curriculum pack",
          }
        : { to: "/setup/courses", label: "Review in Curriculum pack" };
    case "event-suggestion":
      return { to: "/setup/calendar", label: "Review in Calendar events" };
    case "timetable-grid":
      return { to: "/setup/timetable", label: "Review in Timetable" };
    default:
      return null;
  }
}
