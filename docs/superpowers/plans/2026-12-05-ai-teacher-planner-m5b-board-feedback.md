# AI Teacher Planner M5b: her board feedback, homework reminders and topic PowerPoints

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Do what Gemma asked for after trying M5, before M6 (IGCSE, 11D).

**Why (her words, 4–5 Dec 2026):**
- "It would be nice to be able to move between days and fortnights etc with simple arrows on either side or at the top, instead of looking for next."
- "I like that I have the option of attached files and adding comments to plan each lesson — this would be nice to be able to see directly in the Day View instead of having to click into each lesson."
- "When clicking the three dots on a lesson, it would be nice for the Plan for lesson and Materials to appear at the top, and the Actions part to be below."
- "Being able to click directly on a lesson and have it expand to see the written plan and materials, instead of having to click on the three dots each time."
- "The Today tab could be a little more visually appealing."
- "An option to add the HW and then this appears as a reminder to check at the beginning of the next lesson or when it is due, as this is often something I forget to do." Design agreed on 5 Dec: what the homework is and when it is due (by default the group's next lesson); Today shows "Check homework: …" on the due day; the next lesson's card shows it at the top; she marks it "Checked" and it goes. It is separate from "Set as homework", which replaces a whole lesson.
- "Having the PowerPoint linked from the Packs with the planner would be great, so that when a particular topic is being covered, that PowerPoint … can automatically be attached … and not having to be uploaded every time."
- Check-in wording (4 Dec): "Skipped" becomes "Not finished: teach it again", plus "Half done: carry on next lesson" ("I think the new labelling options are better than skipped").
- Later, not in this plan (v2): homework set as an assignment in Teams. It needs her school's Microsoft 365 and its permission.

She opted out of design questions ("dive in and I can let you know as we go"); the layout calls below are the controller's and can be changed.

**Architecture:** Mostly web. Homework reminders add a table (migration `0019_homework_reminders.sql`) and routes. Topic PowerPoints add a read-only index over the existing allowlist (`{ial,ibdp,igcse}/1. Content/**/PP/*`) through `ResourceGateway`; names and paths only, never file contents, never to a model. "Half done" adds one lesson-log outcome to the engine.

**Tech Stack:** As the index. Nothing new.

**Spec:** `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md` (sections 6 rules, 10.8, 12; the weekly check-in; materials per lesson from M2); ADR-011 (resources boundary). This plan's "Why" is the requirement record.

## Global Constraints

The index's Global Constraints, Conventions and Shared contract apply (`docs/superpowers/plans/2026-11-24-ai-teacher-planner-v1.md`): the engine is pure; nothing applied silently (plan changes go through a preview; facts and notes she types are saved as she saves them); dark by default with a light option, contrast 4.5 to 1, keyboard with visible focus, no meaning by colour alone, tests find elements by role and name, axe in both themes at the end of every screen test, phone width 390 px without page scroll sideways; every free-text field carries "No student names."; no student data; files are read only through `ResourceGateway` and its allowlist, and nothing from the resources folder reaches a model; real-data checks only on a copy, never on port 4319 or 4321. A contract change updates the index's Shared contract and its diagram in the same commit.

## Review Focus

1. **A folder under `1. Content` named after a student** (the PR's residual risk): the PowerPoint index lists only `.pptx`/`.ppt`/`.key`/`.pdf` files under a `PP` folder whose topic folder starts with a sub-topic code, shows file names only, and is covered by the gateway's existing denials.
2. **Homework due on a day with no lesson** (holiday, cancelled, cover): the reminder shows on the next day she teaches that group, never lost, never shown twice.
3. **"Half done" twice in a row** on the same lesson: the lesson carries on again; parity and coverage count it once.
4. **Arrows at the edges of the year:** the previous/next arrows say there is nothing before 4 Sep or after 29 Jun instead of showing an empty page.
5. **A long written plan or many files on a card in the Day view:** it stays readable and the page does not jump.

---

### Task B.1: Check-in wording and "Half done"

- [ ] The weekly check-in's "Skipped" reads **"Not finished: teach it again"** everywhere it is shown (check-in, history, drawer, exports' wording); stored value unchanged.
- [ ] New outcome **"Half done: carry on next lesson"** (stored as a new lesson-log outcome, e.g. `half`): the lesson is not delivered; the engine places it again in the group's next free slot as "{title} (continued)", like a skipped lesson, and history shows it as half taught. The drawer's "Why is this here?" says "You marked this lesson half done, so it carries on here." Parity and coverage count it as one lesson.
- [ ] Fix the "Lessons per unit" rows that read "Unit Unit 1: …".
- [ ] Tests first: engine (half done re-places once, twice in a row still one lesson), web wording, e2e check-in with both outcomes; axe both themes.
- [ ] Commit `feat(planner): Not finished and Half done in the check-in`.

### Task B.2: Arrows to move between days, weeks, fortnights and months

- [ ] Each board view gets a **"←" and "→" button either side of the date heading** (accessible names "Previous day"/"Next day", "Previous fortnight", … matching the view), plus the keyboard: **Alt+← / Alt+→** on the board. The existing text buttons go; "Today"/"This fortnight" stays as one button.
- [ ] At the year's edges the arrow is disabled with a reason ("Nothing before 4 September").
- [ ] **Double-click a day** (its column heading or an empty part of the column) in the week or fortnight view opens that day in the Day view; the keyboard equivalent is Enter on the day's column heading, which becomes a button named "Open {weekday} {date}". (Gemma, 5 Dec: "it would be nice to be able to double click on a day in week or fortnight view in the planner and be able to open the Day.")
- [ ] **The date lookup goes to that day:** "Go to the … with this date" opens the Day view of the date she typed, whatever view she was in; switching to Week, Fortnight or Month then shows the week, fortnight or month that holds it with **that day highlighted** (outline and the words "Selected day", not colour alone). The chosen day travels in the address (`day=`) so it survives a reload. (Gemma, 5 Dec: "when I search for a particular day in the date lookup it does not appear as a Day … then if I click week or fortnight it shows that day highlighted.")
- [ ] Tests first; axe both themes; 390 px.
- [ ] Commit `feat(web): arrows to move between days and fortnights`.

### Task B.3: The lesson's plan and files where she looks

- [ ] **Drawer:** "Plan for this lesson" and "Materials" first, then "Why is this here?", then Actions.
- [ ] **Click (or Enter) on a lesson on the board** expands it in place to show its written plan (first lines, with "Show all") and its files (names, open links); a second click collapses. "Open the lesson" (drawer) and the ⋯ menu stay. One expanded lesson at a time.
- [ ] **Day view:** each lesson card shows its written plan and files directly, without expanding.
- [ ] Tests first; the "Open {visible words}" name from 5.2 still holds; axe both themes; long plan and many files stay readable.
- [ ] Commit `feat(web): the lesson's plan and files on the board`.

### Task B.4: Homework reminders

- [ ] Migration `0019_homework_reminders.sql` (0018 went to Task B.1's half-done outcome): one row per homework she sets on a lesson: course, group, lesson id, text (≤ 200 characters, "No student names."), due (`next-lesson` or a date), checked at (null until checked). Routes under `/api/homework` (guard `lesson-plans` edit for writes, view for reads).
- [ ] From the lesson (drawer and menu): **"Add homework"** with the text and "Due: next lesson with {group}" (default) or a date.
- [ ] **Today** shows "Check homework: {group}, {text}" on the due day (resolved: the group's next lesson after the one it was set in, or the date; if that day has no lesson with the group — holiday, cancelled, cover — the next day she teaches them). **The next lesson's card** shows the same reminder at the top. **"Checked"** removes it (stored; undo by "Not checked yet" in the lesson's drawer).
- [ ] Separate from "Set as homework" (which replaces a lesson); the menu labels make that clear ("Add homework for after this lesson" vs "Replace this lesson with homework").
- [ ] Tests first (due-day resolution over holidays and cancellations, never shown twice); e2e: add, see on Today and on the next lesson, check; axe both themes.
- [ ] Commit `feat(planner): homework reminders`.

### Task B.5: A brighter Today

- [ ] Today keeps its content (today's lessons, reminders, report deadlines, parents' evenings, the check-in, to-do notes, now homework reminders) and becomes easier to scan: a header with the date, week label and "N lessons today"; today's lessons as a timeline of cards in the group colours (with text, never colour alone) showing each lesson's plan and files (as B.3's Day view); reminders and deadlines in a side column on wide screens, below on narrow; empty sections collapse to one quiet line.
- [ ] Screenshot before and after in both themes; axe both themes; 390 px.
- [ ] Commit `feat(web): a brighter Today`.

### Task B.6: Her topic PowerPoints on every lesson of the topic

- [ ] A read-only index (API, through `ResourceGateway` only) of the files under allowlisted `…/1. Content/**/PP/*` folders: course folder (`ibdp`, `ial`, `igcse`), topic folder, file name, size, modified date. Names only; no file is opened or read except when she presses "Open".
- [ ] **Matching:** a topic folder whose name starts with a sub-topic code (IB: "4.1 Intro to Marketing") is matched to the pack chapter with that number; its files are listed under **Materials** on every lesson of that chapter as "From your content folder" (marked differently from files she attached herself). For a course whose folders are not named by code (IAL, IGCSE), Setup → Groups and courses gets "Link a content folder to a chapter" (stored once per chapter).
- [ ] **Open:** streams the file through `ResourceGateway` with its content type so it opens in PowerPoint on her Mac; refused for anything outside the allowlist (test).
- [ ] Nothing from these files goes to a model, and no file names go into exports (test).
- [ ] On a copy of her real data with her real resources folder (local only, skipped when absent): counts only — how many IB chapters get files, and that no denied folder appears.
- [ ] Diagram 08 (data and privacy) and 03; Shared contract.
- [ ] Commit `feat(planner): her topic PowerPoints on each lesson`.

### Task B.7: Gate

- [ ] Full run green; the controller's Claude in Chrome pass of every changed screen (keyboard path included) with screenshots `m5b-*.png`; diagrams and both CLAUDE.md files true.
- [ ] Gemma tries it on her real data (restart her planner after a backup): arrows, expanding a lesson, a homework reminder, her IB PowerPoints on a lesson, Today. Note what she says in the PR.
- [ ] Commit `docs(planner): M5b gate`, tag `planner-m5b`, push, update the PR.

### Task B.6a: What the gate's Chrome pass found

Seen by the controller in Claude in Chrome on 6 Dec (synthetic data), before Gemma's try-out:

1. **A double-click on a day also selects the page's text** (the browser's word/paragraph selection paints the page blue). Prevent the selection for that double-click only (e.g. `preventDefault` on the second mousedown of the day column, or `user-select: none` on the column chrome), without stopping text selection elsewhere.
2. **The expanded lesson's text in the week and fortnight grids is too small** (about 11 px; `LessonGlance` in a grid cell). Use at least the card's own body size (about 13 px) with the plan's first lines and file names readable at the default zoom; keep 390 px without sideways scroll.

- [ ] Tests first (a browser check that `window.getSelection()` is empty after a double-click on a day; the computed font size of the expanded glance in a grid cell is at least 13 px), fix, run the board scenarios and `pnpm test`; axe both themes. Commit `fix(web): what the M5b Chrome pass found`.

### Task B.6b: IAL chapters whose PowerPoints did not link

Gemma, 6 Dec: "Some of the IAL chapter powerpoints have not correctly linked so some are still missing from the Setup. You should be able to find those powerpoints here: `ial/1. Content/Y13 Content/Unit 4 Global Business/Content`." The controller looked at that folder's shape (numbers and counts only): its topic folders `1`–`4` hold chapter folders. Two shapes were missed:

1. **Chapter folders named with a "C" prefix:** `C27 …` to `C31 …` (topic 2). A leading `C` (or `Ch`/`Chapter`) followed directly by the chapter number counts as that chapter number; nothing else changes in the number rule (one or two digits, not a year, not a date).
2. **PowerPoints directly in a chapter folder, with no PP subfolder:** chapters 33, 35, 36 and 37 (and one `C` folder). Presentation files (`.pptx`, `.ppt`, `.key` only — not PDFs or Word files) directly inside a number-led chapter folder are offered like files in a PP folder. Files in any other subfolder stay out, and every folder-name rule from Task B.6 still applies.
3. **Two folders with the same chapter number** (chapter 27 in topic 1 and `C27` in topic 2): both are offered for that chapter; she accepts one or both.

- [ ] Tests first on synthetic trees (C-prefixed names; presentations directly in a chapter folder, while PDFs/Word files beside them and files in other subfolders are not offered; a duplicate number offering both); the gateway refuses anything else (as B.6); the local-only golden test reports counts only (chapters with files, suggestions, refused).
- [ ] On a fresh copy of her data, counts only: how many of the 16 IAL chapters now have PowerPoints offered.
- [ ] docs/security.md and diagram 08 say exactly what is now offered; Shared contract.
- [ ] Commit `fix(planner): IAL chapter PowerPoints in C-named folders and without a PP folder`.

### The gate, 6 December 2026 (what actually happened)

- Full run green (typecheck, lint, `pnpm test`, `pnpm e2e` 282–288 scenarios across the last tasks, diagrams up to date).
- The controller's Claude in Chrome pass on synthetic data: arrows and Alt+←, double-click a day, the date lookup with "Selected day", expanding a lesson, adding homework and seeing "Check homework" on the next lesson's card; no console errors. It found two small things (text selected on a double-click; tiny expanded text), fixed in Task B.6a. Screenshots: `m5b-today.png`, `m5b-today-light.png`, `m5b-board-homework.png`.
- Gemma tried it on her real data. She pressed Undo by accident (restored by the controller at her ask) and found IAL PowerPoints that did not link (Task B.6b). She then asked to move on to M6 and to collect further requests on functionality, usability and linking materials after M6.
- Privacy: the PowerPoint index was reviewed four times (files only directly in a topic's PP folder or loose presentations in a numbered chapter folder; folder names checked word by word; the gateway itself refuses anything deeper). The controller's checks on her folder printed counts and word shapes only.
- After M6: her next round of requests; queued so far: Undo should say what it takes back and ask first, with a Redo right after.
