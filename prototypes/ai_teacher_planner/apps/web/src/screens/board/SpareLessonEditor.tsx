import {
  type FlexEdit,
  type SlotKey,
  SPARE_PURPOSES,
  SPARE_TITLE_LIMIT,
  type SparePurpose,
  spareEditChange,
} from "@planner/domain";
import { type FormEvent, useId, useState } from "react";
import { usePlanInputs } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { Loading } from "../../components/ui/states.tsx";
import { PURPOSE_LABEL } from "../../lib/plan-words.ts";
import { PreviewedChange } from "./PreviewedChange.tsx";

const field = "rounded-md border border-border bg-card px-2 py-1";
/** The radio for a spare lesson with no purpose given. */
export const NO_PURPOSE = "No purpose given";

/** Her words for the spare lesson, then the preview of storing them. */
function Editor({
  courseId,
  slotKey,
  stored,
  onCancel,
  onStored,
}: {
  courseId: string;
  slotKey: SlotKey;
  stored: FlexEdit | undefined;
  onCancel: () => void;
  onStored: () => void;
}) {
  const ids = useId();
  const [title, setTitle] = useState(stored?.title ?? "");
  const [purpose, setPurpose] = useState<SparePurpose | null>(
    stored?.purpose ?? null,
  );
  const [previewing, setPreviewing] = useState(false);
  if (previewing) {
    const words = [title.trim(), purpose ? PURPOSE_LABEL[purpose] : null]
      .filter(Boolean)
      .join(", ");
    return (
      <PreviewedChange
        courseId={courseId}
        heading={words ? `Spare lesson: ${words}` : "Spare lesson, as planned"}
        change={spareEditChange({ courseId, slotKey, title, purpose })}
        onCancel={onCancel}
        onStored={onStored}
        before={
          <Button type="button" onClick={() => setPreviewing(false)}>
            Change the words
          </Button>
        }
      />
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setPreviewing(true);
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p>
        Give the spare lesson your own title, a purpose, or both. The preview
        shows what it changes before anything is stored.
      </p>
      <div>
        <label htmlFor={`${ids}-title`} className="font-semibold">
          Title
        </label>
        <input
          id={`${ids}-title`}
          type="text"
          className={`${field} mt-1 block w-full`}
          maxLength={SPARE_TITLE_LIMIT}
          aria-describedby={`${ids}-hint`}
          placeholder="For example, Mock exam feedback"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <p id={`${ids}-hint`} className="mt-1 text-sm text-muted-foreground">
          No student names. At most {SPARE_TITLE_LIMIT} characters.
        </p>
      </div>
      <fieldset className="m-0 border-0 p-0">
        <legend className="font-semibold">Purpose</legend>
        <div className="mt-1 flex flex-col gap-1">
          {[
            [null, NO_PURPOSE] as const,
            ...SPARE_PURPOSES.map((p) => [p, PURPOSE_LABEL[p]] as const),
          ].map(([value, label]) => (
            <label key={label} className="flex items-center gap-2">
              <input
                type="radio"
                name={`${ids}-purpose`}
                checked={purpose === value}
                onChange={() => setPurpose(value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary">
          Preview
        </Button>
        <Button type="button" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * "Rename or set a purpose" for the spare lesson on a slot (Task 5.4): her
 * own title (no student names, at most 60 characters) and one of the four
 * purposes, then the preview. Her edit reserves the slot (ADR-018), so it is
 * a plan change she previews ("No lesson moves.") and records, never a save
 * on its own.
 */
export function SpareLessonEditor({
  courseId,
  slotKey,
  onCancel,
  onStored,
}: {
  courseId: string;
  slotKey: SlotKey;
  onCancel: () => void;
  onStored: () => void;
}) {
  const inputs = usePlanInputs(courseId, true);
  if (inputs.error)
    return (
      <p role="alert" className="text-danger">
        {inputs.error.message}
      </p>
    );
  if (!inputs.data) return <Loading what="the spare lesson" />;
  return (
    <Editor
      courseId={courseId}
      slotKey={slotKey}
      stored={inputs.data.flexEdits.find((e) => e.slotKey === slotKey)}
      onCancel={onCancel}
      onStored={onStored}
    />
  );
}
