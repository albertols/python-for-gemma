# ADR-019: A change is previewed first, the head moves only when she accepts, and parity reads today's plan

**Date:** 2026-11-30
**Status:** Accepted

## Context

Milestone 3 lets Gemma tell the planner that lessons are lost: an absence, a closure, a new calendar file. She asked for two things that pull against each other. Nothing should change in her plan without her seeing it first. And the places that already save a fact directly (the timetable, the term dates, a cancelled lesson, a calendar import) should keep working as they did. Parity (how level her groups are before each checkpoint) also has to count a loss she has recorded but not yet re-planned, or it would tell her everything is fine until she accepts.

## Decision

- **Preview, then apply or decide later.** A change is laid over the stored facts and shown as a preview: the lessons it hits, the teacher-led lessons lost and the entries it would write to the lesson log. She applies it now, or records it and decides later. The head revision never moves without an accept. Direct saves (timetable, terms, a cancellation, a calendar import) stay allowed when a plan exists, as the decide-later path: they record the fact and leave the head alone, so "no change applied without a preview" still holds.
- **The planner's log entries are marked.** An entry a change writes to the lesson log carries a fixed note, `CHANGE_LOG_NOTE`. Her own check-in notes may not equal it. Because of the mark, a later cover choice can correct those entries, and removing a past absence or cancellation deletes them, so the lesson is assumed again. Her own answers are never touched. A direct save of an absence writes the same marked entries, so both decide-later paths leave the same history.
- **Parity reads today's plan.** Parity, each group's place in the course, and the catch-up options are read from the plan sequenced from today's inputs on top of the head (`freshOnHead`), not from the head. A loss she has recorded is counted before she re-plans. The screen says so when the head is behind ("This counts the lessons you have not yet re-planned").
- **A short group's slack is minus the lessons short.** When a group cannot fit what is due before a checkpoint, its slack is the negative of the lessons short, whatever spare lessons she has edited in the window. A group that is not short shows its spare lessons. This keeps "short" and "slack" saying the same thing.
- **No migration.** The decisions, disruptions and AI items tables from earlier milestones hold everything M3 stores.
- **Calendar suggestions never classify.** Claude may suggest whether an event cancels lessons, with a reason, and the suggestion is marked as Claude's. It is stored as an AI item. Only her confirmation becomes a classification, so the plan never changes because of a suggestion.

## Alternatives considered

- **Refuse direct saves once a plan exists.** Simpler to explain, but she would lose the quick way to record a fact now and decide later, and the timetable and calendar screens would need a preview of their own. Cost of the choice we made: two ways to record a loss, which is why both write the same history.
- **Count parity on the head.** Cheaper (nothing is re-sequenced), but a recorded loss would not show until she accepts, which is the moment she most needs to see it.
- **Let her note text mark the planner's entries, or tell them apart by date.** Fragile: an edited note or a coincidence of dates would let a change overwrite her own answer. A fixed app note costs her one forbidden phrase.
- **Let Claude's suggestions fill in classifications directly.** Faster, but it would put an unreviewed judgement behind a plan change, against the rule that anything the AI wrote is reviewed first.

## Consequences

- A change can be previewed, stored and left undecided for days. Parity and the "up to date?" check say when the head is behind what she has recorded.
- Every log entry the planner writes can be found and corrected later, and her own answers can never be rewritten by a change.
- Parity needs one extra sequencing run per view. It is the same run the "up to date?" check already makes.
- A group's slack can read as a negative number. That is intended: it is how many lessons she is short.
- Adding a state or a table later (for example to store catch-up choices separately) would need a migration; M3 chose not to.

## Amendment (4 Dec 2026, M4 fixes Task F.4): undo takes back the decisions the change stored

**Seen at the M4 gate.** She accepted a "Teach instead" choice (a slot pin), then undid it. The head went back to its parent, but the pin stayed in the stored decisions, so the plan read out of date and the next proposal put the choice back.

**Decision.** Undo puts back the **course's own decision rows** (pins, merges, homework, holds, cover choices) as they were before the change that made the head, and moves the head to its parent, in one transaction. **Facts stay**, as spec 10.8, appendix B and ADR-010 say: an absence, a closure, calendar rows and the log entries a change wrote are never deleted by undo, so the lessons on a lost slot show as stranded again and the plan reads out of date until she re-plans or removes the fact with its own preview. **School-wide rows stay** too (confirmed calendar events, the timetable, the terms): other plans were accepted with them, and a change to one course never alters another course's plan.

- **The before-rows are kept with each revision, once, when it is written** (migration `0016_revision_decisions`, column `plan_revisions.decisions`: for each decision kind the change replaced in that course, the rows before and the rows it stored). A plain accept stores `{}`. Revisions stay immutable; nothing is replayed.
- **Undo names the head she sees** (`baseRevisionId`). If the head moved, it answers 409 `stale-undo` and stores nothing. If a row it would put back was changed after the change (for example a pin recorded to decide later), it answers 409 `decisions-changed`, naming each row, and stores nothing, so a later choice is never wiped silently.
- **Revisions stored before 0016** have no record. One whose label is a change that may store decisions ("Plan decisions", "Cover choices", an absence or a cancellation) answers 409 `undo-unknown` with a sentence telling her to change those choices where she made them. Any other (a re-plan, a calendar confirmation, a timetable, terms or re-import change) stored no course decisions, so undo moves the head as before.

**Alternatives considered.** A snapshot of every decision row per revision: simpler to restore, but her revisions from before the migration have no snapshot, and restoring a whole snapshot would silently wipe a choice she recorded after the change. Undo deleting facts as well: against spec 10.8, and a school-wide absence accepted on several plans would change the other courses' inputs.

**Consequences.** After undoing a decision change or cover choices, the plan reads up to date and a new proposal moves nothing. After undoing an absence or a closure, the absence stays and its cover choices go, so the lessons are stranded again (as before). A choice recorded with "decide later" and accepted later through a plain accept is not taken back by undo: that accept stored no decision.

## Amendment (6 Dec 2026, M6b Task R.1): undo asks first, and can be redone

**Context.** Gemma pressed Undo by accident on the Board, and saw two identical "Undo last change" buttons (one per course, the course only in a screen-reader span). She asked for undo to say what it takes back and ask, with a Redo right after.

**Decision.**
- **The button names its course** in its own text ("Undo last change to {course}"), and opens an in-page dialog first: "Undo "{label}" for {course}? The plan goes back to "{parent label}"." with Undo and Keep it (Keep it has the focus). Never the browser's `confirm`.
- **Redo** (`POST /api/plans/{courseId}/redo` with `{ revisionId }`) moves the head forward to a revision she undid and puts back the decision rows that change stored (its `after`), in one transaction. It is allowed only for the change she undid last: the head must still be that revision's parent, and the revision must be the one the plan stored when she undid it (the one the status offers); otherwise 409 `stale-redo` with a plain sentence, and nothing stored. So once a newer plan is accepted, an older undone change can never come back, even if the newer one is undone too. It refuses with `decisions-changed` when a row it would put back was changed after the undo, the same rule as undo.
- **What redo offers is stored** (amended by Task R.4, below): the plan status's `redo` is the revision her last undo took back.

**Alternatives considered.** Remembering the undone revision in the page only: lost on a reload or another screen. (A stored column was first set aside as needless; R.4 below adds it, because the derived offer was wrong on her real data.)

**Consequences.** Undo then Redo returns exactly the head she had. (R.4: only the change undone last; see below.) A redo of an older child of the head (from the API, or from a second tab still showing an old Redo) is refused with `stale-redo`, so redo never brings back a change from before newer work.

## Amendment (6 Dec 2026, M6b Task R.4): Redo only straight after an undo

**Context.** The derived offer (the head's newest child) was wrong on her real data: IB offered Redo of a 4 Dec revision she had asked to undo long before the Redo button existed. Any old undone revision that was the head's newest child looked like a fresh undo.

**Decision.** `plans.redo_id` (migration 0023) stores the revision her last undo took back. Undo sets it; a redo clears it; any new head (accept, re-plan, a revision of any kind: `insertHead`) clears it. The status's `redo` and `redoPlan` read only that id, so a revision undone before the Redo button (or before 0023) has none and is never offered or redone. After a redo nothing further is offered: two undos in a row offer only the second undone change, and once it is redone Redo goes away.

**Consequences.** One undone change at a time can be redone, always the one she has just undone. Plans undone earlier stay as they are, with nothing offered until her next undo.
