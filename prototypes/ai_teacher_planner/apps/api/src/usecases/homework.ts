import {
  type Homework,
  type HomeworkDue,
  type HomeworkReminder,
  homeworkTextIssue,
  type IsoDate,
  parseLessonId,
  resolveHomework,
} from "@planner/domain";
import { ApiError } from "../errors.ts";
import type { Repos } from "../repos/ports.ts";
import { placementsIn } from "./placements.ts";
import { loadPlanning } from "./planning.ts";

/** One homework as the browser gets it: as stored, with the lesson it was set in, the lesson she checks it in, and its status today. */
export type HomeworkView = Homework & Omit<HomeworkReminder, "homework">;

const FIRST = "0000-01-01";
const LAST = "9999-12-31";

const viewOf = (r: HomeworkReminder): HomeworkView => ({
  ...r.homework,
  setIn: r.setIn,
  checkIn: r.checkIn,
  status: r.status,
});

/**
 * Resolves homework against the plans' heads as the board shows them (her
 * logged outcomes first, so a lesson she logged as taught under cover is
 * skipped) and the slots with every disruption applied.
 */
function resolved(
  repos: Repos,
  homework: readonly Homework[],
  today: IsoDate,
): HomeworkView[] {
  if (homework.length === 0) return [];
  const { slots } = loadPlanning(repos);
  const { placements } = placementsIn(repos, FIRST, LAST, today);
  return resolveHomework({ homework, placements, slots, today }).map(viewOf);
}

export function listHomework(repos: Repos, today: IsoDate): HomeworkView[] {
  return resolved(repos, repos.homework.list(), today);
}

function one(repos: Repos, h: Homework, today: IsoDate): HomeworkView {
  const [view] = resolved(repos, [h], today);
  if (!view) throw new Error("resolveHomework gives one reminder each");
  return view;
}

/**
 * Homework goes on a lesson from her scheme (or an extra lesson of it): a
 * spare lesson's id changes when the plan changes, so it is refused, as is an
 * id that is not a lesson's and a group that does not exist. The course is
 * the group's, never taken from the request. The id and the time come from
 * here (the API), not from the domain.
 */
export function addHomework(
  repos: Repos,
  input: { groupId: string; lessonId: string; text: string; due: HomeworkDue },
  now: Date,
  today: IsoDate,
): HomeworkView {
  const issue = homeworkTextIssue(input.text);
  if (issue) throw new ApiError(422, "invalid-homework", issue);
  const kind = parseLessonId(input.lessonId).kind;
  if (kind === "spare")
    throw new ApiError(
      422,
      "spare-lesson",
      "Homework goes on a lesson from your scheme of work: a spare lesson can change when the plan changes.",
    );
  if (kind === "other")
    throw new ApiError(
      422,
      "invalid-lesson",
      "That is not the id of a lesson from the scheme of work.",
    );
  const group = repos.timetable.groups().find((g) => g.id === input.groupId);
  if (!group)
    throw new ApiError(404, "no-such-group", "There is no such group.");
  const homework: Homework = {
    id: crypto.randomUUID(),
    courseId: group.courseId,
    groupId: group.id,
    lessonId: input.lessonId,
    text: input.text.trim(),
    due:
      input.due.kind === "date"
        ? { kind: "date", date: input.due.date }
        : { kind: "next-lesson" },
    checkedAt: null,
    createdAt: now.toISOString(),
  };
  repos.homework.insert(homework);
  return one(repos, homework, today);
}

/** "Checked" stores the time; "Not checked yet" clears it. A fact she saves, not a plan change: no preview. */
export function checkHomework(
  repos: Repos,
  id: string,
  checked: boolean,
  now: Date,
  today: IsoDate,
): HomeworkView {
  const h = repos.homework.setChecked(id, checked ? now.toISOString() : null);
  if (!h)
    throw new ApiError(404, "no-such-homework", "There is no such homework.");
  return one(repos, h, today);
}

export function removeHomework(repos: Repos, id: string): void {
  if (!repos.homework.remove(id))
    throw new ApiError(
      404,
      "no-such-homework",
      "There is no such homework to remove.",
    );
}
