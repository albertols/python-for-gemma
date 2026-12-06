// Parity for parallel groups (spec 10.7, M3 Task 3.4): slack before each
// checkpoint, the timetable's jitter, the gap today and the teacher-led
// lessons missed per unit. One group can be measured against the
// department's assessment dates instead (spec 10.6, 11D, M6 Task 6.2). Read
// from a plan snapshot: nothing here re-runs the pace line.
import type { WeekLabel } from "./calendar.ts";
import { teacherLedMissed as missedByGroup } from "./disruptions.ts";
import { delivered, slotDate } from "./history.ts";
import {
  expandLessons,
  type LessonId,
  parseLessonId,
  windowSpareCheckpoint,
} from "./lessons.ts";
import { byCheckpointOrder } from "./pace.ts";
import {
  type Checkpoint,
  draftsOf,
  editedSpareId,
  type Placement,
  type PlanInputs,
  type PlanSnapshot,
} from "./plan.ts";
import type { SlotKey } from "./slots.ts";
import type { GroupId, TimetableVersion } from "./timetable.ts";

/** One checkpoint, for each group of a pace set (every group has an entry). */
export interface CheckpointParity {
  checkpoint: Checkpoint;
  /** Minus the lessons the group is short; when it is not short, its spare lessons in the window. */
  slack: Record<GroupId, number>;
  /** What was due before the checkpoint and does not fit (the plan's overflow there). */
  lessonsShort: Record<GroupId, LessonId[]>;
}

/** Parity of one pace set: the groups of a course that share a track. */
export interface ParityReport {
  /**
   * What the groups are measured against: each other (`groups`), or, for a
   * group that is alone on its plan, the department's assessment dates
   * (`department`: 11D, whose colleagues' classes act as a virtual group).
   */
  against: "groups" | "department";
  /** In id order; two or more, or the one group measured against the department. */
  groupIds: GroupId[];
  /** The largest gap an undisrupted fortnight of the timetable produces (`cycleJitter`); 0 against the department. */
  jitter: number;
  /**
   * One entry per checkpoint of the plan, in checkpoint order. Against the
   * department, only the dated assessments of the group's track.
   */
  checkpoints: CheckpointParity[];
  /**
   * The group furthest on and the one furthest behind in the course's own
   * lesson order, counting delivered lessons; `beyondJitter` when the gap is
   * larger than the jitter. Null when every group has delivered as many,
   * and always against the department.
   */
  gapToday: {
    ahead: GroupId;
    behind: GroupId;
    lessons: number;
    beyondJitter: boolean;
  } | null;
  /** `teacherLedMissed` counted per unit, by group then unit; only counts above 0. */
  teacherLedMissed: { groupId: GroupId; unit: string; lessons: number }[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const WEEKS: readonly WeekLabel[] = ["W1", "W2"];

/**
 * The timetable's jitter for these groups: the largest difference in lessons
 * taught between any two of them at the end of any day of one undisrupted
 * fortnight, all starting level. Measured from both week labels (a fortnight
 * can start in Week 1 or Week 2) and the larger is kept. 0 for fewer than two
 * groups.
 */
export function cycleJitter(
  timetable: TimetableVersion,
  groupIds: readonly GroupId[],
): number {
  const ids = [...new Set(groupIds)];
  if (ids.length < 2) return 0;
  let worst = 0;
  for (const start of WEEKS) {
    const order = start === "W1" ? WEEKS : [...WEEKS].reverse();
    const taught = new Map<GroupId, number>(ids.map((g) => [g, 0]));
    for (const week of order)
      for (let weekday = 1; weekday <= 7; weekday++) {
        for (const e of timetable.entries)
          if (e.week === week && e.weekday === weekday && taught.has(e.groupId))
            taught.set(e.groupId, (taught.get(e.groupId) ?? 0) + 1);
        const counts = [...taught.values()];
        worst = Math.max(worst, Math.max(...counts) - Math.min(...counts));
      }
  }
  return worst;
}

/** Slot order read from two keys of one group: date, then period. */
const byDateAndPeriod = (a: SlotKey, b: SlotKey) =>
  cmp(slotDate(a), slotDate(b)) ||
  Number(a.split("|")[2] ?? 0) - Number(b.split("|")[2] ?? 0);

/**
 * Whether a group's slot comes before the checkpoint for that group: before
 * the slot of the group's assessment (its date when the group has none),
 * on or before a block's last day, before the group's first revision lesson,
 * or before an exam's day. The same boundaries the sequencer's windows use.
 */
export function beforeCheckpoint(
  slotKey: SlotKey,
  cp: Checkpoint,
  groupId: GroupId,
  snapshot: PlanSnapshot,
): boolean {
  const date = slotDate(slotKey);
  switch (cp.kind) {
    case "assessment": {
      const anchor = snapshot.assessments.find(
        (a) => a.groupId === groupId && a.itemId === cp.itemId,
      );
      return anchor
        ? byDateAndPeriod(slotKey, anchor.slotKey) < 0
        : date < cp.date;
    }
    case "block-end":
      return date <= cp.date;
    case "revision":
      return date < (cp.perGroupDate?.[groupId] ?? cp.date);
    case "exam":
      return date < cp.date;
  }
}

/**
 * The checkpoint whose window holds a planned spare lesson of the group: the
 * checkpoint in its id for a window spare (never a lesson of the revision
 * block), and for a spare she edited (`flex:${slotKey}`) the first checkpoint
 * its slot comes before. Null for anything else.
 */
function spareWindow(
  p: Placement,
  checkpoints: readonly Checkpoint[],
  snapshot: PlanSnapshot,
): string | null {
  if (p.state !== "planned" || p.slotKey === null) return null;
  if (p.purpose === "revision") return null;
  const window = windowSpareCheckpoint(p.lessonId, p.groupId);
  if (window !== null) return window;
  if (p.lessonId !== editedSpareId(p.slotKey)) return null;
  const slotKey = p.slotKey;
  return (
    checkpoints.find((cp) => beforeCheckpoint(slotKey, cp, p.groupId, snapshot))
      ?.id ?? null
  );
}

/** Her cover slots marked "lost": the sequencer treats them as cancelled. */
function lostSlots(inputs: PlanInputs): Set<SlotKey> {
  const cover = new Set(
    inputs.slots.filter((s) => s.status === "cover").map((s) => s.key),
  );
  return new Set(
    inputs.coverChoices
      .filter((c) => c.choice === "lost" && cover.has(c.slotKey))
      .map((c) => c.slotKey),
  );
}

/**
 * Slack before one dated assessment for a group alone on its plan (spec
 * 10.6, pre-flight finding 3): the group's usable (open or cover) slots from
 * today before the checkpoint, less those an assessment or a draft takes
 * whole and those already behind her today, minus the lessons due before it
 * that the group has still to teach. Due: the lessons (not the extras) of the
 * items before the assessment in her scheme order, for the group's track and
 * count. Not still to teach: delivered, absorbed buffer lessons, the second
 * lesson of a merged pair (it shares its first's slot) and lessons her pace
 * hold defers at this checkpoint.
 */
function slackAgainstDepartment(
  cp: Checkpoint,
  groupId: GroupId,
  track: "core" | "hl",
  snapshot: PlanSnapshot,
  inputs: PlanInputs,
): number {
  const today = snapshot.today;
  const before = (key: SlotKey) =>
    slotDate(key) >= today && beforeCheckpoint(key, cp, groupId, snapshot);
  const lost = lostSlots(inputs);
  const taken = new Set<SlotKey>([
    ...snapshot.assessments
      .filter((a) => a.groupId === groupId && a.slotUse === "whole")
      .map((a) => a.slotKey),
    ...draftsOf(snapshot)
      .filter((d) => d.groupId === groupId && d.slotUse === "whole")
      .map((d) => d.slotKey),
    ...snapshot.placements
      .filter(
        (p): p is Placement & { slotKey: SlotKey } =>
          p.groupId === groupId && p.slotKey !== null && p.state !== "planned",
      )
      .map((p) => p.slotKey),
  ]);
  const slots = inputs.slots.filter(
    (s) =>
      s.groupId === groupId &&
      (s.status === "open" || s.status === "cover") &&
      !lost.has(s.key) &&
      !taken.has(s.key) &&
      before(s.key),
  ).length;

  const trackItems = inputs.items
    .filter((i) => i.track === track)
    .sort((a, b) => a.order - b.order || cmp(a.id, b.id));
  const at = trackItems.findIndex((i) => i.id === cp.itemId);
  const dueItems = new Set(
    trackItems.slice(0, Math.max(at, 0)).map((i) => i.id),
  );
  const lessons = expandLessons(inputs.items, inputs.overrides, groupId, track);
  const held = new Set<LessonId>();
  for (const h of inputs.holds) {
    if (h.checkpointId !== cp.id) continue;
    const from = lessons.findIndex((l) => l.id === h.firstDeferredLessonId);
    if (from >= 0) for (const l of lessons.slice(from)) held.add(l.id);
  }
  const done = delivered(snapshot, groupId);
  const notTaking = new Set<LessonId>([
    ...snapshot.absorbed
      .filter((a) => a.groupId === groupId)
      .map((a) => a.lessonId),
    ...snapshot.placements
      .filter((p) => p.groupId === groupId && p.mergedInto !== null)
      .map((p) => p.lessonId),
  ]);
  const toTeach = lessons.filter(
    (l) =>
      dueItems.has(l.itemId) &&
      !done.has(l.id) &&
      !notTaking.has(l.id) &&
      !held.has(l.id),
  ).length;
  return slots - toTeach;
}

/** `teacherLedMissed` counted per unit, by group then unit; only counts above 0. */
function missedPerUnit(
  groupIds: readonly GroupId[],
  missed: Record<GroupId, LessonId[]>,
  unitOf: (itemId: string) => string,
): ParityReport["teacherLedMissed"] {
  const perUnit: ParityReport["teacherLedMissed"] = [];
  for (const g of groupIds) {
    const counts = new Map<string, number>();
    for (const id of missed[g] ?? []) {
      const parsed = parseLessonId(id);
      if (parsed.kind !== "lesson" && parsed.kind !== "extra") continue;
      const unit = unitOf(parsed.itemId);
      counts.set(unit, (counts.get(unit) ?? 0) + 1);
    }
    for (const unit of [...counts.keys()].sort(cmp))
      perUnit.push({ groupId: g, unit, lessons: counts.get(unit) ?? 0 });
  }
  return perUnit;
}

/**
 * Parity for each pace set of two or more groups (the course's groups that
 * share a track), in track order (core, then HL). `snapshot` should be the
 * plan sequenced from today's inputs on top of the head, so a disruption she
 * has recorded but not yet re-planned is counted.
 *
 * - Slack: minus the group's lessons short there; when it is not short, its
 *   spare lessons in the window (window spares, and spares she edited dated in
 *   it). Spares she edited in a window where the group is short do not offset
 *   it. Brought-forward lessons, extra lessons and the revision block are not slack.
 * - Gap today: delivered lessons (`delivered`) that are in the course's own
 *   lesson list for the track (no overrides, no extras).
 * - Teacher-led lessons missed: `teacherLedMissed`, by `unitOf` each lesson's item.
 *
 * With `againstDepartment` (the API passes it for an IGCSE course), a pace set
 * of one group gets a report too, `against: "department"`: its checkpoints are
 * the dated assessments of its track only, its jitter 0 and its gap today
 * null. Its slack is `slackAgainstDepartment`, so a positive number is her
 * cushion before the department's date; when the group is short it is minus
 * the lessons short, as for groups. Without it, one group has no report.
 */
export function parity(args: {
  snapshot: PlanSnapshot;
  inputs: PlanInputs;
  timetable: TimetableVersion;
  unitOf: (itemId: string) => string;
  againstDepartment?: boolean;
}): ParityReport[] {
  const { snapshot, inputs, timetable, unitOf } = args;
  const groups = inputs.groups
    .filter((g) => g.courseId === inputs.courseId)
    .sort((a, b) => cmp(a.id, b.id));
  const checkpoints = [...snapshot.checkpoints].sort(byCheckpointOrder);
  const missed = missedByGroup(snapshot);
  const shortOf = (g: GroupId, checkpointId: string) =>
    snapshot.overflow
      .filter((o) => o.groupId === g && o.checkpointId === checkpointId)
      .flatMap((o) => o.lessonIds);

  const reports: ParityReport[] = [];
  for (const track of ["core", "hl"] as const) {
    const groupIds = groups.filter((g) => g.track === track).map((g) => g.id);
    const [alone] = groupIds;
    if (
      groupIds.length === 1 &&
      alone !== undefined &&
      args.againstDepartment === true
    ) {
      const trackOf = new Map(inputs.items.map((i) => [i.id, i.track]));
      const dated = checkpoints.filter(
        (c) =>
          c.kind === "assessment" &&
          c.itemId !== null &&
          trackOf.get(c.itemId) === track,
      );
      reports.push({
        against: "department",
        groupIds: [alone],
        jitter: 0,
        checkpoints: dated.map((checkpoint): CheckpointParity => {
          const short = shortOf(alone, checkpoint.id);
          return {
            checkpoint,
            slack: {
              [alone]:
                short.length > 0
                  ? -short.length
                  : slackAgainstDepartment(
                      checkpoint,
                      alone,
                      track,
                      snapshot,
                      inputs,
                    ),
            },
            lessonsShort: { [alone]: short },
          };
        }),
        gapToday: null,
        teacherLedMissed: missedPerUnit([alone], missed, unitOf),
      });
      continue;
    }
    if (groupIds.length < 2) continue;
    const ours = new Set(groupIds);
    const jitter = cycleJitter(timetable, groupIds);

    const spares = new Map<string, number>();
    for (const p of snapshot.placements) {
      if (!ours.has(p.groupId)) continue;
      const window = spareWindow(p, checkpoints, snapshot);
      if (window === null) continue;
      const key = `${window}\u0000${p.groupId}`;
      spares.set(key, (spares.get(key) ?? 0) + 1);
    }
    const perCheckpoint = checkpoints.map((checkpoint): CheckpointParity => {
      const slack: Record<GroupId, number> = {};
      const lessonsShort: Record<GroupId, LessonId[]> = {};
      for (const g of groupIds) {
        const short = shortOf(g, checkpoint.id);
        lessonsShort[g] = short;
        // a short group's slack is minus what it is short, whatever spares she edited there
        slack[g] =
          short.length > 0
            ? -short.length
            : (spares.get(`${checkpoint.id}\u0000${g}`) ?? 0);
      }
      return { checkpoint, slack, lessonsShort };
    });

    const course = new Set(
      expandLessons(inputs.items, [], "", track).map((l) => l.id),
    );
    const progress = groupIds.map((g) => ({
      g,
      done: [...delivered(snapshot, g)].filter((id) => course.has(id)).length,
    }));
    const most = Math.max(...progress.map((p) => p.done));
    const least = Math.min(...progress.map((p) => p.done));
    const ahead = progress.find((p) => p.done === most)?.g;
    const behind = progress.find((p) => p.done === least)?.g;
    const gapToday =
      most > least && ahead !== undefined && behind !== undefined
        ? {
            ahead,
            behind,
            lessons: most - least,
            beyondJitter: most - least > jitter,
          }
        : null;

    reports.push({
      against: "groups",
      groupIds,
      jitter,
      checkpoints: perCheckpoint,
      gapToday,
      teacherLedMissed: missedPerUnit(groupIds, missed, unitOf),
    });
  }
  return reports;
}
