import {
  SEED_ASSESSMENT_RULES,
  SEED_COURSES,
  SEED_EXAMS,
  SEED_EXTRA_TIME_SETTINGS,
  SEED_GROUPS,
  SEED_TERMS,
  SEED_TIMETABLE,
} from "@planner/fixtures/seed";
import type { Repos } from "../repos/ports.ts";

const SEEDED = "seeded";
/** Its own marker: a planner seeded before exams existed still gets them, once. */
const EXAMS_SEEDED = "exams-seeded";
/** Its own marker too: courses arrived in M2, after planners had been seeded. */
const COURSES_SEEDED = "courses-seeded";
/** Its own marker again: the rule arrived in M2b, so planners seeded before it still get it, once. */
const RULES_SEEDED = "assessment-rules-seeded";
/** Its own marker once more: the spread arrived in M2c, so planners seeded before it get her settings, once. */
const EXTRA_TIME_SEEDED = "extra-time-seeded";

/**
 * On an empty database, stores her timetable, groups and terms in one
 * transaction. Safe to call every start: once seeded it never touches them again.
 * The official exams and her courses are seeded the same way, once, each under its own marker.
 */
export function firstRun(repos: Repos): void {
  repos.transaction(() => {
    if (!repos.settings.getFlag(SEEDED)) {
      if (repos.timetable.versions().length === 0)
        repos.timetable.seed([SEED_TIMETABLE], SEED_GROUPS);
      if (repos.settings.terms().length === 0)
        repos.settings.saveTerms(SEED_TERMS);
      repos.settings.setFlag(SEEDED);
    }
    // Keyed by code: one she deleted is never added back, because the marker stays.
    if (!repos.settings.getFlag(EXAMS_SEEDED)) {
      const have = new Set(repos.exams.list().map((e) => e.code));
      for (const exam of SEED_EXAMS)
        if (!have.has(exam.code))
          repos.exams.upsert({ ...exam, id: `x:${crypto.randomUUID()}` });
      repos.settings.setFlag(EXAMS_SEEDED);
    }
    if (!repos.settings.getFlag(COURSES_SEEDED)) {
      repos.courses.seed(SEED_COURSES);
      repos.settings.setFlag(COURSES_SEEDED);
    }
    // Only a course with no rule row gets one. A rule she has saved, on or off, is never touched.
    if (!repos.settings.getFlag(RULES_SEEDED)) {
      for (const rule of SEED_ASSESSMENT_RULES)
        if (
          repos.courses.get(rule.courseId) !== null &&
          repos.rules.get(rule.courseId) === null
        )
          repos.rules.save(rule);
      repos.settings.setFlag(RULES_SEEDED);
    }
    // The same: only a course with no settings row gets one, and a stored one (on or off) is never touched.
    // No list is ever seeded: a list exists only after she has drafted one and locked it.
    if (!repos.settings.getFlag(EXTRA_TIME_SEEDED)) {
      for (const s of SEED_EXTRA_TIME_SETTINGS)
        if (
          repos.courses.get(s.courseId) !== null &&
          repos.extraTime.settings(s.courseId) === null
        )
          repos.extraTime.saveSettings(s);
      repos.settings.setFlag(EXTRA_TIME_SEEDED);
    }
  });
}
