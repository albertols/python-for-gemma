# ADR-017: Assessments drafted from her rule by a fixed step in the engine

**Date:** 2026-11-29
**Status:** Accepted

## Context

Gemma plans her class assessments by hand every year, using one rule she already follows. She sets an assessment "in lessons a week or two before reports are due so there is time to mark them". In Term 2 the mocks count for the first report. In Term 3 there are official exams and no class assessment. She asked the planner to "be more automated, and then a teacher is able to edit as they see fit". Her anti-goal still holds: checking the plan must take less time than doing it by hand.

Three approaches were on the table (spec `2026-11-29-ai-teacher-planner-assessment-rule-design.md`):

- **A.** A fixed rule in the engine.
- **B.** Claude drafts the assessments.
- **C.** A first, then Claude on request for what each assessment covers.

B is unpredictable, would need checking every year, and would take dates from a model. C needs A first.

## Decision

Approach A, chosen by Gemma on 29 Nov 2026. She stores the rule once per course: the window (7 to 14 days before the teacher data deadline), the usual marks, and a choice per report. Reports are keyed by year group, programme and name, never by window id, so next year's calendar keeps her choices.

On every plan run, a pure step in `packages/domain` (`draftAssessments` in `drafts.ts`) sits between two sequencer passes:

- **Which reports get a draft.** The first pass, without drafts, decides which of her own assessments count for each report. A report she marked "Class assessment" with none of hers in its period gets one draft for each core-track group.
- **Where a draft goes.** In the group's latest free lesson in the window, both ends included. If the window has none, it goes in the latest free lesson before the window that is still inside the report's period, and the proposal says so with a notice. If the period has none either, that group gets a `draft-no-lesson` conflict, and the other groups keep their drafts.
- **What "free" means.** An open slot (never cover), after the freeze horizon, before the group's first official exam and its revision block, not pinned, and not already holding one of her whole-lesson assessments. A whole-lesson draft also avoids a slot that holds one of her in-lesson assessments. Two reports never share a lesson.
- **Her own item for a report.** When she links one of her undated items to a report (`forReport`), it is placed by the same window, and nothing is drafted beside it.

## Consequences

- Every draft can be explained from the rule: "8 days before Report 4 (12 Mar)". The same inputs always give the same drafts, and drafting works without Claude.
- Each draft reaches the plan only through a proposal she accepts. "Make it mine" turns it into her own item, and "Not this time" skips it. Both are stored decisions, and the drafts themselves are derived.
- Holidays need no special case, because the window counts calendar days and a holiday has no lessons in it. A window lost to study leave or the revision block falls back inside the report's period, with a notice.
- A report deadline that did not parse drafts nothing, and so does a report already past. An undated item of hers whose report is past, has no date or has left the calendar is reported as a conflict for each group. It is never dropped silently.
- A group that has sat its draft (assumed or "Sat as planned") gets no new one, and the report still reads as drafted. A draft in the freeze horizon, or her linked item there, keeps its slot. `CarriedDrafts` carries both from the previous plan.
- Trade-off: the rule cannot judge which chapters to combine, or when a lesson is a poor fit for an assessment. She edits the draft after "Make it mine". Claude's help with what an assessment covers is left for M7 (approach C).
- Rules out: dates that come from a model, and drafts that appear or move without a proposal.
