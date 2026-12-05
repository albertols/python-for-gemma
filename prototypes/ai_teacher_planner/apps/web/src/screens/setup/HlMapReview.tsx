import type { Provenance } from "@planner/domain";
import { useQueryClient } from "@tanstack/react-query";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.ts";
import { useJob, useReviewItem } from "../../api/jobs.ts";
import {
  type HlMapData,
  invalidateScheme,
  useConfig,
  useCourses,
  useHlMap,
  useLockHlMap,
  useProposeHlMap,
  useSaveHlPrerequisites,
  useUnlockHlMap,
} from "../../api/queries.ts";
import { AiBadge, aiOutline } from "../../components/AiBadge.tsx";
import { ProvenancePopover } from "../../components/ProvenancePopover.tsx";
import { ReviewBar } from "../../components/ReviewBar.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { lockedOnText } from "../scheme/extra-time-model.ts";
import {
  elsewhereText,
  lockBlockText,
  needsText,
  reviewedText,
  topicHeading,
} from "./hl-map-model.ts";

type Topic = HlMapData["topics"][number];
type CoreItem = HlMapData["coreItems"][number];

const messageOf = (e: unknown): string =>
  e instanceof ApiError
    ? [e.message, ...e.issues].join(" ")
    : "The planner could not be reached.";

function Failure({ error }: { error: unknown }) {
  return (
    <p role="alert" className="mt-2 text-danger">
      {messageOf(error)}
    </p>
  );
}

/** Ticks for the core topics; saving sends the ticked ids in her order. */
function NeedsForm({
  legend,
  coreItems,
  initial,
  saveLabel,
  busy,
  onSave,
  onCancel,
}: {
  legend: string;
  coreItems: readonly CoreItem[];
  initial: readonly string[];
  saveLabel: string;
  busy: boolean;
  onSave: (ids: string[]) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(initial));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(coreItems.filter((c) => picked.has(c.id)).map((c) => c.id));
  };
  return (
    <form onSubmit={submit} className="mt-2 space-y-2">
      <fieldset className="rounded-md border border-border p-3">
        <legend className="px-1 font-medium">{legend}</legend>
        {coreItems.length === 0 ? (
          <p className="text-muted-foreground">There are no core topics.</p>
        ) : (
          <ul className="grid gap-1 sm:grid-cols-2">
            {coreItems.map((c) => (
              <li key={c.id}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={picked.has(c.id)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(c.id);
                      else next.delete(c.id);
                      setPicked(next);
                    }}
                  />
                  {topicHeading(c)}
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          Tick a core topic only when this topic cannot be taught without it.
        </p>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {saveLabel}
        </Button>
        <Button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The mark beside what a topic needs: the AI's review state when Claude's map set it, nothing when she did. */
function SetBy({
  provenance,
  timeZone,
}: {
  provenance: Provenance | null;
  timeZone: string;
}) {
  if (provenance?.origin !== "ai" || !provenance.ai) return null;
  return (
    <>
      <AiBadge review={provenance.ai.review} />
      <ProvenancePopover provenance={provenance} timeZone={timeZone} />
    </>
  );
}

/** Claude's suggestion for one topic, waiting for her: accept, edit or reject. */
function Waiting({
  courseId,
  topic,
  suggestion,
  titles,
  coreItems,
  locked,
  timeZone,
}: {
  courseId: string;
  topic: Topic;
  suggestion: NonNullable<Topic["suggestion"]>;
  titles: ReadonlyMap<string, string>;
  coreItems: readonly CoreItem[];
  locked: boolean;
  timeZone: string;
}) {
  const qc = useQueryClient();
  const review = useReviewItem();
  const [editing, setEditing] = useState(false);
  const done = () => invalidateScheme(qc, courseId);
  const said = needsText(suggestion.prerequisiteItemIds, titles);
  return (
    <div className={`mt-2 rounded-lg p-3 ${aiOutline(suggestion.review)}`}>
      <div className="flex flex-wrap items-center gap-2">
        <AiBadge review={suggestion.review} />
        <p className="font-medium">
          Claude suggests: {said.charAt(0).toLowerCase()}
          {said.slice(1)}
        </p>
        <ProvenancePopover
          provenance={suggestion.provenance}
          timeZone={timeZone}
        />
      </div>
      {suggestion.reason ? (
        <p className="mt-1 text-muted-foreground">{suggestion.reason}</p>
      ) : null}
      {locked ? null : editing ? (
        <NeedsForm
          legend={`${topic.title}: needs first`}
          coreItems={coreItems}
          initial={suggestion.prerequisiteItemIds}
          saveLabel="Save the edit"
          busy={review.isPending}
          onCancel={() => setEditing(false)}
          onSave={(ids) =>
            review.mutate(
              {
                id: suggestion.id,
                state: "edited",
                data: {
                  hlItemId: topic.id,
                  title: topic.title,
                  prerequisiteItemIds: ids,
                  reason: suggestion.reason ?? "",
                },
              },
              {
                onSuccess: () => {
                  setEditing(false);
                  done();
                },
              },
            )
          }
        />
      ) : (
        <ReviewBar
          item={suggestion}
          busy={review.isPending}
          onAccept={() =>
            review.mutate(
              { id: suggestion.id, state: "accepted" },
              { onSuccess: done },
            )
          }
          onEdit={() => setEditing(true)}
          onReject={() =>
            review.mutate(
              { id: suggestion.id, state: "rejected" },
              { onSuccess: done },
            )
          }
        />
      )}
      {review.error ? <Failure error={review.error} /> : null}
    </div>
  );
}

/** One HL topic: what it needs first, Claude's suggestion, and her own change. */
function TopicCard({
  courseId,
  topic,
  titles,
  coreItems,
  locked,
  timeZone,
  onSaved,
}: {
  courseId: string;
  topic: Topic;
  titles: ReadonlyMap<string, string>;
  coreItems: readonly CoreItem[];
  locked: boolean;
  timeZone: string;
  /** Tells the screen's status line what was saved. */
  onSaved: (message: string) => void;
}) {
  const save = useSaveHlPrerequisites(courseId);
  const [changing, setChanging] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The button she pressed is gone once the topic is reviewed: focus goes to the topic's heading. */
  const saved = (prerequisites: string[]) => {
    setChanging(false);
    onSaved(
      `Saved: ${topic.title} ${needsText(prerequisites, titles).charAt(0).toLowerCase()}${needsText(prerequisites, titles).slice(1)}`,
    );
    heading.current?.focus();
  };
  const s = topic.suggestion;
  const waiting = s?.review === "suggested";
  const notReviewed = !topic.reviewed && !waiting;
  return (
    <li
      aria-label={topic.title}
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {topicHeading(topic)}
      </h2>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <p>{needsText(topic.prerequisites, titles)}</p>
        <SetBy provenance={topic.prerequisitesProvenance} timeZone={timeZone} />
      </div>
      {s && waiting ? (
        <Waiting
          courseId={courseId}
          topic={topic}
          suggestion={s}
          titles={titles}
          coreItems={coreItems}
          locked={locked}
          timeZone={timeZone}
        />
      ) : null}
      {s && s.review !== "suggested" ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-muted-foreground">
          {s.review === "rejected" ? <AiBadge review="rejected" /> : null}
          <p>
            {reviewedText(s.review)}
            {s.reason ? ` Claude's reason: ${s.reason}` : ""}
          </p>
        </div>
      ) : null}
      {notReviewed && !locked ? (
        <p className="mt-2 font-medium">Not reviewed yet</p>
      ) : null}
      {locked || waiting ? null : changing ? (
        <NeedsForm
          legend={`${topic.title}: needs first`}
          coreItems={coreItems}
          initial={topic.prerequisites}
          saveLabel="Save"
          busy={save.isPending}
          onCancel={() => setChanging(false)}
          onSave={(prerequisites) =>
            save.mutate(
              { itemId: topic.id, prerequisites },
              { onSuccess: () => saved(prerequisites) },
            )
          }
        />
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => {
              save.reset();
              setChanging(true);
            }}
          >
            {notReviewed ? "Pick prerequisites" : "Change"}
            <span className="sr-only"> what {topic.title} needs</span>
          </Button>
          {notReviewed ? (
            <Button
              type="button"
              variant="primary"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(
                  { itemId: topic.id, prerequisites: [] },
                  { onSuccess: () => saved([]) },
                )
              }
            >
              Needs nothing first
              <span className="sr-only">: {topic.title}</span>
            </Button>
          ) : null}
        </div>
      )}
      {save.error ? <Failure error={save.error} /> : null}
    </li>
  );
}

/** "Unlock the map?" She confirms in the page; nothing changes until she does. */
function UnlockDialog({
  busy,
  onUnlock,
  onClose,
}: {
  busy: boolean;
  onUnlock: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-lg border border-border bg-card p-4 text-card-foreground backdrop:bg-black/60"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        Unlock the map?
      </h2>
      <p className="mt-1">
        You can then change what each HL topic needs, and ask Claude again. The
        plan keeps using the prerequisites as they are.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          disabled={busy}
          onClick={onUnlock}
        >
          Unlock
        </Button>
        <Button type="button" onClick={() => dialog.current?.close()}>
          Keep it locked
        </Button>
      </div>
    </dialog>
  );
}

/** The lock, Claude's map and what each topic needs. */
function MapBody({
  courseId,
  map,
  timeZone,
  ai,
  coreGroups,
}: {
  courseId: string;
  map: HlMapData;
  timeZone: string;
  ai: { available: boolean; reason: string | null };
  /** The course's core groups, by id, for the explanation. */
  coreGroups: readonly string[];
}) {
  const qc = useQueryClient();
  const propose = useProposeHlMap(courseId);
  const lock = useLockHlMap(courseId);
  const unlock = useUnlockHlMap(courseId);
  const [runId, setRunId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const job = useJob(runId);
  const asking = propose.isPending || (runId !== null && !job.ended);
  // the suggestions are stored by the job: look again once it has ended
  useEffect(() => {
    if (job.ended)
      void qc.invalidateQueries({ queryKey: ["hl-map", courseId] });
  }, [job.ended, qc, courseId]);
  const failure = job.run?.failure ?? null;
  const locked = map.lockedAt !== null;
  const shownWaiting = map.topics.filter((t) => !t.reviewed).length;
  const titles = new Map(
    [...map.coreItems, ...map.topics].map((t) => [t.id, t.title]),
  );
  const group = map.hlGroups.join(" and ");
  const core =
    coreGroups.length > 0 ? coreGroups.join(" and ") : "the core group";

  let status: ReactNode = null;
  if (asking)
    status = <p>Asking Claude for a map{job.note ? `: ${job.note}` : "..."}</p>;
  else if (failure) status = <p className="text-danger">{failure}</p>;
  else if (savedNote) status = <p>{savedNote}</p>;
  else if (job.run?.note)
    status = <p className="text-muted-foreground">{job.run.note}</p>;

  return (
    <div className="mt-4 space-y-4">
      <p className="text-muted-foreground">
        What each {group} topic needs first. A topic is taught only once {core}{" "}
        has finished what it needs. Claude suggests the map; nothing changes
        until you accept, edit or reject each suggestion.
      </p>
      {locked ? (
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="font-medium">
            {lockedOnText(map.lockedAt as string, timeZone)}
          </p>
          <p className="text-muted-foreground">
            The map is read-only. Unlock it to change what a topic needs.
          </p>
          <Button
            type="button"
            className="mt-2"
            onClick={() => {
              unlock.reset();
              setConfirming(true);
            }}
          >
            Unlock the map
          </Button>
          {unlock.error ? <Failure error={unlock.error} /> : null}
          {confirming ? (
            <UnlockDialog
              busy={unlock.isPending}
              onClose={() => setConfirming(false)}
              onUnlock={() =>
                unlock.mutate(undefined, {
                  onSuccess: () => setConfirming(false),
                })
              }
            />
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={asking || !ai.available}
              onClick={() =>
                propose.mutate(undefined, { onSuccess: (r) => setRunId(r.id) })
              }
            >
              Ask Claude for a map
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={asking || map.waiting > 0 || lock.isPending}
              onClick={() => lock.mutate(undefined)}
            >
              Lock the map
            </Button>
          </div>
          {!ai.available ? (
            <p className="text-muted-foreground">
              {ai.reason ?? "The AI is not available."} You can still set what
              each topic needs yourself.
            </p>
          ) : null}
          {map.waiting > 0 ? (
            <p className="text-muted-foreground">
              {lockBlockText(map.waiting)}{" "}
              {elsewhereText(map.waiting - shownWaiting)}
            </p>
          ) : null}
          <div role="status">{status}</div>
          {propose.error ? <Failure error={propose.error} /> : null}
          {lock.error ? <Failure error={lock.error} /> : null}
        </div>
      )}
      <ul aria-label="HL topics" className="space-y-3">
        {map.topics.map((t) => (
          <TopicCard
            key={t.id}
            courseId={courseId}
            topic={t}
            titles={titles}
            coreItems={map.coreItems}
            locked={locked}
            timeZone={timeZone}
            onSaved={setSavedNote}
          />
        ))}
      </ul>
    </div>
  );
}

/** /setup/courses/:courseId/hl-map: which core topics each HL topic needs first. */
export function HlMapReview() {
  const { courseId = "" } = useParams();
  const courses = useCourses();
  const config = useConfig();
  const map = useHlMap(courseId);
  const timeZone = config.data?.timeZone ?? "UTC";
  const course = courses.data?.find((c) => c.id === courseId);

  let body: ReactNode;
  if (map.error)
    body = (
      <div className="mt-4">
        <ErrorState
          title="The map cannot be shown"
          message={messageOf(map.error)}
        />
      </div>
    );
  else if (!map.data) body = <Loading what="the prerequisite map" />;
  else if (map.data.hlGroups.length === 0)
    body = (
      <div className="mt-4">
        <EmptyState title="This course has no HL group">
          Only a course taught to an HL group has a prerequisite map.
        </EmptyState>
      </div>
    );
  else if (map.data.topics.length === 0)
    body = (
      <div className="mt-4">
        <EmptyState title="There are no HL topics yet">
          Mark the topics only {map.data.hlGroups.join(" and ")} is taught as
          "HL" in the scheme of work. They will appear here.
        </EmptyState>
      </div>
    );
  else
    body = (
      <MapBody
        courseId={courseId}
        map={map.data}
        timeZone={timeZone}
        coreGroups={(course?.groups ?? [])
          .filter((g) => g.track === "core")
          .map((g) => g.id)}
        ai={{
          available: config.data?.ai.available ?? false,
          reason: config.data?.ai.reason ?? null,
        }}
      />
    );

  return (
    <section aria-labelledby="hl-map-title">
      <p className="flex flex-wrap gap-x-4">
        <Link to="/setup/groups" className="text-link underline">
          Groups and courses
        </Link>
        <Link to={`/scheme/${courseId}`} className="text-link underline">
          Scheme of work
        </Link>
      </p>
      <h1 id="hl-map-title" className="mt-2 text-2xl font-semibold">
        HL prerequisite map{course ? `: ${course.title}` : ""}
      </h1>
      {body}
    </section>
  );
}
