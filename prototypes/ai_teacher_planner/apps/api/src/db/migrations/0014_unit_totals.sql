-- Her lessons per unit (M4, Task 4.4): the total she types for each unit of a course's pack,
-- which the lesson-count skill's "split" mode divides across the unit's topics.
-- A unit with no row has no total; a save replaces the course's rows whole.
create table unit_totals (
  course_id text not null references courses (id),
  unit_id text not null,
  lessons integer not null check (lessons between 1 and 999),
  primary key (course_id, unit_id)
);
