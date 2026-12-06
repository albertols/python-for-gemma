import type {
  CurriculumPack,
  GroupOverride,
  PlanInputs,
  SowItem,
} from "@planner/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.ts";
import {
  type AiItemView,
  type AiRunView,
  provenanceOf,
  useAiItems,
  useAiRuns,
  useJob,
  useReviewItem,
} from "../../api/jobs.ts";
import {
  type CourseRow,
  type ExtraTimeView,
  exactItem,
  type ImportPreview,
  invalidateScheme,
  type SchemeData,
  useAssessmentRule,
  useConfig,
  useCourses,
  useExtraTime,
  usePack,
  usePlanInputs,
  useSaveScheme,
  useScheme,
  useSetCourseEnd,
  useSetRevisionWeeks,
  useSuggestCounts,
  useTimetable,
} from "../../api/queries.ts";
import { EditCount } from "../../components/ActivityDrawer.tsx";
import { AiBadge, aiOutline } from "../../components/AiBadge.tsx";
import { PlanArea } from "../../components/PlanNotices.tsx";
import { ProvenancePopover } from "../../components/ProvenancePopover.tsx";
import { ReviewBar } from "../../components/ReviewBar.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { AssessmentRuleCard } from "./AssessmentRuleCard.tsx";
import { DraftedList } from "./DraftedList.tsx";
import { ExtraTimeCard } from "./ExtraTimeCard.tsx";
import { lineLabels } from "./extra-time-model.ts";
import { ImportSchemeDialog } from "./ImportSchemeDialog.tsx";
import { PackSchemeDialog } from "./PackSchemeDialog.tsx";
import { SchemeTable, type TrackChoice } from "./SchemeTable.tsx";
import { SchemeTotals } from "./SchemeTotals.tsx";
import { SpreadLines } from "./SpreadLines.tsx";
import {
  addItem,
  askedStatus,
  differenceText,
  lessonsPerFortnight,
  suggestionOf,
  totalsPerGroup,
  trackGroupNames,
  trackLabels,
  withEdits,
} from "./scheme-model.ts";
import { UnitTotalsPanel } from "./UnitTotalsPanel.tsx";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";
const KINDS = [
  ["teaching", "Chapter"],
  ["project", "Project"],
  ["revision", "Revision"],
  ["buffer", "Buffer"],
  ["assessment", "Assessment"],
] as const;

const messageOf = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The planner could not be reached.";

/** The number of weeks of revision before the exam. It is saved on its own, as part of the course. */
function RevisionWeeks({ course }: { course: CourseRow }) {
  const save = useSetRevisionWeeks(course.id);
  const [text, setText] = useState(String(course.revisionWeeks));
  const n = Number(text);
  const valid = text.trim() !== "" && Number.isInteger(n) && n >= 0;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate(n);
      }}
    >
      <label className="flex flex-col text-sm">
        Weeks of revision before the exam
        <input
          type="number"
          min={0}
          step={1}
          value={text}
          className={`${FIELD} w-24`}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <Button
        type="submit"
        disabled={!valid || n === course.revisionWeeks || save.isPending}
      >
        Save revision weeks
      </Button>
      {save.error ? (
        <span role="alert" className="text-danger">
          {messageOf(save.error)}
        </span>
      ) : null}
    </form>
  );
}

/**
 * The day the course ends, for a course that runs past this school year (IB:
 * May of the second year). Left empty it ends with this year. Saved on its own.
 */
function CourseEnd({ course }: { course: CourseRow }) {
  const save = useSetCourseEnd(course.id);
  const [text, setText] = useState(course.endsOn ?? "");
  const stored = course.endsOn ?? "";
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(text === "" ? null : text);
      }}
    >
      <label className="flex flex-col text-sm">
        Course ends
        <input
          type="date"
          value={text}
          className={`${FIELD} w-44`}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <Button type="submit" disabled={text === stored || save.isPending}>
        Save course end
      </Button>
      {save.error ? (
        <span role="alert" className="text-danger">
          {messageOf(save.error)}
        </span>
      ) : null}
    </form>
  );
}

/** The AI's suggestion for one chapter, under her own number: a difference she accepts, edits or rejects. */
function SuggestionRow({
  item,
  run,
  title,
  columns,
  locked,
  timeZone,
  onReviewed,
}: {
  item: AiItemView;
  run: AiRunView | undefined;
  title: string;
  columns: number;
  /** Her unsaved edits would be mixed up with the stored scheme the review changes. */
  locked: boolean;
  timeZone: string;
  onReviewed: () => void;
}) {
  const review = useReviewItem();
  const [editing, setEditing] = useState(false);
  const s = suggestionOf(item);
  if (!s) return null;
  const decide = (state: "accepted" | "rejected") =>
    review.mutate({ id: item.id, state }, { onSuccess: onReviewed });
  return (
    <tr aria-label={`Suggestion for ${title}`}>
      <td colSpan={columns} className="p-2">
        <div className={`rounded-lg p-3 ${aiOutline(item.review)}`}>
          <div className="flex flex-wrap items-center gap-2">
            <AiBadge review={item.review} />
            <p>
              <strong>{title}</strong>:{" "}
              <span className="font-semibold">
                {differenceText(s.from, s.to)}
              </span>{" "}
              lessons
              {s.tricky ? " (the AI marked this as tricky)" : ""}
            </p>
            {run ? (
              <ProvenancePopover
                provenance={provenanceOf(run, item)}
                timeZone={timeZone}
              />
            ) : null}
          </div>
          {s.reason ? (
            <p className="mt-1 text-muted-foreground">{s.reason}</p>
          ) : null}
          {editing ? (
            <EditCount
              item={item}
              onCancel={() => setEditing(false)}
              onSave={(data) =>
                review.mutate(
                  { id: item.id, state: "edited", data },
                  {
                    onSuccess: () => {
                      setEditing(false);
                      onReviewed();
                    },
                  },
                )
              }
            />
          ) : (
            <ReviewBar
              item={item}
              busy={locked || review.isPending}
              onAccept={() => decide("accepted")}
              onEdit={() => setEditing(true)}
              onReject={() => decide("rejected")}
            />
          )}
          {locked ? (
            <p className="mt-1 text-muted-foreground">
              Save or discard your changes before you review this.
            </p>
          ) : null}
          {review.error ? (
            <p role="alert" className="mt-2 text-danger">
              {review.error.message}
            </p>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

/** Under the scheme table: her rule, and the assessments it drafts. */
function AssessmentRuleSection({
  courseId,
  items,
  dirty,
}: {
  courseId: string;
  items: readonly SowItem[];
  dirty: boolean;
}) {
  const rule = useAssessmentRule(courseId);
  const titles = useMemo(
    () => Object.fromEntries(items.map((i) => [i.id, i.title])),
    [items],
  );
  if (rule.error)
    return (
      <ErrorState
        title="The assessment rule cannot be shown"
        message={messageOf(rule.error)}
      />
    );
  if (!rule.data) return <Loading what="the assessment rule" />;
  return (
    <div className="space-y-6">
      <AssessmentRuleCard
        courseId={courseId}
        view={rule.data}
        titles={titles}
      />
      <DraftedList
        courseId={courseId}
        view={rule.data}
        titles={titles}
        locked={dirty}
      />
    </div>
  );
}

/** Under the assessment rule: the "Needs more time" card, built from the stored scheme. */
function ExtraTimeSection({
  courseId,
  view,
  error,
  items,
  chapters,
  timeZone,
}: {
  courseId: string;
  view: ExtraTimeView | undefined;
  error: unknown;
  items: readonly SowItem[];
  chapters: ReadonlyMap<string, string>;
  timeZone: string;
}) {
  if (error)
    return (
      <ErrorState
        title="Extra time cannot be shown"
        message={messageOf(error)}
      />
    );
  if (!view) return <Loading what="extra time" />;
  return (
    <ExtraTimeCard
      courseId={courseId}
      view={view}
      items={items}
      chapters={chapters}
      packLocked
      timeZone={timeZone}
    />
  );
}

function SchemeEditor({
  course,
  scheme,
  inputs,
  pack,
  perFortnight,
}: {
  course: CourseRow;
  scheme: SchemeData;
  inputs: PlanInputs;
  pack: CurriculumPack;
  perFortnight: Record<string, number>;
}) {
  const qc = useQueryClient();
  const config = useConfig();
  const timeZone = config.data?.timeZone ?? "UTC";
  const [draft, setDraft] = useState<{
    items: SowItem[];
    overrides: GroupOverride[];
  } | null>(null);
  const items = draft?.items ?? (scheme.items as SowItem[]);
  const overrides = draft?.overrides ?? (scheme.overrides as GroupOverride[]);
  const dirty = draft !== null;
  // Functional update: two edits in one handler (delete sets items, then
  // overrides) must each build on the other's result, not on this render's.
  const edit = (patch: { items?: SowItem[]; overrides?: GroupOverride[] }) =>
    setDraft((prev) => ({
      items: prev?.items ?? (scheme.items as SowItem[]),
      overrides: prev?.overrides ?? (scheme.overrides as GroupOverride[]),
      ...patch,
    }));

  const totals = useMemo(
    () => totalsPerGroup(withEdits(inputs, items, overrides), perFortnight),
    [inputs, items, overrides, perFortnight],
  );
  const groupIds = totals.map((t) => t.groupId);
  const extra = useExtraTime(course.id);
  const chapters = useMemo(
    () => new Map(pack.chapters.map((c) => [c.id, c.number])),
    [pack],
  );
  const labels = useMemo(
    () => lineLabels(scheme.items as SowItem[], chapters),
    [scheme.items, chapters],
  );
  const titles = useMemo(
    () => Object.fromEntries(scheme.items.map((i) => [i.id, i.title])),
    [scheme.items],
  );

  const save = useSaveScheme(course.id);
  const [importing, setImporting] = useState(false);
  const [building, setBuilding] = useState(false);
  const tracks = useMemo((): TrackChoice | null => {
    const labels = trackLabels(course.groups);
    return labels
      ? { ...labels, mapHref: `/setup/courses/${course.id}/hl-map` }
      : null;
  }, [course.groups, course.id]);
  const trackNames = useMemo(
    () => trackGroupNames(course.groups),
    [course.groups],
  );
  const groupTracks = useMemo(
    () => Object.fromEntries(course.groups.map((g) => [g.id, g.track])),
    [course.groups],
  );
  // lessons per unit: the IB scheme is built from the pack and its unit totals split
  const unitTotals = scheme.unitTotals;
  const withUnits = course.board === "IB" || Object.keys(unitTotals).length > 0;
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("teaching");

  const suggest = useSuggestCounts(course.id);
  const [runId, setRunId] = useState<string | null>(null);
  const job = useJob(runId);
  const aiItems = useAiItems();
  const runs = useAiRuns();
  const waiting = (aiItems.data ?? []).filter(
    (i) =>
      i.kind === "lesson-count" &&
      i.courseId === course.id &&
      i.review === "suggested",
  );
  const asking = suggest.isPending || (runId !== null && !job.ended);
  const asked = askedStatus(job.run);

  const onAccept = (preview: ImportPreview) =>
    save.mutate(
      {
        items: preview.items.map(exactItem),
        // a group's own count for an item the sheet no longer has would be refused
        overrides: overrides.filter((o) =>
          preview.items.some((i) => i.id === o.itemId),
        ),
      },
      {
        onSuccess: () => {
          setDraft(null);
          setImporting(false);
          setBuilding(false);
        },
      },
    );

  const suggestionFor = (item: SowItem): ReactNode =>
    waiting
      .filter((w) => w.target === item.id)
      .map((mine) => (
        <SuggestionRow
          key={mine.id}
          item={mine}
          run={runs.data?.find((r) => r.id === mine.runId)}
          title={item.title}
          columns={groupIds.length + 5}
          locked={dirty}
          timeZone={timeZone}
          onReviewed={() => invalidateScheme(qc, course.id)}
        />
      ));

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <RevisionWeeks key={course.revisionWeeks} course={course} />
          <CourseEnd key={course.endsOn ?? ""} course={course} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={dirty || asking}
            onClick={() =>
              suggest.mutate("differences", {
                onSuccess: (r) => setRunId(r.id),
              })
            }
          >
            Suggest lesson counts
          </Button>
          {withUnits ? (
            <Button
              type="button"
              disabled={dirty || asking}
              onClick={() =>
                suggest.mutate("split", { onSuccess: (r) => setRunId(r.id) })
              }
            >
              Split the unit totals
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={dirty}
            onClick={() => setBuilding(true)}
          >
            Build from the pack
          </Button>
          <Button
            type="button"
            disabled={dirty}
            onClick={() => setImporting(true)}
          >
            Import from my planning sheet
          </Button>
        </div>
      </div>
      {dirty ? (
        <p className="text-sm text-muted-foreground">
          Suggestions, the build from the pack and the import work on the saved
          scheme. Save or discard your changes first.
        </p>
      ) : null}
      {suggest.error ? (
        <p role="alert" className="font-medium text-danger">
          {messageOf(suggest.error)}
        </p>
      ) : null}
      <div role="status">
        {asking ? (
          <p>Asking for lesson counts{job.note ? `: ${job.note}` : "..."}</p>
        ) : asked ? (
          <p className={asked.problem ? "text-danger" : undefined}>
            {asked.text}
          </p>
        ) : null}
      </div>

      <SchemeTotals
        totals={totals}
        endsOn={course.endsOn ?? null}
        continuesAfter={Object.values(scheme.totals).some(
          (t) => t.continuesAfter,
        )}
        spread={
          extra.data ? (
            <SpreadLines view={extra.data} labels={labels} titles={titles} />
          ) : null
        }
      />

      {withUnits ? (
        <UnitTotalsPanel
          // the fields start again from what is stored once a save has been read back
          key={JSON.stringify(unitTotals)}
          courseId={course.id}
          pack={pack}
          items={scheme.items as SowItem[]}
          unitTotals={unitTotals}
          waiting={waiting}
          trackNames={trackNames}
          locked={dirty}
          onReviewed={() => invalidateScheme(qc, course.id)}
        />
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-sm">
          Kind of item to add
          <select
            value={kind}
            className={FIELD}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          onClick={() => edit({ items: addItem(items, course.id, kind) })}
        >
          Add item
        </Button>
        <span className="flex-1" />
        {dirty ? (
          <>
            <p role="status" className="font-medium">
              You have unsaved changes.
            </p>
            <Button type="button" onClick={() => setDraft(null)}>
              Discard changes
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          variant="primary"
          disabled={!dirty || save.isPending}
          onClick={() =>
            save.mutate(
              { items, overrides },
              { onSuccess: () => setDraft(null) },
            )
          }
        >
          Save scheme
        </Button>
      </div>
      {save.error && !importing && !building ? (
        <ErrorState
          title="The scheme was not saved"
          message={messageOf(save.error)}
        >
          {save.error instanceof ApiError && save.error.issues.length > 0 ? (
            <ul className="mt-2 list-disc pl-5">
              {save.error.issues.map((issue, n) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same sentence can be listed twice
                <li key={`${n}-${issue}`}>{issue}</li>
              ))}
            </ul>
          ) : null}
        </ErrorState>
      ) : null}

      <SchemeTable
        items={items}
        overrides={overrides}
        groupIds={groupIds}
        perFortnight={perFortnight}
        pack={pack}
        standing={{
          pins: inputs.pins,
          merges: inputs.merges,
          positions: inputs.positions,
        }}
        tracks={tracks}
        groupTracks={groupTracks}
        onItems={(next) => edit({ items: next })}
        onOverrides={(next) => edit({ overrides: next })}
        suggestionFor={suggestionFor}
      />
      <AssessmentRuleSection
        courseId={course.id}
        items={scheme.items as SowItem[]}
        dirty={dirty}
      />
      <ExtraTimeSection
        courseId={course.id}
        view={extra.data}
        error={extra.error}
        items={scheme.items as SowItem[]}
        chapters={chapters}
        timeZone={timeZone}
      />
      {building ? (
        <PackSchemeDialog
          courseId={course.id}
          pack={pack}
          withHl={tracks !== null}
          saving={save.isPending}
          failure={save.error ? messageOf(save.error) : null}
          onAccept={onAccept}
          onClose={() => setBuilding(false)}
        />
      ) : null}
      {importing ? (
        <ImportSchemeDialog
          courseId={course.id}
          saving={save.isPending}
          failure={save.error ? messageOf(save.error) : null}
          onAccept={onAccept}
          onClose={() => setImporting(false)}
        />
      ) : null}
    </div>
  );
}

/** The version of the timetable in force on `today`, or the latest one. */
function currentVersion<T extends { validFrom: string }>(
  versions: T[],
  today: string,
): T | undefined {
  const sorted = [...versions].sort((a, b) =>
    a.validFrom < b.validFrom ? -1 : 1,
  );
  return sorted.filter((v) => v.validFrom <= today).at(-1) ?? sorted.at(-1);
}

/** One course's scheme of work: her items, live totals, import and the AI's suggestions. */
export function SchemeScreen() {
  const { courseId = "" } = useParams();
  const courses = useCourses();
  const course = courses.data?.find((c) => c.id === courseId);
  const locked = course?.pack === "locked";
  const scheme = useScheme(courseId, locked);
  const inputs = usePlanInputs(courseId, locked);
  const pack = usePack(courseId);
  const timetable = useTimetable();

  const perFortnight = useMemo(() => {
    const version = currentVersion(
      timetable.data?.versions ?? [],
      inputs.data?.today ?? "",
    );
    return version ? lessonsPerFortnight(version) : {};
  }, [timetable.data, inputs.data?.today]);

  let body: ReactNode;
  const failed = courses.error ?? scheme.error ?? inputs.error ?? pack.error;
  if (failed)
    body = (
      <ErrorState
        title="This scheme cannot be shown"
        message={messageOf(failed)}
      />
    );
  else if (!courses.data) body = <Loading what="the course" />;
  else if (!course)
    body = (
      <ErrorState title="No such course" message="There is no such course." />
    );
  else if (!locked)
    body = (
      <EmptyState title="The curriculum pack is not locked yet">
        The scheme of work is built on a locked pack.{" "}
        <Link
          to={`/setup/courses/${course.id}/pack`}
          className="text-link underline"
        >
          Review the pack
        </Link>
      </EmptyState>
    );
  else if (!scheme.data || !inputs.data || !pack.data || !timetable.data)
    body = <Loading what="the scheme" />;
  else if (!pack.data.locked) body = <Loading what="the pack" />;
  else
    body = (
      <SchemeEditor
        // a different course starts from its own stored scheme
        key={course.id}
        course={course}
        scheme={scheme.data}
        inputs={inputs.data}
        pack={pack.data.locked}
        perFortnight={perFortnight}
      />
    );

  return (
    <section aria-labelledby="scheme-title">
      <h1 id="scheme-title" className="text-2xl font-semibold">
        Scheme of work{course ? `: ${course.title}` : ""}
      </h1>
      {course ? (
        <div className="mt-4">
          <PlanArea only={course.id} />
        </div>
      ) : null}
      {body}
    </section>
  );
}

/** Her courses, each with a way in to its scheme. */
export function SchemeCourses() {
  const courses = useCourses();
  return (
    <section aria-labelledby="scheme-courses-title">
      <h1 id="scheme-courses-title" className="text-2xl font-semibold">
        Scheme of work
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
              {c.pack === "locked" ? (
                <Link to={`/scheme/${c.id}`} className="text-link underline">
                  Open scheme of work
                  <span className="sr-only"> for {c.title}</span>
                </Link>
              ) : (
                <span className="text-muted-foreground">
                  Lock the curriculum pack first.
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
