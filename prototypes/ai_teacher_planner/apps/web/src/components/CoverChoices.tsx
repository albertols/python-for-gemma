import {
  type CoverChoice,
  type GroupId,
  type LessonId,
  type Placement,
  parseLessonId,
  type SlotKey,
} from "@planner/domain";
import { useEffect, useId, useRef, useState } from "react";
import {
  type CourseRow,
  type PlanStatusData,
  usePlanInputs,
  useScheme,
} from "../api/queries.ts";
import { fullDay } from "../lib/dates.ts";
import { ChangePreviewPanel, useChangeFlow } from "./ChangePreviewPanel.tsx";
import { namesFrom } from "./ProposalDiff.tsx";
import { Button } from "./ui/button.tsx";

type Choice = CoverChoice["choice"];

/** Her three answers for a lesson she missed (spec 10.7), in the order shown; the first is the default. */
export const CHOICE_LABEL: Record<Choice, string> = {
  keep: "Class did the planned lesson as cover work",
  swap: "Swap in another lesson",
  lost: "Lesson lost",
};
const ORDER: Choice[] = ["keep", "swap", "lost"];
/** How many of the group's next lessons she can swap in. */
const SWAPS = 5;

/** A lesson of a plan on a slot she missed: what the class was due to do there. */
export interface CoverLesson {
  slotKey: SlotKey;
  groupId: GroupId;
  lessonId: LessonId;
  /** "Markets 3 of 4". */
  title: string;
}
/** A lesson she can teach under cover instead. */
export interface SwapOption {
  lessonId: LessonId;
  title: string;
}

const dateOf = (key: SlotKey) => key.split("|")[1] ?? "";
const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);
const bySlot = (a: SlotKey, b: SlotKey) =>
  dateOf(a) < dateOf(b)
    ? -1
    : dateOf(a) > dateOf(b)
      ? 1
      : periodOf(a) - periodOf(b);

/**
 * The lessons she can swap into a cover lesson: the group's next five
 * lessons in the plan after it, in slot order. Only lessons still planned,
 * on a slot, and of the scheme (her own or an extra); not spare lessons, nor
 * the second lesson of a merged pair (it is taught with the first).
 */
/** What `swapOptions` reads of a placement (the API's JSON or the engine's). */
type PlacedLesson = Pick<
  Placement,
  "groupId" | "lessonId" | "slotKey" | "state" | "mergedInto"
>;

export function swapOptions(
  placements: readonly PlacedLesson[],
  slotKey: SlotKey,
  name: (groupId: GroupId, lessonId: LessonId) => string,
  count = SWAPS,
): SwapOption[] {
  const groupId = slotKey.split("|")[0] ?? "";
  return placements
    .filter(
      (p): p is PlacedLesson & { slotKey: SlotKey } =>
        p.groupId === groupId &&
        p.state === "planned" &&
        p.slotKey !== null &&
        p.mergedInto === null &&
        bySlot(p.slotKey, slotKey) > 0 &&
        ["lesson", "extra"].includes(parseLessonId(p.lessonId).kind),
    )
    .sort((a, b) => bySlot(a.slotKey, b.slotKey))
    .slice(0, count)
    .map((p) => ({ lessonId: p.lessonId, title: name(groupId, p.lessonId) }));
}

/** Her choices as the planner takes them: one per lesson, cover work where she did not choose. */
export function coverChoicesOf(
  lessons: readonly CoverLesson[],
  choices: ReadonlyMap<SlotKey, CoverChoice>,
): CoverChoice[] {
  return lessons.map(
    (l) =>
      choices.get(l.slotKey) ?? {
        slotKey: l.slotKey,
        choice: "keep",
        swapLessonId: null,
      },
  );
}

/** "13 3, Markets 3 of 4, Tuesday 24 November, period 5". */
const lessonWords = (l: CoverLesson) =>
  `${l.groupId}, ${l.title}, ${fullDay(dateOf(l.slotKey))}, period ${periodOf(l.slotKey)}`;

/**
 * For each lesson she missed, what the class did: the planned lesson as cover
 * work (the default), another lesson swapped in (one of the group's next
 * five), or the lesson lost. Each lesson is its own group of radio buttons,
 * so the arrow keys move between its three answers.
 */
export function CoverChoices({
  lessons,
  choices,
  swaps,
  onChange,
  disabled = false,
}: {
  lessons: readonly CoverLesson[];
  choices: ReadonlyMap<SlotKey, CoverChoice>;
  swaps: ReadonlyMap<SlotKey, readonly SwapOption[]>;
  onChange: (choice: CoverChoice) => void;
  disabled?: boolean;
}) {
  const ids = useId();
  return (
    <section aria-label="What each class did" className="space-y-3">
      <h3 className="font-semibold">What each class did</h3>
      {lessons.map((l, n) => {
        const chosen = choices.get(l.slotKey) ?? {
          slotKey: l.slotKey,
          choice: "keep" as const,
          swapLessonId: null,
        };
        const options = swaps.get(l.slotKey) ?? [];
        const name = `${ids}-${n}`;
        return (
          <fieldset
            key={l.slotKey}
            className="rounded-md border border-border p-2"
          >
            <legend className="px-1 font-medium">{lessonWords(l)}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {ORDER.map((choice) => (
                <label key={choice} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={name}
                    checked={chosen.choice === choice}
                    disabled={
                      disabled || (choice === "swap" && options.length === 0)
                    }
                    onChange={() =>
                      onChange({
                        slotKey: l.slotKey,
                        choice,
                        swapLessonId:
                          choice === "swap"
                            ? (options[0]?.lessonId ?? null)
                            : null,
                      })
                    }
                  />
                  {CHOICE_LABEL[choice]}
                </label>
              ))}
            </div>
            {options.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">
                No later lesson to swap in
              </p>
            ) : null}
            {chosen.choice === "swap" && options.length > 0 ? (
              <label className="mt-2 flex flex-wrap items-center gap-2">
                Lesson to teach instead
                <select
                  className="rounded-md border border-border bg-card px-2 py-1"
                  value={chosen.swapLessonId ?? ""}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange({ ...chosen, swapLessonId: e.target.value })
                  }
                >
                  {options.map((o) => (
                    <option key={o.lessonId} value={o.lessonId}>
                      {o.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </fieldset>
        );
      })}
    </section>
  );
}

/**
 * The choices for one plan's lessons that had cover and still need a
 * decision, reopened from the plan's out-of-date banner. Her stored choices
 * are shown; changing them is previewed as a change of its own, with the
 * same three ways out.
 */
export function CoverChoicesDialog({
  course,
  status,
  lessons,
  onClose,
  onDone,
}: {
  course: CourseRow;
  status: PlanStatusData;
  /** The stranded lessons on cover slots. */
  lessons: PlanStatusData["stranded"];
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const inputs = usePlanInputs(course.id, true);
  const scheme = useScheme(course.id, true);
  const names = namesFrom(
    scheme.data?.items ?? [],
    scheme.data?.overrides ?? [],
  );
  const cover: CoverLesson[] = lessons.flatMap((p) =>
    p.slotKey === null
      ? []
      : [
          {
            slotKey: p.slotKey,
            groupId: p.groupId,
            lessonId: p.lessonId,
            title: names.lesson(p.groupId, p.lessonId),
          },
        ],
  );
  const stored = new Map(
    (inputs.data?.coverChoices ?? []).map((c) => [c.slotKey, c] as const),
  );
  const [edited, setEdited] = useState<ReadonlyMap<SlotKey, CoverChoice>>(
    new Map(),
  );
  const choices = new Map(stored);
  for (const [k, c] of edited) choices.set(k, c);
  const placements = status.head?.snapshot.placements ?? [];
  const swaps = new Map(
    cover.map(
      (l) =>
        [
          l.slotKey,
          swapOptions(placements, l.slotKey, (g, id) => names.lesson(g, id)),
        ] as const,
    ),
  );
  const ready = inputs.data !== undefined && cover.length > 0;
  const flow = useChangeFlow(
    ready
      ? {
          kind: "set-cover-choices",
          coverChoices: coverChoicesOf(cover, choices),
        }
      : null,
    (mode) =>
      onDone(
        mode === "apply"
          ? "Recorded. The plan is updated."
          : "Your choices are recorded. The lessons still need a decision.",
      ),
  );
  const shown = flow.shown;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        // Escape is Cancel, except while the store is on its way
        e.preventDefault();
        if (!flow.saving) onClose();
      }}
      className="m-auto max-h-[90vh] w-[min(48rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground backdrop:bg-black/60"
    >
      <h2 id={titleId} className="mb-1 text-xl font-semibold">
        What each class did
      </h2>
      <p className="mb-4 text-muted-foreground">
        {course.title}: these lessons had cover and need a decision.
      </p>
      {inputs.isError ? (
        <p role="alert" className="text-danger">
          {inputs.error.message}
        </p>
      ) : !inputs.data ? (
        <p>Loading your choices...</p>
      ) : (
        <CoverChoices
          lessons={cover}
          choices={choices}
          swaps={swaps}
          disabled={flow.saving}
          onChange={(c) => {
            flow.reset();
            setEdited((now) => new Map(now).set(c.slotKey, c));
          }}
        />
      )}
      <div className="mt-4">
        {shown ? (
          <>
            {shown.proposals.length === 0 ? (
              <p className="mb-3">
                These choices change nothing the plan is not already waiting
                for. "See what changes" on the banner re-plans with them.
              </p>
            ) : null}
            <ChangePreviewPanel
              preview={shown}
              titleOf={() => course.title}
              busy={flow.busy}
              saving={flow.saving}
              stale={flow.stale}
              error={flow.error}
              onRecompute={flow.recompute}
              onApply={() => flow.store("apply")}
              onRecordOnly={() => flow.store("record-only")}
              onCancel={onClose}
            />
          </>
        ) : flow.error ? (
          <p role="alert" className="text-danger">
            {flow.error}
          </p>
        ) : ready ? (
          <p>Working out what it would change...</p>
        ) : null}
        {shown ? null : (
          <Button type="button" className="mt-3" onClick={onClose}>
            Cancel
          </Button>
        )}
      </div>
    </dialog>
  );
}
