import type {
  AssessmentRule,
  Course,
  ExamInput,
  ExtraTimeSettings,
  Group,
  Term,
  TimetableVersion,
} from "@planner/domain";
import rulesJson from "../assessment-rules.2026-27.json" with { type: "json" };
import coursesJson from "../courses.2026-27.json" with { type: "json" };
import examsJson from "../external-exams.2026-27.json" with { type: "json" };
import groupsJson from "../groups.2026-27.json" with { type: "json" };
import termsJson from "../terms.2026-27.json" with { type: "json" };
import timetableJson from "../timetable.2026-27.json" with { type: "json" };

/** Gemma's two-week timetable from 31 Aug 2026 (spec appendix A). Lessons and study-hall duties only. */
export const SEED_TIMETABLE: TimetableVersion =
  timetableJson as TimetableVersion;

/** Her six groups, with a colour token name that Task 1.9 gives a value. */
export const SEED_GROUPS: Group[] = groupsJson as Group[];

/** The three terms of 2026-27: first and last pupil day. */
export const SEED_TERMS: Term[] = termsJson as Term[];

/** Her official exams from Pearson's final summer 2027 timetables (spec appendix E). */
export const SEED_EXAMS: ExamInput[] = examsJson as ExamInput[];

/** Her three courses: the exam board and how many revision weeks each plan keeps (2 to start). */
export const SEED_COURSES: Course[] = coursesJson as Course[];

/** Her IAL rule as she works by it: on, with the defaults, and a choice for each Year 13 report (Report 3 is the mocks). */
export const SEED_ASSESSMENT_RULES: AssessmentRule[] =
  rulesJson as AssessmentRule[];

/** Her extra-time settings as first run stores them, once: the spread on with a buffer of 2, for IAL Unit 4 only. There is no list: one exists only after she drafts and locks it. */
export const SEED_EXTRA_TIME_SETTINGS: ExtraTimeSettings[] = [
  { courseId: "ial-business-u4", enabled: true, buffer: 2 },
];
