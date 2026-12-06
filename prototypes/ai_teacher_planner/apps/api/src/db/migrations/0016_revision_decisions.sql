-- What the change that made a revision replaced in its course's decisions (M4 fixes, Task F.4), so undo
-- can put those rows back: JSON { kind: { before, after } } for each decision kind (pins, merges,
-- cover choices, homework, holds) the change replaced in that course; '{}' when it replaced none (a
-- plain accept, or a change that stores only facts or school-wide rows). Written once, with the
-- revision, and never edited, so revisions stay immutable. Null on a revision stored before this
-- migration: its change left no record, and undo decides from its label (`undoPlan`).
alter table plan_revisions add column decisions text;
