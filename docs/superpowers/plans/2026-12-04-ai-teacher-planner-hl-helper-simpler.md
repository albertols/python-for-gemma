# AI Teacher Planner: a simpler HL helper

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The HL helper answers "what can IB H do next fortnight, and why" at a glance, and its plan starts where IB H really is.

**Why:** Gemma, at the M4 gate on 4 Dec 2026, on her real IB data: "It took a little longer than expected. I think the layout could be much more simple and user friendly. Put Teachable now and Next fortnight together and more visual." The page is about 2,800 pixels tall, with eleven text cards under "Unlocks later" and a separate "Next fortnight" list of drop-downs at the bottom. She opted out of design questions on 1 Dec ("dive in and I can let you know as we go"); the layout calls below are the controller's and can be changed.

**Architecture:** Task H.1 turned out not to be an engine fault (see the ledger); Task H.2 is web only, plus at most one field in the HL helper API: `apps/web/src/screens/hl/`. No API or data change in H.2; `GET /api/hl/{courseId}` already returns `now`, `runway`, `nextFortnight`, `statuses`, `topics`, `paper3`, `conflicts`.

**Tech Stack:** As the index. Nothing new.

**Spec:** spec section 12 (interface rules) and the M4 HL helper sections of `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md`; ADR-020.

## Global Constraints

The index's Global Constraints, Conventions and Shared contract apply (`docs/superpowers/plans/2026-11-24-ai-teacher-planner-v1.md`). In particular: dark by default with a light option; contrast at least 4.5 to 1; everything reachable by keyboard with visible focus; no meaning carried by colour alone; find elements in tests by role and accessible name; every screen's e2e test ends with the axe helper, both themes; never `window.alert`, `confirm` or `prompt`; the engine is pure (no clock, disk, DOM or Node APIs in `packages/domain`); no student data; real-data checks run on a copy, never on port 4319 or 4321.

## Review Focus

1. **A group's position says what is next, and the plan teaches something else first.** The lesson named by the HL group's position is the first lesson placed for that group, unless it is not eligible yet.
2. **A double lesson split across two weeks.** Two lessons of one item that fit a double stay together when nothing forces them apart.
3. **"Change" on a lesson card.** It offers exactly the teachable-now topics for that slot (the same list and reasons the API gives as `alternatives`), and choosing one does what the old drop-down did.
4. **Empty sections.** Blocked, Paper 3 and Flags show one quiet line together when all are empty, never three headings with "nothing" under each.
5. **Phone width (390 px):** the fortnight cards stack, the timeline stays readable, no horizontal scroll.

---

### Task H.1: IB H's plan starts with the lesson its position names

**Seen on Gemma's data (a copy is at `/private/tmp/claude-501/-Users-gemmakelly-PycharmProjects-python-for-gemma/e5805adc-e734-4468-91fb-f48e39a9e755/scratchpad/m4-live/real-2026-12-04-evening/planner.sqlite (with its packs/ folder beside it)`; run the API on it with `PLANNER_DATA_DIR` pointing at that folder's parent layout as `planner-run-and-verify` describes, `PLANNER_FIXED_TODAY=2026-12-04`, port 4327):** IB H's position is `nextLessonId: "ib-merger-project#1"`. The HL scheme order is `ch5.7, ch5.8, ch5.9, ch2.5, ib-merger-project, ib-p3-prep, …`. The merger project needs `ch1.5`, which IB S taught before today (declared history, no slot). `ib-p3-prep` has no prerequisites. The accepted plan places `ib-p3-prep#1` on Mon 14 Dec period 1, `ib-merger-project#1` on 14 Dec period 2, `ib-merger-project#2` on 21 Dec period 1 and `ib-p3-prep#2` on 21 Dec period 2. Expected: both merger lessons on 14 Dec (periods 1 and 2), then Paper 3 preparation on 21 Dec. An earlier proposal from almost the same scheme placed them as expected, so find what differs.

**Files:** find them (start at `packages/domain/src/hl-sequence.ts` and `hl.ts`); add tests beside them.

- [ ] **Step 1: Reproduce** on the copy (counts and ids only in your report) and write down the root cause before changing code (superpowers:systematic-debugging).
- [ ] **Step 2: Write the failing test** in synthetic data: an HL group whose position names an item whose prerequisite is a core item taught before today (declared, no slot), followed in her order by an item with no prerequisites, and a double as the next two HL slots. Expected: the named item fills the double. Add a property to `hl-sequence.prop.test.ts` if the cause is general: "when the position's next lesson is eligible at the first HL slot, it is placed there".
- [ ] **Step 3: Fix,** run `pnpm test` and `pnpm typecheck`; then on the copy, a new proposal places both merger lessons on 14 Dec. Do not touch port 4319.
- [ ] **Step 4: Commit** `fix(domain): the HL group starts with the lesson its position names`

### Task H.2: One "next fortnight" view, and a timeline for what unlocks later

**Files:** `apps/web/src/screens/hl/HlHelperScreen.tsx`, `FortnightFill.tsx`, `TeachableList.tsx`, `RunwayCard.tsx`, `hl-helper-model.ts` and their tests; the HL helper e2e feature and steps; diagram 04 if the component list changes.

**Layout, top to bottom:**
1. **Header:** "HL helper: <course>", then one status line with an icon: the runway ("Next fortnight: 4 IB H lessons, 12 lessons ready" with a check icon, or the short-runway warning with a warning icon and its words). No separate Runway card.
2. **"Next fortnight"** (this replaces both "Teachable now" and the old "Next fortnight" list): a grid of lesson cards, Week 1 then Week 2, a double shown as one card "Periods 1–2". Each card: day and date (large), the planned topic (bold) and "1 of 4", one short reason line with an icon ("IB S has taught Growth and evolution" / "Needs nothing from IB S"), and a "Change" button. "Change" opens a disclosure under the card listing the teachable-now topics for that slot as radio buttons (title, lessons left, reason); choosing one and pressing "Use this" does what the old "Teach instead" drop-down did. **A card whose slot holds her choice** (a slot pin `hl-slot:<slotKey>`) says so in words ("Your choice") and its "Change" also offers "Back to the planned topic", which sends the same `decisions` change with `removePinIds: ["hl-slot:<slotKey>"]` and no pins. (Found on her data at the gate, Task H.1: a "Teach instead" choice could not be taken back.) If `GET /api/hl/{courseId}` does not say which slots hold her choice, add that one field to its response and contract. Under the grid, one line "Also ready now:" with the other teachable-now topics as small chips (title and lessons left). Four cards across at 1280 px and wider, two at tablet width, one at phone width.
3. **"Coming up"**: a vertical timeline grouped by month. One row per locked topic: a date pill ("8 Feb"), the topic title, and "after IB S finishes Marketing planning (4 Feb)". Topics that unlock on the same day share one date pill. "Finish … by…" moves into a small "Set a finish date" button per row (same behaviour as now).
4. **Checks:** when Blocked, Paper 3 and Flags are all empty, one quiet line "Nothing blocked, nothing planned before what it needs." Otherwise each non-empty one as now, under the heading "Needs your attention", above the fortnight grid.

Colour: IB H items may use the group's board colour as an accent, always with text; nothing carries meaning by colour alone.

- [ ] **Step 1: Write the failing tests.** Unit (model): cards from `nextFortnight` with doubles joined; reasons as one line; the month groups and shared date pills from `statuses`; the single checks line. Browser (`@e2e`, the existing HL helper scenarios moved to the new names): the fortnight grid shows four lesson cards on `m4-ib`; "Change" then choosing a topic and "Use this" changes that card; "Coming up" lists a topic with its unlock date; Tab reaches every "Change" and "Set a finish date"; axe clean in both themes; a 390 px viewport has no horizontal scroll.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again,** then the full `pnpm e2e`. Expected: PASS.
- [ ] **Step 5: Look at it** per `planner-run-and-verify` (synthetic data, both themes, 1440 and 390 wide) and save `docs/design/ai-teacher-planner/screens/m4-hl-helper.png` again from the `m4-ib` state.
- [ ] **Step 6: Commit** `feat(web): a simpler HL helper: one fortnight view and a timeline`
