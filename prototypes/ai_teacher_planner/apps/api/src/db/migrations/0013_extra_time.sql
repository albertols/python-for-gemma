-- The "Needs more time" list and its settings (M2c): spare lessons spread onto the chapters that need more time.
-- One settings row per course. A course with no row reads the defaults (on for IAL, buffer 2).
-- `enabled` is switched on for IAL courses only in this version (the API refuses it for other boards).
-- `buffer` is how many spare lessons each group keeps, 0 to 20.
create table extra_time_settings (
  course_id text primary key references courses (id),
  enabled integer not null check (enabled in (0, 1)),
  buffer integer not null check (buffer between 0 and 20)
);

-- The list itself: at most one 'draft' (her edits of Claude's draft, or a list she built) and one 'locked' per course.
-- Only the locked list is ever used by a plan. `item_id` is the AI draft (ai_items) the rows were edited from, or null for a list she built.
-- `rows` is a JSON array of ExtraTimeRow, built on the server, so provenance and reasons never come from the browser.
create table extra_time_lists (
  course_id text not null references courses (id),
  state text not null check (state in ('draft', 'locked')),
  item_id text references ai_items (id),
  rows text not null,
  saved_at text not null,
  primary key (course_id, state)
);

-- Spare-lesson edits are keyed by slot from M2c; nothing before M5 writes them, so a row without one is dropped.
delete from plan_decisions where kind = 'flex-edit' and json_extract(data, '$.slotKey') is null;
