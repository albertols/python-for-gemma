# AI Teacher Planner: architecture at a glance

Seventeen diagrams, drawn as code. Read them top to bottom for the whole picture, or jump to the one you need. They show the design agreed in `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md`; when the code and a diagram disagree, fix the diagram in the same commit.

**Colour key, the same in every diagram:** blue is our code, green is data that stays on the Mac, amber is a boundary or guard, purple means a model is involved, grey dashed is later work, red dashed is denied.

| # | Diagram | Answers |
|---|---|---|
| 1 | [System context](#1-system-context) | Who and what does the planner touch? |
| 2 | [Containers](#2-containers) | What runs, and where? |
| 3 | [Backend components](#3-backend-components) | How is the API put together? |
| 4 | [Frontend screens](#4-frontend-screens) | Which screens exist, and which are still to come? |
| 5 | [Domain model: the school year](#5-domain-model-the-school-year) | What is stored about the year, and how do slots come from it? |
| 6 | [Scheduling pipeline](#6-scheduling-pipeline) | How does a calendar become an accepted plan? |
| 7 | [AI flow](#7-ai-flow) | What happens when Gemma clicks an AI action? |
| 8 | [Data and privacy](#8-data-and-privacy) | What stays on the Mac, and what is denied? |
| 9 | [Tech stack](#9-tech-stack) | Which tools, at which versions? |
| 10 | [Roadmap](#10-roadmap) | What comes in v1, v2 and after? |
| 11 | [What reaches the model](#11-what-reaches-the-model) | Which data can leave for the model, and which never does? |
| 12 | [Frontend shared pieces](#12-frontend-shared-pieces) | Which pieces does every screen reuse? |
| 13 | [The head and its readers](#13-the-head-and-its-readers) | What reads the accepted plan, and what does the check-in write? |
| 14 | [Changes: preview and record](#14-changes-preview-and-record) | How is a change seen first, and how is it recorded? |
| 15 | [Domain model: the scheme of work](#15-domain-model-the-scheme-of-work) | What is stored about her scheme, and how do lessons come from it? |
| 16 | [Domain model: to a saved plan](#16-domain-model-to-a-saved-plan) | Which decisions shape placements, and what is saved? |
| 17 | [Planning the tracks](#17-planning-the-tracks) | How are the core and HL tracks planned, and what flags an HL lesson? |

## 1. System context

Look for the dashed box: everything v1 uses sits on Gemma's Mac, and a single purple arrow leaves it.

![System context: Gemma, the planner on her Mac, Claude Code, the resources folder, the calendar workbook, and later systems](01-system-context.svg)

## 2. Containers

Look for the two things that import the engine (the web app and the API), the one route to a model, through the AiProvider port, and the exporters package, which turns the head plan into an Excel fortnight or Teams text and leaves out AI items she has not reviewed.

![Containers: web app, local API, engine, SQLite file, ResourceGateway, packages/exporters (Excel fortnight and Teams text), the packages/ai AiProvider port with skill registry, stream parser and source check, skill prompts (one with web tools), the Claude Code CLI adapter, and the fake](02-containers.svg)

## 3. Backend components

Look for the direction of the arrows: use cases call ports, while disk, files and the model sit behind adapters at the edge. The M1b routes and tables (disruptions, corrections, events, exams, to-do notes) and the M2 ones (courses, scheme, positions, plans, check-in) and the two export routes (the fortnight as Excel, a group's week as Teams text, each with the warning for AI items left out) all live in the same routes, use cases and repository box; curriculum packs are JSON files behind the PackStore, with only the locked hash in SQLite.

![Backend components: HTTP routes (today with the plan's lesson and assessment for each slot, calendar import and the re-import previewed then applied, corrections, events with "Ask Claude about the ones marked not sure" starting the AI job, disruptions, exams, todos, lesson notes and materials uploads, AI jobs and review; courses, packs, scheme, import preview, build from the pack (a preview), unit totals and suggest-counts (differences or split), positions, plans with the lessons that lost their slot and the stranded lessons that need a decision, placements with declared topics, check-in, assessment rule and skipped drafts, extra time settings, draft and lock, the HL prerequisite map (read, ask Claude, her edit, lock and unlock), export, changes previewed and then applied or recorded only, parity read and its catch-up options, the HL helper read (statuses, runway, the next fortnight with alternatives, the Paper 3 mock, flags)), use cases (loadPlanInputs, assessment rule view, extra time view and lock, propose, accept, undo, check-in, export data, seedM2, build from the pack, unit totals and the split check that refuses a split that does not add up, preview a change, apply a change, preview and apply a calendar re-import (the same file again stores nothing; her hand-fixed report dates are kept unless the school rewrote them), parity, catch-up options, the HL map: propose, review, her edit and the lock that refuses prerequisite changes, the HL helper on the fresh plan, seedIb), job queue, engine, driven adapters (importers read calendar, specification PDF text, planning sheets and assessment schedules, and turn a locked pack into scheme items; exporters write the Excel fortnight and Teams text) with migrations 0001-0015 (0015 the HL map lock), the MaterialStore for uploads and the PackStore, ResourceGateway (finds planning files under Planning/ only), SQLite file and pack files, AI providers](03-backend-components.svg)

## 4. Frontend screens

Look for the split: nine screens are built with M4's prerequisite map and HL helper (Today, the fortnight board, the scheme of work, the slot audit, Setup, Curriculum with its pack review, the HL prerequisite map, Parity, and the HL helper) and the purple ones are where AI shows up. The three grey dashed screens (Coverage, Assessments, Resources) belong to M6 and M7 and are not built. The scheme-of-work screen computes its fit totals in the browser from her unsaved edits, with the same engine rule the API uses. Today's weekly check-in asks "did these happen as planned?" once per group and week, and writes the lesson log; the board's export menu offers the fortnight as Excel and a group's week as Teams text. "A lesson was lost" (M3), opened from Today's "Lessons were cancelled", records a cancellation or her absence; with a plan it lists each missed lesson with her three cover choices and previews the change before she records and applies it, records it and decides later, or cancels. The board opens the same dialog from a lesson's own menu, filled in for that lesson. Parity (M3, `/parity/{courseId}`) shows each group's slack before every checkpoint in words with an icon (level, N spare, N short), each group's next lesson and lessons delivered on the plan made today (a lesson waiting for a decision is never named), the gap only when it is more than the timetable's jitter, the line that explains the jitter, and the teacher-led lessons missed per unit; a short cell has "See options", and each catch-up option's Preview opens the same change preview with only "Record and apply" and "Cancel", because choosing the option is the decision. Setup (`/setup`) is an overview of five sections, each its own page with a menu to the others (Calendar, Groups and courses, Lessons that don't run, Official exams, Timetable); the overview says for each what it holds and, with an icon, what needs her, worked out from the same data the section shows. In Setup, with a plan, confirming a calendar event opens the same change preview first (with no plan it saves at once); "Ask Claude about the ones marked not sure" puts Claude's suggestion, with the AI badge and a reason, on each event, still unconfirmed until she confirms it; importing the calendar again opens a re-import panel with the days that changed, the new wordings and the change preview, or "Nothing changed" in one line for the same file. Lessons left waiting are marked "Needs a decision" on the board and Today, and the out-of-date banner counts them and reopens the cover choices. The HL prerequisite map (M4, `/setup/courses/{courseId}/hl-map`, linked from Groups and courses and from the scheme's read-only prerequisites) shows what each HL topic needs first; "Ask Claude for a map" puts one suggestion with a reason and the AI badge on each topic, she accepts, edits or rejects each (or changes one herself), and she can lock the map once no suggestion waits; a locked map is read-only and unlocking asks her to confirm in the page. The HL helper (M4, `/hl/{courseId}`, nav "HL helper") answers "What can I teach IB H next?" on today's plan: the next fortnight's runway in words with an icon, what is teachable in IB H's next lesson with its reasons, what unlocks later and when ("Unlocks Monday 14 December, after IB S finishes k2 on 9 December"), what is blocked, and the next fortnight's lessons, each with a "Teach instead" menu in two groups (Ready to teach, Not ready yet with why); choosing one opens the change preview of a slot pin under that lesson, and a not-ready choice shows the prerequisite flag there before anything is stored. "Finish by…" on each topic previews a deadline on its last lesson. Below come the Paper 3 mock (its date or "no date yet", and the IB H lessons before it) and the flags, each with what is ready to teach in that lesson instead; a spare lesson with nothing ready says "Nothing is ready to teach in this lesson yet". Parity for IB says IB S and IB H are different tracks, so there is nothing to compare.

![Frontend screens: nine built screens (Today with the plan's lessons, the weekly check-in, where a drafted assessment is sat or not sat and an extra lesson is named as one, A lesson was lost (a cancellation or her absence, her cover choices and the preview with record and apply, decide later or cancel), and lesson notes; the board with lesson cards, spare lessons, extra lessons and drafted assessments with their reason, Needs a decision on stranded lessons, a lesson's menu that opens A lesson was lost for it, the banner that reopens the cover choices, declared band, class filter, undo and the export menu; scheme of work with live totals, import preview, the build from the pack with the same preview, lessons per unit with the AI split and Accept all for this unit, for IB each item's Taught in, HL Available from and read-only prerequisites, the assessment rule card with its drafts, and the Needs more time card with the spread line under the totals; slot audit; Setup in five sections with an overview of what needs her, the re-import panel, timetable picture, events (Claude's suggestions to review, confirming previewed with a plan), exams and positions; Curriculum and pack review with lock; the HL prerequisite map with a suggestion per HL topic to accept, edit or reject, her own change, and the lock; Parity with the slack before each checkpoint in words and an icon, each group's next lesson on the fresh plan, the gap only beyond the jitter, the jitter line, teacher-led lessons missed per unit, and See options with a Preview for each catch-up option, applied or cancelled, and for IB the sentence that the tracks differ; the HL helper with the runway in words and an icon, teachable now with reasons, unlock dates, blocked topics, the next fortnight's Teach instead menu (Ready to teach, Not ready yet) that previews a slot pin, Finish by that previews a deadline, the Paper 3 mock and the flags), the shared pieces and API they use, and three later screens](04-frontend-components.svg)

## 5. Domain model: the school year

The domain model is drawn in three parts: this one, [15](#15-domain-model-the-scheme-of-work) (the scheme of work) and [16](#16-domain-model-to-a-saved-plan) (from slots and lessons to a saved plan). In all three, green is stored and blue is worked out by the engine each time and never stored. Look for the green rows her M1b corrections and confirmations leave: they survive a new import. A course record carries the exam board and the revision weeks its plan keeps, and an official exam names the groups that sit it.

![Domain model, the school year: calendar days (week label, pupil day), timetable versions, groups (track, parallel set), courses (exam board, revision weeks), report windows; her label corrections and import decisions, disruptions, event confirmations, official exams and to-do notes, all stored; slots (open, cancelled or cover) derived from the calendar, the timetable, disruptions and confirmed events](05-domain-model.svg)

## 6. Scheduling pipeline

Look for the amber gates: a candidate revision becomes the head revision only when Gemma accepts the diff, and the accept is refused when the head or the candidate changed after the preview. Before that, each group's history, pins, anchors, cover choices and homework are settled, and what is left to plan goes, as streams and windows, to the planning of each track: the drafts from her rule, the core pace line and the spread, and for IB the HL fill (drawn in diagram 17). The diagram ends at the head revision; how a change is previewed across plans and recorded is diagram 14, and what reads the head is diagram 13.

![Scheduling pipeline: calendar workbook to calendar days, slots, scheme expanded to lessons, history and the freeze horizon (the latest log entry for a lesson wins; buffer lessons that absorbed a loss stay used), per-group sequencing with official exams and the revision block, her cover choices (keep, lost, swap) and homework, the planning of each track (drafts, the core pace line and the spread, the HL fill from the core plan; diagram 17) with report deadlines and her list, buffer and HL order, candidate revision, the candidate's diff with metrics and accept (lessons and drafts that lost their slot, cancelled or gone, listed first; skips and changed answers as corrections; refused when stale), one proposal for each plan a change touches (diagram 14), and the head revision, which is the next plan's previous plan; disruptions include her absence with cover](06-scheduling-pipeline.svg)

## 7. AI flow

Look for what crosses to the model (extracted text, or one timetable picture from data/uploads) and what comes back (JSON), the Claude Code adapter that starts `claude -p` and checks the answer against the schema, then the review step at the end. One skill, `planner-rank-extra-time`, may search and open public web pages; a source it cites counts as checked only when it says so and the stream shows the fetch, and locking her list is its review. A suggestion of the HL prerequisite map (`planner-hl-prerequisites`) sets one HL topic's prerequisites with AI provenance; it is refused while the map is locked, and refused with the loop named when it would make one. A new map sets the course's older waiting map suggestions aside (counted in the run's note), and the map locks only when no map suggestion of the course waits. The job queue runs one job at a time, asks the provider whether it is available before each one, and tells the browser only plain-word progress; a suggestion is applied once, with its provenance, only after Gemma accepts or edits it.

![AI flow sequence: ask (refused when AI is off; a timetable picture is kept in data/uploads), run (one at a time, availability check, provider, Claude Code adapter, claude -p, web tools for one skill, schema and source check), store (a new HL map sets the older waiting map suggestions aside), review (once, with provenance; a suggested timetable sits beside hers; an event suggestion sits on its event and confirms nothing; locking the extra-time list; an HL map suggestion sets one topic's prerequisites, refused while the map is locked or when it makes a loop)](07-ai-flow.svg)

## 8. Data and privacy

Look for the red dashed arrows: each one ends at a guard. Files she attaches to a lesson are checked on the way in, kept in their own folder and never read by a model. Her timetable picture goes to its own folder and is deleted when its job ends. The app itself never calls the internet.

![Data and privacy: what stays on the Mac (resources, database with her plans, decisions, assessment rule and extra-time list, lesson materials, timetable pictures, packs), the upload checks, no outbound fetching by the app, and what is denied](08-data-and-privacy.svg)

## 9. Tech stack

Look for the exact versions: every library built in milestones M1 and M2 is pinned (the Excel writer and the assessment-schedule reader included), and the Word and PowerPoint writers are marked "later".

![Tech stack: runtime, language and lint, web, API, data, tests, office and PDF files, diagrams, AI, with the exact pinned versions](09-tech-stack.svg)

## 10. Roadmap

Look for the order inside v1: one course end to end at a time, before any logins or hosting. M2, M2b (assessments drafted from her report rule) and M2c (spare lessons spread onto her needs-more-time list) are built; M3 (disruptions, reflow, parity) is next.

![Roadmap: v1 milestones, v2, and the 360 platform](10-roadmap.svg)

## 11. What reaches the model

Look for the three purple boxes: extracted text of allowlisted files (for the events marked "not sure", only each wording, its year and its column, never a date), what she types (for lesson counts, topic titles, counts, unit ids and her unit totals; for the needs-more-time list, the unit's pages and her item titles; for the HL prerequisite map, each topic's id, syllabus code and title only), and one timetable picture read only from `data/uploads/`. The red dashed arrow is the lesson materials, which no model reads. The blue box is the public web, which only `planner-rank-extra-time` may search and read; the source check decides which of its pages show as checked.

![What reaches the model: extracted text through the ResourceGateway (planning sheets, a unit's spec pages, chapter slides, calendar event wordings without dates), what she types (for the HL map, topic ids, codes and titles only), and a timetable picture checked by the Claude adapter, all to the Claude model; lesson materials never; one skill reads public web pages, behind a source check](11-what-reaches-the-model.svg)

## 12. Frontend shared pieces

Look for the eight shared pieces every screen reuses; the purple ones are where AI shows up in the GUI: the badge and its popover, the activity drawer with the header job chip and review buttons, and the legend. Engine output carries no badge. Every change to a plan (a first plan from her positions in Setup, or "See what changes" when the plan is out of date on the board, Today or the scheme) opens the one proposal dialog; a fact or decision changed in M3 (a cancellation, her absence, cover choices, a calendar event she confirms, a calendar re-import) is shown in the change preview, with her cover choices, before she records and applies it, records it and decides later, or cancels; a catch-up option on the parity screen uses the same preview with only "Record and apply" and "Cancel". The board draws the plan with lesson cards whose state is written in words.

![Frontend shared pieces: AI badge and popover, proposal dialog and diff, change preview with cover choices (lessons hit, teacher-led lessons lost, a diff per plan, record and apply, decide later or cancel; used for lost lessons, event confirmations and the re-import; a catch-up option is applied or cancelled, with no decide later), lesson card, activity drawer and job chip, legend, API client, engine import, and the API and engine they talk to](12-frontend-shared-pieces.svg)

## 13. The head and its readers

Look for the one arrow that writes: the board and Today, the check-in, the "up to date?" check and the reminders all read the head revision, and the check-in is the one reader that also writes. Her answer (taught, cover, skipped or homework, or "Sat as planned" and "Not sat" for a draft) is appended to the lesson log, never to the head, and for a lesson answered twice the latest entry wins. "Up to date?" makes a fresh plan today on top of the head (the pipeline of diagram 06) and compares the two, history states aside. Parity (M3) reads that fresh plan rather than the head, so a disruption she recorded but has not re-planned is already counted: slack before each checkpoint (spare lessons in the window minus lessons short), the timetable's jitter, the gap today in delivered lessons, and the teacher-led lessons missed per unit. The catch-up options for a group short before a checkpoint (condense two lessons, set one as homework, hold the other groups, use a buffer, or wait for the date the groups are level again) are read from the same fresh plan; each one that changes something is a decision proposed on the head, and choosing it goes through the change apply route of diagram 14. The HL helper (M4) reads the same fresh plan for IB H: each HL topic's status, what is teachable now, the next fortnight's runway and lessons with their alternatives, the Paper 3 mock and the hl-prerequisite flags; a topic she chooses for a lesson (a slot pin) or a "Finish by…" date (a not-after pin) is a decision that goes through the same change apply route. Of the spread it compares only which items got extra lessons, how many, and what was held back: a budget that falls as spare lessons pass, or an item that starts and keeps its extras, is not a change.

![The head and its readers: the accept writes a new head revision (placements, drafts and the spread summary, undo goes to the parent); the board and Today (extra lessons named with their reason), the check-in (extras too), the up-to-date check (with the stranded lessons that need a decision), coverage (M6) and reminders read it; the check-in appends her answer to the lesson log; a fresh plan made today from the head and the log is compared with the head for the up-to-date check, history states and the spread's budget aside, and parity (M3: slack before each checkpoint, jitter, gap today, each group's next lesson and lessons delivered, teacher-led lessons missed per unit) and the catch-up options (condense, homework, hold the others, use a buffer, wait; each decision proposed on the head and chosen through the change apply route) are counted on that fresh plan, and the HL helper (M4: statuses, teachable now, runway, the next fortnight with alternatives, the Paper 3 mock and hl-prerequisite flags) reads it too, its slot pins and Finish by dates going through the change apply route](13-head-and-its-readers.svg)

## 14. Changes: preview and record

Look for the two ways into the stored facts. A change she enters (an absence or cancellation, its removal, event confirmations, cover choices, the timetable, the terms, a plan decision, or a calendar re-import) is first laid over the stored state without writing it, and the same loader reads the inputs before and after, so the preview and the apply cannot disagree. The preview gives one proposal for each plan the change touches, the lessons and drafted assessments it hits, the teacher-led lessons each group loses, and what it would write in the log of lessons already behind her. Those entries carry the planner's own note, so a later cover choice can turn a cover into a skip and removing the disruption deletes them, while her own answers are never touched. "Record and apply" stores the change, those log entries and the accepted plans in one transaction, and stores nothing at all if a plan changed since the preview. A calendar re-import reads the file again through the gateway, lists the days whose hash changed and the wordings she has not seen, and carries only the school's rows: her corrections, confirmations and cancellations sit in their own tables and are never in it; applying is refused if the file changed since she looked. The very file of the last import stores nothing ("Nothing changed"), and a report or parents' evening date she fixed by hand is kept while the school's text for it is unchanged; when the school rewrote it, the school's date is taken and the preview lists it to check. "Record, decide later" and the direct saves store the fact only: the head stays, and the lessons left on cancelled, gone or uncovered slots show as stranded.

![Changes, preview and record: a change she enters (a catch-up option is a plan decision; a calendar re-import brings the new rows of the calendar file, read again through the gateway, diffed by hash, with its new wordings (the same file again: nothing changed; her hand-fixed report dates kept unless the school rewrote them), and never carries her own corrections, confirmations or cancellations) is laid over the stored facts and decisions (read only); loadPlanInputs reads the inputs before and after; previewChange gives one proposal per plan touched (cover choices that settle lessons waiting for a decision count as touching it), the lessons and drafts hit, teacher-led lessons lost and the log entries for past lessons (marked as the planner's own: cover or skipped, re-set by a later cover choice, deleted when the disruption is removed; her own answers left alone); her choice (record and apply, record and decide later, or cancel with nothing stored); one transaction stores the change and its log entries and re-makes each accepted plan, comparing its key, else 409 with nothing kept (a re-import whose file changed since the preview is refused with 409 too); the head moves only for accepted proposals; direct saves of the timetable, terms, a cancellation or a calendar import record now and decide later; stranded lessons are derived from the head and the stored facts](14-changes-preview-and-record.svg)

## 15. Domain model: the scheme of work

Look for the locked pack on the left: her scheme items follow its chapters, and a pack with unmapped in-scope points cannot be locked. For IB (M4), an item's prerequisites name only core topics and never form a loop, and say who set them (a reviewed suggestion of the HL map, with its AI provenance, or her); while her HL map is locked no save may change a prerequisite, though the plan reads them either way. An HL item may carry an "available from" date. Her lessons per unit (M4) sit beside the items, one total for a unit's core topics and one for its HL-only topics: an AI split is used only when each track's topics add up exactly to their own total. Her assessment rule (M2b) and her extra-time settings and locked list (M2c) are stored per course; a lesson's extra lessons (`x:item#n`) follow its own. Every stored item carries its provenance, and AI items wait for her review.

![Domain model, the scheme of work: course, curriculum pack (a JSON file, its hash lock in SQLite) with chapters, spec points and the packRefs that link items to chapters; scheme items (built from the pack or imported; a count of 0 is not set and blocks planning; prerequisites on core topics only with no loops and who set them, an HL available-from date), the HL map lock that freezes prerequisites, her lessons per unit and track (a core total, and an HL-only total under the unit id with :hl, which a split must add up to), group overrides, assessment details linked to a report, her assessment rule, her extra-time settings and list, stored AI runs and items, all stored; lessons derived per group, with extra lessons from the locked list; provenance on every stored item](15-domain-scheme.svg)

## 16. Domain model: to a saved plan

Look for the blue box in the middle: placements are worked out on each plan run from slots, lessons and her decisions (pins, merges, spare-lesson edits keyed by slot, cover choices, homework and pace holds, positions and the lesson log), and never stored on their own. Her assessment rule drafts assessments (DraftPlacement), and a group with no lesson for one gets a conflict instead. An official exam becomes the plan's last checkpoint, named by its code. When IB S finishes each core topic (CoreFinish, with each group's own lesson counts) and where each HL topic stands (HlStatus: done, teachable, unlocks or blocked) are worked out from the core group's placements (M4). A proposal (candidate, diff and before-and-after metrics) is never stored; accepting it adds an immutable revision to the plan's chain, only if the head and the candidate are still the ones she saw, and undo moves the head back to the parent.

![Domain model, to a saved plan: slots and lessons; her pins, merges, spare-lesson edits, cover choices, homework and pace holds (M3), positions and the lesson log, scheme items and assessment details, her assessment rule, official exams and revision weeks, all stored; derived placements (history states, spare and revision lessons, viaCover, stranded lessons never stored), assessment anchors, conflicts, checkpoints, overflow and absorbed buffers, drafts from her rule, and core finish and HL status (M4); proposals with metrics, never stored; plan chain and revisions saved on accept](16-domain-plan.svg)

## 17. Planning the tracks

Look for the order: the core track is planned first, and the HL fill reads its result. The pace line keeps parallel core groups level at each checkpoint, unless holding a group level would leave its own content unplaced, and turns their free slots into spare lessons; her pace holds defer lessons past a checkpoint. With her assessment rule on (IAL), the sequencer runs twice: the first pass decides which of her assessments count for each report, and the drafts it leads to are anchors in the second. The spread (IAL) gives spare lessons to her locked "Needs more time" list, one extra lesson per pass in priority order: it keeps her buffer, holds back an extra that would make a group newly late at an earlier deadline, and lets an item already started keep its extras. For IB (M4), with one core group and one HL group, the HL group is not on the pace line: when each core topic ends in IB S's plan (Core finish) decides when each HL topic becomes eligible, and IB H's slots are taken in order with the topic in progress, else the first eligible topic in her HL order, else a spare lesson; an HL lesson it never places is overflow. Her pins and frozen HL lessons stay where they are, and one placed before its prerequisite ends is an `hl-prerequisite` conflict. Each track plans against the course's checkpoints without the other track's dated assessments, so an HL mock does not rename IB S's spare lessons.

![Planning the tracks: streams and windows per group from diagram 06; drafts from her rule (IAL) with a first pass and anchors for the second; checkpoints per track, without the other track's dated assessments; the core pace line (parallel groups level, spare lessons, her pace holds); the spread (IAL) onto her locked list with her buffer kept; core finish from the core group's placements; the HL fill for IB H (the topic in progress, else her first eligible topic, else a spare lesson; never placed: overflow) from her HL order, prerequisites and available-from dates; the hl-prerequisite flag for her pins and frozen lessons placed before their prerequisite ends; the candidate revision going to the diff and accept of diagram 06](17-planning-the-tracks.svg)

## How to update

If you are Claude, follow the `architecture-visual-docs` skill (`.claude/skills/architecture-visual-docs/SKILL.md`): it says which diagrams a given change touches and what to report. In short:

1. Edit the `.d2` file in `src/`. Shared colours and edge styles live in `src/_style.d2`; the full colour legend is `src/_legend.d2`.
2. Run `sh docs/design/render.sh` from the repo root. D2 comes from `mise.toml` (`mise install` once).
3. Open the SVG and look at it. Check for overlapping labels and text too small to read.
4. Commit the source and the SVG together.

`sh docs/design/render.sh --check` re-renders and fails if any committed SVG differs from its source. CI uses it to catch stale diagrams. Rendering is deterministic, so an unchanged source always gives an identical SVG.

Layout: ELK is the default. Diagrams 01, 03, 05, 06, 13, 14, 15, 16 and 17 set `layout-engine: tala` at the top of the file because it gave a more compact result. Diagram 08 sets `layout-engine: elk` because its tala layout changed on every render. Keep each diagram to about twelve nodes; split it if it needs more.

## Screenshots

Real screenshots from browser validation live in `screens/`, named `mN-screen-name.png`. All of them show the synthetic school year, never real data.

Milestone M1 (calendar, timetable, slots, Setup, board, Today, slot audit):

| Screen | Screenshot |
|---|---|
| Setup: calendar import with its findings, terms, timetable | ![Setup](screens/m1-setup.png) |
| Board: one fortnight, Week 1 beside Week 2 | ![Board](screens/m1-board.png) |
| Today: the day's lessons and what is coming up | ![Today](screens/m1-today.png) |
| Slot audit: lessons per teaching block and group, days off | ![Slot audit](screens/m1-audit.png) |

Milestone M1b (her corrections, cancelled lessons, calendar events, exams, board filter and week view, to-do notes):

| Screen | Screenshot |
|---|---|
| Setup: calendar events she confirms, with possible-disruption markers | ![Setup events](screens/m1b-setup.png) |
| Slot audit: lessons that will not run, last lessons and official exams | ![Audit](screens/m1b-audit.png) |
| Board: one week, with the class filter | ![Board week](screens/m1b-board-week.png) |
| Today in the dark theme, with to-do notes | ![Today](screens/m1b-today.png) |

Milestone M2 (pack review, scheme of work, plan proposals, check-in), all from synthetic data in the dark theme:

| Screen | Screenshot |
|---|---|
| Pack review: a draft with the AI badge, the AI's doubts and the lock panel | ![Pack review](screens/m2-pack-review.png) |
| Scheme of work: lesson counts with live totals for each group | ![Scheme](screens/m2-scheme.png) |
| Board: the fortnight with the plan's lessons, a spare lesson and assessments | ![Board with the plan](screens/m2-board-plan.png) |
| Proposal: what moves and why, before she accepts | ![Proposal](screens/m2-proposal.png) |
| Today: the weekly check-in, one click for each group | ![Check-in](screens/m2-checkin.png) |
