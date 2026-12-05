# AI Teacher Planner: assessments drafted from her rule (milestone M2b)

Status: draft for approval, 29 Nov 2026. Builds on the planner spec (`2026-11-19-ai-teacher-planner-design.md`), sections 10.5 (assessments), 10.6 (pace line) and appendix E. To be built after the M2 gate, before M3.

## Why

Gemma plans her assessments by hand every year from one rule she already follows. Reviewing the Unit 4 scheme on 29 Nov 2026 she asked for the planner to "be more automated, and then a teacher is able to edit as they see fit and add some assessments or exam practice". Her anti-goal for the whole planner still applies: checking the plan must take less time than doing it by hand.

Her rule, in her words (29 Nov 2026 and template 5.2):

- Term 1: two assessments, "always completed in lessons a week or two before reports are due so there is time to mark them".
- Term 2: "Mocks count for first report and then another assessment can be done before the final report."
- Term 3 for Year 11 and Year 13: official external exams, no class assessment.
- A 20-mark question takes 30 minutes (1.5 minutes a mark). An assessment may cover one chapter or "combine it with the other chapters to include more than one question".

Her real Year 13 A level reports 2026-27 (teacher data deadlines, from the calendar workbook): 15 Oct, 9 Dec, 23 Feb, 12 Mar. This year's assessments matched the rule: C26 was sat on 24–25 Nov, two weeks before 9 Dec.

## Goals

1. She states the rule once per course; the planner drafts an assessment in each group's own lesson in the window before each report she marks as assessed.
2. Every year it redrafts from the new calendar's report dates, with no re-entry.
3. Each draft says why it is there ("7 days before Report 2, 9 Dec").
4. She can make any draft her own and change it (marks, what it covers, whole or in-lesson, a fixed date) or remove it, and her change is kept.
5. Spare lessons can be labelled "Exam practice" by default.

## Non-goals

- No AI in this milestone. Claude suggesting what an assessment covers, and drafting exam-practice questions, belong to M7 (approach C, later).
- No marking, no student data, no question content.
- No change to how lessons are sequenced, the pace line, the revision block or positions.

## Anti-goals

- A draft she cannot explain from the rule, or that moves without her seeing it in a proposal.
- Duplicates: a draft next to an assessment she already planned for the same report.

## Approaches considered

- **A. Fixed rule in the engine (chosen by Gemma, 29 Nov 2026).** Dates by rule, deterministic, works without Claude, explainable.
- **B. Claude drafts the assessments.** Handles judgement such as combining chapters, but unpredictable, reviewed every year, and dates must not come from a model. Rejected: it adds checking work.
- **C. A, then Claude on request for what each assessment covers.** Deferred to M7.

## The design

### The rule (a stored decision, per course)

On the scheme of work screen, a new card "Assessment rule" lists the reports that apply to this course's groups, read from the imported report deadlines: same year group, and the same programme (`A level`, `IB`; Year 11 reports have no programme). For each report she picks one of:

- **Class assessment** (default for every report before the course's first official exam);
- **The mocks count** (no class assessment drafted);
- **Nothing**.

Course-wide settings on the same card:

- **Window:** "in lessons 1 to 2 weeks before the teacher data deadline". Stored as `minDaysBefore = 7`, `maxDaysBefore = 14`; editable.
- **Usual marks:** 20 (length from the existing `defaultDuration`, so 30 minutes for IAL; whole lesson or in-lesson by the existing `defaultSlotUse`, which she can switch per draft).
- **Spare lessons:** "Label spare lessons as Exam practice" (on or off). Revision-block lessons keep "Revision and exam practice".

The rule is stored like her other decisions (one row per course), never derived.

**Which report is which (builder check, my call).** Report windows get new ids on every calendar import, so choices are keyed by **year group + programme + report name** ("13 / A level / Report 4: Long"), not by id. Next year's calendar brings reports with the same names, so her choices carry over with no re-entry; a report name never seen before defaults to "Class assessment" and is marked new on the card.

Defaults for IAL Unit 4 2026-27, matching her answers: Report 1 class assessment, Report 2 class assessment, Report 3 the mocks count, Report 4 class assessment; usual marks 20; exam practice on.

**Which courses (builder check, my call).** The rule is built for any course, but in this milestone only IAL Unit 4 has it switched on. IB (Year 12, its own HL track, no external exam this year) and IGCSE (whose assessment dates the head of department sets) switch it on in M4 and M6, with their own defaults. Drafts follow the course's core track only.

### One assessment per report, placed in each group's own lesson

Her practice is one assessment per report for the whole course, sat by each parallel group in its own lesson (C26: 13 3 and 13 5 on 24 Nov, 13 1 on 25 Nov). So a drafted or kept report assessment is **one course-wide scheme item linked to a report** (`forReport: <report key>`), never dated: the engine places it per group in that group's own window. This is a new kind of anchor beside dated and undated assessments; the data model gains the `forReport` field and nothing else (builder check, my call).

### Which of her assessments count for a report (builder check, my call)

An assessment of hers counts for report R for a group when it falls for that group **after the previous report's data deadline and on or before R's data deadline** (the report period). A sat assessment is judged by its date; a planned one by where the plan places it for that group. This year: C26 (24–25 Nov) counts for Report 2 (9 Dec); C30 (3–4 Feb) falls in Report 3's period, whose choice is "the mocks count"; C35 (1–2 Mar) counts for Report 4 (12 Mar). The matching is done on a first sequencing pass without drafts, so a whole-lesson draft can never move her own assessment in or out of a period and undo the match.

### Drafting (engine, pure)

Drafts are derived on every plan run from the rule, the report deadlines and the plan, like placements. For each report marked "Class assessment" whose period has no assessment of hers for **any** group of the course:

1. If the report's data deadline is before `today`, nothing is drafted (the past is history).
2. For each group, the draft goes in the group's **latest usable lesson from `maxDaysBefore` to `minDaysBefore` days before the deadline, both ends included** (latest, so the most content is covered and there is still a week to mark). Usable means an open slot not in the revision block and not on or after an official exam. If the window holds no usable lesson for a group, that group's draft goes in its latest usable lesson before the window, and the proposal says so ("No lesson for 13 1 between 26 Feb and 5 Mar for Report 4; placed on 24 Feb").
3. It is in-lesson or whole-lesson by `defaultSlotUse` of the usual marks. In-lesson drafts sit inside the content lesson in that slot. A whole-lesson draft takes the slot, and the sequencer treats it like a whole-slot assessment for that group (an anchor), so content flows around it and nothing is lost silently.
4. **What it covers:** the teaching items finished by every group before its draft lesson and not covered by an earlier assessment. Shown as "Covers chapters 33 to 35".

Drafts have provenance `engine`, id `draft:${courseId}:${reportKey}`, title "Assessment for Report 2", and per group a reason "7 days before Report 2 (9 Dec)".

**Drafts age like lessons (builder check, my call).** A draft is engine output from her own rule, not AI, so it behaves like the plan's other placements: once accepted it is part of the plan; inside the freeze horizon it stays where it is; after its date it shows as "assumed" until the weekly check-in confirms it ("Assessment for Report 2: sat as planned?"); it is exported like any planned lesson, labelled "Assessment (from your rule)". It then counts as that report's assessment.

### Her edits

On the board card and the scheme screen a draft has two actions:

- **Make it mine:** turns the draft into her own scheme assessment for that report (provenance `teacher`, `forReport` kept, `covers` as computed), which she then edits like any assessment: marks, chapters covered, whole or in-lesson, title. It is still placed per group by the window. To fix it to a date instead, she gives it a date like any assessment, and it then counts by its period.
- **Not this time:** stores a skip for that report; the draft disappears for every group. Undoable.

### What she sees

- **Scheme screen:** the Assessment rule card (above) and, under it, "Drafted from your rule": one line per draft per group, with date, period, length, covers and reason.
- **Proposal:** drafts that appear, move or disappear are listed under Changes like lessons ("Assessment for Report 4: new, Thursday 4 March, period 3: 8 days before Report 4 (12 Mar)").
- **Board and Today:** a draft card shows "Assessment (from your rule)" with the reason in "Why is this here?"; ones she made hers look like her assessments today.
- **Spare lessons:** labelled "Exam practice" when the setting is on; her rename still wins.

### Parity with the existing pieces

- Note for M6 (not built here): its planned `too-few-in-term` warning should count her assessments, drafts and mocks the same way.
- Mocks are entered as cancelled lessons (as done for 18–29 Jan 2027). "The mocks count" needs no link to that entry.
- "Exam practice" on spare lessons is a label (the existing `exam-practice` purpose) shown by default; it changes no placement.

## Constraints

- Engine purity, provenance on every item, nothing applied silently, decisions stored and placements derived (planner CLAUDE.md rules 1, 3, 4, 7).
- Report dates come only from the imported calendar ("never guess bad data"): a report whose date failed to parse is listed on the card as "date unknown" and drafts nothing.
- Tests: property tests for the drafting invariants (a draft is inside its window whenever the window has a usable lesson, never in the revision block or on/after the exam, at most one draft per report and group, an assessment of hers in the report period always suppresses the draft); a Gherkin scenario with her 2026-27 Year 13 case (reports 15 Oct, 9 Dec, 23 Feb, 12 Mar; C26 sat 24–25 Nov; mocks 18–29 Jan; C35 planned: no drafts at all this year, because hers already cover Reports 2 and 4); a browser test and a Chrome click-through.

## Left to the builder

Table and column names, the API shape for the rule and the two edit actions, component layout within the existing scheme screen, and how the "Why" text is phrased beyond the example above.
