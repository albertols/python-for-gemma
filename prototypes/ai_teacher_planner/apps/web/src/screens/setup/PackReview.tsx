import type { CurriculumPack, Provenance } from "@planner/domain";
import { type ReactNode, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../../api/client.ts";
import {
  type PackReviewNotes,
  useConfig,
  useCourses,
  useLockPack,
  usePack,
  useSaveDraftPack,
  useSetUnitChecked,
} from "../../api/queries.ts";
import { AiBadge } from "../../components/AiBadge.tsx";
import { ProvenancePopover } from "../../components/ProvenancePopover.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { whenOf } from "../../lib/dates.ts";
import { lockBlockers } from "../../lib/pack-review.ts";
import { PackTree } from "./PackTree.tsx";

/** The run that made the draft, as the provenance the AI mark and its popover show. */
function draftProvenance(
  meta: NonNullable<PackReviewNotes["meta"]>,
): Provenance {
  return {
    origin: "ai",
    ai: {
      runId: "pack-draft",
      provider: meta.provider,
      model: meta.model,
      skillId: meta.skillId,
      at: meta.startedAt,
      sources: meta.sources,
      review: "suggested",
    },
  };
}

function AiNotes({
  review,
  timeZone,
}: {
  review: PackReviewNotes | null;
  timeZone: string;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-dashed border-ai p-3"
    >
      <AiBadge review="suggested" />
      <p>Drafted by AI and not yet reviewed. Locking it is your review.</p>
      {review?.meta ? (
        <ProvenancePopover
          provenance={draftProvenance(review.meta)}
          timeZone={timeZone}
        />
      ) : null}
    </div>
  );
}

function Doubts({ review }: { review: PackReviewNotes }) {
  if (review.unsure.length === 0) return null;
  return (
    <section
      aria-label="Where the AI was unsure"
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 className="text-lg font-semibold">Where the AI was unsure</h2>
      <ul className="mt-2 space-y-2">
        {review.unsure.map((u, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same note can be listed twice
          <li key={`${i}-${u.about}`}>
            <AiBadge review="suggested" /> <strong>{u.about}:</strong> {u.note}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Draft({
  courseId,
  draft,
  review,
  timeZone,
  lockedAt,
  changed,
  onLocked,
}: {
  courseId: string;
  draft: CurriculumPack;
  review: PackReviewNotes | null;
  timeZone: string;
  /** When a locked pack already exists: the draft is corrections to it, and Lock becomes Lock again. */
  lockedAt: string | null | undefined;
  /** The draft differs from the locked pack. With nothing changed she can stop correcting. */
  changed: boolean;
  onLocked: () => void;
}) {
  const hasLocked = lockedAt !== undefined;
  const save = useSaveDraftPack(courseId);
  const lock = useLockPack(courseId);
  const setChecked = useSetUnitChecked(courseId);
  const checked = new Set(review?.checkedUnits ?? []);
  const blockers = lockBlockers(draft, checked);
  const failure = save.error ?? lock.error ?? setChecked.error;
  return (
    <div className="mt-6 space-y-6">
      {hasLocked ? (
        <p
          role="status"
          className="rounded-lg border-2 border-dashed border-border bg-card p-3"
        >
          {changed
            ? "Your changes are not locked yet."
            : "Nothing is changed yet."}{" "}
          The pack stays as locked
          {lockedAt ? ` on ${whenOf(lockedAt, timeZone)}` : ""}
          {changed ? " until you lock again." : "."}
        </p>
      ) : (
        <>
          <AiNotes review={review} timeZone={timeZone} />
          {review ? <Doubts review={review} /> : null}
        </>
      )}
      <section
        aria-label="Before the pack can be locked"
        className="rounded-lg border border-border bg-card p-4"
      >
        <h2 className="text-lg font-semibold">Before the pack can be locked</h2>
        {blockers.length === 0 ? (
          <p className="mt-2">Nothing is left. You can lock the pack.</p>
        ) : (
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {blockers.map((b, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the same sentence can be listed twice
              <li key={`${i}-${b}`}>{b}</li>
            ))}
          </ul>
        )}
        <Button
          type="button"
          variant="primary"
          className="mt-3"
          disabled={blockers.length > 0 || lock.isPending || save.isPending}
          onClick={() => lock.mutate(undefined, { onSuccess: onLocked })}
        >
          {hasLocked ? "Lock again" : "Lock"}
        </Button>
        {hasLocked && !changed ? (
          <Button type="button" className="ml-2" onClick={onLocked}>
            Stop correcting
          </Button>
        ) : null}
      </section>
      {failure ? (
        <ErrorState
          title="That did not work"
          message={failure instanceof ApiError ? failure.message : "Try again."}
        >
          {failure instanceof ApiError && failure.issues.length > 0 ? (
            <ul className="mt-2 list-disc pl-5">
              {failure.issues.map((issue, n) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same sentence can be listed twice
                <li key={`${n}-${issue}`}>{issue}</li>
              ))}
            </ul>
          ) : null}
        </ErrorState>
      ) : null}
      <PackTree
        pack={draft}
        review={review}
        readOnly={false}
        busy={save.isPending || lock.isPending}
        checked={checked}
        onCheck={(unitId, on) => setChecked.mutate({ unitId, checked: on })}
        onChange={(pack) => {
          lock.reset();
          save.mutate(pack);
        }}
      />
    </div>
  );
}

/** One course's pack: the draft to correct and lock, or the locked pack to read. */
export function PackReview() {
  const { courseId = "" } = useParams();
  const courses = useCourses();
  const pack = usePack(courseId);
  const config = useConfig();
  const timeZone = config.data?.timeZone ?? "UTC";
  const course = courses.data?.find((c) => c.id === courseId);
  const [correcting, setCorrecting] = useState(false);
  const startCorrecting = useSaveDraftPack(courseId);

  let body: ReactNode;
  if (pack.error)
    body = (
      <ErrorState
        title="This pack cannot be shown"
        message={
          pack.error instanceof ApiError
            ? pack.error.message
            : "The planner could not be reached."
        }
      />
    );
  else if (!pack.data) body = <Loading what="the pack" />;
  else if (
    pack.data.locked &&
    pack.data.draft &&
    (pack.data.unlockedChanges || correcting)
  )
    body = (
      <Draft
        courseId={courseId}
        draft={pack.data.draft}
        review={pack.data.review}
        timeZone={timeZone}
        lockedAt={pack.data.locked.lockedAt}
        changed={pack.data.unlockedChanges}
        onLocked={() => setCorrecting(false)}
      />
    );
  else if (pack.data.locked) {
    const locked = pack.data.locked;
    body = (
      <div className="mt-6 space-y-6">
        <p
          role="status"
          className="rounded-lg border border-border bg-card p-3"
        >
          {locked.lockedAt
            ? `Locked on ${whenOf(locked.lockedAt, timeZone)}.`
            : "Locked."}{" "}
          This pack is read-only.
        </p>
        <Button
          type="button"
          disabled={startCorrecting.isPending}
          onClick={() => {
            if (pack.data?.draft) setCorrecting(true);
            else
              startCorrecting.mutate(locked, {
                onSuccess: () => setCorrecting(true),
              });
          }}
        >
          Correct this pack
        </Button>
        <PackTree
          pack={locked}
          review={null}
          readOnly
          busy={false}
          checked={new Set()}
          onCheck={() => {}}
          onChange={() => {}}
        />
      </div>
    );
  } else if (pack.data.draft)
    body = (
      <Draft
        courseId={courseId}
        draft={pack.data.draft}
        review={pack.data.review}
        timeZone={timeZone}
        lockedAt={undefined}
        changed={false}
        onLocked={() => {}}
      />
    );
  else
    body = (
      <div className="mt-6">
        <EmptyState title="There is no pack for this course yet">
          A pack is drafted from the exam board's specification with{" "}
          <code className="rounded bg-muted px-1.5 py-0.5">
            pnpm pack:draft
          </code>
          . It will appear here for you to review.
        </EmptyState>
      </div>
    );

  return (
    <section aria-labelledby="pack-title">
      <p>
        <Link to="/setup/courses" className="text-link underline">
          All curriculum packs
        </Link>
      </p>
      <h1 id="pack-title" className="mt-2 text-2xl font-semibold">
        Curriculum pack{course ? `: ${course.title}` : ""}
      </h1>
      {body}
    </section>
  );
}
