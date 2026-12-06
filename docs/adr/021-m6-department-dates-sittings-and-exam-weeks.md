# ADR-021: 11D is measured against the department's dates, whether a group sat an assessment is a stored fact, and exam weeks come from what cancels lessons

**Date:** 2026-12-06
**Status:** Accepted

## Context

Milestone 6 adds the IGCSE course, coverage and the assessment calendar. The M6 pre-flight (6 Dec 2026) found three places where the plan text did not fit the code:

- **11D is alone on its plan.** Parity compares groups with each other, but 11D has no other group to compare with. The department's dated assessments are the dates it has to keep.
- **"Sat" was a course-wide status.** The plan had a route that set `AssessmentSpec.status` to `sat`. But the sequencer stops placing an item once it is `sat`, so that route would change every group's plan without a preview. It would also mark the course as sat while 13 3 still had to sit the assessment (13 1 and 13 3 sit it on different days).
- **Exam weeks are not classified events.** `EventClassification` stores no category, and she entered her Year 13 mocks as cancelled lessons. Official exams are `ExternalExam` rows, not calendar events.

## Decision

- **The department is the yardstick for a group that is alone (Task 6.2).** For an IGCSE course, parity checks 11D against its scheme's dated assessments. Its slack at each one is the usable slots from today before the date, less the slots an assessment or draft takes whole, minus the lessons due before it that 11D still has to teach. The sequencer places such an assessment in the group's first free lesson on or after its date, up to 7 days later, else `assessment-no-slot`. The calendar shows the date 11D sits it, with the department's date beside it.
- **A sitting is a fact, per group (Task 6.4).** `assessment_sittings` (migration 0022) holds one answer per course, assessment and group: sat or not sat, with the day she said it. The sequencer never reads it, and M6 does not change `AssessmentSpec.status`.
  - She answers in the check-in ("Sat" or "Not sat"), or on the Assessments screen once the group's slot has passed. A slot today or later is refused (409).
  - No plan changes, so there is nothing to preview.
- **One reading of "sat".** `sittingReader` in `coverage.ts` is shared by coverage, the calendar and the check-in. It reads, in this order:
  1. her answer (a sitting, or the lesson log for a draft);
  2. the schedule's `sat`;
  3. the slot: a slot that has passed is `assumed`, unless it was cancelled since, or she logged its lesson as skipped or not finished (`missed`).

  The check-in asks about `assumed` and `missed`. Coverage counts `sat` and `assumed`.
- **Exam weeks come from what cancels her lessons (Task 6.4).** An exam event is either:
  - a cancellation (hers, or a calendar event she confirmed) whose wording sorts as mock exams or an external exam, for the groups it cancels;
  - or an official exam, on its day, for its own groups.

  Her absence under cover cancels nothing, so it is not an exam event. A mock event in a term counts as one of the two assessments a term, for the groups it cancels. A cancellation of her own lessons (scope teacher) worded as mocks is an exam day for every group, but counts as a mock only for the groups whose year or board it names, and for none when it names neither, so it cannot hide a "too few this term" warning. "Mock" is read as a whole word for exams only ("Mock exams", "Mocks", "Mock week"), never "Mock interviews".
- **A week's one-click confirm never says a missed assessment was sat.** The check-in marks it, and she answers it on its own.
- **Drafts from her rule are assessments everywhere in M6:** in calendar entries, in the two-per-term count and in coverage.
- **The rule can be switched on for IGCSE**, with the IAL defaults. It stays off until she switches it on.

## Alternatives considered

- **A course-wide `sat` status edit (the plan's route).** Simpler, but it changes placements without a preview and is wrong for a group yet to sit. Our cost: one table, and a reader that every screen shares.
- **Exam weeks from the event classifications.** The data has no category, and her mocks are not events. Adding a category would mean asking her to classify again.
- **A virtual "department" group in the sequencer.** It would place lessons for a group that does not exist. Comparing against dates needs no lessons.

## Consequences

- Coverage, the calendar and the check-in cannot disagree about whether a group sat an assessment: they call the same function.
- A mock week she confirms after the plan was made warns on the calendar's next load. The calendar reads the plan made today on top of the head and says when that plan is not up to date. Nothing moves until she re-plans.
- A wording that does not say "mock", "official exam" or "external exam" is not an exam week. Her real wordings are checked at the M6 gate.
- An HL group's two-per-term count includes its core group's assessments, because HL students sit those lessons. Built as recommended; to confirm with her.
