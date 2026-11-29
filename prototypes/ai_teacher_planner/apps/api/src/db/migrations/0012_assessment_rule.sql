-- Her assessment rule for a course (M2b): when a class assessment is drafted for a report, and how it is set.
-- One row per course. A course with no row has no rule: the plan drafts nothing for it.
-- `enabled` is switched on for IAL courses only in this version (the API refuses it for other boards).
-- `exam_practice` says whether spare lessons before the exam are named "Exam practice".
create table assessment_rules (
  course_id text primary key references courses (id),
  enabled integer not null check (enabled in (0, 1)),
  min_days_before integer not null check (min_days_before >= 0),
  max_days_before integer not null,
  usual_marks integer not null check (usual_marks > 0),
  exam_practice integer not null check (exam_practice in (0, 1)),
  check (max_days_before >= min_days_before)
);

-- What she chose for each report: a class assessment, the mocks, or nothing.
-- `report_key` is '<year group>/<programme or ->/<report name>', never the calendar's window id,
-- so a choice survives a calendar import that rewrites the windows. Saving the rule replaces them all.
create table assessment_rule_choices (
  course_id text not null references courses (id),
  report_key text not null,
  choice text not null check (choice in ('class', 'mocks', 'nothing')),
  primary key (course_id, report_key)
);

-- "Not this time": reports she asked not to have a draft for. `skipped_on` is the day she said so.
create table draft_skips (
  course_id text not null references courses (id),
  report_key text not null,
  skipped_on text not null,
  primary key (course_id, report_key)
);
