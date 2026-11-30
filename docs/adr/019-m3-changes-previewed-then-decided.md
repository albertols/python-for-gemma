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
