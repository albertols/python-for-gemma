-- The day a course ends (M4 fixes, Task F.5): an ISO date, or null when it ends with this school year.
-- A two-year course (IB) is set to May of its second year, so the planner knows the lessons that do not fit
-- this year continue next year. Null for every course already stored: they behave as before. She sets it;
-- seeding never changes it.
alter table courses add column ends_on text;
