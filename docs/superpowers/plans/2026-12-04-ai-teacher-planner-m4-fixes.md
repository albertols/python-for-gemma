# AI Teacher Planner: fixes found at the M4 gate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix what Gemma met on her real IB data at the M4 gate (4 Dec 2026), before M5.

**Why:** She asked: "yes go ahead, fix those first". Each item below was seen on her data; the M4 ledger (`.superpowers/sdd/2026-11-24-ai-teacher-planner-m4-ib-hl-helper/progress.md`, "FOUND" lines) has the details.

**Architecture:** Small changes across `packages/importers` (pack lock), `packages/domain` (one property test), `apps/api` (map lock, undo, course end, assessment rule) and `apps/web` (pack, map, scheme, HL helper screens). One migration (Task F.5).

**Tech Stack:** As the index. Nothing new.

**Spec:** `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md` (rules 3 and 4: nothing applied silently, decisions stored and placements derived, undo); `docs/superpowers/specs/2026-11-29-ai-teacher-planner-assessment-rule-design.md` ("IB switches it on in M4 with its own defaults; drafts follow the core track only"); ADR-016 (locked packs), ADR-019, ADR-020.

## Global Constraints

The index's Global Constraints, Conventions and Shared contract apply (`docs/superpowers/plans/2026-11-24-ai-teacher-planner-v1.md`): the engine is pure; nothing applied silently; every change is a preview she accepts and can undo; AI items keep provenance and need her review; dark by default, contrast 4.5 to 1, keyboard with visible focus, no meaning by colour alone, tests find elements by role and name, axe in both themes at the end of every screen test; no student data; real-data checks only on a copy, never on port 4319 or 4321. A contract change updates the index's Shared contract and the diagram it touches in the same commit.

## Review Focus

1. **Her real data must stay valid after each change.** A stricter lock or a new required field must not make her locked IB pack, her locked map or her accepted plans unreadable or "out of date". Each task that tightens a rule checks it against a copy of her data (`/private/tmp/claude-501/-Users-gemmakelly-PycharmProjects-python-for-gemma/e5805adc-e734-4468-91fb-f48e39a9e755/scratchpad/m4-live/real-copy-2112/`, port 4327) and reports counts only.
2. **Undo after an accepted change** puts that course's own decision rows (pins, merges, homework, holds, cover choices) back as they were, and the plan reads up to date. Facts (absences, closures, calendar rows) and school-wide rows (event classifications, timetable, terms) are not deleted by undo (spec 10.8, appendix B, ADR-010): their lessons show as stranded again, as today.
3. **A refusal names what to do,** in one plain sentence, on the screen where she can do it.
4. **Two-year course:** IAL and IGCSE courses with no end date behave exactly as now.
5. **IB drafts follow IB S only;** IB H never gets a drafted assessment.

---

### Task F.1: A flaky property test

`packages/domain/src/revisions.prop.test.ts`, property "CE1" ("a note edited on a locked row, or a title, changes no key and no plan"), failed once in a local full `pnpm test` run on 4 Dec, and failed in CI on the `planner-m4` push (run on a774838) with "Test timed out in 5000ms" (it took about 5.6 s). So far it looks like slowness, not a wrong answer; but twice before (Tasks 3.5a and 4.1a) a property that failed now and then was a real engine bug, so check both.

- [ ] **Step 1:** Measure CE1's time per run and find what makes it slow (a full plan per run? a large arbitrary?). Then look for a logic failure as well: run the property with many more runs (`numRuns` raised locally, or `fc.assert(..., { seed, path })` from the failure output if any is kept) until it fails; keep the seed and the shrunk counterexample.
- [ ] **Step 2:** Root cause (superpowers:systematic-debugging). If it is an engine bug, add the counterexample as a fixed unit test (RED), fix, GREEN. If the property itself is wrong, correct the property and say why in the report.
- [ ] **Step 3:** Make it fast enough to keep well inside the default timeout on CI (smaller arbitraries or fewer runs with the same coverage; never just a longer timeout unless the report shows why). `pnpm test` twice in a row, both green. Commit `fix(domain): …` or `test(domain): …` as fits.

### Task F.2: The pack can be corrected and locked again

Seen: on the pack screen she linked chapter 3.6 (left unlinked by the draft, filed under Unit 1) to spec point 3.6 (Unit 3, HL only). The chapter kept `unitId: "u1"` and `hlOnly: false`, and lock accepted it, so the scheme built 3.6 as a core item after Unit 1. After the controller corrected the draft, the pack screen offered no way to lock again, because a locked pack already existed.

- [ ] **Step 1: Failing tests.**
  - Importers: `packIssues` (or the lock check) refuses a chapter whose `unitId` differs from the unit of every spec point it links to, in one sentence naming the chapter and both units. A chapter linked only to HL-only points with `hlOnly: false` is refused the same way.
  - Web, pack screen: linking a chapter to a spec point sets the chapter's unit to the point's unit when the chapter had no link before, and `hlOnly` to true when every linked point is HL only. She can still change both by hand.
  - API and web: when a draft exists that differs from the locked pack, the pack screen shows "Your changes are not locked yet" and a "Lock again" button. Locking replaces the locked pack, and the scheme then offers "Build from the pack" as usual.
  - Browser: correct a chapter's unit on a locked pack, then lock again.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS). Then on a copy of her data: her locked pack still loads, and the current draft (already corrected) can be locked again; report counts.
- [ ] **Step 5:** Commit `fix(planner): a pack can be corrected and locked again; lock refuses a chapter filed under the wrong unit`.

### Task F.3: The map cannot be locked with topics never reviewed

Seen: HL items added to the scheme after Claude's proposal had no suggestion and no prerequisites of hers; the map showed `waiting: 0` and lock accepted them, so they ran ahead of IB S in the plan.

- [ ] **Step 1: Failing tests.** An HL topic is *reviewed* when its prerequisites were set by her (`prerequisitesProvenance.origin` is `teacher`), or by an accepted or edited suggestion. A topic with neither counts in `waiting` and makes `POST /api/hl-map/{courseId}/lock` answer 409 `unreviewed`, naming the topics. On the map screen such a topic shows "Not reviewed yet" with two actions: pick prerequisites (as now) or "Needs nothing first", which stores an empty list as hers. "Propose" also covers topics that have no suggestion yet. Browser: a new HL topic blocks the lock until "Needs nothing first" is pressed.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS). On a copy of her data her locked map stays locked and readable, and `waiting` is 0 (every topic there was reviewed on 4 Dec); report the count.
- [ ] **Step 5:** Commit `fix(planner): the HL map cannot be locked while a topic waits for review`.

### Task F.4: Undo takes back the decisions it stored

Seen: she accepted a "Teach instead" choice (a slot pin), then asked for it to be undone. `POST /api/plans/{courseId}/undo` moved the head back to its parent, but the pin stayed in the stored decisions, so the plan read "out of date" and the next proposal put the choice back.

**Ruling (controller, 4 Dec, from the spec):** undo restores only the course's own decision rows (pins, merges, homework, holds, cover choices) to what they were before the change that made the head. Facts and school-wide rows stay: spec 10.8, appendix B and ADR-010 say undo "does not delete the fact", and `apply-change.test.ts` already checks that the lessons show as stranded again. The before-rows are stored with each revision once, when it is written (migration `0016`), so revisions stay immutable. The undo request carries `baseRevisionId`; a head that moved, or a decision row changed since that change, answers 409 and stores nothing, so a later choice is never wiped silently.

- [ ] **Step 1: Failing tests (API, against a seeded throwaway database):** for a `decisions` change (pins, merges, holds, homework) and for cover choices: accept, undo, then the course's decision rows equal those before the change, the plan reads up to date, and a new proposal has an empty diff. Two changes, two undos: both restored, in order. An absence: undo keeps the absence and its lessons show as stranded again (as today). Stale `baseRevisionId` → 409, nothing stored; a decision row changed after the change → 409 naming it. A first plan (no parent) cannot be undone, as now.
- [ ] **Step 2–3:** Migration `0016_revision_decisions.sql`; implement; run (PASS); `pnpm e2e` for the undo scenarios (web sends `baseRevisionId`). Update the index's Shared contract (the undo request), ADR-019 with a short amendment, and diagram 14.
- [ ] **Step 4: Commit** `fix(api): undo takes back the decisions the change stored`.

### Task F.5: A course that runs into next year

Seen: the IB scheme for both years showed a red "67 lessons do not fit" box, because the planner only knows this school year. (Her scheme now holds Year 1 only, but Year 2 will come back next year, and IB is always two years.)

- [ ] **Step 1: Failing tests.** Migration `0017_course_end.sql`: `courses.ends_on text null` (an ISO date; for `ib-business` she will set May 2028). `PUT /api/courses/{id}` accepts `endsOn` (a date or null). `GET /api/scheme/{courseId}` totals gain `continuesAfter: boolean` (true when `endsOn` is after the last date of the imported calendar). On the scheme screen, when `continuesAfter` is true and lessons do not fit this year, the totals box is neutral, not red, and says "N lessons continue after this school year (the course ends <Month Year>)". With `endsOn` null, it stays as now. The scheme screen gets a small "Course ends" field beside revision weeks.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS). Update the index's Shared contract (`Course`), diagram 05/15 (domain model) and the schema mirror comment.
- [ ] **Step 5:** Commit `feat(planner): a course can end after this school year`.

### Task F.6: The assessment rule for IB

Seen: her IB rule ("every unit ends with a timed assessment; some sub-topics have a short one; they count for the reports and must be done at least a week before") could not be switched on: `switchable` is `board === "IAL"`. The design says IB switches it on in M4 with its own defaults, drafts on the core track only.

- [ ] **Step 1: Failing tests.** `switchable` is true for IB courses. Defaults for IB: `minDaysBefore 7`, her own assessments count ("class") for each report, `examPractice false` (no external exam this year). Drafts are made for the IB S (core) group only, never IB H. With her IB scheme on a copy: Report 2 (10 Mar) is covered by the Unit 1 exam (17 Dec) and Report 3 (26 Apr) by the Unit 4 assessment (15 Apr); Report 4 (8 Jun) shows no assessment of hers until she chooses "mocks" for it (the Y12 IB exams). IGCSE stays switched off (M6).
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS); browser: switch the rule on for the `m4-ib` course and see the reports listed.
- [ ] **Step 5:** Commit `feat(planner): the assessment rule for IB courses`.

### Task F.7: The first plan is easy to find

Seen: after building her IB scheme she could not find how to make the first plan. Scheme of work shows nothing without a plan; the HL helper says "Make a plan for this course first" without saying where; the only button is "Ask for a plan" on Setup's positions card.

- [ ] **Step 1: Failing tests.** On Scheme of work, a course with saved positions and no plan shows a box "No plan yet" with a "Make the plan" button (the same proposal dialog as "Ask for a plan"). Without positions it says "Say where each group is first" with a link to the positions card. The "out of date" box appears only when a plan exists (as now). The HL helper's no-plan state says the same and links to Scheme of work. Browser: from a fresh course with positions, Scheme of work → Make the plan → Accept; the HL helper then shows the fortnight.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS); axe both themes.
- [ ] **Step 5:** Commit `feat(web): make the first plan from Scheme of work`.

### Task F.8: Every test well inside its time limit

Seen on 4 Dec: under load, `revisions.prop.test.ts` CE1 (fixed in F.1), a `reflow.prop.test.ts` property ("a change scoped to one group never produces a proposal for a plan that group is not in") and two more domain properties timed out at the 5 s default once each, and passed alone. CI runs on slower machines.

Also seen: the browser scenario "Board views: Filtering to one class" failed once in a full `pnpm e2e` run on 4 Dec and passed alone and on a re-run; find why (a wait on a fixed time, a race with a refetch) and fix it the same way.

- [ ] **Step 1:** Run `pnpm test` with Vitest's per-test durations (for example `--reporter=verbose` or a JSON reporter) twice; list every test over 2 s.
- [ ] **Step 2:** For each, find why it is slow and bring it well inside the limit with the same coverage: split per case (as F.1 did), share an expensive world built once where the test does not mutate it, or reduce property runs only with a reason stated in the test. A longer timeout only for a test whose cost is inherent, with the reason in a comment.
- [ ] **Step 3:** `pnpm test` twice in a row, both green, no test over 2 s locally. Commit `test(planner): keep every test well inside the time limit`.
