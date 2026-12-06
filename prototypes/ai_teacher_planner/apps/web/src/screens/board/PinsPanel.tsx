import {
  type Conflict,
  inClassChange,
  NOT_IN_PLAN_ANY_MORE,
  type PlanChange,
} from "@planner/domain";
import { useEffect, useId, useRef, useState } from "react";
import {
  type PinRowData,
  type PinsData,
  useCourses,
  usePins,
  usePlanStatuses,
  useSchemes,
} from "../../api/queries.ts";
import {
  conflictSentence,
  type LessonNames,
  namesFrom,
} from "../../components/ProposalDiff.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Loading } from "../../components/ui/states.tsx";
import { fullDay } from "../../lib/dates.ts";
import { PURPOSE_LABEL, SPARE_WORD } from "../../lib/plan-words.ts";
import { IN_CLASS_LABEL, UNPIN_LABEL } from "./move-model.ts";
import { PreviewedChange } from "./PreviewedChange.tsx";

export const PINS_TITLE = "Pinned lessons";
export const REMOVE_PIN = "Remove this pin";
export const REMOVE_EDIT = "Remove";
export const FROM_HELPER = "From the HL helper";
export const CANNOT_HONOUR = "Cannot be honoured";
export const HOMEWORK_TITLE = "Set as homework";

/** A change chosen from the panel, before it is previewed. */
interface Chosen {
  courseId: string;
  heading: string;
  change: PlanChange;
}

/** Where a pin holds its lesson, in words: "Monday 7 December, period 5", "finish by Friday 18 December". */
export function pinWhere(row: Pick<PinRowData, "kind" | "date" | "period">) {
  return row.kind === "slot"
    ? `${fullDay(row.date)}, period ${row.period ?? ""}`
    : `finish by ${fullDay(row.date)}`;
}

/** One row of the panel: its words, read with its button, and the button. */
function Row({
  words,
  action,
  onChoose,
}: {
  words: string;
  action: string;
  onChoose: () => void;
}) {
  const id = useId();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2">
      <span id={id}>{words}</span>
      <Button type="button" aria-describedby={id} onClick={onChoose}>
        {action}
      </Button>
    </li>
  );
}

/** One course's pins, problems first, then her edits that reserve nothing, the pins honoured, and her homework. */
function CoursePins({
  courseId,
  title,
  onChoose,
}: {
  courseId: string;
  title: string;
  onChoose: (chosen: Chosen) => void;
}) {
  const pins = usePins(courseId, true);
  const [scheme] = useSchemes([courseId]);
  const names: LessonNames = namesFrom(
    scheme?.data?.items ?? [],
    scheme?.data?.overrides ?? [],
  );
  const headingId = useId();
  const remove = (row: PinRowData, verb: string) =>
    onChoose({
      courseId,
      heading: `${verb}: ${row.groupId}, ${row.title}`,
      change: { kind: "decisions", courseId, removePinIds: [row.id] },
    });
  const body = (data: PinsData) => {
    const problems = data.problems.length + data.edits.length;
    return (
      <>
        {problems > 0 ? (
          <section aria-label={CANNOT_HONOUR}>
            <h4 className="font-semibold">{CANNOT_HONOUR}</h4>
            <ul>
              {data.problems.map((row) => (
                <Row
                  key={row.id}
                  words={`${row.groupId}: ${row.title}, ${pinWhere(row)}. ${row.conflict ? conflictSentence(row.conflict as Conflict, names) : ""}`}
                  action={REMOVE_PIN}
                  onChoose={() => remove(row, REMOVE_PIN)}
                />
              ))}
              {data.edits.map((edit) => {
                const what =
                  edit.title ??
                  (edit.purpose ? PURPOSE_LABEL[edit.purpose] : SPARE_WORD);
                return (
                  <Row
                    key={edit.slotKey}
                    words={`${edit.groupId}, ${fullDay(edit.date)}, period ${edit.period}: ${what}. ${NOT_IN_PLAN_ANY_MORE}.`}
                    action={REMOVE_EDIT}
                    onChoose={() =>
                      onChoose({
                        courseId,
                        heading: `Remove your spare lesson "${what}"`,
                        change: {
                          kind: "decisions",
                          courseId,
                          removeFlexEdits: [edit.slotKey],
                        },
                      })
                    }
                  />
                );
              })}
            </ul>
          </section>
        ) : null}
        <section aria-label={PINS_TITLE}>
          <h4 className="font-semibold">{PINS_TITLE}</h4>
          {data.pins.length === 0 ? (
            <p className="text-muted-foreground">
              {problems > 0
                ? "No other lesson is pinned."
                : "No lesson is pinned."}
            </p>
          ) : (
            <ul>
              {data.pins.map((row) => (
                <Row
                  key={row.id}
                  words={`${row.groupId}: ${row.title}, ${pinWhere(row)}${row.fromHelper ? ` · ${FROM_HELPER}` : ""}`}
                  action={UNPIN_LABEL}
                  onChoose={() => remove(row, UNPIN_LABEL)}
                />
              ))}
            </ul>
          )}
        </section>
        {data.homework.length > 0 ? (
          <section aria-label={HOMEWORK_TITLE}>
            <h4 className="font-semibold">{HOMEWORK_TITLE}</h4>
            <ul>
              {data.homework.map((h) => (
                <Row
                  key={`${h.groupId}:${h.lessonId}`}
                  words={`${h.groupId}: ${h.title}`}
                  action={IN_CLASS_LABEL}
                  onChoose={() =>
                    onChoose({
                      courseId,
                      heading: `${IN_CLASS_LABEL}: ${h.groupId}, ${h.title}`,
                      change: inClassChange({
                        courseId,
                        groupId: h.groupId,
                        lessonId: h.lessonId,
                      }),
                    })
                  }
                />
              ))}
            </ul>
          </section>
        ) : null}
      </>
    );
  };
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h3 id={headingId} className="text-lg font-semibold">
        {title}
      </h3>
      {pins.error ? (
        <p role="alert" className="text-danger">
          {pins.error.message}
        </p>
      ) : pins.data ? (
        body(pins.data)
      ) : (
        <Loading what="the pins" />
      )}
    </section>
  );
}

/** The courses with a plan, each with its pins; or the change she chose, previewed. */
function PanelBody({ onClose }: { onClose: () => void }) {
  const courses = useCourses();
  const ids = (courses.data ?? []).map((c) => c.id);
  const statuses = usePlanStatuses(ids);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const top = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (done) top.current?.focus();
  }, [done]);
  if (chosen)
    return (
      <PreviewedChange
        courseId={chosen.courseId}
        heading={chosen.heading}
        change={chosen.change}
        onCancel={() => setChosen(null)}
        onStored={() => {
          setDone(`Done: ${chosen.heading}.`);
          setChosen(null);
        }}
        before={
          <Button type="button" onClick={() => setChosen(null)}>
            Back to the list
          </Button>
        }
      />
    );
  if (!courses.data || statuses.some((s) => s.isPending))
    return <Loading what="the plans" />;
  const planned = courses.data.filter((_, i) => statuses[i]?.data?.head);
  return (
    <div className="space-y-6">
      <p ref={top} tabIndex={-1} role="status" className="focus:outline-none">
        {done ??
          "Every lesson you placed, by course. A pin the plan cannot honour comes first, with a way to remove it."}
      </p>
      {planned.length === 0 ? (
        <p>No course has a plan yet.</p>
      ) : (
        planned.map((c) => (
          <CoursePins
            key={c.id}
            courseId={c.id}
            title={c.title}
            onChoose={(next) => {
              setDone(null);
              setChosen(next);
            }}
          />
        ))
      )}
      <Button type="button" onClick={onClose}>
        Close
      </Button>
    </div>
  );
}

/**
 * The "Pinned lessons" panel (Task 5.4, pre-flight finding 22), in the
 * browser's own <dialog>: every pin of every planned course with its lesson
 * and slot (the HL helper's labelled), each with "Unpin"; first, the pins the
 * plan cannot honour, each with "Remove this pin", then her spare-lesson
 * edits that reserve nothing ("Not in the plan any more", Remove); and the
 * lessons she set as homework, each with "Teach it in class". No pin is
 * dropped silently: each removal is a change she previews.
 */
export function PinsPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[90vh] w-[min(48rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
    >
      <h2 id={titleId} className="mb-4 text-xl font-semibold">
        {PINS_TITLE}
      </h2>
      {open ? <PanelBody onClose={onClose} /> : null}
    </dialog>
  );
}
