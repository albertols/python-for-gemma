import type { ExtraReason, Source } from "@planner/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useJob } from "../../api/jobs.ts";
import {
  type ExtraDraftRow,
  invalidateExtraTime,
  useDraftExtraList,
  useLockExtraList,
  useSaveExtraDraft,
  useSaveExtraSettings,
} from "../../api/queries.ts";
import { AiBadge, aiOutline } from "../../components/AiBadge.tsx";
import { ProvenancePopover } from "../../components/ProvenancePopover.tsx";
import { Button } from "../../components/ui/button.tsx";
import { SaveFailure } from "./AssessmentRuleCard.tsx";
import {
  type ExtraTimeRowView,
  type ExtraTimeView,
  lockedOnText,
  NO_LIST_YET,
  NO_POSITIONS,
  NOT_IAL,
  PACK_NOT_LOCKED,
  PRIORITY_LABEL,
  reasonLine,
  rowLine,
  sourceLabel,
  unlistedItems,
} from "./extra-time-model.ts";

const FIELD =
  "rounded-md border border-border bg-background px-2 py-1 text-foreground";
const MAX_NOTE = 200;

const isHttps = (url: string) => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/** A source as a link that opens in a new tab; a page that was not opened says so in its text. */
function SourceLink({ source }: { source: Source }) {
  const text = sourceLabel(source);
  return isHttps(source.url) ? (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer"
      className="text-link underline"
    >
      {text}
    </a>
  ) : (
    <span>{text}</span>
  );
}

/** One reason, in her words or Claude's paraphrase, with the pages it rests on. */
function ReasonItem({ reason }: { reason: ExtraReason }) {
  return (
    <li>
      <span>{reasonLine(reason)}</span>
      {reason.sources.length > 0 ? (
        <span className="text-muted-foreground">
          {" "}
          Sources:{" "}
          {reason.sources.map((s, n) => (
            <span key={s.url}>
              {n > 0 ? ", " : ""}
              <SourceLink source={s} />
            </span>
          ))}
        </span>
      ) : null}
    </li>
  );
}

/** Who a row came from: the AI badge and where it came from, or "Added by you". */
function Origin({
  row,
  timeZone,
}: {
  row: ExtraTimeRowView;
  timeZone: string;
}) {
  const ai = row.provenance.ai;
  if (row.provenance.origin !== "ai" || !ai)
    return <span className="text-muted-foreground">Added by you</span>;
  return (
    <>
      <AiBadge review={ai.review} />
      <ProvenancePopover provenance={row.provenance} timeZone={timeZone} />
    </>
  );
}

function Details({ row }: { row: ExtraTimeRowView }) {
  return (
    <>
      {row.reasons.length > 0 ? (
        <ul className="mt-1 list-disc pl-5">
          {row.reasons.map((r) => (
            <ReasonItem key={`${r.kind}-${r.text}`} reason={r} />
          ))}
        </ul>
      ) : null}
      {row.note ? <p className="mt-1">Your note: {row.note}</p> : null}
    </>
  );
}

const toInput = (r: ExtraTimeRowView): ExtraDraftRow => ({
  itemId: r.itemId,
  priority: r.priority,
  cap: r.cap,
  note: r.note,
});

/** The draft: each row's numbers can change, each row can go, and she can add a chapter of her own. */
function DraftRows({
  courseId,
  rows,
  heading,
  timeZone,
}: {
  courseId: string;
  rows: readonly ExtraTimeRowView[];
  heading: string;
  timeZone: string;
}) {
  const save = useSaveExtraDraft(courseId);
  const base = useId();
  // What she has chosen, shown at once. It is sent as soon as no save is running; a choice
  // made while one runs waits, and the latest wins, so no edit is lost. The controls are
  // never disabled: a disabled select would drop the keyboard focus it has just used.
  const [working, setWorking] = useState<ExtraTimeRowView[] | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const waiting = useRef<ExtraTimeRowView[] | null>(null);
  const running = useRef(false);
  const shown = working ?? rows;
  const flush = () => {
    const next = waiting.current;
    if (next === null) return;
    waiting.current = null;
    running.current = true;
    setState("saving");
    save.mutate(next.map(toInput), {
      onSettled: (_data, error) => {
        running.current = false;
        if (waiting.current !== null) return flush();
        // a refused save shows the stored draft again, with the reasons below
        setWorking(null);
        setState(error ? "idle" : "saved");
      },
    });
  };
  const send = (next: ExtraTimeRowView[]) => {
    setWorking(next);
    waiting.current = next;
    if (!running.current) flush();
  };
  const change = (itemId: string, patch: Partial<ExtraDraftRow>) =>
    send(shown.map((r) => (r.itemId === itemId ? { ...r, ...patch } : r)));
  return (
    <div>
      <h3 className="font-medium">{heading}</h3>
      {shown.length === 0 ? (
        <p className="mt-1 text-muted-foreground">No chapters in the draft.</p>
      ) : (
        <ul aria-label="Draft list" className="mt-2 space-y-2">
          {shown.map((r) => (
            <li
              key={r.itemId}
              aria-label={`Draft row ${r.label}`}
              className={`rounded-lg p-3 ${r.provenance.ai ? aiOutline(r.provenance.ai.review) : "border border-border"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Origin row={r} timeZone={timeZone} />
                <strong>{rowLine(r)}</strong>
              </div>
              <div className="mt-2 flex flex-wrap items-end gap-3">
                <div className="flex flex-col text-sm">
                  <label htmlFor={`${base}-${r.itemId}-priority`}>
                    Priority<span className="sr-only"> for {r.title}</span>
                  </label>
                  <select
                    id={`${base}-${r.itemId}-priority`}
                    value={r.priority}
                    className={FIELD}
                    onChange={(e) =>
                      change(r.itemId, {
                        priority: Number(e.target.value) as 1 | 2 | 3,
                      })
                    }
                  >
                    {([1, 2, 3] as const).map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col text-sm">
                  <label htmlFor={`${base}-${r.itemId}-cap`}>
                    Extra lessons<span className="sr-only"> for {r.title}</span>
                  </label>
                  <select
                    id={`${base}-${r.itemId}-cap`}
                    value={r.cap}
                    className={FIELD}
                    onChange={(e) =>
                      change(r.itemId, { cap: Number(e.target.value) as 1 | 2 })
                    }
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                  </select>
                </div>
                <Button
                  type="button"
                  onClick={() =>
                    send(shown.filter((x) => x.itemId !== r.itemId))
                  }
                >
                  Remove<span className="sr-only"> {r.title}</span>
                </Button>
              </div>
              <Details row={r} />
            </li>
          ))}
        </ul>
      )}
      <p role="status">
        {state === "saving"
          ? "Saving…"
          : state === "saved"
            ? "The draft is saved."
            : ""}
      </p>
      {save.error ? <SaveFailure error={save.error} /> : null}
    </div>
  );
}

/** "Add a chapter": one of the scheme's chapters that is not listed, with a note of her own. */
function AddChapter({
  courseId,
  rows,
  choices,
}: {
  courseId: string;
  rows: readonly ExtraTimeRowView[];
  choices: readonly { id: string; label: string }[];
}) {
  const save = useSaveExtraDraft(courseId);
  const pickId = useId();
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (picked === "") return;
    save.mutate(
      [
        ...rows.map(toInput),
        {
          itemId: picked,
          priority: 2,
          cap: 1,
          note: note.trim() === "" ? null : note.trim(),
        },
      ],
      {
        onSuccess: () => {
          setPicked("");
          setNote("");
        },
      },
    );
  };
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col text-sm">
        <label htmlFor={pickId}>Add a chapter</label>
        <select
          id={pickId}
          value={picked}
          className={FIELD}
          onChange={(e) => setPicked(e.target.value)}
        >
          <option value="">Choose a chapter</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <label className="flex flex-col text-sm">
        Your note
        <input
          type="text"
          value={note}
          maxLength={MAX_NOTE}
          className={`${FIELD} w-64`}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <Button type="submit" disabled={picked === "" || save.isPending}>
        Add to the list
      </Button>
      {save.error ? <SaveFailure error={save.error} /> : null}
    </form>
  );
}

/** The list she locked: read-only. A newer list is made only by a new draft. */
function LockedList({
  rows,
  lockedAt,
  timeZone,
}: {
  rows: readonly ExtraTimeRowView[];
  lockedAt: string;
  timeZone: string;
}) {
  return (
    <div>
      <h3 className="font-medium">Locked list</h3>
      <p className="text-muted-foreground">
        {lockedOnText(lockedAt, timeZone)}
      </p>
      <ul aria-label="Locked list" className="mt-2 space-y-2">
        {rows.map((r) => (
          <li key={r.itemId} className="rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Origin row={r} timeZone={timeZone} />
              <strong>{rowLine(r)}</strong>
            </div>
            <Details row={r} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const asNumber = (text: string): number | null =>
  text.trim() !== "" && Number.isInteger(Number(text)) ? Number(text) : null;

/** Her buffer and the on/off switch. Saving makes the plan out of date. */
function SettingsForm({
  courseId,
  settings,
  saved,
  setSaved,
}: {
  courseId: string;
  settings: { enabled: boolean; buffer: number };
  /** Kept by the card: the form starts afresh when her saved settings come back. */
  saved: boolean;
  setSaved: (saved: boolean) => void;
}) {
  const save = useSaveExtraSettings(courseId);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [buffer, setBuffer] = useState(String(settings.buffer));
  const n = asNumber(buffer);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (n === null) return;
    setSaved(false);
    save.mutate({ enabled, buffer: n }, { onSuccess: () => setSaved(true) });
  };
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-4">
      <label className="flex items-center gap-2">
        Buffer
        <input
          type="number"
          min={0}
          max={20}
          step={1}
          value={buffer}
          className={`${FIELD} w-20`}
          onChange={(e) => {
            setSaved(false);
            setBuffer(e.target.value);
          }}
        />
        spare lessons per group
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setSaved(false);
            setEnabled(e.target.checked);
          }}
        />
        Spread extra time
      </label>
      <Button type="submit" disabled={n === null || save.isPending}>
        Save<span className="sr-only"> extra-time settings</span>
      </Button>
      <p role="status">
        {saved && !save.error ? "The extra-time settings are saved." : ""}
      </p>
      {save.error ? <SaveFailure error={save.error} /> : null}
    </form>
  );
}

/** "Draft the list" (Claude ranks the chapters) with its progress, and "Lock the list" for the draft she is happy with. */
function Actions({
  courseId,
  view,
}: {
  courseId: string;
  view: ExtraTimeView;
}) {
  const qc = useQueryClient();
  const draftAi = useDraftExtraList(courseId);
  const lock = useLockExtraList(courseId);
  const [runId, setRunId] = useState<string | null>(null);
  const job = useJob(runId);
  const asking = draftAi.isPending || (runId !== null && !job.ended);
  // the draft is stored by the job: look again once it has ended
  useEffect(() => {
    if (job.ended) invalidateExtraTime(qc, courseId);
  }, [job.ended, qc, courseId]);
  const failure = job.run?.failure ?? null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={asking || lock.isPending}
          onClick={() =>
            draftAi.mutate(undefined, { onSuccess: (r) => setRunId(r.id) })
          }
        >
          {view.locked || view.draft ? "Draft again" : "Draft the list"}
        </Button>
        {view.draft ? (
          <Button
            type="button"
            variant="primary"
            disabled={asking || lock.isPending}
            onClick={() => lock.mutate()}
          >
            Lock the list
          </Button>
        ) : null}
      </div>
      <div role="status">
        {asking ? (
          <p>Ranking the chapters{job.note ? `: ${job.note}` : "..."}</p>
        ) : failure ? (
          <p className="text-danger">{failure}</p>
        ) : null}
      </div>
      {draftAi.error ? <SaveFailure error={draftAi.error} /> : null}
      {lock.error ? <SaveFailure error={lock.error} /> : null}
    </div>
  );
}

/** The "Needs more time" card: the list of chapters that get spare lessons, her buffer and the switch. */
export function ExtraTimeCard({
  courseId,
  view,
  items,
  chapters,
  packLocked,
  timeZone,
}: {
  courseId: string;
  view: ExtraTimeView;
  items: readonly {
    id: string;
    title: string;
    kind: string;
    track: string;
    packRefs: readonly string[];
  }[];
  /** Pack chapter id to its number, for "C3". */
  chapters: ReadonlyMap<string, string>;
  packLocked: boolean;
  timeZone: string;
}) {
  const id = useId();
  const [saved, setSaved] = useState(false);
  const listed = (view.draft?.rows ?? []).map((r) => r.itemId);
  let body: React.ReactNode;
  if (!view.switchable)
    body = <p className="mt-1 text-muted-foreground">{NOT_IAL}</p>;
  else if (!packLocked)
    body = <p className="mt-1 text-muted-foreground">{PACK_NOT_LOCKED}</p>;
  else {
    const canAdd = view.draft !== null || view.locked === null;
    body = (
      <div className="mt-3 space-y-4">
        {view.draft === null && view.locked === null ? (
          <p className="text-muted-foreground">{NO_LIST_YET}</p>
        ) : null}
        {view.draft ? (
          <DraftRows
            courseId={courseId}
            rows={view.draft.rows}
            heading={view.locked ? "New draft" : "Draft"}
            timeZone={timeZone}
          />
        ) : null}
        {view.draft?.note ? (
          <p className="text-muted-foreground">{view.draft.note}</p>
        ) : null}
        {canAdd ? (
          <AddChapter
            courseId={courseId}
            rows={view.draft?.rows ?? []}
            choices={unlistedItems(items, listed, chapters)}
          />
        ) : null}
        <Actions courseId={courseId} view={view} />
        {view.locked ? (
          <LockedList
            rows={view.locked.rows}
            lockedAt={view.locked.lockedAt}
            timeZone={timeZone}
          />
        ) : null}
        {view.locked && view.spread === null && view.settings.enabled ? (
          <p className="text-muted-foreground">{NO_POSITIONS}</p>
        ) : null}
        <SettingsForm
          // her saved settings replace what she typed once the save has come back
          key={JSON.stringify(view.settings)}
          courseId={courseId}
          settings={view.settings}
          saved={saved}
          setSaved={setSaved}
        />
      </div>
    );
  }
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-border bg-card p-4"
    >
      <h2 id={id} className="text-lg font-semibold">
        Needs more time
      </h2>
      {body}
    </section>
  );
}
