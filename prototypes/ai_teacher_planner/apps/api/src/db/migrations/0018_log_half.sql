-- "Half done: carry on next lesson" (M5b, Task B.1): the lesson log gains the outcome 'half'.
-- SQLite cannot change a check constraint in place, so the table is rebuilt with its rows and ids kept.
create table lesson_log_new (
  id integer primary key autoincrement,
  group_id text not null,
  lesson_id text not null,
  slot_key text,
  outcome text not null check (outcome in ('taught', 'cover', 'skipped', 'half', 'homework')),
  recorded_on text not null,     -- YYYY-MM-DD
  note text                      -- her words, at most 200 characters (checked by the API)
);
insert into lesson_log_new (id, group_id, lesson_id, slot_key, outcome, recorded_on, note)
  select id, group_id, lesson_id, slot_key, outcome, recorded_on, note from lesson_log;
drop table lesson_log;
alter table lesson_log_new rename to lesson_log;
create index lesson_log_by_group on lesson_log (group_id);
