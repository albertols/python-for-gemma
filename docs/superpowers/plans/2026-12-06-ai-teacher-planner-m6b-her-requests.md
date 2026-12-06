# AI Teacher Planner M6b: Gemma's requests after M6

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The small fixes Gemma asked for while M6 went live (6 Dec 2026).

**Architecture:** Changes stay inside the existing modules: `PlanNotices` and the plan routes for undo, the board's `SlotCell`/`LessonMenu` and drawer for assessment cards, the scheme screen for added rows, `pack-review.ts` for the lock blockers, and `board-plan.ts` for the declared band. One new route, for redo.

**Tech Stack:** As the index: TypeScript, Hono, SQLite, React, Vitest, playwright-bdd with axe.

**Spec:** `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md`, plus her words quoted in each task. Index and constraints: `docs/superpowers/plans/2026-11-24-ai-teacher-planner-v1.md`.

## Global Constraints

- Everything in the index's Global Constraints and Rules (engine pure, nothing applied silently, every plan change undoable, no student data, axe in both themes, keyboard first, no `alert`/`confirm`/`prompt`: in-page dialogs only).
- Plain words for Gemma; one sentence per message.
- Migrations continue from 0023 (0022 is the assessment sittings).
- Her live planner (port 4319) is never touched by a task. Real-data checks run on copies, counts only.

## Review Focus

1. Undo then Redo returns exactly the head she had, and Redo is refused (with a plain sentence) once anything newer was accepted.
2. Two courses that can both undo: each button says which course, so she never presses the wrong one.
3. An assessment card's menu never offers an action the engine would refuse (Move to… for a dated assessment).
4. A row added to the scheme keeps its place when the scheme is re-imported or re-ordered, and the plan goes out of date (never re-plans silently).
5. The declared band names the most recent topic first, so a cut-off face never reads as the first topic of the year.

---

### Task R.1: Undo says what it takes back, asks first, and can be redone

Her words (6 Dec): she pressed Undo by accident on the Board. Queued: "Undo should say what it takes back and ask, plus a Redo right after." She also saw two identical "Undo last change" buttons: they are one per course (IAL, IGCSE), with the course only in a screen-reader span.

- The button reads visibly "Undo last change to {course title}".
- Pressing it opens an in-page dialog: "Undo "{label}" for {course title}? The plan goes back to "{parent label}"." with Undo and Keep it.
- After an undo, a "Redo" button for that course appears beside it, until another revision is accepted for that course. Redo moves the head back to the undone revision. API: `POST /api/plans/{courseId}/redo` with `{ revisionId }`; 409 with a plain sentence when the head is no longer the undone revision's parent.
- Tests: domain/API for redo (and refusal), web for the dialog and the visible course name, one e2e scenario with axe in both themes.

### Task R.2: An assessment card has a menu

Her words: "the board does not allow me to open the options for a lesson on 11D" (the lesson held an assessment).

- An assessment card gets the lesson menu with "Open the lesson". The drawer shows the assessment: title, type, date and department date, marks, minutes with extra time, what it covers, and its state with the Sat box (the same rule as the Assessments screen, `answerRequest` for drafts).
- "Move to…" is offered only for an undated assessment of hers; a dated one says "Its date is set in the scheme of work" with a link to its row.
- Tests: web model and component tests, one e2e step with axe.

### Task R.3: Add a row to the scheme

Her words: "Tues 22 Dec should be a revision class before the mocks for 11D" (the controller had to add the row by API).

- On the scheme screen, "Add a row" after any row: kind (Revision, Project, Assessment), title, lessons (or, for an assessment, date, marks, minutes, whole lesson). Provenance teacher. The plan goes out of date as for any scheme edit.
- A row she added is kept by a re-import of the planning sheet (shown in the preview as "Kept: added by you").
- Tests: web, API (re-import keeps it), one e2e scenario.

### Task R.4: Small wording fixes

- Pack lock: the blocker names the units ("Unit 2 and Unit 5 are not marked as checked."), never a count alone (she read "2 units" as the two units she does not teach).
- The declared band leads with the most recent topic: "Ratio Analysis (and 7 earlier topics)"; the full list stays in the description. Update `declaredBand` and its tests.
- Redo is offered only straight after an undo made with the new button: store the undone revision on the plan (migration 0023, `plans.redo_id`, cleared by any new head). Old undone revisions from before R.1 are never offered. (Seen on her data: IB offered Redo of the 4 Dec change she had asked to undo.)
- Tests for each; e2e text where it shows.

### Done, 6 December 2026

- **R.1 Undo and Redo** (0f8f4e0, 6072970): the button names its course, an in-page dialog asks first, and Redo comes right after an undo.
- **R.2 Assessment card menu and drawer** (c697f0e): no "Move to…", because the engine refuses it.
- **R.3 Add a row** (303b472, 51d2e49): rows she creates carry `addedByHer` and a re-import keeps only those. Her three existing created rows were marked at her planner.
- **R.4** (0dc1fdc): Redo is stored (`plans.redo_id`, migration 0023) and offered only right after an undo; the lock blocker names units; the declared band leads with the latest topic; drawer fixes.
- Each task was reviewed, with fix rounds where needed. Full run: typecheck, lint, 3010 unit tests, 308 browser scenarios, diagrams up to date. Her planner was restarted after each task, with a backup each time.
- Data entered at her ask: the IB formatives (7 Oct, 19 Nov) as sat; 11D's Mock revision (22 Dec); 11D's 1 Dec 12-mark marked sat.
