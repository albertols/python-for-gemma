import type { CurriculumPack } from "@planner/domain";
import { useEffect, useId, useRef, useState } from "react";
import { type ImportPreview, usePackPreview } from "../../api/queries.ts";
import { Button } from "../../components/ui/button.tsx";
import { failureText, SchemePreviewBody } from "./ImportSchemeDialog.tsx";
import { unitLabel } from "./scheme-model.ts";

interface UnitChoice {
  id: string;
  label: string;
  included: boolean;
}

/** The units in her order, each in or out. Moving is by the buttons, so it works from the keyboard. */
function UnitOrder({
  legend,
  units,
  onChange,
}: {
  legend: string;
  units: UnitChoice[];
  onChange: (units: UnitChoice[]) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...units];
    const [moved] = next.splice(from, 1);
    if (moved) next.splice(to, 0, moved);
    onChange(next);
  };
  return (
    <fieldset className="rounded-md border border-border p-3">
      <legend className="px-1 font-semibold">{legend}</legend>
      <ol className="space-y-1">
        {units.map((u, n) => (
          <li key={u.id} className="flex flex-wrap items-center gap-2">
            <label className="flex flex-1 items-center gap-2">
              <input
                type="checkbox"
                checked={u.included}
                onChange={(e) =>
                  onChange(
                    units.map((x) =>
                      x.id === u.id ? { ...x, included: e.target.checked } : x,
                    ),
                  )
                }
              />
              {u.label}
            </label>
            <Button
              type="button"
              className="px-2 py-1"
              disabled={n === 0}
              aria-label={`Move up ${u.label} in ${legend}`}
              onClick={() => move(n, n - 1)}
            >
              Move up
            </Button>
            <Button
              type="button"
              className="px-2 py-1"
              disabled={n === units.length - 1}
              aria-label={`Move down ${u.label} in ${legend}`}
              onClick={() => move(n, n + 1)}
            >
              Move down
            </Button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

/**
 * The scheme the locked pack gives: one topic per chapter of the units she ticks, in her unit
 * order, the HL-only chapters as HL topics in the HL order. The preview says what would change;
 * topics she already has keep their lessons and settings. Nothing is stored until she accepts.
 */
export function PackSchemeDialog({
  courseId,
  pack,
  withHl,
  saving,
  failure,
  onAccept,
  onClose,
}: {
  courseId: string;
  pack: CurriculumPack;
  /** The course has an HL group, so she also orders the units of the HL-only topics. */
  withHl: boolean;
  saving: boolean;
  /** Why the last attempt to store the scheme failed, if it did. */
  failure: string | null;
  onAccept: (preview: ImportPreview) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const preview = usePackPreview(courseId);
  const start = pack.units
    .filter((u) => u.inScope)
    .map((u) => ({
      id: u.id,
      label: unitLabel(u),
      included: true,
    }));
  const [core, setCore] = useState<UnitChoice[]>(start);
  const [hl, setHl] = useState<UnitChoice[]>(start);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const ids = (units: UnitChoice[]) =>
    units.filter((u) => u.included).map((u) => u.id);
  const result = preview.data;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-border bg-card p-4 text-card-foreground backdrop:bg-black/60"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        Build from the pack
      </h2>
      <p className="mt-1 text-muted-foreground">
        One topic for each chapter of the pack, in your unit order. Topics you
        already have keep their lessons, order and settings. Nothing is saved
        until you use the scheme.
      </p>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          preview.mutate(
            withHl
              ? { unitOrder: ids(core), hlUnitOrder: ids(hl) }
              : { unitOrder: ids(core) },
          );
        }}
      >
        <UnitOrder
          legend={withHl ? "Units for everyone (core)" : "Units"}
          units={core}
          onChange={setCore}
        />
        {withHl ? (
          <UnitOrder legend="Units for HL topics" units={hl} onChange={setHl} />
        ) : null}
        <Button type="submit" variant="primary" disabled={preview.isPending}>
          Show preview
        </Button>
      </form>
      {preview.error ? (
        <p role="alert" className="mt-3 text-danger">
          {failureText(preview.error)}
        </p>
      ) : null}
      {result ? (
        <SchemePreviewBody
          preview={result}
          idBase={titleId}
          findingsTitle="What the pack raises"
          failure={failure}
        />
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {result ? (
          <Button
            type="button"
            variant="primary"
            disabled={saving || result.changes.length === 0}
            onClick={() => onAccept(result)}
          >
            Use the scheme from the pack
          </Button>
        ) : null}
        <Button type="button" onClick={() => dialog.current?.close()}>
          Close
        </Button>
      </div>
    </dialog>
  );
}
