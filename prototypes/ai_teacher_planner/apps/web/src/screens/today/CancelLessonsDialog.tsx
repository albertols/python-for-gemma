import { type CoverChoice, parseLessonId, type SlotKey } from "@planner/domain";
import { createContext, useEffect, useId, useRef, useState } from "react";
import {
  type ChangeBody,
  type DisruptionBody,
  useCourses,
  useCreateDisruption,
  useDisruptionPreview,
  useSchemes,
  useTimetable,
} from "../../api/queries.ts";
import {
  ChangeFlowView,
  outcomeSentence,
  useChangeFlow,
} from "../../components/ChangePreviewPanel.tsx";
import {
  CoverChoices,
  type CoverLesson,
  swapOptions,
} from "../../components/CoverChoices.tsx";
import { GroupBadge } from "../../components/GroupBadge.tsx";
import { usePlans } from "../../components/PlanNotices.tsx";
import { namesFrom } from "../../components/ProposalDiff.tsx";
import { Button } from "../../components/ui/button.tsx";
import { fullDayWithYear } from "../../lib/dates.ts";

const PERIODS = [1, 2, 3, 4, 5, 6] as const;
type Who = "school" | "year" | "groups";
type What = "cancelled" | "absent";
const field = "rounded-md border border-border bg-card px-2 py-1";
const NO_LESSONS = "No lessons fall in these dates";
const MAX_REASON = 200;
/** The reason an absence is stored with when she leaves the field empty. */
const ABSENT = "Absent";

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

const lessonsWord = (n: number) => (n === 1 ? "1 lesson" : `${n} lessons`);

/** The slot is inside the dates and periods she gave. */
function within(input: DisruptionBody, slotKey: SlotKey): boolean {
  const [, date = "", period = "0"] = slotKey.split("|");
  return (
    input.from <= date &&
    date <= input.to &&
    (input.periods === null ||
      input.periods.includes(Number(period) as (typeof PERIODS)[number]))
  );
}

/**
 * With a plan: what the change would do to every plan, and the three ways
 * out. For an absence, each lesson of a plan she missed is listed with her
 * three cover choices first, and the preview follows what she chooses.
 */
function PlanPreview({
  input,
  reason,
  absent,
  hits,
  disabled,
  onClose,
  onDone,
}: {
  /** The disruption as filled in so far (its reason left out, so typing does not re-plan); null until it is complete. */
  input: DisruptionBody | null;
  /** The reason it is stored with. */
  reason: string;
  absent: boolean;
  /** How many timetable lessons it takes, every group's. */
  hits: number;
  disabled: boolean;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const timetable = useTimetable();
  const { plans } = usePlans();
  const schemes = useSchemes(plans.map((p) => p.course.id));
  const courseOf = new Map(
    (timetable.data?.groups ?? []).map((g) => [g.id, g.courseId] as const),
  );
  const planOf = (groupId: string) => {
    const at = plans.findIndex((p) => p.course.id === courseOf.get(groupId));
    return at < 0
      ? null
      : {
          status: plans[at]?.status,
          names: namesFrom(
            schemes[at]?.data?.items ?? [],
            schemes[at]?.data?.overrides ?? [],
          ),
        };
  };
  const [choices, setChoices] = useState<ReadonlyMap<SlotKey, CoverChoice>>(
    new Map(),
  );
  const given =
    absent && input
      ? [...choices.values()].filter((c) => within(input, c.slotKey))
      : [];
  const change = (withReason: string): ChangeBody | null =>
    input
      ? {
          kind: "add-disruption",
          input: { ...input, reason: withReason },
          coverChoices: given,
        }
      : null;
  const flow = useChangeFlow(
    change(""),
    (mode, result) =>
      onDone(
        `Recorded: ${lessonsWord(hits)} ${absent ? "with cover" : "cancelled"}. ${outcomeSentence(mode, result)}`,
      ),
    change(reason),
  );
  const shown = flow.shown;
  const lessons: CoverLesson[] = absent
    ? (shown?.affected ?? [])
        .filter(
          (a) =>
            a.kind === "lesson" &&
            ["lesson", "extra"].includes(parseLessonId(a.lessonId).kind) &&
            input !== null &&
            within(input, a.slotKey),
        )
        .map((a) => ({
          slotKey: a.slotKey,
          groupId: a.groupId,
          lessonId: a.lessonId,
          title:
            planOf(a.groupId)?.names.lesson(a.groupId, a.lessonId) ??
            a.itemTitle,
        }))
    : [];
  const swaps = new Map(
    lessons.map((l) => {
      const plan = planOf(l.groupId);
      return [
        l.slotKey,
        swapOptions(
          plan?.status?.head?.snapshot.placements ?? [],
          l.slotKey,
          (g, id) => plan?.names.lesson(g, id) ?? id,
        ),
      ] as const;
    }),
  );
  return (
    <div className="space-y-4">
      {lessons.length > 0 ? (
        <CoverChoices
          lessons={lessons}
          choices={choices}
          swaps={swaps}
          disabled={flow.saving}
          onChange={(c) => {
            flow.reset();
            setChoices((now) => new Map(now).set(c.slotKey, c));
          }}
        />
      ) : null}
      <ChangeFlowView
        flow={flow}
        idle="Fill in what happened to see what it would change."
        titleOf={(planId) =>
          plans.find((p) => p.course.id === planId)?.course.title ?? planId
        }
        disabled={disabled}
        onCancel={onClose}
      />
    </div>
  );
}

/** A lesson on the board the dialog starts from: its group, its day and its periods. */
export interface LostLessonPrefill {
  groupId: string;
  date: string;
  periods: number[];
}

/**
 * How a lesson on the board opens "A lesson was lost" for itself. The board
 * provides it; without it (Today, a picture, a test) a cell has no menu.
 */
export const OpenLostLesson = createContext<
  ((prefill: LostLessonPrefill, returnTo: HTMLElement | null) => void) | null
>(null);

function CancelForm({
  today,
  prefill,
  onClose,
  onDone,
}: {
  today: string;
  prefill: LostLessonPrefill | null;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const timetable = useTimetable();
  const { plans } = usePlans();
  const withPlan = plans.length > 0;
  // until the courses are known, it is not known whether a plan must be previewed first
  const courses = useCourses();
  const plansKnown = courses.data !== undefined || courses.isError;
  const groups = timetable.data?.groups ?? [];
  const years = [...new Set(groups.map((g) => g.yearGroup))].sort(
    (a, b) => a - b,
  );
  const [what, setWhat] = useState<What>("cancelled");
  // from a lesson on the board: that group's lesson, on that day, in its periods
  const [who, setWho] = useState<Who>(prefill ? "groups" : "school");
  const [year, setYear] = useState<number | null>(null);
  const [groupIds, setGroupIds] = useState<string[]>(
    prefill ? [prefill.groupId] : [],
  );
  const [from, setFrom] = useState(prefill?.date ?? today);
  const [to, setTo] = useState(prefill?.date ?? today);
  const [allDay, setAllDay] = useState(!prefill);
  const [periods, setPeriods] = useState<number[]>(prefill?.periods ?? []);
  const [reason, setReason] = useState("");
  const create = useCreateDisruption();
  const ids = useId();

  const absent = what === "absent";
  const chosenYear = year ?? years[0] ?? null;
  const backwards = to < from;
  const ready =
    from !== "" &&
    to !== "" &&
    !backwards &&
    (allDay || periods.length > 0) &&
    (absent || who !== "groups" || groupIds.length > 0) &&
    (absent || who !== "year" || chosenYear !== null);
  const when = {
    from,
    to,
    periods: allDay
      ? null
      : (periods.slice().sort((a, b) => a - b) as DisruptionBody["periods"]),
  };
  const body = (withReason: string): DisruptionBody =>
    absent
      ? // her own timetable, with cover
        { scope: "teacher", effect: "cover", ...when, reason: withReason }
      : {
          scope: who,
          ...(who === "year" && chosenYear !== null
            ? { yearGroup: chosenYear as 7 }
            : {}),
          ...(who === "groups" ? { groupIds } : {}),
          ...when,
          reason: withReason,
        };
  // The reason is left out so the list does not reload on every key she types.
  const preview = useDisruptionPreview(ready ? body("") : null);
  const hits = preview.data;
  const stored = reason.trim() === "" && absent ? ABSENT : reason;
  const reasonMissing = stored.trim() === "";
  const nothingToCancel = !hits || hits.length === 0;

  const submit = () => {
    // The button is only enabled once the preview has answered, and the save uses
    // the same function, so these are the lessons the save cancels (not the row count).
    const n = hits?.length ?? 0;
    create.mutate(body(stored), {
      onSuccess: () =>
        onDone(
          absent
            ? `${lessonsWord(n)} with cover recorded.`
            : `${lessonsWord(n)} cancelled.`,
        ),
    });
  };
  const change =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      create.reset();
      set(v);
    };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (plansKnown && !withPlan && !reasonMissing && !nothingToCancel)
          submit();
      }}
      className="space-y-4"
    >
      <fieldset>
        <legend className="font-semibold">What happened</legend>
        <div className="mt-1 flex flex-wrap gap-4">
          {(
            [
              ["cancelled", "Lessons were cancelled"],
              ["absent", "I was absent"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name={`${ids}-what`}
                checked={what === value}
                onChange={() => change(setWhat)(value)}
              />
              {label}
            </label>
          ))}
        </div>
        {absent ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Every lesson on your timetable in these dates had cover.
          </p>
        ) : null}
      </fieldset>

      {absent ? null : (
        <fieldset>
          <legend className="font-semibold">Who</legend>
          <div className="mt-1 flex flex-wrap gap-4">
            {(
              [
                ["school", "The whole school"],
                ["year", "A year"],
                ["groups", "Chosen groups"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${ids}-who`}
                  checked={who === value}
                  onChange={() => change(setWho)(value)}
                />
                {label}
              </label>
            ))}
          </div>
          {who === "year" ? (
            <div className="mt-2 flex items-center gap-2">
              <label htmlFor={`${ids}-year`}>Year</label>
              <select
                id={`${ids}-year`}
                className={field}
                value={chosenYear ?? ""}
                onChange={(e) => change(setYear)(Number(e.target.value))}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    Year {y}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {who === "groups" ? (
            <div className="mt-2 flex flex-wrap gap-4">
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={groupIds.includes(g.id)}
                    onChange={() => change(setGroupIds)(toggle(groupIds, g.id))}
                  />
                  <GroupBadge id={g.id} colour={g.colour} />
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
      )}

      <fieldset>
        <legend className="font-semibold">When</legend>
        <div className="mt-1 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">
            From
            <input
              type="date"
              className={field}
              value={from}
              onChange={(e) => change(setFrom)(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2">
            To
            <input
              type="date"
              className={field}
              value={to}
              onChange={(e) => change(setTo)(e.target.value)}
            />
          </label>
        </div>
        {backwards ? (
          <p className="mt-1 text-danger">
            The last day is before the first day.
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={`${ids}-periods`}
              checked={allDay}
              onChange={() => change(setAllDay)(true)}
            />
            All day
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={`${ids}-periods`}
              checked={!allDay}
              onChange={() => change(setAllDay)(false)}
            />
            Chosen periods
          </label>
        </div>
        {allDay ? null : (
          <div className="mt-2 flex flex-wrap gap-4">
            {PERIODS.map((p) => (
              <label key={p} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={periods.includes(p)}
                  onChange={() => change(setPeriods)(toggle(periods, p))}
                />
                Period {p}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <div>
        <label htmlFor={`${ids}-reason`} className="font-semibold">
          Reason
        </label>
        <input
          id={`${ids}-reason`}
          type="text"
          className={`${field} mt-1 block w-full`}
          maxLength={MAX_REASON}
          aria-describedby={`${ids}-hint`}
          placeholder={absent ? ABSENT : "For example, School photos"}
          value={reason}
          onChange={(e) => change(setReason)(e.target.value)}
        />
        <p id={`${ids}-hint`} className="mt-1 text-sm text-muted-foreground">
          No student names
          {absent ? `. Left empty, it says "${ABSENT}".` : ""}
        </p>
      </div>

      <div>
        <h3 className="font-semibold">
          {absent
            ? "Lessons that would have cover"
            : "Lessons that would be cancelled"}
        </h3>
        {!ready ? (
          <p className="mt-1 text-muted-foreground">
            {absent
              ? "Choose when to see the lessons."
              : "Choose who, when and which periods to see the lessons."}
          </p>
        ) : preview.isError ? (
          <p className="mt-1 text-danger">{preview.error.message}</p>
        ) : !hits ? (
          <p className="mt-1 text-muted-foreground">Looking for lessons...</p>
        ) : hits.length === 0 ? (
          <p className="mt-1">{NO_LESSONS}</p>
        ) : (
          <>
            <p className="mt-1">{lessonsWord(hits.length)}</p>
            {/* tabIndex: a long list scrolls, and the keyboard must be able to reach it. */}
            <ul
              className="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-sm"
              aria-label="The lessons"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be focusable
              tabIndex={0}
            >
              {hits.map((h) => (
                <li key={`${h.groupId}|${h.date}|${h.period}`}>
                  {h.groupId}, period {h.period}, {fullDayWithYear(h.date)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {withPlan ? (
        <PlanPreview
          input={ready ? body("") : null}
          reason={stored}
          absent={absent}
          hits={hits?.length ?? 0}
          disabled={reasonMissing || nothingToCancel}
          onClose={onClose}
          onDone={onDone}
        />
      ) : (
        <>
          {create.isError ? (
            <p role="alert" className="text-danger">
              {create.error.message}
            </p>
          ) : null}
          <div className="flex gap-3">
            <Button
              type="submit"
              variant="primary"
              disabled={
                !plansKnown ||
                !ready ||
                reasonMissing ||
                nothingToCancel ||
                create.isPending
              }
            >
              {absent ? "Record the absence" : "Cancel these lessons"}
            </Button>
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

/**
 * "A lesson was lost": lessons cancelled (the whole school, a year or chosen
 * groups) or her own absence, with cover. Without a plan it saves at once, as
 * in M1b. With a plan it shows what the change would do first, and she
 * records and applies it, records it and decides later, or cancels. An
 * in-page dialog (the browser's own <dialog>, so Tab stays inside it, Escape
 * closes it and focus goes back to the button that opened it).
 */
export function CancelLessonsDialog({
  open,
  today,
  prefill = null,
  onClose,
  onDone,
}: {
  open: boolean;
  today: string;
  /** Opened from a lesson on the board: it starts filled in for that lesson. */
  prefill?: LostLessonPrefill | null;
  onClose: () => void;
  /** After it is stored, with the sentence that says what happened. */
  onDone: (text: string) => void;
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
        A lesson was lost
      </h2>
      {open ? (
        <CancelForm
          today={today}
          prefill={prefill}
          onClose={onClose}
          onDone={onDone}
        />
      ) : null}
    </dialog>
  );
}
