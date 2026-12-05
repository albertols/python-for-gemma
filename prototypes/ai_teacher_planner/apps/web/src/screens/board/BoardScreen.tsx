import { addDays, type Fortnight, isIsoDate, mondayOf } from "@planner/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  useBoardDays,
  useBoardPlacements,
  useBoardSlots,
  useConfig,
  useEvents,
  useFortnights,
  useLastDaysBeforeBreaks,
  useLessonNoteSummary,
  useMoveTargets,
  useTimetable,
} from "../../api/queries.ts";
import { PlanArea, useStrandedSlots } from "../../components/PlanNotices.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import { longDate } from "../../lib/dates.ts";
import { possibleOf } from "../../lib/possible.ts";
import {
  CancelLessonsDialog,
  type LostLessonPrefill,
  OpenLostLesson,
} from "../today/CancelLessonsDialog.tsx";
import {
  boardFor,
  fortnightContaining,
  weekContaining,
  weekFor,
  weeksOf,
  weekToShow,
} from "./board-model.ts";
import { cardsFor, clipKey, declaredFor, withClips } from "./board-plan.ts";
import { DragBoard, type DraggedLesson } from "./dnd-adapter.tsx";
import { ExportMenu } from "./ExportMenu.tsx";
import { FortnightGrid, WeekPanel } from "./FortnightGrid.tsx";
import { GroupFilter } from "./GroupFilter.tsx";
import { groupsParam, parseGroups, toggleGroup } from "./group-filter.ts";
import {
  LessonChangeDialog,
  type LessonChangeRequest,
  OpenLessonChange,
} from "./LessonChangeDialog.tsx";
import {
  DragTargets,
  MoveDialog,
  type MovedLesson,
  type MoveRequest,
  OpenMoveLesson,
} from "./MoveDialog.tsx";
import { PINS_TITLE, PinsPanel } from "./PinsPanel.tsx";

/** The title button of the card holding a lesson of a group, where the focus goes back to. */
const titleStopOf = (groupId: string, lessonId: string) =>
  document.querySelector<HTMLElement>(
    `td[data-group="${CSS.escape(groupId)}"][data-lessons~="${CSS.escape(lessonId)}"] [data-title-stop]`,
  );

/** A fortnight is named by its first Monday (Week 1's, or Week 2's when there is no Week 1). */
const startOf = (f: Fortnight) => f.w1 ?? f.w2 ?? "";
const rangeOf = (f: Fortnight | undefined) =>
  f ? { from: startOf(f), to: addDays(f.w2 ?? f.w1 ?? "", 6) } : null;

/** Shown when no fortnight holds or follows a date (the address or the date field). */
const noFortnightOn = (iso: string) =>
  `There is no fortnight on or after ${longDate(iso)}.`;
const noWeekOn = (iso: string) =>
  `There is no week on or after ${longDate(iso)}.`;
/** What makes the chosen view's button look pressed, besides aria-pressed. */
const PRESSED =
  "aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:ring-2 aria-pressed:ring-foreground";

export function BoardScreen() {
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);
  const config = useConfig();
  const fortnights = useFortnights();
  const timetable = useTimetable();
  const events = useEvents();
  const lastDays = useLastDaysBeforeBreaks();
  const weekView = params.get("view") === "week";

  const list = fortnights.data;
  const asked = params.get("w1");
  // A new address (Back, a pasted link) must not keep an old date-field message.
  const [seenAsked, setSeenAsked] = useState(asked);
  if (seenAsked !== asked) {
    setSeenAsked(asked);
    setNotice(null);
  }
  const askedDate = asked && isIsoDate(asked) ? asked : null;
  const index = useMemo(() => {
    if (!list || list.length === 0) return -1;
    if (askedDate) {
      const named = fortnightContaining(list, askedDate);
      return named ? list.indexOf(named) : -1;
    }
    const today = config.data?.today;
    if (!today) return -1;
    const here = fortnightContaining(list, today);
    return here ? list.indexOf(here) : list.length - 1;
  }, [list, askedDate, config.data?.today]);
  const mondays = useMemo(() => (list ? weeksOf(list) : []), [list]);
  const weekIndex = useMemo(() => {
    if (mondays.length === 0) return -1;
    let monday: string | null;
    if (askedDate) monday = weekContaining(mondays, mondayOf(askedDate));
    else {
      const today = config.data?.today;
      if (!today) return -1;
      monday = weekToShow(mondays, today) ?? mondays.at(-1) ?? null;
    }
    return monday ? mondays.indexOf(monday) : -1;
  }, [mondays, askedDate, config.data?.today]);
  const mondayShown = weekIndex >= 0 ? mondays[weekIndex] : undefined;
  const current = index >= 0 ? list?.[index] : undefined;
  const noFortnight =
    askedDate !== null &&
    list !== undefined &&
    (weekView ? weekIndex : index) < 0
      ? (weekView ? noWeekOn : noFortnightOn)(askedDate)
      : null;
  const message = notice ?? noFortnight;
  const range = weekView
    ? mondayShown
      ? { from: mondayShown, to: addDays(mondayShown, 6) }
      : null
    : rangeOf(current);
  const days = useBoardDays(range?.from ?? null, range?.to ?? null);
  const slots = useBoardSlots(range?.from ?? null, range?.to ?? null);
  const placements = useBoardPlacements(range?.from ?? null, range?.to ?? null);
  const clips = useLessonNoteSummary();
  const stranded = useStrandedSlots();
  // "A lesson was lost" from a lesson's menu: which lesson, and where the focus goes back to
  const [lost, setLost] = useState<LostLessonPrefill | null>(null);
  const lostFrom = useRef<HTMLElement | null>(null);
  const openLost = useCallback(
    (prefill: LostLessonPrefill, returnTo: HTMLElement | null) => {
      lostFrom.current = returnTo;
      setLost(prefill);
    },
    [],
  );
  const closeLost = () => {
    setLost(null);
    if (lostFrom.current?.isConnected) lostFrom.current.focus();
  };
  // "Move to…" from a lesson's menu or its M key; after a move, the lesson to focus in its new place
  const [move, setMove] = useState<MoveRequest | null>(null);
  const moveFrom = useRef<HTMLElement | null>(null);
  const openMove = useMemo(
    () => ({
      today: config.data?.today ?? "",
      open: (request: MoveRequest, returnTo: HTMLElement | null) => {
        moveFrom.current = returnTo;
        setMove(request);
      },
    }),
    [config.data?.today],
  );
  const closeMove = () => {
    // a dragged card may have been rebuilt since it was picked up: look for the lesson's title stop again
    const back =
      moveFrom.current?.isConnected || !move
        ? moveFrom.current
        : titleStopOf(move.groupId, move.lessonId);
    setMove(null);
    back?.focus();
    // not cleared here: the dialog's own "close" event calls this again after the browser has put the focus back where the dialog opened, and the card is the place
  };
  // a card's plan change (merge, split, homework, unpin, a spare lesson's words): which, and where the focus goes back to
  const [change, setChange] = useState<LessonChangeRequest | null>(null);
  const changeFrom = useRef<HTMLElement | null>(null);
  const openChange = useMemo(
    () => ({
      today: config.data?.today ?? "",
      open: (request: LessonChangeRequest, returnTo: HTMLElement | null) => {
        changeFrom.current = returnTo;
        setChange(request);
      },
    }),
    [config.data?.today],
  );
  const closeChange = () => {
    setChange(null);
    if (changeFrom.current?.isConnected) changeFrom.current.focus();
  };
  // the pins panel, and its button for the focus to go back to
  const [pinsOpen, setPinsOpen] = useState(false);
  const pinsButton = useRef<HTMLButtonElement>(null);
  const closePins = () => {
    setPinsOpen(false);
    pinsButton.current?.focus();
  };
  const [moved, setMoved] = useState<MovedLesson | null>(null);
  // a lesson carried by the pointer: the planner is asked where it may go, and the slots show it
  const [carried, setCarried] = useState<DraggedLesson | null>(null);
  const carriedCourse =
    timetable.data?.groups.find((g) => g.id === carried?.groupId)?.courseId ??
    "";
  const carriedTargets = useMoveTargets(
    carriedCourse,
    carried?.groupId ?? "",
    carried?.lessonId ?? "",
    carried !== null && carriedCourse !== "",
  );
  const dragTargets = useMemo(
    () => ({
      lesson: carried,
      targets:
        carried && carriedTargets.data?.lessonId === carried.lessonId
          ? new Map(carriedTargets.data.targets.map((t) => [t.slotKey, t]))
          : null,
      today: config.data?.today ?? "",
    }),
    [carried, carriedTargets.data, config.data?.today],
  );
  const plan = useMemo(() => {
    if (!placements.data) return null;
    const counts = new Map(
      (clips.data?.items ?? [])
        .filter((i) => i.materials > 0)
        .map((i) => [clipKey(i.groupId, i.lessonId), i.materials] as const),
    );
    return {
      cards: withClips(
        cardsFor(
          placements.data.placements,
          placements.data.assessments,
          stranded,
        ),
        counts,
      ),
      declared: declaredFor(placements.data.declared),
    };
  }, [placements.data, clips.data, stranded]);

  // Once the plan shows the lesson in its new slot (the board may first have to move to that week), the focus goes to it.
  // The cell is found by its slot: a spare lesson's id holds the group's name, spaces and all.
  useEffect(() => {
    if (!moved) return;
    const card = plan?.cards.get(moved.slotKey);
    if (!card?.lessonIds.includes(moved.lessonId)) return;
    const [, date = "", period = ""] = moved.slotKey.split("|");
    for (const cell of document.querySelectorAll<HTMLTableCellElement>(
      `td[data-group="${CSS.escape(moved.groupId)}"][data-date="${date}"]`,
    )) {
      // the top period of a double holds the card
      if (cell.dataset.period !== period && cell.rowSpan < 2) continue;
      if (cell.dataset.lessons !== card.lessonIds.join(" ")) continue;
      const stop =
        cell.querySelector<HTMLElement>("[data-title-stop]") ??
        cell.querySelector<HTMLElement>("[data-lesson-menu] button");
      if (!stop) continue;
      stop.focus();
      setMoved(null);
      return;
    }
  });
  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => setMoved(null), 10_000);
    return () => clearTimeout(t);
  }, [moved]);

  const failed = [config, fortnights, timetable, days, slots, events].find(
    (q) => q.isError,
  );
  if (failed?.error) return <ErrorState message={failed.error.message} />;
  if (!list || !timetable.data) return <Loading what="the board" />;
  if (list.length === 0)
    return (
      <section aria-labelledby="board-title">
        <h1 id="board-title" className="text-2xl font-semibold">
          Board
        </h1>
        <div className="mt-6">
          <EmptyState title="No fortnights yet">
            Import the school calendar in{" "}
            <Link to="/setup/calendar" className="text-link underline">
              Setup: Calendar
            </Link>{" "}
            first.
          </EmptyState>
        </div>
      </section>
    );

  /** Move to a date, keeping the filter and the view. */
  const openAt = (w1: string | undefined | null) => {
    if (!w1) return;
    setNotice(null);
    const next = new URLSearchParams(params);
    next.set("w1", w1);
    setParams(next);
  };
  const open = (f: Fortnight | undefined | null) => openAt(f && startOf(f));
  /** The lesson was moved: the board goes to its new week when that is not on screen, then focuses it (the effect above). */
  const onMoved = (m: MovedLesson) => {
    moveFrom.current = null;
    setMove(null);
    const date = m.slotKey.split("|")[1] ?? "";
    if (!range || date < range.from || date > range.to) openAt(date);
    setMoved(m);
  };
  /** A card's change was stored: the focus goes to the lesson where the plan now has it, else back to where the change started. */
  const onChanged = (m: MovedLesson | null) => {
    setChange(null);
    if (m === null) {
      if (changeFrom.current?.isConnected) changeFrom.current.focus();
      return;
    }
    changeFrom.current = null;
    const date = m.slotKey.split("|")[1] ?? "";
    if (!range || date < range.from || date > range.to) openAt(date);
    setMoved(m);
  };
  /** A drop opens the same preview as "Move to…", on the slot it was dropped on. Nothing is stored by the drop. */
  const onDrop = (lesson: DraggedLesson, toSlotKey: string) => {
    const card = [...(plan?.cards.values() ?? [])].find(
      (c) => c.lessonIds[0] === lesson.lessonId,
    );
    const returnTo = document.querySelector<HTMLElement>(
      `td[data-group="${CSS.escape(lesson.groupId)}"][data-lessons~="${CSS.escape(lesson.lessonId)}"] [data-title-stop]`,
    );
    openMove.open(
      {
        groupId: lesson.groupId,
        lessonId: lesson.lessonId,
        title: card?.title ?? "",
        unavailable: null,
        toSlotKey,
      },
      returnTo,
    );
  };
  const setView = (view: "fortnight" | "week") => {
    const next = new URLSearchParams(params);
    if (view === "week") next.set("view", "week");
    else next.delete("view");
    setParams(next);
  };
  const knownGroups = timetable.data.groups.map((g) => g.id);
  const chosen = parseGroups(params.get("groups"), knownGroups);
  const setChosen = (value: ReadonlySet<string> | null) => {
    const next = new URLSearchParams(params);
    const text = groupsParam(value, knownGroups);
    if (text) next.set("groups", text);
    else next.delete("groups");
    setParams(next);
  };
  const options = {
    groups: chosen,
    lastDays: lastDays.data,
    cards: plan?.cards,
    declared: plan?.declared,
  };
  const colours = new Map(
    timetable.data.groups.map((g) => [g.id, g.colour] as const),
  );
  // The board waits for the plan too, so a lesson never shows first without its card.
  const planReady = placements.data !== undefined || placements.isError;
  const ready = !weekView && current && days.data && slots.data && planReady;
  const board = ready
    ? boardFor(
        current,
        days.data,
        slots.data,
        timetable.data.versions,
        possibleOf(events.data, timetable.data.groups),
        options,
      )
    : null;
  const oneWeek =
    weekView && mondayShown && days.data && slots.data && planReady
      ? weekFor(
          mondayShown,
          days.data,
          slots.data,
          timetable.data.versions,
          possibleOf(events.data, timetable.data.groups),
          options,
        )
      : null;

  return (
    <section aria-labelledby="board-title">
      <h1 id="board-title" className="text-2xl font-semibold">
        Board
      </h1>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <fieldset className="m-0 flex min-w-0 gap-1 border-0 p-0">
          <legend className="sr-only">View</legend>
          <Button
            type="button"
            aria-pressed={!weekView}
            className={PRESSED}
            onClick={() => setView("fortnight")}
          >
            Fortnight
          </Button>
          <Button
            type="button"
            aria-pressed={weekView}
            className={PRESSED}
            onClick={() => setView("week")}
          >
            Week
          </Button>
        </fieldset>
        {weekView ? (
          <>
            <Button
              type="button"
              disabled={weekIndex <= 0}
              onClick={() => openAt(mondays[weekIndex - 1])}
            >
              Previous week
            </Button>
            <Button
              type="button"
              disabled={weekIndex < 0 || weekIndex >= mondays.length - 1}
              onClick={() => openAt(mondays[weekIndex + 1])}
            >
              Next week
            </Button>
            <Button
              type="button"
              onClick={() => {
                const today = config.data?.today;
                openAt(
                  (today ? weekToShow(mondays, today) : null) ?? mondays.at(-1),
                );
              }}
            >
              This week
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              disabled={index <= 0}
              onClick={() => open(list[index - 1])}
            >
              Previous fortnight
            </Button>
            <Button
              type="button"
              disabled={index < 0 || index >= list.length - 1}
              onClick={() => open(list[index + 1])}
            >
              Next fortnight
            </Button>
            <Button
              type="button"
              onClick={() => {
                const today = config.data?.today;
                open(today ? fortnightContaining(list, today) : list.at(-1));
              }}
            >
              This fortnight
            </Button>
          </>
        )}
        <label className="flex flex-col text-sm">
          {weekView
            ? "Go to the week with this date"
            : "Go to the fortnight with this date"}
          <input
            type="date"
            className="rounded-md border border-border bg-card px-2 py-1.5 text-card-foreground"
            onChange={(e) => {
              if (!e.target.value) return;
              if (weekView) {
                const found = weekContaining(mondays, mondayOf(e.target.value));
                if (found) openAt(found);
                else setNotice(noWeekOn(e.target.value));
                return;
              }
              const found = fortnightContaining(list, e.target.value);
              if (found) open(found);
              else setNotice(noFortnightOn(e.target.value));
            }}
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-3">
        <ExportMenu
          w1={current ? startOf(current) : null}
          weeks={
            weekView && mondayShown
              ? [mondayShown]
              : [current?.w1, current?.w2].filter((m): m is string => !!m)
          }
          groups={knownGroups}
          firstGroup={chosen?.size === 1 ? ([...chosen][0] ?? null) : null}
        />
        <Button
          ref={pinsButton}
          type="button"
          onClick={() => setPinsOpen(true)}
        >
          {PINS_TITLE}
        </Button>
        <GroupFilter
          groups={timetable.data.groups}
          chosen={chosen}
          onToggle={(id) => setChosen(toggleGroup(chosen, id))}
          onAll={() => setChosen(null)}
        />
      </div>
      {lastDays.isError ? (
        <p className="mt-3 text-sm text-muted-foreground">
          The last days before holidays could not be loaded, so they are not
          marked.
        </p>
      ) : null}
      {message ? (
        <p role="status" className="mt-3 text-muted-foreground">
          {message}
        </p>
      ) : null}
      {placements.isError ? (
        <p className="mt-3 text-sm text-muted-foreground">
          The plan could not be loaded, so the board shows the timetable only.
        </p>
      ) : null}
      <div className="mt-3">
        <PlanArea withUndo />
      </div>
      <div className="mt-6">
        <DragBoard onDrop={onDrop} onDragChange={setCarried}>
          <OpenLostLesson.Provider value={openLost}>
            <OpenMoveLesson.Provider value={openMove}>
              <OpenLessonChange.Provider value={openChange}>
                <DragTargets.Provider value={dragTargets}>
                  {oneWeek ? (
                    <WeekPanel week={oneWeek} colours={colours} />
                  ) : board && current ? (
                    <FortnightGrid
                      w1={board.w1}
                      w2={board.w2}
                      breakBefore={current.breakBefore}
                      colours={colours}
                    />
                  ) : noFortnight ? null : (
                    <Loading what="the fortnight" />
                  )}
                </DragTargets.Provider>
              </OpenLessonChange.Provider>
            </OpenMoveLesson.Provider>
          </OpenLostLesson.Provider>
        </DragBoard>
      </div>
      <MoveDialog request={move} onClose={closeMove} onMoved={onMoved} />
      <LessonChangeDialog
        request={change}
        today={config.data?.today ?? ""}
        onClose={closeChange}
        onDone={onChanged}
      />
      <PinsPanel open={pinsOpen} onClose={closePins} />
      {config.data ? (
        <CancelLessonsDialog
          open={lost !== null}
          today={config.data.today}
          prefill={lost}
          onClose={closeLost}
          onDone={(text) => {
            closeLost();
            setNotice(text);
          }}
        />
      ) : null}
    </section>
  );
}
