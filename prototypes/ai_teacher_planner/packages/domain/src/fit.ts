import { parseLessonId, windowSpareCheckpoint } from "./lessons.ts";
import { finalContentIndex } from "./pace.ts";
import type { PlanInputs } from "./plan.ts";
import { neverPlaced } from "./revisions.ts";
import { sequence } from "./sequence.ts";
import type { GroupId } from "./timetable.ts";

/**
 * Whether one group's scheme fits what it has left, from today. Her numbers
 * stay hers (M2c, contract correction 13): extra lessons are counted apart.
 * - `lessonsLeft`: lessons of her scheme still to teach (not history, not
 *   declared): those planned, plus those never placed. A merged pair is one.
 *   Extra lessons are left out.
 * - `slotsLeft`: slots that can take a lesson: the planned ones (her lessons
 *   and the extras), and window spares up to the final content checkpoint, so
 *   never a revision lesson, a spare lesson after the official exam, or a spare
 *   she edited. An extra sits on what was a spare, so the spread leaves it unchanged.
 * - `extraLessons`: extra lessons planned on a slot (a merged pair is one).
 * - `over`: lessons of her scheme never placed; `fits` is `over === 0`.
 */
export interface GroupFit {
  groupId: GroupId;
  lessonsLeft: number;
  slotsLeft: number;
  fits: boolean;
  over: number;
  extraLessons: number;
}

/**
 * "Does it fit", for each of the course's groups, by group id. It runs
 * `sequence`, so it is the same rule as the plan itself; the API and the
 * scheme screen both call it.
 */
export function fitFor(inputs: PlanInputs): GroupFit[] {
  const snapshot = sequence(inputs);
  const never = neverPlaced(snapshot);
  const final = finalContentIndex(snapshot.checkpoints);
  const lateCheckpoints = new Set(
    snapshot.checkpoints.slice(final + 1).map((c) => c.id),
  );
  const groups = inputs.groups
    .filter((g) => g.courseId === inputs.courseId)
    .map((g) => g.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return groups.map((groupId) => {
    const mine = snapshot.placements.filter(
      (p) =>
        p.groupId === groupId &&
        p.state === "planned" &&
        p.slotKey !== null &&
        p.mergedInto === null,
    );
    const content = mine.filter((p) => !p.lessonId.startsWith("flex:"));
    const extras = content.filter(
      (p) => parseLessonId(p.lessonId).kind === "extra",
    );
    const spare = mine.filter((p) => {
      // only window spares: a spare she edited keeps its slot, so it is never room for content
      const checkpointId = windowSpareCheckpoint(p.lessonId, groupId);
      if (checkpointId === null || lateCheckpoints.has(checkpointId))
        return false;
      // a lesson of her revision block is never room for content
      return p.purpose !== "revision";
    });
    const over = (never[groupId] ?? []).filter(
      (id) => parseLessonId(id).kind !== "extra",
    ).length;
    return {
      groupId,
      lessonsLeft: content.length - extras.length + over,
      slotsLeft: content.length + spare.length,
      fits: over === 0,
      over,
      extraLessons: extras.length,
    };
  });
}
