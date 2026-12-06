// Catch-up options for a group that is short before a checkpoint (spec 10.7,
// M3 Task 3.5): condense, homework, hold the others, use a buffer, or wait.
// Each option with a change carries the proposal that change gives on the
// head she accepted, so she can preview it and apply it through the change
// routes. Everything is read from the plan sequenced from today's inputs on
// top of the head (`freshOnHead`), as parity is.
import type { IsoDate } from "./dates.ts";
import { slotDate } from "./history.ts";
import { expandLessons, type LessonId, parseLessonId } from "./lessons.ts";
import { byCheckpointOrder, finalContentIndex } from "./pace.ts";
import { beforeCheckpoint, cycleJitter, parity } from "./parity.ts";
import type {
  Checkpoint,
  HomeworkMode,
  Merge,
  PaceHold,
  PlacementState,
  PlanInputs,
  PlanSnapshot,
} from "./plan.ts";
import { changeLabel, type PlanChange } from "./reflow.ts";
import { freshOnHead, type Proposal, propose } from "./revisions.ts";
import { lessonsFor } from "./scheme.ts";
import type { SlotKey } from "./slots.ts";
import type { Group, GroupId, TimetableVersion } from "./timetable.ts";

export type CatchUpKind =
  | "use-buffer"
  | "hold-others"
  | "condense"
  | "homework"
  | "wait";

export interface CatchUpOption {
  kind: CatchUpKind;
  title: string;
  /** One or two sentences for her: what the option does and what it leaves. */
  detail: string;
  /** The decision she applies through the change routes; null for an option that changes nothing. */
  change: PlanChange | null;
  /** `propose` with the change on the head she accepted; null when `change` is. */
  proposal: Proposal | null;
  /** Lessons the group is short before the checkpoint now. */
  shortBefore: number;
  /** Lessons it is short there with the option (the same as `shortBefore` when nothing changes). */
  shortAfter: number;
  /** The date the group is level again ("wait", "use-buffer"); null otherwise or when it never is. */
  levelAgainOn: IsoDate | null;
}

type Decisions = Extract<PlanChange, { kind: "decisions" }>;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const periodOf = (key: SlotKey) => Number(key.split("|")[2] ?? 0);
const bySlot = (a: SlotKey, b: SlotKey) =>
  cmp(slotDate(a), slotDate(b)) || periodOf(a) - periodOf(b);

/** History that counts as done (as `delivered` reads it). */
const DONE: ReadonlySet<PlacementState> = new Set([
  "declared",
  "assumed",
  "taught",
  "cover",
  "homework",
]);

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** "2026-11-26" as "26 November 2026". */
function dayInWords(date: IsoDate): string {
  const [y, m, d] = date.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`;
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "A", "A and B", "A, B and C". */
function listed(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Distinct lessons the group is short before the checkpoint, in the plan's order. */
function shortOf(
  s: PlanSnapshot,
  groupId: GroupId,
  checkpointId: string,
): LessonId[] {
  const out: LessonId[] = [];
  for (const o of s.overflow)
    if (o.groupId === groupId && o.checkpointId === checkpointId)
      for (const id of o.lessonIds) if (!out.includes(id)) out.push(id);
  return out;
}

/** The inputs with the decisions added, each replacing a stored one with its key, as the API stores them. */
function withDecisions(inputs: PlanInputs, change: Decisions): PlanInputs {
  const merges: Merge[] = change.merges ?? [];
  const homework: HomeworkMode[] = change.homework ?? [];
  const holds: PaceHold[] = change.holds ?? [];
  const mergeIds = new Set(merges.map((m) => m.id));
  const holdIds = new Set(holds.map((h) => h.id));
  const homeworkKey = (h: HomeworkMode) => `${h.groupId}\u0000${h.lessonId}`;
  const homeworkKeys = new Set(homework.map(homeworkKey));
  return {
    ...inputs,
    merges: [...inputs.merges.filter((m) => !mergeIds.has(m.id)), ...merges],
    homework: [
      ...inputs.homework.filter((h) => !homeworkKeys.has(homeworkKey(h))),
      ...homework,
    ],
    holds: [...inputs.holds.filter((h) => !holdIds.has(h.id)), ...holds],
  };
}

/** The date of a checkpoint for one group: its own assessment slot, its revision start, or the checkpoint's date. */
function dateFor(cp: Checkpoint, groupId: GroupId, s: PlanSnapshot): IsoDate {
  if (cp.kind === "assessment") {
    const anchor = s.assessments.find(
      (a) => a.groupId === groupId && a.itemId === cp.itemId,
    );
    if (anchor) return slotDate(anchor.slotKey);
  }
  return cp.perGroupDate?.[groupId] ?? cp.date;
}

/**
 * The lessons due before the checkpoint that the group still has to teach, in
 * order: those planned before it from today on (not pinned, not the second of
 * a merged pair) whose item is due there, then the ones it is short of. An
 * item is due before an assessment when it comes before it in her scheme; at
 * the final content checkpoint every item is; elsewhere only what is short.
 */
function lessonsDue(
  fresh: PlanSnapshot,
  inputs: PlanInputs,
  group: Group,
  cp: Checkpoint,
  final: boolean,
  short: readonly LessonId[],
): LessonId[] {
  const trackItems = inputs.items
    .filter((i) => i.track === group.track)
    .sort((a, b) => a.order - b.order || cmp(a.id, b.id));
  const items = new Set<string>();
  if (final) for (const i of trackItems) items.add(i.id);
  else if (cp.kind === "assessment") {
    const at = trackItems.findIndex((i) => i.id === cp.itemId);
    for (const i of trackItems.slice(0, Math.max(at, 0))) items.add(i.id);
  }
  for (const id of short) {
    const parsed = parseLessonId(id);
    if (parsed.kind === "lesson" || parsed.kind === "extra")
      items.add(parsed.itemId);
  }
  const planned = fresh.placements
    .filter(
      (p): p is typeof p & { slotKey: SlotKey } =>
        p.groupId === group.id &&
        p.state === "planned" &&
        p.slotKey !== null &&
        !p.pinned &&
        p.mergedInto === null &&
        slotDate(p.slotKey) >= fresh.today &&
        beforeCheckpoint(p.slotKey, cp, group.id, fresh),
    )
    .filter((p) => {
      const parsed = parseLessonId(p.lessonId);
      return (
        (parsed.kind === "lesson" || parsed.kind === "extra") &&
        items.has(parsed.itemId)
      );
    })
    .sort((a, b) => bySlot(a.slotKey, b.slotKey));
  const out = planned.map((p) => p.lessonId);
  for (const id of short) if (!out.includes(id)) out.push(id);
  return out;
}

/**
 * The first date in the plan on which the group has taught every lesson in
 * `short` and has taught as many of the course's lessons as each other group
 * of its set, give or take the jitter (counting by the end of each day,
 * history included). Null when no date of the plan does.
 */
function levelDate(
  s: PlanSnapshot,
  inputs: PlanInputs,
  group: Group,
  setIds: readonly GroupId[],
  short: readonly LessonId[],
  jitter: number,
): IsoDate | null {
  const course = new Set(
    expandLessons(inputs.items, [], "", group.track).map((l) => l.id),
  );
  const ours = new Set(setIds);
  const doneBy = (date: IsoDate, groupId: GroupId) =>
    new Set(
      s.placements
        .filter(
          (p) =>
            p.groupId === groupId &&
            (DONE.has(p.state) ||
              (p.state === "planned" &&
                p.slotKey !== null &&
                slotDate(p.slotKey) <= date)),
        )
        .map((p) => p.lessonId),
    );
  const dates = [
    ...new Set(
      s.placements
        .filter((p) => ours.has(p.groupId) && p.slotKey !== null)
        .map((p) => slotDate(p.slotKey ?? ""))
        .filter((d) => d >= s.today),
    ),
  ].sort(cmp);
  for (const date of dates) {
    const mine = doneBy(date, group.id);
    if (!short.every((id) => mine.has(id))) continue;
    const count = (done: Set<LessonId>) =>
      [...done].filter((id) => course.has(id)).length;
    const own = count(mine);
    if (setIds.every((h) => Math.abs(count(doneBy(date, h)) - own) <= jitter))
      return date;
  }
  return null;
}

/**
 * The catch-up options for one group at one checkpoint, in this order:
 * condense, homework, hold-others, use-buffer, wait. For a group `n` lessons
 * short there:
 * - condense: two consecutive lessons of one item (n and n + 1, both due
 *   and still to teach), merged; the latest such pair whose second lesson is at least `n − 1`
 *   lessons before the last lesson due and that both fit before the checkpoint
 *   once merged (tried latest first). Offered when one does.
 * - homework: the last lesson due set as homework.
 * - hold-others: before an assessment that is not the final content
 *   checkpoint, when another group of the set is not short there and the
 *   hold leaves the group less short (a lesson carried short from an earlier
 *   checkpoint cannot be held): a hold from the first lesson the group is
 *   short of, so every group teaches it after the assessment; the detail
 *   names how many spare lessons the others gain.
 * - use-buffer: when the group has buffer lessons between this checkpoint and
 *   the next; no change. The detail says which buffer lessons absorb the
 *   lessons short, and `levelAgainOn` is the date of the last one used (the
 *   next checkpoint's date for one already absorbed, which has no slot);
 *   null when there are fewer buffer lessons than lessons short.
 * - wait: always; `levelAgainOn` is the first date in the plan on which the
 *   group has taught every lesson it was short of and is within the jitter of
 *   every other group of its set. A group alone on its plan (11D) has no
 *   other group: it is then "level with the department's dates".
 * A group that is not short gets only "wait", with no date. A group or
 * checkpoint the plan does not have gets nothing. Each proposal is `propose`
 * with the change on `head`, so it is the plan the apply recomputes.
 */
export function catchUpOptions(args: {
  planId: string;
  baseRevisionId: string | null;
  head: PlanSnapshot;
  inputs: PlanInputs;
  timetable: TimetableVersion;
  groupId: GroupId;
  checkpointId: string;
}): CatchUpOption[] {
  const { head, inputs, timetable, groupId, checkpointId } = args;
  const group = inputs.groups.find(
    (g) => g.id === groupId && g.courseId === inputs.courseId,
  );
  if (!group) return [];
  const fresh = freshOnHead(inputs, head);
  const checkpoints = [...fresh.checkpoints].sort(byCheckpointOrder);
  const k = checkpoints.findIndex((c) => c.id === checkpointId);
  const cp = checkpoints[k];
  if (!cp) return [];
  const final = finalContentIndex(checkpoints);
  const setIds = inputs.groups
    .filter((g) => g.courseId === inputs.courseId && g.track === group.track)
    .map((g) => g.id)
    .sort(cmp);
  const others = setIds.filter((g) => g !== groupId);
  const jitter = cycleJitter(timetable, setIds);
  const short = shortOf(fresh, groupId, cp.id);
  const n = short.length;
  const byId = new Map(inputs.items.map((i) => [i.id, i]));
  const name = (id: LessonId) => {
    const parsed = parseLessonId(id);
    if (parsed.kind === "spare") return "a spare lesson";
    const item = parsed.kind === "other" ? undefined : byId.get(parsed.itemId);
    if (!item || parsed.kind === "other") return id;
    if (parsed.kind === "extra")
      return `${item.title} — extra lesson ${parsed.n}`;
    return `${item.title} ${parsed.n} of ${lessonsFor(item, inputs.overrides, groupId)}`;
  };
  const shortWords = (x: number) =>
    x === 0
      ? `${groupId} is then not short before ${cp.label}.`
      : `${groupId} is then still ${plural(x, "lesson")} short before ${cp.label}.`;

  const level = levelDate(fresh, inputs, group, setIds, short, jitter);
  // a group alone on its plan (11D) is measured against the department's dates (spec 10.6)
  const measure =
    others.length === 0 ? "the department's dates" : "the other groups";
  const wait: CatchUpOption = {
    kind: "wait",
    title: "Wait for the timetable to close the gap",
    detail:
      n === 0
        ? `${groupId} is not short before ${cp.label}: there is nothing to catch up.`
        : level === null
          ? `The plan does not bring ${groupId} level with ${measure} again.`
          : `${groupId} teaches ${listed(short.map(name))} by ${dayInWords(level)}, and is then ${
              jitter === 0
                ? "level with"
                : `within ${plural(jitter, "lesson")} of`
            } ${measure}.`,
    change: null,
    proposal: null,
    shortBefore: n,
    shortAfter: n,
    levelAgainOn: n === 0 ? null : level,
  };
  if (n === 0) return [wait];

  const decide = (
    fields: Omit<Decisions, "kind" | "courseId">,
  ): { change: Decisions; proposal: Proposal; shortAfter: number } => {
    const change: Decisions = {
      kind: "decisions",
      courseId: inputs.courseId,
      ...fields,
    };
    const proposal = propose({
      planId: args.planId,
      baseRevisionId: args.baseRevisionId,
      head,
      inputs: withDecisions(inputs, change),
      label: changeLabel(change),
    });
    return {
      change,
      proposal,
      shortAfter: shortOf(proposal.candidate, groupId, cp.id).length,
    };
  };

  const options: CatchUpOption[] = [];
  const due = lessonsDue(fresh, inputs, group, cp, k === final, short);

  // condense: the latest pair of one item that leaves room for n − 1 more
  const merged = new Set(
    inputs.merges
      .filter((m) => m.groupId === groupId)
      .flatMap((m) => [m.first, m.second]),
  );
  for (let j = due.length - n; j >= 1; j--) {
    const first = due[j - 1];
    const second = due[j];
    if (first === undefined || second === undefined) continue;
    const a = parseLessonId(first);
    const b = parseLessonId(second);
    if (a.kind === "spare" || a.kind === "other") continue;
    if (b.kind === "spare" || b.kind === "other") continue;
    // consecutive lessons of one item: never two around one she pinned
    if (a.kind !== b.kind || a.itemId !== b.itemId || b.n !== a.n + 1) continue;
    if (merged.has(first) || merged.has(second)) continue;
    const tried = decide({
      merges: [{ id: `catch-up:${groupId}:${first}`, groupId, first, second }],
    });
    const candidate = tried.proposal.candidate;
    const pair = candidate.placements.find(
      (p) => p.groupId === groupId && p.lessonId === second,
    );
    const fits =
      pair?.mergedInto === first &&
      pair.slotKey !== null &&
      beforeCheckpoint(pair.slotKey, cp, groupId, candidate);
    if (!fits) continue;
    options.push({
      kind: "condense",
      title: "Condense two lessons into one",
      detail: `${groupId} teaches ${name(first)} and ${name(second)} as one lesson. ${shortWords(tried.shortAfter)}`,
      ...tried,
      shortBefore: n,
      levelAgainOn: null,
    });
    break;
  }

  // homework: the last lesson due
  const last = due.at(-1);
  if (last !== undefined) {
    const tried = decide({ homework: [{ groupId, lessonId: last }] });
    options.push({
      kind: "homework",
      title: "Set one lesson as flipped work or homework",
      detail: `${groupId} does ${name(last)} as flipped work or homework, so it takes no lesson. ${shortWords(tried.shortAfter)}`,
      ...tried,
      shortBefore: n,
      levelAgainOn: null,
    });
  }

  // hold-others: every group teaches the first lesson short after the assessment
  const firstShort = short[0];
  const openOthers = others.filter(
    (h) => shortOf(fresh, h, cp.id).length === 0,
  );
  if (
    firstShort !== undefined &&
    cp.kind === "assessment" &&
    k < final &&
    openOthers.length > 0
  ) {
    const tried = decide({
      holds: [
        {
          id: `catch-up:${cp.id}:${firstShort}`,
          checkpointId: cp.id,
          firstDeferredLessonId: firstShort,
        },
      ],
    });
    // a hold from a lesson carried from an earlier checkpoint changes nothing: offer it only when it helps
    if (tried.shortAfter < n) {
      const slackAt = (s: PlanSnapshot) =>
        parity({ snapshot: s, inputs, timetable, unitOf: () => "" })
          .find((r) => r.groupIds.includes(groupId))
          ?.checkpoints.find((c) => c.checkpoint.id === cp.id)?.slack ?? {};
      const before = slackAt(fresh);
      const after = slackAt(tried.proposal.candidate);
      const gains = openOthers.map((h) => ({
        h,
        gain: Math.max(0, (after[h] ?? 0) - (before[h] ?? 0)),
      }));
      const same = gains.every((x) => x.gain === gains[0]?.gain);
      const gained = gains.every((x) => x.gain === 0)
        ? `${listed(openOthers)} ${openOthers.length === 1 ? "gains" : "gain"} no spare lesson.`
        : same
          ? `${listed(openOthers)} ${openOthers.length === 1 ? "gains" : "each gain"} ${plural(gains[0]?.gain ?? 0, "spare lesson")} before it.`
          : `${listed(gains.map((x) => `${x.h} gains ${plural(x.gain, "spare lesson")}`))} before it.`;
      options.push({
        kind: "hold-others",
        title: "Keep all groups together: teach it after the assessment",
        detail: `Every group teaches ${name(firstShort)}${n > 1 ? " and what follows it" : ""} after ${cp.label}. ${gained}`,
        ...tried,
        shortBefore: n,
        levelAgainOn: null,
      });
    }
  }

  // use-buffer: buffer lessons between this checkpoint and the next take it
  const next = checkpoints[k + 1];
  if (next) {
    const isBuffer = (id: LessonId) => {
      const parsed = parseLessonId(id);
      return (
        (parsed.kind === "lesson" || parsed.kind === "extra") &&
        byId.get(parsed.itemId)?.kind === "buffer"
      );
    };
    const inNext = fresh.placements.filter(
      (p): p is typeof p & { slotKey: SlotKey } =>
        p.groupId === groupId &&
        p.state === "planned" &&
        p.slotKey !== null &&
        isBuffer(p.lessonId) &&
        !beforeCheckpoint(p.slotKey, cp, groupId, fresh) &&
        beforeCheckpoint(p.slotKey, next, groupId, fresh),
    );
    const absorbed = fresh.absorbed.filter(
      (a) => a.groupId === groupId && a.checkpointId === next.id,
    );
    // planned ones in slot order with their date, then the ones already absorbed (no slot)
    const buffers: { lessonId: LessonId; date: IsoDate | null }[] = [
      ...inNext
        .sort((a, b) => bySlot(a.slotKey, b.slotKey))
        .map((p) => ({ lessonId: p.lessonId, date: slotDate(p.slotKey) })),
      ...absorbed.map((a) => ({ lessonId: a.lessonId, date: null })),
    ];
    if (buffers.length > 0) {
      const takes = Math.min(buffers.length, n);
      const used = buffers.slice(0, takes);
      const titles = [
        ...new Set(
          used.map(({ lessonId }) => {
            const parsed = parseLessonId(lessonId);
            return parsed.kind === "lesson" || parsed.kind === "extra"
              ? (byId.get(parsed.itemId)?.title ?? parsed.itemId)
              : lessonId;
          }),
        ),
      ];
      // the date the last buffer lesson it uses is taught; an absorbed one has
      // no slot, so the next checkpoint's date stands in for it
      const lastDate = used.at(-1)?.date ?? null;
      const by = lastDate ?? dateFor(next, groupId, fresh);
      const when =
        lastDate === null
          ? `before ${next.label}`
          : `${takes === 1 ? "on" : "up to"} ${dayInWords(lastDate)}`;
      const subject = `The ${listed(titles)} ${takes === 1 ? "lesson" : "lessons"} ${when}`;
      const verb = takes === 1 ? "absorbs" : "absorb";
      const object =
        takes < n
          ? `${takes} of the ${n} lessons ${groupId} is short of`
          : n === 1
            ? "it"
            : `the ${n} lessons ${groupId} is short of`;
      const level =
        takes < n
          ? "."
          : `; ${groupId} is level again by ${lastDate === null ? dayInWords(by) : "then"}.`;
      options.push({
        kind: "use-buffer",
        title: takes === 1 ? "Use the buffer lesson" : "Use the buffer lessons",
        detail: `${subject} ${verb} ${object}${level}`,
        change: null,
        proposal: null,
        shortBefore: n,
        shortAfter: n,
        levelAgainOn: takes < n ? null : by,
      });
    }
  }

  options.push(wait);
  return options;
}
