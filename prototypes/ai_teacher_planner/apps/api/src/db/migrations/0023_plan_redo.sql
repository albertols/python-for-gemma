-- Redo is offered only straight after an undo (M6b, Task R.4). The revision she undid last is stored on the plan:
-- undo sets it, and any new head (accept, re-plan, a revision of any kind) or a redo clears it. Plans undone before
-- this migration (or before the Redo button, R.1) have none, so they never offer a Redo. Not a fact about her
-- classes; no student data.
alter table plans add column redo_id text references plan_revisions (id);
