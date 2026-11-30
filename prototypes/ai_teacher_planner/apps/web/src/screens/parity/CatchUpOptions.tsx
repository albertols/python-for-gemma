import type { Checkpoint } from "@planner/domain";
import { useEffect, useId, useRef, useState } from "react";
import {
  type CatchUpOptionData,
  type ChangeBody,
  useCatchUpOptions,
} from "../../api/queries.ts";
import {
  ChangeFlowView,
  outcomeSentence,
  useChangeFlow,
} from "../../components/ChangePreviewPanel.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Loading } from "../../components/ui/states.tsx";
import { fullDayWithYear } from "../../lib/dates.ts";

const lessons = (n: number) => (n === 1 ? "1 lesson" : `${n} lessons`);

/** "1 lesson short now, 0 with this option"; for an option that changes nothing, only the first half. */
export function shortSentence(
  o: Pick<CatchUpOptionData, "change" | "shortBefore" | "shortAfter">,
): string {
  const now = `${lessons(o.shortBefore)} short now`;
  return o.change === null ? now : `${now}, ${o.shortAfter} with this option`;
}

/** "Level again on Thursday 17 December 2026", when the option says when. */
export function levelSentence(
  o: Pick<CatchUpOptionData, "levelAgainOn">,
): string | null {
  return o.levelAgainOn === null
    ? null
    : `Level again on ${fullDayWithYear(o.levelAgainOn)}`;
}

/**
 * What storing an option did. Deciding later stores her choice without a new
 * plan: no lesson waits for a decision, so the lost-lesson sentence does not fit.
 */
export function catchUpOutcome(
  mode: "apply" | "record-only",
  result: Parameters<typeof outcomeSentence>[1],
): string {
  return mode === "record-only"
    ? "Your choice is stored. No plan is changed yet: the plan shows as out of date until you accept a new one."
    : outcomeSentence(mode, result);
}

/** One option: what it changes, the lessons short before and after, and its Preview (or why there is nothing to do). */
export function OptionCard({
  option,
  previewing,
  disabled,
  onPreview,
  buttonRef,
}: {
  option: CatchUpOptionData;
  previewing: boolean;
  disabled: boolean;
  onPreview: () => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
  const level = levelSentence(option);
  return (
    <>
      <h4 className="font-semibold">{option.title}</h4>
      {option.change === null ? (
        <p className="mt-1">
          <span className="font-medium">Nothing to do. </span>
          {option.detail}
        </p>
      ) : (
        <p className="mt-1">{option.detail}</p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">
        {shortSentence(option)}
        {level ? `. ${level}` : ""}.
      </p>
      {option.change === null ? null : (
        <Button
          ref={buttonRef}
          type="button"
          className="mt-2"
          aria-label={`Preview: ${option.title}`}
          aria-expanded={previewing}
          disabled={disabled}
          onClick={onPreview}
        >
          Preview
        </Button>
      )}
    </>
  );
}

/**
 * The catch-up options for one group before one checkpoint, in the planner's
 * order (condense, homework, hold the others, use a buffer, wait). Preview
 * opens the change preview, where she records and applies it, decides later
 * or cancels; nothing is stored before. A refusal because the plan changed
 * meanwhile offers the new preview.
 */
export function CatchUpOptions({
  courseId,
  courseTitle,
  groupId,
  checkpoint,
  onStored,
  onClose,
}: {
  courseId: string;
  courseTitle: string;
  groupId: string;
  checkpoint: Checkpoint;
  /** After a store, with the sentence that says what happened. */
  onStored: (text: string) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const previewButtons = useRef(new Map<number, HTMLButtonElement>());
  const options = useCatchUpOptions(courseId, {
    groupId,
    checkpointId: checkpoint.id,
  });
  const [chosen, setChosen] = useState<number | null>(null);
  const option =
    chosen === null ? undefined : (options.data?.options[chosen] ?? undefined);
  const flow = useChangeFlow(
    (option?.change ?? null) as ChangeBody | null,
    (mode, result) =>
      onStored(`${option?.title ?? "Done"}: ${catchUpOutcome(mode, result)}`),
  );
  // opened for another cell: start again at the top of its options
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the cell changes
  useEffect(() => {
    setChosen(null);
    heading.current?.focus();
  }, [groupId, checkpoint.id]);
  const name = `Catch-up options for ${groupId} before ${checkpoint.label}`;
  const closePreview = () => {
    const at = chosen;
    setChosen(null);
    if (at !== null) previewButtons.current.get(at)?.focus();
  };
  return (
    <section
      aria-label={name}
      className="space-y-3 rounded-lg border border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          ref={heading}
          id={`${ids}-title`}
          tabIndex={-1}
          className="text-lg font-semibold"
        >
          {name}
        </h3>
        <Button type="button" disabled={flow.saving} onClick={onClose}>
          Close the options
        </Button>
      </div>
      {options.error ? (
        <p role="alert" className="text-danger">
          The options could not be worked out: {options.error.message}
        </p>
      ) : !options.data ? (
        <Loading what="the options" />
      ) : (
        <ul className="space-y-3">
          {options.data.options.map((o, i) => (
            <li key={o.kind} className="rounded-md border border-border p-3">
              <OptionCard
                option={o}
                previewing={chosen === i}
                disabled={flow.saving}
                onPreview={() => {
                  flow.reset();
                  setChosen(i);
                }}
                buttonRef={(el) => {
                  if (el) previewButtons.current.set(i, el);
                  else previewButtons.current.delete(i);
                }}
              />
              {chosen === i ? (
                <div className="mt-3 border-t border-border pt-3">
                  <ChangeFlowView
                    flow={flow}
                    idle="Choose an option to preview."
                    titleOf={() => courseTitle}
                    onCancel={closePreview}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
