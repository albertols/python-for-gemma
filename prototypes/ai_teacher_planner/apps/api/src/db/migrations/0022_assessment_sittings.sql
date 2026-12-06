-- Whether one group sat one of her assessments (M6, Task 6.4; pre-flight finding 1). A fact, as the lesson log is
-- (spec 10.9): she answers "Sat" or "Not sat" in the check-in or on the Assessments screen, once the group's slot
-- for it has passed. One row per course, assessment and group; a new answer replaces the old one. The sequencer
-- never reads it, and AssessmentSpec.status (course-wide) is not changed by it. Coverage, the assessment calendar
-- and the check-in read it first (packages/domain sittingReader). Never sent to a model and not in the exports.
create table assessment_sittings (
  course_id text not null,
  item_id text not null,         -- her scheme item of kind 'assessment'
  group_id text not null,
  sat integer not null check (sat in (0, 1)),
  recorded_on text not null,     -- YYYY-MM-DD, the API's today
  primary key (course_id, item_id, group_id)
);
