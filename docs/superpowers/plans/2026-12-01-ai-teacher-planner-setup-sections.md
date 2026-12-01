# AI Teacher Planner: Setup in sections

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setup is one page about 7,400 pixels tall. Split it into sections she can jump between, with a short overview that says what needs her.

**Why:** Gemma, 1 Dec 2026: "Setup is too long, split it into sections. For now dive in and I can let you know as we go." She opted out of design questions; the calls below are the controller's and can be changed.

**Architecture:** Web only. The existing cards are not changed; they are regrouped onto sub-pages under `/setup`. No API, engine or data change.

**Tech Stack:** As the index. Nothing new.

**Spec:** spec section 12 (interface rules) of `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md`. No new spec: this is a small change requested directly.

## Global Constraints

The index's Global Constraints, Conventions and Shared contract apply (`docs/superpowers/plans/2026-11-24-ai-teacher-planner-v1.md`). In particular: dark by default with a light option; contrast at least 4.5 to 1; everything reachable by keyboard with visible focus; no meaning carried by colour alone; find elements in tests by role and accessible name; every screen's e2e test ends with the axe helper, both themes; never `window.alert`, `confirm` or `prompt`.

## Review Focus

1. **A bookmark or old link to `/setup` with a hash, or a step that expects a card on `/setup`.** `/setup` still works and shows the overview; every card is one click away.
2. **The overview says "needs you" when nothing does, or misses something that does.** Each line is computed from the same data the section shows.
3. **Keyboard and screen reader:** the section menu is a navigation landmark named "Setup sections" and marks the current page.

---

### Task S.1: Setup sections and overview

**Files:**
- Modify: `apps/web/src/screens/setup/SetupScreen.tsx`, `apps/web/src/routes.tsx`, `apps/web/src/components/AppShell.tsx` (only if the Setup nav link needs to stay active on sub-pages)
- Create: `apps/web/src/screens/setup/SetupSections.tsx` (the section list, the menu and the overview), its unit test
- Modify: the e2e steps that open `/setup` (14 calls) through one helper `openSetup(page, section?)` in `e2e/support/`
- Create: `features/setup-sections.feature`, `e2e/steps/setup-sections.steps.ts`

**Sections, in this order (route, menu label, cards):**

| Route | Label | Cards (unchanged) |
|---|---|---|
| `/setup/calendar` | Calendar | `CalendarImportCard`, `TermsCard` |
| `/setup/groups` | Groups and courses | `PositionsCard`, `PacksCard` |
| `/setup/lessons-off` | Lessons that don't run | `DisruptionsCard`, `EventsCard` |
| `/setup/exams` | Official exams | `ExamsCard` |
| `/setup/timetable` | Timetable | `TimetableEditor` |

The existing `/setup/courses` and `/setup/courses/:courseId/pack` routes stay as they are.

**`/setup` (the overview):** heading "Setup", one sentence ("Everything the planner needs from you, in five parts."), then one row per section: its label as a link, one plain status line, and, when something needs her, a short "Needs you: …" line with an icon (not colour alone). Status lines come from the queries the cards already use (no new API):
- Calendar: when it was imported and how many warnings are still to settle, or "No calendar yet".
- Groups and courses: for each course, whether its pack is locked and whether every group has a position.
- Lessons that don't run: how many lessons she cancelled, and how many calendar events are not confirmed yet.
- Official exams: how many exams are listed.
- Timetable: how many groups are on it and since when.

A line that cannot load says so in words ("Could not load this part"); it never shows a false "nothing needs you".

**Every section page:** heading "Setup: <label>", the section menu (a `nav` named "Setup sections", one link per section plus "Overview", the current one with `aria-current="page"`), then the cards. On narrow screens the menu wraps; no horizontal scroll.

- [ ] **Step 1: Write the failing tests.** Unit: the overview rows and "needs you" lines from fixed query data (no calendar; warnings 2; events all confirmed; one unconfirmed; a query error). Browser (`features/setup-sections.feature`, `@e2e`): the overview lists five parts and says what needs her on the `m2-planned` seed; each menu link opens its section with its cards and marks it current; keyboard Tab reaches the menu; axe clean in both themes on the overview and one section.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement,** and move every e2e step that opened `/setup` to `openSetup(page, "<section>")` so all existing scenarios pass unchanged in what they assert.
- [ ] **Step 4: Run again.** Expected: PASS; the full `pnpm e2e` passes.
- [ ] **Step 5: Diagrams.** Update diagram 04 (front-end components) per the `architecture-visual-docs` skill; the planner README's Setup paragraph says it is in sections.
- [ ] **Step 6: Finish line and commit.** `feat(web): Setup in sections with an overview of what needs her`
