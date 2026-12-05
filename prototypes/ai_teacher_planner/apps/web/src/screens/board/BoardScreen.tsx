import {
  addDays,
  type Fortnight,
  isIsoDate,
  mondayOf,
  monthCells,
} from "@planner/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  useBoardDays,
  useBoardPlacements,
  useBoardSlots,
  useConfig,
  useCourses,
  useEvents,
  useFortnights,
  useHomework,
  useItemSpans,
  useLastDaysBeforeBreaks,
  useLessonNoteSummary,
  useMoveTargets,
  useTimetable,
} from "../../api/queries.ts";
import { HomeworkAtSlot } from "../../components/HomeworkCheck.tsx";
import { homeworkByCheckSlot } from "../../components/homework-model.ts";
import { PlanArea, useStrandedSlots } from "../../components/PlanNotices.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "../../components/ui/states.tsx";
import {
  dayMonth,
  fullDayWithYear,
  longDate,
  shortDate,
} from "../../lib/dates.ts";
import { possibleOf } from "../../lib/possible.ts";
import {
  CancelLessonsDialog,
  type LostLessonPrefill,
  OpenLostLesson,
} from "../today/CancelLessonsDialog.tsx";
import {
  AddHomeworkDialog,
  type AddHomeworkRequest,
  OpenAddHomework,
  savedWords,
} from "./AddHomeworkDialog.tsx";
import { BoardNav, type Step } from "./BoardNav.tsx";
import {
  boardFor,
  fortnightContaining,
  weekContaining,
  weekFor,
  weeksOf,
  weekToShow,
} from "./board-model.ts";
import { cardsFor, clipKey, declaredFor, withClips } from "./board-plan.ts";
import { DayPanel } from "./DayView.tsx";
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
  type DrawerRequest,
  LessonDrawer,
  OpenLessonDrawer,
} from "./LessonDrawer.tsx";
import { LessonExpansion } from "./lesson-expansion.ts";
import { MonthPanel, monthName } from "./MonthView.tsx";
import {
  DragTargets,
  MoveDialog,
  type MovedLesson,
  type MoveRequest,
  OpenMoveLesson,
} from "./MoveDialog.tsx";
import { PINS_TITLE, PinsPanel } from "./PinsPanel.tsx";
import { UnitPanel } from "./UnitView.tsx";
import { ViewSwitch } from "./ViewSwitch.tsx";
import {
  type BoardView,
  dayToShow,
  monthBounds,
  monthOf,
  nextWeekday,
  parseView,
  previousWeekday,
  pupilEdges,
  shiftMonth,
} from "./view-model.ts";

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
const noDayOn = (iso: string) =>
  `There is no day on or after ${longDate(iso)}.`;

export function BoardScreen() {
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);
  const config = useConfig();
  const fortnights = useFortnights();
  const timetable = useTimetable();
  const events = useEvents();
  const lastDays = useLastDaysBeforeBreaks();
  const view = parseView(params.get("view"));
  const weekView = view === "week";
  const dayView = view === "day";
  const courses = useCourses();

  const list = fortnights.data;
  const asked = params.get("w1");
  const chosenDay = params.get("day");
  // The day she chose (the date lookup, a day opened), kept in the address so a reload keeps it.
  const selectedDay = chosenDay && isIsoDate(chosenDay) ? chosenDay : null;
  // A new address (Back, a pasted link) must not keep an old date-field message.
  const address = `${asked ?? ""}|${chosenDay ?? ""}`;
  const [seenAsked, setSeenAsked] = useState(address);
  if (seenAsked !== address) {
    setSeenAsked(address);
    setNotice(null);
  }
  // an old link has `w1=` only; a link with only `day=` is read the same way
  const askedDate = asked && isIsoDate(asked) ? asked : selectedDay;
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
  // The day view shows the asked date (a weekend gives the Monday after); with no date, today.
  const dayDate = useMemo(() => {
    const asked = selectedDay ?? askedDate;
    const from = asked ?? config.data?.today;
    const last = mondays.at(-1);
    if (!from || !last) return null;
    return dayToShow(mondays, from) ?? (asked ? null : addDays(last, 4));
  }, [mondays, askedDate, selectedDay, config.data?.today]);
  const mondayShown = weekIndex >= 0 ? mondays[weekIndex] : undefined;
  // the Monday of the week the week and day views draw
  const weekOnShow = dayView
    ? dayDate
      ? mondayOf(dayDate)
      : undefined
    : mondayShown;
  const current = index >= 0 ? list?.[index] : undefined;
  const monthShown = (askedDate ?? config.data?.today ?? "").slice(0, 7);
  const noneFound = weekView
    ? weekIndex < 0
    : dayView
      ? dayDate === null
      : view === "fortnight"
        ? index < 0
        : false;
  const noFortnight =
    askedDate !== null && list !== undefined && noneFound
      ? (weekView ? noWeekOn : dayView ? noDayOn : noFortnightOn)(askedDate)
      : null;
  const message = notice ?? noFortnight;
  const range =
    weekView || dayView
      ? weekOnShow
        ? { from: weekOnShow, to: addDays(weekOnShow, 6) }
        : null
      : view === "month"
        ? monthShown
          ? monthBounds(monthShown)
          : null
        : view === "unit"
          ? null
          : rangeOf(current);
  // the month shows counts of slots; the plan's cards are not read for it
  const planRange = view === "month" ? null : range;
  const days = useBoardDays(range?.from ?? null, range?.to ?? null);
  const slots = useBoardSlots(range?.from ?? null, range?.to ?? null);
  const placements = useBoardPlacements(
    planRange?.from ?? null,
    planRange?.to ?? null,
  );
  // the unit view: the course asked for in the address (`course=`), else the first with a plan
  const withPlan = useMemo(
    () => (courses.data ?? []).filter((c) => c.hasPlan),
    [courses.data],
  );
  const unitCourse =
    withPlan.find((c) => c.id === params.get("course")) ?? withPlan[0];
  const spans = useItemSpans(unitCourse?.id ?? "", view === "unit");
  // the first and the last week of the year, to say where the arrows stop
  const firstMonday = mondays[0] ?? null;
  const lastMonday = mondays.at(-1) ?? null;
  const firstWeek = useBoardDays(
    firstMonday,
    firstMonday ? addDays(firstMonday, 6) : null,
  );
  const lastWeek = useBoardDays(
    lastMonday,
    lastMonday ? addDays(lastMonday, 6) : null,
  );
  const edges = pupilEdges(firstWeek.data, lastWeek.data);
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
  // "Add homework for after this lesson" (B.4): which lesson, and where the focus goes back to
  const [addHomework, setAddHomework] = useState<AddHomeworkRequest | null>(
    null,
  );
  const addHomeworkFrom = useRef<HTMLElement | null>(null);
  const openAddHomework = useMemo(
    () => ({
      open: (request: AddHomeworkRequest, returnTo: HTMLElement | null) => {
        addHomeworkFrom.current = returnTo;
        setAddHomework(request);
      },
    }),
    [],
  );
  const closeAddHomework = () => {
    setAddHomework(null);
    if (addHomeworkFrom.current?.isConnected) addHomeworkFrom.current.focus();
  };
  // homework to check, at the top of the one lesson she checks it in
  const homework = useHomework();
  const homeworkAt = useMemo(
    () => homeworkByCheckSlot(homework.data?.items ?? []),
    [homework.data],
  );
  // the lesson drawer: which card, and where the focus goes back to (the card's title, or its menu)
  const [drawer, setDrawer] = useState<DrawerRequest | null>(null);
  const drawerFrom = useRef<HTMLElement | null>(null);
  const openDrawer = useMemo(
    () => ({
      open: (request: DrawerRequest, returnTo: HTMLElement | null) => {
        drawerFrom.current = returnTo;
        setDrawer(request);
      },
    }),
    [],
  );
  const closeDrawer = () => {
    setDrawer(null);
    if (drawerFrom.current?.isConnected) drawerFrom.current.focus();
  };
  // the lesson opened in place to show its plan and files: one at a time, and a second click closes it
  const [expanded, setExpanded] = useState<string | null>(null);
  const expansion = useMemo(
    () => ({
      expanded,
      toggle: (key: string) => setExpanded((now) => (now === key ? null : key)),
    }),
    [expanded],
  );
  // an action in the drawer is the menu's: the drawer closes and the action's dialog opens, returning to the card
  const drawerAction = (id: Parameters<DrawerRequest["choose"]>[0]) => {
    const from = drawer;
    setDrawer(null);
    from?.choose(id, drawerFrom.current);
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

  // Alt with the left or right arrow steps the board, wherever the focus is except a field or an open dialog
  const arrows = useRef<{ previous: Step; next: Step } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const here = e.target as HTMLElement | null;
      if (
        here?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"]',
        ) ||
        document.querySelector("dialog[open]")
      )
        return;
      const step =
        e.key === "ArrowLeft" ? arrows.current?.previous : arrows.current?.next;
      if (!step) return;
      e.preventDefault();
      if (step.reason === null) step.go();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const failed = [
    config,
    fortnights,
    timetable,
    days,
    slots,
    events,
    ...(view === "unit" ? [courses] : []),
  ].find((q) => q.isError);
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
  const openAt = (w1: string | undefined | null, day?: string) => {
    if (!w1) return;
    setNotice(null);
    const next = new URLSearchParams(params);
    next.set("w1", w1);
    // moving on leaves the chosen day behind, unless the move is to a day
    if (day) next.set("day", day);
    else next.delete("day");
    setParams(next);
  };
  /** One day in the Day view, chosen: the double-click, the date lookup and a day of the month. */
  const dayAddress = (date: string) => {
    const next = new URLSearchParams(params);
    next.set("view", "day");
    next.set("w1", date);
    next.set("day", date);
    next.delete("course");
    return next;
  };
  const openDay = (date: string) => {
    setNotice(null);
    setParams(dayAddress(date));
  };
  const lookUp = (value: string) => {
    const found = dayToShow(mondays, value);
    if (found) openDay(found);
    else setNotice(noDayOn(value));
  };
  const open = (f: Fortnight | undefined | null) => openAt(f && startOf(f));
  /** Whether the lesson of that day is on screen: the day view shows one day, the others a range. */
  const showsDate = (date: string) =>
    dayView
      ? date === dayDate
      : range !== null && date >= range.from && date <= range.to;
  /** The lesson was moved: the board goes to its new week when that is not on screen, then focuses it (the effect above). */
  const onMoved = (m: MovedLesson) => {
    moveFrom.current = null;
    setMove(null);
    const date = m.slotKey.split("|")[1] ?? "";
    if (!showsDate(date)) openAt(date);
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
    if (!showsDate(date)) openAt(date);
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
  const setView = (chosenView: BoardView) => {
    const next = new URLSearchParams(params);
    if (chosenView === "fortnight") next.delete("view");
    else next.set("view", chosenView);
    // the course belongs to the unit view only
    if (chosenView !== "unit") next.delete("course");
    setNotice(null);
    setParams(next);
  };
  const setCourse = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("course", id);
    setParams(next);
  };
  /** A day of the month view opens in the day view, keeping the filter. */
  const dayHref = (date: string) => `/board?${dayAddress(date).toString()}`;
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
  const ready =
    view === "fortnight" && current && days.data && slots.data && planReady;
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
    (weekView || dayView) && weekOnShow && days.data && slots.data && planReady
      ? weekFor(
          weekOnShow,
          days.data,
          slots.data,
          timetable.data.versions,
          possibleOf(events.data, timetable.data.groups),
          options,
        )
      : null;

  const month =
    view === "month" && monthShown && days.data && slots.data
      ? monthCells(monthShown, days.data, slots.data)
      : null;
  const firstMonth = monthOf(
    startOf(list[0] ?? { w1: null, w2: null, breakBefore: false }),
  );
  const lastFortnight = list.at(-1);
  const lastMonth = monthOf(rangeOf(lastFortnight)?.to ?? "");
  const today = config.data?.today;

  const before = edges.first
    ? `Nothing before ${dayMonth(edges.first)}`
    : "Nothing before the start of the year";
  const after = edges.last
    ? `Nothing after ${dayMonth(edges.last)}`
    : "Nothing after the end of the year";
  const stop = (name: string, go: () => void, reason: string | null): Step => ({
    name,
    go,
    reason,
  });
  const nav = (() => {
    if (view === "unit") return null;
    if (view === "day") {
      const earlier = dayDate ? previousWeekday(mondays, dayDate) : null;
      const later = dayDate ? nextWeekday(mondays, dayDate) : null;
      const atStart =
        !earlier || (edges.first && dayDate && dayDate <= edges.first);
      const atEnd = !later || (edges.last && dayDate && dayDate >= edges.last);
      return {
        label: dayDate ? fullDayWithYear(dayDate) : "",
        previous: stop(
          "Previous day",
          () => openAt(earlier, earlier ?? undefined),
          atStart ? before : null,
        ),
        next: stop(
          "Next day",
          () => openAt(later, later ?? undefined),
          atEnd ? after : null,
        ),
        back: {
          name: "Today",
          go: () => {
            const here = today ? dayToShow(mondays, today) : null;
            openAt(here, here ?? undefined);
          },
        },
      };
    }
    if (view === "week")
      return {
        label: weekOnShow ? `Week of ${longDate(weekOnShow)}` : "",
        previous: stop(
          "Previous week",
          () => openAt(mondays[weekIndex - 1]),
          weekIndex <= 0 ? before : null,
        ),
        next: stop(
          "Next week",
          () => openAt(mondays[weekIndex + 1]),
          weekIndex < 0 || weekIndex >= mondays.length - 1 ? after : null,
        ),
        back: {
          name: "This week",
          go: () =>
            openAt(
              (today ? weekToShow(mondays, today) : null) ?? mondays.at(-1),
            ),
        },
      };
    if (view === "month")
      return {
        label: monthShown ? monthName(monthShown) : "",
        previous: stop(
          "Previous month",
          () => openAt(`${shiftMonth(monthShown, -1)}-01`),
          !monthShown || monthShown <= firstMonth ? before : null,
        ),
        next: stop(
          "Next month",
          () => openAt(`${shiftMonth(monthShown, 1)}-01`),
          !monthShown || monthShown >= lastMonth ? after : null,
        ),
        back: { name: "This month", go: () => openAt(today) },
      };
    const from = current ? startOf(current) : "";
    const to = rangeOf(current)?.to ?? "";
    return {
      label: from && to ? `${shortDate(from)} to ${shortDate(to)}` : "",
      previous: stop(
        "Previous fortnight",
        () => open(list[index - 1]),
        index <= 0 ? before : null,
      ),
      next: stop(
        "Next fortnight",
        () => open(list[index + 1]),
        index < 0 || index >= list.length - 1 ? after : null,
      ),
      back: {
        name: "This fortnight",
        go: () => open(today ? fortnightContaining(list, today) : list.at(-1)),
      },
    };
  })();
  arrows.current = nav ? { previous: nav.previous, next: nav.next } : null;

  return (
    <section aria-labelledby="board-title">
      <h1 id="board-title" className="text-2xl font-semibold">
        Board
      </h1>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <ViewSwitch view={view} onChange={setView} />
        {view === "unit" ? (
          <label className="flex flex-col text-sm">
            Course
            <select
              value={unitCourse?.id ?? ""}
              onChange={(e) => setCourse(e.target.value)}
              className="rounded-md border border-border bg-card px-2 py-1.5 text-card-foreground"
            >
              {withPlan.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            {nav ? (
              <BoardNav
                label={nav.label}
                previous={nav.previous}
                next={nav.next}
                back={nav.back}
              />
            ) : null}
            <label className="flex flex-col text-sm">
              Go to the day with this date
              <input
                type="date"
                className="rounded-md border border-border bg-card px-2 py-1.5 text-card-foreground"
                onChange={(e) => {
                  if (e.target.value) lookUp(e.target.value);
                }}
              />
            </label>
          </>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-3">
        {view === "month" || view === "unit" ? null : (
          <ExportMenu
            w1={current ? startOf(current) : null}
            weeks={
              (weekView || dayView) && weekOnShow
                ? [weekOnShow]
                : [current?.w1, current?.w2].filter((m): m is string => !!m)
            }
            groups={knownGroups}
            firstGroup={chosen?.size === 1 ? ([...chosen][0] ?? null) : null}
          />
        )}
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
                <OpenLessonDrawer.Provider value={openDrawer}>
                  <OpenAddHomework.Provider value={openAddHomework}>
                    <HomeworkAtSlot.Provider value={homeworkAt}>
                      <LessonExpansion.Provider value={expansion}>
                        <DragTargets.Provider value={dragTargets}>
                          {view === "unit" ? (
                            spans.data && unitCourse ? (
                              <UnitPanel
                                courseTitle={unitCourse.title}
                                data={spans.data}
                                groups={chosen}
                                colours={colours}
                              />
                            ) : spans.isError ? (
                              <p
                                role="status"
                                className="text-muted-foreground"
                              >
                                {spans.error.message}
                              </p>
                            ) : withPlan.length === 0 && courses.data ? (
                              <EmptyState title="No plan yet">
                                A course appears here once its plan is accepted.
                              </EmptyState>
                            ) : (
                              <Loading what="the unit" />
                            )
                          ) : view === "month" ? (
                            month && today ? (
                              <MonthPanel
                                month={monthShown}
                                cells={month}
                                groups={chosen}
                                colours={colours}
                                today={today}
                                dayHref={dayHref}
                                selected={selectedDay}
                              />
                            ) : (
                              <Loading what={`${monthName(monthShown)}`} />
                            )
                          ) : oneWeek && dayView && dayDate ? (
                            <DayPanel
                              week={oneWeek}
                              date={dayDate}
                              colours={colours}
                            />
                          ) : oneWeek ? (
                            <WeekPanel
                              week={oneWeek}
                              colours={colours}
                              selected={selectedDay}
                              onOpenDay={openDay}
                            />
                          ) : board && current ? (
                            <FortnightGrid
                              w1={board.w1}
                              w2={board.w2}
                              breakBefore={current.breakBefore}
                              colours={colours}
                              selected={selectedDay}
                              onOpenDay={openDay}
                            />
                          ) : noFortnight ? null : (
                            <Loading what="the fortnight" />
                          )}
                        </DragTargets.Provider>
                      </LessonExpansion.Provider>
                    </HomeworkAtSlot.Provider>
                  </OpenAddHomework.Provider>
                </OpenLessonDrawer.Provider>
              </OpenLessonChange.Provider>
            </OpenMoveLesson.Provider>
          </OpenLostLesson.Provider>
        </DragBoard>
      </div>
      <LessonDrawer
        request={drawer}
        onClose={closeDrawer}
        onAction={drawerAction}
      />
      <MoveDialog request={move} onClose={closeMove} onMoved={onMoved} />
      <AddHomeworkDialog
        request={addHomework}
        onClose={closeAddHomework}
        onSaved={(h) => {
          closeAddHomework();
          setNotice(savedWords(h));
        }}
      />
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
