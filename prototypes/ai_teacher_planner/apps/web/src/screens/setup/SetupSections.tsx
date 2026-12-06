import { Link } from "react-router";
import {
  useAllSlots,
  useConfig,
  useCoursePositions,
  useCourses,
  useDisruptions,
  useEvents,
  useExams,
  useImportSummary,
  useTimetable,
} from "../../api/queries.ts";
import { longDate, whenOf } from "../../lib/dates.ts";
import { cn } from "../../lib/utils.ts";

/** The parts of Setup, in the order she meets them. Each is its own page under /setup. */
export const SETUP_SECTIONS = [
  { slug: "calendar", label: "Calendar" },
  { slug: "groups", label: "Groups and courses" },
  { slug: "lessons-off", label: "Lessons that don't run" },
  { slug: "exams", label: "Official exams" },
  { slug: "timetable", label: "Timetable" },
] as const;
export type SetupSlug = (typeof SETUP_SECTIONS)[number]["slug"];

export const setupPath = (slug?: SetupSlug) =>
  slug === undefined ? "/setup" : `/setup/${slug}`;

/** A query as the overview needs it: its data once loaded, or that it failed. */
export interface Loadable<T> {
  data: T | undefined;
  isError: boolean;
}

/**
 * Only the fields the overview reads from each query, so the lines are worked
 * out from the same data the sections show.
 */
export interface OverviewInput {
  timeZone: string;
  calendar: Loadable<{
    importedAt: string | null;
    shown: readonly { severity: "error" | "warning" | "info" }[];
    reportIssues: readonly unknown[];
    staleCorrections: readonly unknown[];
    staleEvents: readonly unknown[];
  } | null>;
  courses: Loadable<
    readonly {
      id: string;
      title: string;
      pack: "none" | "draft" | "locked";
      groups: readonly { id: string }[];
    }[]
  >;
  /** The stored positions of each course whose pack is locked, by course id. */
  positions: Readonly<Record<string, Loadable<readonly { groupId: string }[]>>>;
  disruptions: Loadable<
    readonly { id: string; batchId: string; source: string }[]
  >;
  slots: Loadable<readonly { reasons: readonly { disruptionId: string }[] }[]>;
  events: Loadable<readonly { classifications: readonly unknown[] }[]>;
  exams: Loadable<readonly unknown[]>;
  timetable: Loadable<{
    versions: readonly {
      validFrom: string;
      entries: readonly { groupId: string }[];
    }[];
  }>;
}

export type PartState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; status: string; needs: string[] };

export interface OverviewPart {
  slug: SetupSlug;
  label: string;
  state: PartState;
}

const LOADING: PartState = { kind: "loading" };
const FAILED: PartState = { kind: "failed" };

/** "1 warning", "2 warnings". */
const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "13 1", "13 1 and 13 3", "13 1, 13 3 and 13 5". */
function inWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

type Loaded<T extends readonly Loadable<unknown>[]> = {
  [K in keyof T]: T[K] extends Loadable<infer D>
    ? Exclude<D, undefined>
    : never;
};

/** Waits for every query given; any failure fails the part, so it never claims all is well. */
function settle<const T extends readonly Loadable<unknown>[]>(
  queries: T,
  ready: (data: Loaded<T>) => PartState,
): PartState {
  if (queries.some((q) => q.isError)) return FAILED;
  if (queries.some((q) => q.data === undefined)) return LOADING;
  return ready(queries.map((q) => q.data) as never);
}

function calendarPart(input: OverviewInput): PartState {
  return settle([input.calendar] as const, ([summary]) => {
    if (summary === null)
      return {
        kind: "ready",
        status: "No calendar yet.",
        needs: ["import the school calendar"],
      };
    const errors = summary.shown.filter((f) => f.severity === "error").length;
    const warnings = summary.shown.filter(
      (f) => f.severity === "warning",
    ).length;
    const stale = summary.staleCorrections.length + summary.staleEvents.length;
    const imported =
      summary.importedAt === null
        ? "Imported."
        : `Imported on ${whenOf(summary.importedAt, input.timeZone)}.`;
    const left =
      warnings === 0
        ? "No warnings left to settle."
        : `${count(warnings, "warning")} still to settle.`;
    const needs = [
      errors > 0 ? `fix ${count(errors, "error")} in the workbook` : null,
      warnings > 0 ? `settle ${count(warnings, "warning")}` : null,
      summary.reportIssues.length > 0
        ? `check ${count(summary.reportIssues.length, "report date")}`
        : null,
      stale > 0
        ? `remove ${count(stale, "correction")} that no longer ${stale === 1 ? "matches" : "match"}`
        : null,
    ].filter((n) => n !== null);
    return { kind: "ready", status: `${imported} ${left}`, needs };
  });
}

function groupsPart(input: OverviewInput): PartState {
  return settle([input.courses] as const, ([courses]) => {
    const locked = courses.filter((c) => c.pack === "locked");
    const positions = locked.map(
      (c) => input.positions[c.id] ?? { data: undefined, isError: false },
    );
    if (positions.some((p) => p.isError)) return FAILED;
    if (positions.some((p) => p.data === undefined)) return LOADING;
    const lines: string[] = [];
    const needs: string[] = [];
    for (const c of courses) {
      if (c.pack === "none") lines.push(`${c.title}: no pack yet.`);
      else if (c.pack === "draft") {
        lines.push(`${c.title}: pack waiting for your review.`);
        needs.push(`review and lock the pack for ${c.title}`);
      } else {
        const stored = input.positions[c.id]?.data ?? [];
        const missing = c.groups
          .map((g) => g.id)
          .filter((g) => !stored.some((p) => p.groupId === g));
        if (missing.length === 0)
          lines.push(`${c.title}: pack locked, every group has a position.`);
        else {
          const verb = missing.length === 1 ? "has" : "have";
          const be = missing.length === 1 ? "is" : "are";
          lines.push(
            `${c.title}: pack locked, ${inWords(missing)} ${verb} no position yet.`,
          );
          needs.push(`say where ${inWords(missing)} ${be} in ${c.title}`);
        }
      }
    }
    return {
      kind: "ready",
      status: lines.length === 0 ? "No courses yet." : lines.join(" "),
      needs,
    };
  });
}

function lessonsOffPart(input: OverviewInput): PartState {
  return settle(
    [input.disruptions, input.slots, input.events] as const,
    ([disruptions, slots, events]) => {
      // As the "Lessons you cancelled" list: hers, not a day settled in the import report.
      const mine = new Set(
        disruptions
          .filter(
            (d) => d.source === "teacher" && !d.batchId.startsWith("day:"),
          )
          .map((d) => d.id),
      );
      const cancelled = slots.filter((s) =>
        s.reasons.some((r) => mine.has(r.disruptionId)),
      ).length;
      const open = events.filter((e) => e.classifications.length === 0).length;
      const lessons =
        cancelled === 0
          ? "You have not cancelled any lessons."
          : `You cancelled ${count(cancelled, "lesson")}.`;
      const confirmed =
        events.length === 0
          ? "No calendar event falls on a day you teach."
          : open === 0
            ? "Every calendar event is confirmed."
            : `${count(open, "calendar event")} ${open === 1 ? "is" : "are"} not confirmed yet.`;
      return {
        kind: "ready",
        status: `${lessons} ${confirmed}`,
        needs: open > 0 ? [`confirm ${count(open, "calendar event")}`] : [],
      };
    },
  );
}

function examsPart(input: OverviewInput): PartState {
  return settle([input.exams] as const, ([exams]) => ({
    kind: "ready",
    status:
      exams.length === 0
        ? "No official exams listed yet."
        : `${count(exams.length, "official exam")} listed.`,
    needs: [],
  }));
}

function timetablePart(input: OverviewInput): PartState {
  return settle([input.timetable] as const, ([timetable]) => {
    // The version the Timetable section opens on: the last one.
    const version = timetable.versions[timetable.versions.length - 1];
    if (!version)
      return {
        kind: "ready",
        status: "No timetable yet.",
        needs: ["fill in your timetable"],
      };
    const groups = new Set(version.entries.map((e) => e.groupId)).size;
    if (groups === 0)
      return {
        kind: "ready",
        status: `No lessons on it yet, from ${longDate(version.validFrom)}.`,
        needs: ["fill in your timetable"],
      };
    return {
      kind: "ready",
      status: `${count(groups, "group")} on it, from ${longDate(version.validFrom)}.`,
      needs: [],
    };
  });
}

const PARTS: Record<SetupSlug, (input: OverviewInput) => PartState> = {
  calendar: calendarPart,
  groups: groupsPart,
  "lessons-off": lessonsOffPart,
  exams: examsPart,
  timetable: timetablePart,
};

/** One row per section: what it holds and what, if anything, needs her. */
export function overviewParts(input: OverviewInput): OverviewPart[] {
  return SETUP_SECTIONS.map((s) => ({
    slug: s.slug,
    label: s.label,
    state: PARTS[s.slug](input),
  }));
}

/** A hand pointing at what to do: beside the words, so colour is never the only sign. */
function NeedsIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="mt-1 shrink-0"
    >
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 4.5v4M8 11.5v.01" />
    </svg>
  );
}

function DoneIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-1 shrink-0"
    >
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}

function PartLines({ state }: { state: PartState }) {
  if (state.kind === "loading")
    return <p className="mt-1 text-muted-foreground">Loading...</p>;
  if (state.kind === "failed")
    return (
      <p className="mt-1 font-medium text-danger">Could not load this part.</p>
    );
  return (
    <>
      <p className="mt-1">{state.status}</p>
      {state.needs.length > 0 ? (
        <p className="mt-1 flex gap-2 font-medium">
          <NeedsIcon />
          <span>Needs you: {inWords(state.needs)}.</span>
        </p>
      ) : (
        <p className="mt-1 flex gap-2 text-muted-foreground">
          <DoneIcon />
          <span>Nothing needs you here.</span>
        </p>
      )}
    </>
  );
}

export function OverviewList({ parts }: { parts: readonly OverviewPart[] }) {
  return (
    <ul aria-label="Parts of Setup" className="space-y-3">
      {parts.map((p) => (
        <li
          key={p.slug}
          className="rounded-lg border border-border bg-card p-4"
        >
          <h2 className="text-lg font-semibold">
            <Link to={setupPath(p.slug)} className="text-link underline">
              {p.label}
            </Link>
          </h2>
          <PartLines state={p.state} />
        </li>
      ))}
    </ul>
  );
}

/** The overview, from the queries the cards already use. */
export function SetupOverview() {
  const config = useConfig();
  const calendar = useImportSummary();
  const courses = useCourses();
  const lockedIds = (courses.data ?? [])
    .filter((c) => c.pack === "locked")
    .map((c) => c.id);
  const positions = useCoursePositions(lockedIds);
  const disruptions = useDisruptions();
  const slots = useAllSlots();
  const events = useEvents();
  const exams = useExams();
  const timetable = useTimetable();
  const input: OverviewInput = {
    timeZone: config.data?.timeZone ?? "UTC",
    calendar,
    courses,
    positions: Object.fromEntries(
      lockedIds.map((id, i) => [
        id,
        positions[i] ?? { data: undefined, isError: false },
      ]),
    ),
    disruptions,
    slots,
    events,
    exams,
    timetable,
  };
  return <OverviewList parts={overviewParts(input)} />;
}

/** The menu on every section page: each section, and the overview. */
export function SetupMenu({ current }: { current: SetupSlug }) {
  const items = [
    { to: setupPath(), label: "Overview", here: false },
    ...SETUP_SECTIONS.map((s) => ({
      to: setupPath(s.slug),
      label: s.label,
      here: s.slug === current,
    })),
  ];
  return (
    <nav aria-label="Setup sections" className="mt-4">
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.to}>
            <Link
              to={item.to}
              aria-current={item.here ? "page" : undefined}
              className={cn(
                "inline-flex rounded-md border px-3 py-2 text-sm font-medium",
                item.here
                  ? "border-foreground bg-muted font-semibold text-foreground"
                  : "border-border text-muted-foreground hover:bg-muted",
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
