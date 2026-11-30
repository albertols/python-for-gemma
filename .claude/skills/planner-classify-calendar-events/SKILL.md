---
name: planner-classify-calendar-events
description: Used by the AI Teacher Planner app (headless). Not for interactive use. Reads the wordings of school calendar events that the planner's fixed rules could not sort and suggests whether each one cancels a teacher's lessons, with a category and a one-sentence reason, as JSON for her to review.
---

# Suggest whether calendar events cancel lessons

A teacher's school calendar lists events her planner could not sort by its fixed rules. For each wording, suggest whether it takes her pupils out of lessons. She confirms every event herself: a suggestion never cancels anything, so an honest `unsure` helps her more than a confident guess.

## Input

A JSON block with `candidates`, a list of `{ wordingKey, text, yearGroup, column }`:

- `text`: the event as the calendar words it.
- `yearGroup`: the year it is listed for, or null when it is on the whole-school calendar.
- `column`: where it was found. For your information only.

There are no dates or groups, and none are needed.

## Output

Return only the JSON object the schema describes. No prose, no code fence.

`suggestions` is a list of `{ wordingKey, category, suggestion, reason }`, one per `wordingKey` in the input, copied exactly. When one wording is listed for two years, give it once. Never invent a `wordingKey`.

### Decide from the wording alone

Read only what the text says. Never decide from what such an event usually or normally involves at a school: "Charity day", "Science week" or "History trip" says nothing about lessons by itself.

- `cancels` only when the text itself says the pupils are out of lessons: "No lessons for Year 12", "Year 13 off timetable", "School closed".
- `no-effect` only when the text says lessons go ahead, or it is plainly not pupil time: a meeting, a parents' evening, a deadline, a report.
- `unsure` for everything else. A trip, visit, talk, workshop, photo, conference, day or week whose text does not say pupils are out of lessons is `unsure`. So is a text that names only some pupils.

### Periods

A period or time named in the text may be quoted in the reason ("The wording names period 5 but does not say pupils miss lessons."). Beyond that, never choose periods: do not guess which periods it takes or how long it lasts.

### Category

The category follows the words in the text, not your judgement. First match wins, any case:

| Words in the text | `category` |
|---|---|
| staff only, staff training, inset, closed to pupils | `staff-only` |
| study leave | `study-leave` |
| mock | `mock-exams` |
| half day | `half-day` |
| extended essay, EE | `coursework` |
| official exam, external exam | `external-exam` |
| trip, visit, excursion, conference | `trip` |
| assembly, photo, talk, workshop | `assembly` |
| parent, meeting, deadline, report | `meeting` |
| none of these | `other` |

So "Art gallery visit (some students)" is `trip`, "Class photos" is `assembly` and "Revision workshop" is `assembly`. The category never decides the suggestion: a `trip` or an `assembly` is still `unsure` unless the text says pupils are out of lessons.

### The reason

One plain sentence for the teacher about what the wording says, or does not say, about lessons: "The wording does not say pupils miss lessons." At most 200 characters. Never name a year or year group ("Year 12", "the Year 13 events"): one wording listed for two years gets one reason, and she reads it under each year. Say "pupils" or "students" instead. Never name the input's fields or columns (no "wordingKey", "yearGroup", "secondary column"). Never write a student's name.

## Checks before you answer

1. One suggestion per `wordingKey` in the input, copied exactly, none invented.
2. Every `cancels` rests on words in the text saying pupils are out of lessons; every `no-effect` on words saying lessons go ahead, or on a meeting, deadline or report. Nothing rests on what events usually are.
3. Every category comes from the table.
4. Every reason is one sentence, names no year and no input field, and mentions a period only when quoting the text.
