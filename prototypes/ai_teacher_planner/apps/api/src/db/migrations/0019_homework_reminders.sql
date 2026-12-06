-- Homework reminders (M5b, Task B.4): homework she sets after a lesson, to check at the start of a later one.
-- One row per homework. It belongs to the lesson (group + lesson id such as 'ch3#2'), so it follows the lesson
-- when the plan moves it; set_in_slot_key says which of the lesson's placements she set it on (a lesson half
-- done, or not finished and taught again, has two). On a spare lesson (its id changes on a re-plan) it is kept
-- by set_in_slot_key alone. The day she checks it is worked out from the head plan each time
-- (packages/domain resolveHomework); it is never stored. A note she saves, not a plan change: no revision.
-- Never sent to a model and not in the exports.
create table homework (
  id text primary key,
  course_id text not null,
  group_id text not null,
  lesson_id text not null,       -- for a spare lesson, only a note of its id when she set it
  set_in_slot_key text not null, -- 'group|YYYY-MM-DD|period': the card she set it on
  text text not null,            -- her words, at most 200 characters (checked by the API); no student names
  due_kind text not null check (due_kind in ('next-lesson', 'date')),
  due_date text,                 -- YYYY-MM-DD when due_kind = 'date', else null
  checked_at text,               -- the API's clock, ISO; null until she marks it "Checked"
  created_at text not null,      -- the API's clock, ISO
  check ((due_kind = 'date') = (due_date is not null))
);
create index homework_by_lesson on homework (group_id, lesson_id);
