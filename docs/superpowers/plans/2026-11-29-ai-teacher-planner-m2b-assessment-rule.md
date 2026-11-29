# M2b: Assessments drafted from her rule — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gemma states her assessment rule once per course. Each plan then drafts an assessment in every group's own lesson 7 to 14 days before each report she marks as assessed, unless one of her own already counts for that report. She can make a draft hers or skip it. Spare lessons say "Exam practice".

**Architecture:** The rule, her report choices and her skips are stored decisions (migration `0012`). Drafts are worked out on every plan run by a pure step in `packages/domain` that sits between two sequencer passes:
- The first pass, without drafts, decides which of her assessments count for each report.
- The second pass treats whole-lesson drafts as anchors for each group.

Drafts live in the snapshot's own `drafts` list and age like lessons (history, freeze horizon, check-in). They reach the proposal, board, Today, check-in and exports through the existing views.

**Tech Stack:** As the index. Nothing new.

**Spec:** [`2026-11-29-ai-teacher-planner-assessment-rule-design.md`](../specs/2026-11-29-ai-teacher-planner-assessment-rule-design.md) (approved 29 Nov 2026). For context, sections 10.5, 10.6 and appendix E of the [planner spec](../specs/2026-11-19-ai-teacher-planner-design.md).

## Contract corrections

The spec's intent wins in each case.

1. **Past assessments are not history in the code.** `carryHistory` only freezes assessments, and `isUpToDate` drops past ones, so drafts cannot age on `AssessmentPlacement`. Instead they get their own list, `PlanSnapshot.drafts`.
   - The list is optional, because revisions stored before M2b have none. Read it with `draftsOf`.
   - `carryDrafts` carries drafts by the lesson log's rules. Her check-in answer is a `lesson_log` row whose `lessonId` is the draft id.
   - "The data model gains `forReport` and nothing else" still holds for scheme items. The snapshot is derived, and the rule, choices and skips are the stored decisions the spec already names.
2. **"Usable" for a draft means an `open` slot**, never a `cover` one. The sequencer's own "usable" includes cover slots. New drafts also never land in the freeze horizon (today and the next teaching day).
3. **The fallback stays inside the report's period.** The spec's "latest usable lesson before the window" must also come after the previous report's deadline. If there is no such lesson, nothing is drafted for that group, and the proposal says so (`draft-no-lesson`).
4. **"Which she can switch per draft."** A draft is derived, so she switches whole or in-lesson after "Make it mine", on her own item.
5. **A planned dated assessment whose date has passed** has no placement (the sequencer reports `assessment-no-slot`). It counts by its own date.
6. **IAL defaults.** `defaultChoice` gives "Class assessment" for every report before the first official exam. Her "the mocks count" for Report 3 comes from the seeded choices in `fixtures/assessment-rules.2026-27.json`.
7. **"Exam practice" is a default purpose**, given to an unedited spare lesson outside the revision block. It shows on the card's face and in exports. The card's button and its explanation stay "Spare lesson", as the index's Interface constraints say.
8. **Fixtures live in `fixtures/`** (`@planner/fixtures`), not in `packages/fixtures`. The synthetic calendar has no Year 13 report deadlines. A workbook option adds hers (names and dates only), so every existing scenario still drafts nothing.
9. **The spec's "Thursday 4 March, period 3" is only an example.** The rule picks the latest lesson, which on the seed timetable is 13 3's period 4, the second half of a double.

## Global Constraints

The index's [Global Constraints](2026-11-24-ai-teacher-planner-v1.md#global-constraints), [Conventions](2026-11-24-ai-teacher-planner-v1.md#conventions) and [Shared contract](2026-11-24-ai-teacher-planner-v1.md#shared-contract) apply. Paths are relative to `prototypes/ai_teacher_planner/` unless they start with `docs/`. Also:

- **Window:** `minDaysBefore = 7` and `maxDaysBefore = 14`, both ends included (`deadline - 14 <= date <= deadline - 7`). She can change both per course.
- **Usual marks:** 20. The length is `defaultDuration(board, marks)`, which gives 30 minutes for IAL. Whole or in-lesson is `defaultSlotUse(length)`, which makes 20 IAL marks a whole lesson.
- **Report key:** year group, programme and report name, as `${yearGroup}/${programme ?? "-"}/${name}`. The name is trimmed, with runs of spaces collapsed, as in `13/A level/Report 4: Long`. Choices and skips are keyed by it, never by the report window's id.
- **Draft id:** `` `draft:${courseId}:${reportKey}` ``.
- **Draft title:** "Assessment for " plus the report name up to its first colon, as in "Assessment for Report 2".
- **Draft reason:** "7 days before Report 2 (9 Dec)".
- **Verbatim words:**
  - card label: "Assessment (from your rule)";
  - actions: "Make it mine", and "Not this time" with its undo "Draft it again";
  - spare-lesson purpose: "Exam practice";
  - the scheme card "Assessment rule" and the list "Drafted from your rule";
  - check-in: "Assessment for Report 2: sat as planned?", answered "Sat as planned" or "Not sat".
- **Only IAL is switched on.** The rule is seeded `enabled` for `ial-business-u4` only. The API refuses `enabled: true` for any other board. Drafts follow the core track only.
- **The engine stays pure.** `today` is an argument, and everything is sorted explicitly.
- **Provenance:** drafts are `engine`, with no AI badge, and can be exported. After "Make it mine" the item is `teacher`.
- **Decisions are stored, placements are derived.** The rule, choices and skips are stored. Drafts exist only inside plan revisions, and every change reaches the plan through a proposal she accepts.
- **Report dates come only from the imported calendar.** A deadline that did not parse shows as "date unknown" and drafts nothing.
- **Diagrams:** a change to the data model, routes or screens updates its diagram in the same commit, using the `architecture-visual-docs` skill.

## Review Focus

1. **A report deadline in a holiday or in study leave.** The window counts calendar days, so a holiday simply has no lessons in it. A window lost to study leave or to the revision block falls back inside the report's period. Tests (Task 2b.2): "a deadline in the February half-term drafts in term" and "a report during study leave falls back before the revision block".
2. **A calendar re-import renames a report.** The new name is a new key: it is marked new and defaults to "Class assessment". Her old choice is listed under "No longer in the calendar". Test (Task 2b.4): "a re-import that renames Report 3…".
3. **Two reports in one week, or on one day.** Each report gets its own draft, and no lesson is shared. An assessment of hers counts for exactly one of them. Tests (Task 2b.2): "two reports two days apart…", "…on the same day never share a lesson", "…on 11 March counts for the report of 12 March only".
4. **A group with no lesson in the window.** That group alone falls back, with a notice. If it has no lesson in the whole period either, it gets a `draft-no-lesson` conflict and the other groups keep their drafts. Tests (Task 2b.2): "no lesson in the window…" and "a fallback never reaches into the previous report's period".
5. **Her undated assessment moves after a re-plan.** Matching uses the first pass, so a draft never changes which report her assessment counts for. A scheme change that pushes her assessment out of a period brings a draft, and the proposal shows it. Tests (Task 2b.3): "her undated assessment pushed past Report 4 brings a draft" and "a whole-lesson draft never changes which report her undated assessment counts for".

## The test world

`ruleWorld(options?: { herCase?: boolean }): PlanInputs` comes from `@planner/fixtures`. It is `paceWorld()` changed as follows:
- `today` is 2026-11-30.
- Every group's position is `c3#1` as of that day.
- `a1` is `sat` on 2026-11-24 and stands in for C26.
- A teacher disruption cancels Year 13 lessons from 2027-01-18 to 2027-01-29: `{ id: "t:mocks", scope: { kind: "year", yearGroup: 13 }, from: "2027-01-18", to: "2027-01-29", periods: null, effect: "cancelled", reason: "Mock exams", source: "teacher" }`. This is how she enters mocks.
- `exams` holds WBS14 01 on 2027-06-01 for all three groups (`x:wbs14`).
- `revisionWeeks` is 2.
- `drafting` holds:
  - the rule: `RULE_DEFAULTS`, enabled, with choices R1 `class`, R2 `class`, R3 `mocks` and R4 `class`;
  - `board: "IAL"` and `skips: []`;
  - `reports`: `RULE_REPORTS`, four Year 13 "A level" windows: "Report 1: Short" (2026-10-15), "Report 2: Short" (2026-12-09), "Report 3: Long" (2027-02-23) and "Report 4: Long" (2027-03-12).

`herCase: true` adds `a2`, standing in for C35: order 6, planned on 2027-03-01, 20 marks, 30 minutes, whole lesson, covering `["c3", "c4"]`.

In tests, `R1` to `R4` are the report keys and `idOf(R4)` is `draftId("ial-business-u4", R4)`. To cancel a slot, a test sets its `status` to `"cancelled"`.

The expected values rest on these slots in the seed timetable:

| Group | Report 4 window (26 Feb to 5 Mar 2027) | Also |
|---|---|---|
| 13 1 | 26 Feb P6, 1 Mar P5, 3 Mar P2, 5 Mar P6 | 24 Feb P2; 10 Feb P2; 30 Apr P6 |
| 13 3 | 2 Mar P5, 4 Mar P3 and P4 | 25 Feb P3 and P4; 9 Feb P5; 22 Apr P4 |
| 13 5 | 2 Mar P2, 4 Mar P6, 5 Mar P4 | 9 Feb P2; 22 Apr P6 |

Half-term is 15 to 19 Feb 2027.

---

### Task 2b.1: The rule, report keys and which of her assessments count

**Files:**
- Create: `packages/domain/src/assessment-rule.ts` and `assessment-rule.test.ts`; `fixtures/src/rule-world.ts` and `rule-world.test.ts`.
- Modify, domain: `scheme.ts` (`AssessmentSpec.forReport`, `validateScheme`), `plan.ts` (`PlanInputs.drafting`), `index.ts`.
- Modify, fixtures: `fixtures/src/pace-world.ts` (`drafting: null`), `fixtures/src/index.ts`.
- Modify, API: `apps/api/src/usecases/plan-inputs.ts` (`drafting: null` until Task 2b.4); `apps/api/src/routes/schemas.ts` (`sowItem.assessment.forReport: z.string().min(1).optional()`).
- Modify, the plan index:
  - add an M2b row to "The plan set";
  - add "M2b uses `0012_assessment_rule.sql`" to the Migrations line;
  - add "M2b adds `assessment-rule.ts` and `drafts.ts`" to the Shared contract.
- Modify, diagrams: diagram 05 (domain model).

**Interfaces:**
- Consumes: `ReportWindow` (from `reminders.ts`), `Group`, `Course`, `SowItem`, `PlanSnapshot`, `sequence`.
- Produces:

```ts
export type ReportKey = string;
export type ReportChoice = "class" | "mocks" | "nothing";
export interface AssessmentRule { courseId: CourseId; enabled: boolean; minDaysBefore: number; maxDaysBefore: number; usualMarks: number; examPractice: boolean; choices: Record<ReportKey, ReportChoice> }
export const RULE_DEFAULTS: Pick<AssessmentRule, "minDaysBefore" | "maxDaysBefore" | "usualMarks" | "examPractice">;   // 7, 14, 20, true
export interface DraftingInputs { rule: AssessmentRule; board: Course["board"]; reports: ReportWindow[]; skips: ReportKey[] }
export function reportKey(w: Pick<ReportWindow, "yearGroup" | "programme" | "name">): ReportKey;
export function draftId(courseId: CourseId, key: ReportKey): string;
export function draftTitle(reportName: string): string;
export function reportsFor(reports: readonly ReportWindow[], groups: readonly Group[]): ReportWindow[];   // same year, programme null or theirs; by deadline (unknown last), then key
export function defaultChoice(w: ReportWindow, firstExam: IsoDate | null): ReportChoice;               // "class" before the first exam, else "nothing"
export interface ReportPeriod { reportKey: ReportKey; after: IsoDate | null; to: IsoDate }            // after < date <= to
export function reportPeriods(reports: readonly ReportWindow[]): ReportPeriod[];
export interface ReportRow { reportKey: ReportKey; name: string; deadline: IsoDate | null; choice: ReportChoice; isNew: boolean; period: ReportPeriod | null }
export function reportRows(drafting: DraftingInputs, groups: readonly Group[], firstExam: IsoDate | null): ReportRow[];
export function countsFor(args: { items: readonly SowItem[]; firstPass: PlanSnapshot; groupIds: readonly GroupId[]; periods: readonly ReportPeriod[] }): Map<ReportKey, string[]>;
// scheme.ts: AssessmentSpec gains `forReport?: ReportKey`.   plan.ts: PlanInputs gains `drafting: DraftingInputs | null`.
export function ruleWorld(options?: { herCase?: boolean }): PlanInputs;   export const RULE_REPORTS: ReportWindow[];   // fixtures
```

How `countsFor` decides whether one of her assessments counts for a report:
- A `sat` assessment counts by its date. With no date, it counts for nothing.
- A `planned` assessment counts by each group's date in `firstPass.assessments`, or by its own date if it has no placement.
- An undated item with `forReport` counts for that report.
- An item counts for a report when any group's date falls in that report's period.

- [ ] **Step 1: Write the failing tests**

```ts
test("a report's key is its year, programme and tidied name", () =>
  expect(reportKey({ yearGroup: 13, programme: "A level", name: " Report 4:  Long " })).toBe("13/A level/Report 4: Long"));
test("a Year 11 report has no programme in its key", () => expect(reportKey({ yearGroup: 11, programme: null, name: "Report 2: Long" })).toBe("11/-/Report 2: Long"));
test("id and title", () => {
  expect(draftId("ial-business-u4", R2)).toBe("draft:ial-business-u4:13/A level/Report 2: Short");
  expect(draftTitle("Report 2: Short")).toBe("Assessment for Report 2");
  expect(draftTitle("Spring report")).toBe("Assessment for Spring report");
});
test("the course's reports are its year's, with its programme or none, in deadline order", () => { /* + a Y12 A level and a Y13 IB report: only R1..R4 */ });
test("class before the first exam, nothing on or after it", () => {
  expect(defaultChoice({ ...rw4, dataDeadline: "2027-06-10" }, "2027-06-01")).toBe("nothing");
});
test("a stored choice wins; a report never seen is new and a class assessment", () => {});
test("periods run from after the previous deadline to each report's own", () =>
  expect(reportPeriods(RULE_REPORTS)).toEqual([{ reportKey: R1, after: null, to: "2026-10-15" }, { reportKey: R2, after: "2026-10-15", to: "2026-12-09" },
    { reportKey: R3, after: "2026-12-09", to: "2027-02-23" }, { reportKey: R4, after: "2027-02-23", to: "2027-03-12" }]));
test("an unreadable deadline has no period", () => {});
test("her case: the sat C26 counts for Report 2 and the planned C35 for Report 4", () => {
  const w = ruleWorld({ herCase: true });
  const c = countsFor({ items: w.items, firstPass: sequence(w), groupIds: ["13 1", "13 3", "13 5"], periods: reportPeriods(RULE_REPORTS) });
  expect([c.get(R2), c.get(R3) ?? [], c.get(R4)]).toEqual([["a1"], [], ["a2"]]);
});
test("an item linked to a report counts for it", () => {});
test("two assessments linked to one report are refused", () =>
  expect(validateScheme(items)).toContain('Two assessments are linked to "13/A level/Report 4: Long": "a4" and "a5".'));
```

- [ ] **Step 2: Run them:** `pnpm test packages/domain/src/assessment-rule.test.ts fixtures/src/rule-world.test.ts`. Expected: FAIL (no module).
- [ ] **Step 3: Implement.** These are filters and sorts only, with no planning logic.
- [ ] **Step 4: Run again.** Expected: PASS, and every existing test still passes with `drafting: null`.
- [ ] **Step 5: Commit.** `feat(domain): her assessment rule, report keys and which assessments count for a report`

---

### Task 2b.2: Drafting: the window, the fallback and what suppresses a draft

**Files:**
- Create: `packages/domain/src/drafts.ts`, `drafts.test.ts`, `drafts.prop.test.ts`; `docs/adr/017-assessments-drafted-from-her-rule.md` (approach A, from `docs/adr/template.md`).
- Modify: `plan.ts` (`DraftState`, `DraftPlacement`, two new `Conflict` kinds), `index.ts`, diagram 05.

**Interfaces:**
- Consumes: Task 2b.1, `freezeHorizonEnd`, `bySlotOrder`, `defaultDuration`, `defaultSlotUse`.
- Produces:

```ts
// plan.ts
export type DraftState = "planned" | "assumed" | "taught" | "skipped";   // taught = "Sat as planned", skipped = "Not sat"
export interface DraftPlacement { draftId: string; reportKey: ReportKey; reportName: string; deadline: IsoDate; groupId: GroupId; slotKey: SlotKey; slotUse: "whole" | "in-lesson";
  marks: number; durationMinutes: number | null; covers: string[]; window: { from: IsoDate; to: IsoDate }; fallback: boolean; state: DraftState }
//   Conflict gains | { kind: "draft-no-lesson"; groupId: GroupId; reportKey: ReportKey; itemId: string /* draft id or her linked item */ }
//                  | { kind: "report-gone"; groupId: GroupId; itemId: string; reportKey: ReportKey }
// drafts.ts
export interface ReportOutcome extends ReportRow { status: "date-unknown" | "past" | "not-class" | "skipped" | "yours" | "drafted" | "no-lesson"; yours: string[] }
export interface ReportAnchor { groupId: GroupId; itemId: string; slotKey: SlotKey; slotUse: "whole" | "in-lesson"; draft: DraftPlacement | null /* null: her linked item */ }
export interface CarriedDrafts { history: DraftPlacement[]; frozen: DraftPlacement[] }
export const NO_CARRIED: CarriedDrafts;
export interface DraftResult { anchors: ReportAnchor[]; reports: ReportOutcome[]; conflicts: Conflict[] }
export function draftAssessments(inputs: PlanInputs, firstPass: PlanSnapshot, carried: CarriedDrafts): DraftResult;
export function draftReason(d: Pick<DraftPlacement, "slotKey" | "deadline" | "reportName">): string;   // "8 days before Report 4 (12 Mar)"; "1 day before …"
export function draftNotice(d: DraftPlacement): string | null;   // fallback only: "No lesson for 13 3 between 26 Feb and 5 Mar for Report 4; placed on 25 Feb"
```

**The rule.** `covers` stays `[]` until Task 2b.3. Drafts are not checkpoints.

```
G = the course's core-track groups, by id;  reports = reportsFor(...);  periods = reportPeriods(reports)
counted = countsFor(items, firstPass, G, periods);  end = freezeHorizonEnd(today, slots of G)  (null: nothing is free)
free(g) = g's "open" slots with date > end, before g's last official exam, before firstPass cp:revision perGroupDate[g] (if set),
          not holding a whole-slot assessment or a pinned placement in firstPass
taken = {}
for R in reports with a known deadline, by deadline then key:
  linked = her undated item with forReport = key(R)
  if R.deadline < today: "past"; continue
  wants = !linked && choice(R) == "class" && key(R) not skipped && counted[key(R)] empty
  if !linked && !wants: "not-class" | "skipped" | "yours"; continue
  from, to = R.deadline - maxDaysBefore, R.deadline - minDaysBefore;  prev = previous report's deadline or null
  for g in G:
    if wants and carried.history holds (key(R), g) as assumed or taught: continue
    keep = the previous plan's frozen assessment of `linked` for g, or else carried.frozen's draft of key(R) for g
    if keep: anchor on its slot; taken += it; continue
    cand = free(g) - taken, in slot order
    pick = last cand with from <= date <= to, fallback false;  else last cand with date < from and (prev null or date > prev), fallback true
    if none: conflict draft-no-lesson; continue
    taken += pick; anchor { itemId: linked ? linked.id : draftId, slotUse: linked ? linked.slotUse : defaultSlotUse(defaultDuration(board, usualMarks)) }
  status = linked ? "yours" : any anchor ? "drafted" : "no-lesson"
unknown deadline: "date-unknown";  linked item whose key is not in reports: report-gone, once per group
```

- [ ] **Step 1: Write the failing tests.** In these, `run(w) = draftAssessments(w, sequence({ ...w, drafting: null }), NO_CARRIED)` and `slotsOf(r, key)` maps each group to its slot.

```ts
test("ruleWorld drafts Report 4 only, in each group's latest lesson 7 to 14 days before 12 March", () =>
  expect(slotsOf(run(ruleWorld()), R4)).toEqual({ "13 1": "13 1|2027-03-05|6", "13 3": "13 3|2027-03-04|4", "13 5": "13 5|2027-03-05|4" }));
test("each draft says why", () => { /* 13 1: "7 days before Report 4 (12 Mar)"; 13 3: "8 days before Report 4 (12 Mar)" */ });
test("her case drafts nothing, and says why for each report", () => {
  const r = run(ruleWorld({ herCase: true }));
  expect(r.anchors).toEqual([]);
  expect(r.reports.map((x) => x.status)).toEqual(["past", "yours", "not-class", "yours"]);
});
test("20 IAL marks take the whole lesson; 12 marks are in-lesson, 18 minutes", () => {});
test("both ends of the window are included", () => {
  // cancel 13 1's 1, 3 and 5 Mar: its draft is on 26 Feb P6 (14 days before), with fallback false; with minDaysBefore 8 and nothing cancelled: 3 Mar P2
});
test("no lesson in the window: the latest lesson before it, with a notice", () => {
  // cancel 13 3's 2 Mar P5, 4 Mar P3 and 4 Mar P4: its draft is "13 3|2027-02-25|4", fallback true;
  // draftNotice: "No lesson for 13 3 between 26 Feb and 5 Mar for Report 4; placed on 25 Feb"
});
test("a fallback never reaches into the previous report's period", () => {
  // also cancel 13 3's 25 Feb lessons: the conflict is { kind: "draft-no-lesson", groupId: "13 3", reportKey: R4, itemId: idOf(R4) }; 13 1 and 13 5 keep theirs
});
test("a deadline in the February half-term drafts in term", () =>
  // R3 set to class and dated 2027-02-17
  expect(slotsOf(r, R3)).toEqual({ "13 1": "13 1|2027-02-10|2", "13 3": "13 3|2027-02-09|5", "13 5": "13 5|2027-02-09|2" }));
test("a report during study leave falls back before the revision block, with a notice", () =>
  // teacher disruption, Year 13, 2027-05-11 to 2027-06-29; "Report 5: Short" on 2027-05-21, set to class; every draft has fallback true
  expect(slotsOf(r, R5)).toEqual({ "13 1": "13 1|2027-04-30|6", "13 3": "13 3|2027-04-22|4", "13 5": "13 5|2027-04-22|6" }));
test("two reports two days apart get two drafts, each in its own window", () => {
  // R4 replaced by "Report 4a: Long" (2027-03-10) and "Report 4b: Long" (2027-03-12)
  // 4a: 13 1 "…2027-03-03|2", 13 3 "…2027-03-02|5", 13 5 "…2027-03-02|2";  4b: the three Report 4 slots of the first test
});
test("two reports on the same day never share a lesson: the first by key takes the latest", () => { /* both on 12 Mar: 13 1 gets 5 Mar P6 for 4a and 3 Mar P2 for 4b */ });
test("an assessment of hers on 11 March counts for the report of 12 March only", () => {});
test("an assessment of hers for any one group suppresses the draft for all", () => { /* a3 planned for 2027-03-12: 13 1 sits it on 12 Mar, the others on 16 Mar; no Report 4 draft at all */ });
test("a draft never takes a pinned lesson's slot", () => { /* slot pin: c4#2 on 13 1|2027-03-05|6, so 13 1's draft is on 3 Mar P2 */ });
test("past, skipped, mocks, nothing and date unknown draft nothing", () => {});
test("her linked item is placed by the window and nothing is drafted beside it", () => { /* a4 { forReport: R4, date: null }: anchors on the three slots, with draft null */ });
test("her linked item whose report is gone gives one report-gone conflict per group", () => {});
```

`drafts.prop.test.ts` uses fast-check on `ruleWorld()`. It varies:
- one to three class reports, with deadlines from 2026-12-07 to 2027-05-28;
- `minDaysBefore` from 0 to 10, and `maxDaysBefore` from that up to 21;
- `usualMarks` from 5 to 40;
- up to 15% of the Year 13 slots cancelled;
- `today` from 2026-11-30 to 2027-02-01.

The properties:
1. If `free(g) - taken` has a slot inside the window, g's draft is in the window, without a fallback.
2. No draft is on or before `end`, on a slot that is not open, on or after g's exam, or on or after g's revision start.
3. There is at most one anchor per report and group, and per slot.
4. Adding a sat assessment of hers dated inside a random report's period removes every draft for that report.

- [ ] **Step 2: Run them:** `pnpm test packages/domain/src/drafts`. Expected: FAIL.
- [ ] **Step 3: Implement** `drafts.ts` following the rule above. Month names come from a local array, with no `Intl`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(domain): draft an assessment in each group's lesson before each report, from her rule`

---

### Task 2b.3: The sequencer drafts, and drafts age like lessons

**Files:**
- Create: `packages/domain/src/sequence-drafts.test.ts`, `sequence-drafts.prop.test.ts` and `assessment-rule.steps.test.ts`; `features/m2b-her-year.feature` and `features/m2b-assessment-rule.feature`.
- Modify: `sequence.ts`, `drafts.ts` (`carryDrafts`, covers), `plan.ts` (`PlanSnapshot.drafts`, `draftsOf`) and `revisions.ts` (`diffSnapshots`, `snapshotKey`, `sameExceptHistoryStates`, `isUpToDate`, and `PlanDiffEntry.draft`); diagram 06 (scheduling pipeline).

**Interfaces:**
- Produces:

```ts
export interface PlanSnapshot { /* … */ drafts?: DraftPlacement[] }   // absent in revisions stored before M2b; sequence always sets it
export function draftsOf(s: PlanSnapshot): DraftPlacement[];
export interface PlanDiffEntry { /* … */ draft?: { title: string; reason: string; replacedBy: string | null } }
export function carryDrafts(args: { previous: PlanSnapshot | null; today: IsoDate; horizonEnd: IsoDate | null; usable: ReadonlySet<SlotKey>; log: readonly LessonLogEntry[] }): CarriedDrafts;
export function explainDrafts(inputs: PlanInputs): { snapshot: PlanSnapshot; reports: ReportOutcome[] };   // sequence.ts
export function sequence(inputs: PlanInputs): PlanSnapshot;   // = explainDrafts(inputs).snapshot; same signature as before
```

Rules:
- **Off means unchanged.** When `drafting` is null, the rule is off, or there is no core group, `sequence` makes one pass exactly as today and sets `drafts: []`. `snapshotKey` and `sameExceptHistoryStates` read `draftsOf`, so a missing list equals `[]`.
- **Two passes.**
  1. The first pass runs as the sequencer does today, except that undated `forReport` items are neither markers nor anchors.
  2. `carryDrafts` runs, then `draftAssessments`.
  3. In the second pass, a whole-slot anchor reserves its slot, after frozen placements and slot pins. Her linked items become `AssessmentPlacement`s. In-lesson drafts reserve nothing.
  4. `drafts` is the carried history, then the frozen and new drafts, sorted by group, slot and id.
- **Covers**, computed after the second pass, once per report and the same for every group:

```
covers(R) = teaching items i, in scheme order, such that for every group g with a draft of R, each of g's lessons of i
            (overrides applied; an item with 0 lessons for g is skipped) is declared, delivered history, or placed before g's draft slot
            (the same slot counts for an in-lesson draft); minus items covered by her assessments dated (as countsFor dates them)
            before g's draft, and by drafts of earlier reports
```

- **Ageing.**
  - **A past draft** keeps the state from its latest log entry for that group, draft id and slot (`taught` or `skipped`). With no entry it is `assumed` if it was `planned`, and otherwise keeps its stored state. Past drafts are never rewritten.
  - **A frozen draft** is dated from today to the horizon end on a slot that is still usable. It keeps that slot while its report still wants a draft, and goes when she skips the report, makes it hers (her item takes the slot), changes the choice, or one of her assessments starts to count.
  - **After a past draft:** if it is `assumed` or `taught`, that group gets no new draft for the report. If it is `skipped`, the group is drafted again if a free lesson is left.
- **Diff.** Each group and draft id is compared on its own, and history is never listed. Drafts are `added`, `moved` or `removed`. A removed draft whose slot now holds one of that group's assessments is listed as `change: "state"`, with `draft.replacedBy` naming that item.
- **Up to date.** `isUpToDate` compares drafts too, counting a past planned draft as `assumed`.

- [ ] **Step 1: Write the feature files.**
  - `m2b-her-year.feature` is tagged `@engine`. It runs in the engine only, because the browser tests' fixed today, 20 Nov 2026, is before C26 was sat.
  - `m2b-assessment-rule.feature` is tagged `@engine @e2e @e2e-later`. Task 2b.9 removes `@e2e-later`.
  - Both use engine steps on `ruleWorld` in `assessment-rule.steps.test.ts`.

```gherkin
@engine
Feature: My Year 13 year
  Scenario: My own assessments cover every report, so nothing is drafted
    Given my Year 13 A level reports on 15 October, 9 December, 23 February and 12 March
    And my rule: a class assessment for Reports 1, 2 and 4, the mocks count for Report 3, 20 marks, exam practice on
    And C26 was sat on 24 November, C35 is planned for 1 March and the mocks cancel 18 to 29 January
    When the planner plans on 30 November 2026
    Then nothing is drafted
    And Report 2 and Report 4 are covered by my own assessments
```

```gherkin
@engine @e2e @e2e-later
Feature: Assessments drafted from my rule
  Scenario: A report with no assessment of mine gets one in each group's own lesson
    Given my Year 13 reports and rule, and no assessment of mine between 23 February and 12 March
    When the planner plans
    Then 13 1, 13 3 and 13 5 each get "Assessment for Report 4" in their latest lesson 7 to 14 days before 12 March
    And 13 3's says "8 days before Report 4 (12 Mar)"
  Scenario: Not this time
    When I choose "Not this time" for Report 4
    Then nothing is drafted for Report 4 in any group
  Scenario: Make it mine
    When I make the Report 4 draft mine
    Then my assessment for Report 4 is in the same three lessons and nothing is drafted beside it
```

- [ ] **Step 2: Write the failing tests**

```ts
const s = sequence(ruleWorld());
test("a whole-lesson draft takes its slot and no content lesson is lost", () => {
  expect(draftsOf(s).map((d) => d.slotKey)).toEqual(["13 1|2027-03-05|6", "13 3|2027-03-04|4", "13 5|2027-03-05|4"]);
  expect(s.placements.some((p) => p.slotKey === "13 1|2027-03-05|6")).toBe(false);
  expect(neverPlaced(s)).toEqual({});
});
test("covers is what every group finished that no earlier assessment covered", () => expect(draftsOf(s).every((d) => d.covers.join() === "c3,c4")).toBe(true));
test("with drafting off the plan is exactly as before", () =>
  expect(snapshotKey(sequence(withRule(w, { enabled: false })))).toBe(snapshotKey(sequence({ ...w, drafting: null }))));
test("a head stored without a drafts list equals one with none", () => {});
test("her linked item is placed by the window, as hers", () =>
  expect(sequence(withItem(w, a4)).assessments).toContainEqual({ groupId: "13 1", itemId: "a4", slotKey: "13 1|2027-03-05|6", slotUse: "whole" }));
test("a past draft is assumed, then sat when the check-in says so", () => {
  expect(draft(sequence({ ...w, today: "2027-03-08", previous: s }), "13 1", R4).state).toBe("assumed");
  const log = [{ seq: 1, groupId: "13 1", lessonId: idOf(R4), slotKey: "13 1|2027-03-05|6", outcome: "taught" as const, recordedOn: "2027-03-08", note: null }];
  expect(draft(sequence({ ...w, today: "2027-03-08", previous: s, log }), "13 1", R4).state).toBe("taught");
});
test("a draft that was not sat stays as skipped; with no lesson left, it is a conflict", () => { /* 13 3 logged skipped; conflicts include draft-no-lesson for 13 3 and R4 */ });
test("a frozen draft stays where it is when the scheme changes, and goes when she skips the report", () => {
  // previous s, today 2027-03-04 (the horizon ends 5 Mar); c4 + 1 lesson
});
test("make it mine on a frozen draft: her item takes the same slot", () => {});
test("her undated assessment pushed past Report 4 brings a draft, listed in the proposal", () => {
  // a2 undated and whole, after c4. Size c4 so the first pass puts a2 between 24 Feb and 12 Mar for every group:
  // assert that, then pin the size. Then add 6 lessons to c4. The proposal's diff has
  // { groupId: "13 1", lessonId: idOf(R4), change: "added", draft: { title: "Assessment for Report 4", replacedBy: null, … } }
});
test("a whole-lesson draft never changes which report her undated assessment counts for", () => {
  // R3 set to class, with a2 in 13 1's last lesson on or before 12 Mar in the first pass. The R3 draft pushes a2
  // after 12 Mar in the final plan, but Report 4 stays "yours" and gets no draft.
});
test("the diff names a draft she made hers as replaced", () => { /* change "state", draft.replacedBy "a4" */ });
test("isUpToDate is false when a draft would appear, and true once it is accepted", () => {});
test("fitFor counts a whole-lesson draft's slot as taken", () => { /* slotsLeft is 1 less per group than with drafting null */ });
// sequence-drafts.prop.test.ts, with drafting on:
// - every property of Tasks 2.2 to 2.4 still holds
// - no placement shares a slot with a whole-lesson draft
// - history drafts are deep-equal across replans with a later today
```

- [ ] **Step 3: Run them:** `pnpm test packages/domain`. Expected: FAIL (no drafts in the snapshot).
- [ ] **Step 4: Implement.** Today's `sequence` body becomes the internal `sequencePass(inputs, anchors: readonly ReportAnchor[])`. `drafts.ts` imports nothing from `sequence.ts`.
- [ ] **Step 5: Run again.** Expected: PASS, and every test from Tasks 2.2 to 2.5 still passes.
- [ ] **Step 6: Commit**, with the diagram in the same commit. `feat(domain): plans carry drafted assessments as anchors that age like lessons`

---

### Task 2b.4: Storing the rule, and its routes

**Files:**
- Create, API: `apps/api/src/db/migrations/0012_assessment_rule.sql`, `repos/sqlite/assessment-rule-repo.ts`, `usecases/assessment-rule.ts` and `routes/assessment-rule.ts`, each with its tests.
- Create, fixtures: `fixtures/assessment-rules.2026-27.json`.
- Modify, API: `repos/ports.ts` (`Repos.rules`), `repos/sqlite/index.ts`, `db/schema.ts` (mirror comment), `usecases/plan-inputs.ts`, `usecases/first-run.ts`, `routes/router.ts`, `routes/schemas.ts`.
- Modify, fixtures: `fixtures/src/seed.ts` (`SEED_ASSESSMENT_RULES`), `fixtures/src/synthetic-calendar.ts`.
- Modify, test seeding: `usecases/seed-m2.ts`, `usecases/reset-to-seed.ts` and `routes/test-reset.ts` (state `m2b-reports`), `e2e/support/plan.ts`.
- Modify, diagrams: diagrams 03 and 05.

**Interfaces:**

```sql
create table assessment_rules (course_id text primary key references courses (id), enabled integer not null check (enabled in (0, 1)),
  min_days_before integer not null check (min_days_before >= 0), max_days_before integer not null, usual_marks integer not null check (usual_marks > 0),
  exam_practice integer not null check (exam_practice in (0, 1)), check (max_days_before >= min_days_before));
create table assessment_rule_choices (course_id text not null references courses (id), report_key text not null,
  choice text not null check (choice in ('class', 'mocks', 'nothing')), primary key (course_id, report_key));
create table draft_skips (course_id text not null references courses (id), report_key text not null, skipped_on text not null, primary key (course_id, report_key));
```

```ts
export interface AssessmentRuleRepo { get(courseId: CourseId): AssessmentRule | null; save(rule: AssessmentRule): void /* replaces the choices */;
  skips(courseId: CourseId): ReportKey[]; setSkip(courseId: CourseId, key: ReportKey, skipped: boolean, on: IsoDate): void }
export interface AssessmentRuleView { rule: AssessmentRule; switchable: boolean; reports: ReportRow[]; outcomes: ReportOutcome[] | null /* null until the course can be planned */;
  gone: { reportKey: ReportKey; choice: ReportChoice }[]; drafts: DraftPlacement[] /* planned, of a plan made today on the head */; skips: ReportKey[] }
export function assessmentRuleView(repos: Repos, packs: PackStore, courseId: CourseId, today: IsoDate): AssessmentRuleView;
export function saveAssessmentRule(repos: Repos, courseId: CourseId, input: Omit<AssessmentRule, "courseId">): AssessmentRule;
export function setDraftSkip(repos: Repos, courseId: CourseId, key: ReportKey, skipped: boolean, today: IsoDate): ReportKey[];
// SyntheticWorkbookOptions gains year13Reports?: boolean (RULE_REPORTS' rows under "Year 13" / "A level") and renameReport?: { from: string; to: string }
```

| Route | Does |
|---|---|
| `GET /api/courses/{courseId}/assessment-rule` | `AssessmentRuleView`. A course with no stored rule gets `RULE_DEFAULTS` with `enabled: false` and `choices: {}`. |
| `PUT /api/courses/{courseId}/assessment-rule` | Guarded by `guard("scheme-of-work", "edit")`. The body is `Omit<AssessmentRule, "courseId">`; returns the rule. 422, with one reason for each fault: `minDaysBefore` is below 0; `maxDaysBefore` is below it or over 60; `usualMarks` is not 1 to 200; `enabled` is true for a board that is not IAL ("In this version the rule is switched on for IAL courses only."). |
| `PUT /api/courses/{courseId}/assessment-rule/skips` | Guarded by `guard("lesson-plans", "edit")`. The body is `{ reportKey, skipped }`; returns `{ skips }`. 422 when skipping a key that is not one of the course's reports. |

What else changes:
- **`loadPlanInputs`** sets `drafting` to `{ rule, board, reports: repos.calendar.windows(), skips }`, or to `null` when the course has no rule row.
- **`firstRun`** seeds `SEED_ASSESSMENT_RULES` once, under the marker `assessment-rules-seeded`. The seed is `ial-business-u4`, enabled, with the defaults and the choices R1 class, R2 class, R3 mocks and R4 class.
- **The seed state `m2b-reports`** is `m2-planned` with the calendar from `buildSyntheticWorkbook({ year13Reports: true })`.

- [ ] **Step 1: Write the failing tests**

```ts
test("rule, choices and skips round-trip; saving replaces the choices; a repeated skip is one row", () => {});
test("first run seeds the IAL rule once and never overwrites her edit", () => {});
test("plan inputs carry the rule and the skips; a course with no rule plans with drafting null", () => {});
test("on m2b-reports (today 2026-11-20) the view lists the four reports and what each needs", async () => {
  expect(view.outcomes!.map((o) => [o.name, o.status, o.yours])).toEqual([["Report 1: Short", "past", []], ["Report 2: Short", "yours", ["a-ch2"]],
    ["Report 3: Long", "not-class", []], ["Report 4: Long", "drafted", []]]);
  expect(view.drafts.map((d) => [d.slotKey, d.covers])).toEqual([["13 1|2027-03-05|6", ["ch4"]], ["13 3|2027-03-04|4", ["ch4"]], ["13 5|2027-03-05|4", ["ch4"]]]);
});
test("a re-import that renames Report 3 lists it as new and keeps her old choice under No longer in the calendar", async () => {
  // renameReport { from: "Report 3: Long", to: "Report 3: Full" }: the new key is isNew, set to class, status "yours" with ["a-ch3"]
  expect(view.gone).toEqual([{ reportKey: "13/A level/Report 3: Long", choice: "mocks" }]);
});
test("every 422 of PUT assessment-rule, including switching it on for ib-business", () => {});
test("Not this time, then Draft it again, round-trips through the view's drafts", () => {});
```

  The route enumeration test must still pass.
- [ ] **Step 2: Run them:** `pnpm test apps/api`. Expected: FAIL.
- [ ] **Step 3: Implement.** The view calls `explainDrafts` on `loadPlanInputs`, with the plan's head as `previous`.
- [ ] **Step 4: Run again.** Expected: PASS. Existing tests still pass, because the default seed has no Year 13 reports.
- [ ] **Step 5: Commit.** `feat(api): store her assessment rule, report choices and skips`

---

### Task 2b.5: Make it mine; drafts reach the board's data, Today, the check-in and exports

**Files:**
- Modify: `apps/api/src/usecases/assessment-rule.ts`, `routes/assessment-rule.ts`, `usecases/placements.ts`, `today-view.ts`, `check-in.ts`, `export-data.ts`, `propose-plan.ts` (`withoutSlot`) and `routes/schemas.ts`, with their tests; diagram 03.

**Interfaces:**

```ts
export function makeItMine(repos: Repos, packs: PackStore, courseId: CourseId, key: ReportKey, today: IsoDate): SowItem;
// POST /api/courses/{courseId}/assessment-rule/make-mine, guard("scheme-of-work", "edit"), body { reportKey }: 201 SowItem;
//   409 "no-draft" (no planned draft for that report in a plan made today), 409 "already-yours"
// AssessmentView gains `draft: { reportKey: ReportKey; reason: string; notice: string | null; state: DraftState; covers: string[] } | null` (for a draft, itemId is the draft id)
// TodayAssessment gains fromRule: boolean.  CheckInLesson gains kind: "lesson" | "draft".  WithoutSlot lists drafts as kind "assessment".
```

**Make it mine** saves this item through `saveScheme`, so every scheme check applies:
- `id`: `a-` plus the slug of the report name (`a-report-4-long`). If that id is taken, add `-2`, then `-3`, and so on.
- `title`: `draftTitle` of the report name.
- `kind: "assessment"`, `lessons: 0`, core track.
- `order`: halfway between the last covered item and the next item, or that order plus 1 when the last covered item is last in the scheme. With nothing covered, it goes after the last teaching item.
- `assessment`: `{ date: null, type: "Assessment", marks: usualMarks, durationMinutes: defaultDuration(board, marks), slotUse: defaultSlotUse(…), status: "planned", covers, forReport: key }`.
- `provenance`: `TEACHER`.

**The check-in** lists an assumed draft with its title. It accepts only `taught` and `skipped` for it; anything else refuses the whole check-in with 422, "An assessment is sat or not sat." The log row uses the draft id and the draft's slot.

**The export** titles a draft "Assessment for Report 4 · Assessment (from your rule)".

- [ ] **Step 1: Write the failing tests.** They use `m2b-reports`, with today 2026-11-20 unless a test says otherwise.

```ts
test("make it mine saves her assessment for Report 4", () =>
  expect(makeItMine(repos, packs, "ial-business-u4", R4, "2026-11-20")).toEqual({ id: "a-report-4-long", courseId: "ial-business-u4", order: 7, kind: "assessment",
    title: "Assessment for Report 4", lessons: 0, track: "core", packRefs: [], prerequisites: [], availableFrom: null, note: null,
    assessment: { date: null, type: "Assessment", marks: 20, durationMinutes: 30, slotUse: "whole", status: "planned", covers: ["ch4"], forReport: R4 }, provenance: TEACHER }));
test("the next proposal moves each draft to her item on the same slot", () => { /* no R4 drafts; a-report-4-long on the three slots; diff replacedBy "a-report-4-long" */ });
test("make it mine twice, or for Report 2, is refused with 409", () => {});
test("the board's data shows a draft as an assessment from the rule", () => {
  // 1 to 5 Mar 2027: { itemId: idOf(R4), title: "Assessment for Report 4", slotUse: "whole", provenance: ENGINE,
  //   draft: { reportKey: R4, reason: "7 days before Report 4 (12 Mar)", notice: null, state: "planned", covers: ["ch4"] } }
});
test("Today on 5 March 2027 shows 13 1's draft in period 6, from the rule", () => {});
test("the check-in on 8 March 2027 asks about each draft and takes only sat or not sat", () => {
  // the drafts are listed as { kind: "draft", lessonId: idOf(R4), title: "Assessment for Report 4", slotKey: "13 1|2027-03-05|6" }.
  // "cover" is a 422 and nothing is saved. "taught" is saved, and the next plan has the draft as history "taught".
});
test("the export titles a draft 'Assessment for Report 4 · Assessment (from your rule)'", () => {});
test("a head draft whose slot is gone is listed under withoutSlot", () => {});
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `placementsIn` maps `draftsOf(head.snapshot)` to `AssessmentView`s. A draft's state follows the same order as a lesson's: her log entry first, then the stored state, then `assumed` if it is planned and in the past.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(api): make a drafted assessment hers; drafts on the board, Today, the check-in and exports`

---

### Task 2b.6: The scheme screen: the "Assessment rule" card and "Drafted from your rule"

**Files:**
- Create: `apps/web/src/screens/scheme/AssessmentRuleCard.tsx`, `DraftedList.tsx`, `assessment-rule-model.ts` and its test; `features/m2b-rule-screens.feature` (tagged `@e2e`); `e2e/steps/assessment-rule.steps.ts`.
- Modify: `SchemeScreen.tsx`, `api/queries.ts`; diagram 04.

**What it shows.** Both sections sit under the scheme table.

The **Assessment rule** card has:
- one row per report, with:
  - the report name, and a "New" badge when it is new;
  - the deadline ("Wed 9 Dec 2026", or "date unknown");
  - radio buttons: "Class assessment", "The mocks count", "Nothing";
  - a status line: "Past", "Covered by your assessment: <titles>", "Drafted for 13 1, 13 3 and 13 5", "Not this time" (with a "Draft it again" button), "No lesson in its period", or "Date unknown: correct it in Setup";
- the window: "In lessons [14] to [7] days before the teacher data deadline", with inputs labelled "Earliest, days before" and "Latest, days before";
- "Usual marks" [20], with "30 minutes, whole lesson" worked out from it;
- the checkbox "Label spare lessons as Exam practice";
- "No longer in the calendar", with "Remove" beside each entry;
- the button "Save the rule". After it, the plan banner says the plan is out of date.

**Drafted from your rule** lists one line per draft and group, grouped by report, with "Make it mine" and "Not this time" for each report.

The states:

| State | Shows |
|---|---|
| Loading or error | The usual loading and error states |
| Not an IAL course | "Assessments are drafted from a rule for IAL courses in this version." |
| No reports | "The calendar has no report deadlines for this course's groups." |
| `outcomes` null | "Lock the pack and say where each group is to see the drafts." |
| No drafts | "Nothing drafted: your own assessments cover every report that needs one." |

- [ ] **Step 1: Write the failing tests**

```ts
test("a report line", () => expect(reportLine(outcomeR2, titles)).toBe("Report 2: Short · Wed 9 Dec 2026 · Covered by your assessment: 20 mark"));
test("a draft line", () =>
  expect(draftLine(d13_1, names)).toBe("13 1 · Friday 5 March, period 6 · 30 minutes, whole lesson · Covers Prices · 7 days before Report 4 (12 Mar)"));
test("several covered items read first to last", () => expect(coversText(["Demand", "Supply", "Markets"])).toBe("Covers Demand to Markets (3 topics)"));
```

```gherkin
@e2e
Feature: My assessment rule on screen
  Scenario: The rule card lists my reports and what each needs
    Given the course has an accepted plan and Year 13 report deadlines
    When I open the scheme of work
    Then the "Assessment rule" card lists "Report 1: Short", "Report 2: Short", "Report 3: Long" and "Report 4: Long" in that order
    And "Report 3: Long" is set to "The mocks count"
    And "Drafted from your rule" lists "Assessment for Report 4" for 13 1, 13 3 and 13 5
    And the page has no serious accessibility violations
  Scenario: Not this time, then draft it again
    When I press "Not this time" for Report 4
    Then "Drafted from your rule" lists nothing for Report 4 and the plan is out of date
    When I press "Draft it again" for Report 4
    Then "Drafted from your rule" lists "Assessment for Report 4" for 13 1, 13 3 and 13 5
  Scenario: Make it mine
    When I press "Make it mine" for Report 4
    Then the scheme lists "Assessment for Report 4" as my assessment, and "Drafted from your rule" lists nothing for Report 4
```

  "Year 13 report deadlines" resets the data to `m2b-reports`.
- [ ] **Step 2: Run them:** `pnpm test apps/web` and `pnpm e2e`. Expected: FAIL.
- [ ] **Step 3: Implement.** Every control has a visible label and works from the keyboard. Each action invalidates the rule, scheme and plan-status queries.
- [ ] **Step 4: Run again.** Expected: PASS. Then click through in Chrome (`planner-run-and-verify`).
- [ ] **Step 5: Commit.** `feat(web): the assessment rule card and the drafts on the scheme screen`

---

### Task 2b.7: Drafts in the proposal, on the board, on Today and in the check-in

**Files:**
- Modify: `apps/web/src/components/ProposalDiff.tsx`, `LessonCard.tsx`, `screens/board/board-plan.ts`, `screens/today/TodayScreen.tsx`, `CheckIn.tsx`, `check-in-model.ts` and `lib/plan-words.ts`, with their tests; `features/m2b-rule-screens.feature` and its steps.

**Interfaces:**
- `plan-words.ts` gains `DRAFT_LABEL = "Assessment (from your rule)"`, `WHY_HERE = "Why is this here?"`, `MAKE_IT_MINE` and `NOT_THIS_TIME`.
- `CardModel` gains `rule?: { courseId: CourseId; reportKey: ReportKey; reason: string; notice: string | null; covers: string[] }`.

**What it shows:**
- **Board:** a draft's card has:
  - the title, then "Assessment (from your rule)" on its second line;
  - the outline of its state;
  - a "Why is this here?" disclosure, built from `ui/disclosure.tsx`, with the reason, the notice and "Covers …";
  - "Make it mine" and "Not this time", while the draft is planned and dated today or later.

  An in-lesson draft is a chip on its lesson's card. A draft she made hers looks like any of her assessments.
- **Today:** the label "Assessment (from your rule)".
- **Proposal:** one line per draft entry, plus the notices and conflict sentences.
- **Check-in:** "Assessment for Report 4: sat as planned?", with "Sat as planned" and "Not sat".

- [ ] **Step 1: Write the failing tests**

```ts
test("a new draft in the proposal", () =>
  expect(entryLine(added13_1, names)).toBe("Assessment for Report 4: new, Friday 5 March, period 6: 7 days before Report 4 (12 Mar)"));
test("moved, no longer drafted, now yours", () => {
  // "Assessment for Report 4: moved, Thursday 4 March, period 4 → Friday 5 March, period 6"
  // "Assessment for Report 4: no longer drafted"
  // "Assessment for Report 4: now yours"
});
test("the two new conflicts in words", () => {
  expect(conflictSentence({ kind: "draft-no-lesson", groupId: "13 3", reportKey: R4, itemId: idOf(R4) }, names)).toBe("13 3: no lesson in Report 4's period for its assessment, so nothing is drafted.");
  expect(conflictSentence({ kind: "report-gone", groupId: "13 1", itemId: "a4", reportKey: R4 }, names))
    .toBe('13 1: "Assessment for Report 4" is linked to Report 4: Long, which the calendar no longer has. Give it a date or link it again.');
});
test("a whole-lesson draft is its own card, from the rule", () =>
  expect(cardsFor([], [draftView]).get("13 1|2027-03-05|6")).toMatchObject({ title: "Assessment for Report 4", sub: "Assessment (from your rule)", kind: "assessment" }));
test("describeCard reads the label and the reason", () =>
  expect(describeCard(card, "open")).toBe("Assessment for Report 4, Assessment (from your rule), 7 days before Report 4 (12 Mar)"));
test("an in-lesson draft is a chip on its lesson; a draft in the check-in offers sat as planned or not sat", () => {});
```

```gherkin
  Scenario: A draft in the proposal and on the board
    Given the course has an accepted plan and Year 13 report deadlines
    When I press "See what changes" on the board
    Then the proposal lists "Assessment for Report 4: new, Friday 5 March, period 6: 7 days before Report 4 (12 Mar)" for 13 1
    When I accept the proposal
    Then the board on 5 March 2027 shows 13 1's "Assessment for Report 4" with "Assessment (from your rule)"
    When I open "Why is this here?" on it
    Then I see "7 days before Report 4 (12 Mar)"
    And the page has no serious accessibility violations
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again.** Expected: PASS. Then click through the board, Today and the check-in in Chrome.
- [ ] **Step 5: Commit**, updating diagram 04 if a component was added. `feat(web): drafted assessments in the proposal, on the board, Today and the check-in`

---

### Task 2b.8: Spare lessons say "Exam practice"

**Files:**
- Modify: `apps/api/src/usecases/placements.ts`, `export-data.ts` and `routes/schemas.ts`, with their tests; `apps/web/src/screens/board/board-plan.ts` and its test.
- Modify: `e2e/steps/schedule.steps.ts`. On line 197, the description becomes "Spare lesson, Exam practice, planned".
- Modify: `features/m2b-rule-screens.feature`.

**Interfaces:**
- `PlacementView.purpose` stays her edit's purpose. With no edit, a spare lesson outside the revision block gets `"exam-practice"` when the course rule's `examPractice` is on.
- `PlacementView` gains `purposeFrom: "teacher" | "rule" | null`.
- Any `FlexEdit` (a title or a purpose) stops the default: her rename wins.
- The export titles an unedited spare lesson "Exam practice".

- [ ] **Step 1: Write the failing tests**

```ts
test("an unedited spare lesson is exam practice by her rule", () => { /* purpose "exam-practice", purposeFrom "rule" */ });
test("a lesson of the revision block keeps Revision and exam practice", () => { /* purpose null, inRevisionBlock true */ });
test("her rename wins", () => { /* FlexEdit { title: "Past paper", purpose: null }: title "Past paper", purpose null, purposeFrom "teacher" */ });
test("with the setting off, a spare lesson is a spare lesson; the export titles an unedited one 'Exam practice' when it is on", () => {});
```

```gherkin
  Scenario: Spare lessons say Exam practice
    Given the course has an accepted plan
    Then an unrenamed spare lesson before the revision block shows "Exam practice" and its button still reads "Spare lesson"
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again.** Expected: PASS, and the existing spare-lesson scenarios still pass with the one updated description. Then click through in Chrome.
- [ ] **Step 5: Commit.** `feat(planner): spare lessons are labelled Exam practice by her rule`

---

### Task 2b.9: M2b gate

- [ ] **The last browser steps.** Remove `@e2e-later` from `m2b-assessment-rule.feature` and write its browser steps on `m2b-reports`. Add both features to the index's scenario map.
- [ ] **The checks:** `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e`, and `uv run pytest`.
- [ ] **The diagrams,** using the `architecture-visual-docs` skill:
  - 05: the rule, `forReport` and `DraftPlacement`;
  - 06: the two passes;
  - 03: the routes and the repository;
  - 04: the card and the list;
  - 10 (roadmap): M2b built.

  Then `sh docs/design/render.sh --check`.
- [ ] **Run and record.** Follow `planner-run-and-verify` on throwaway data seeded as `m2b-reports`. Click through every M2b scenario in Chrome with Claude in Chrome, and record `m2b-assessment-rule.gif`. Commit `docs/design/ai-teacher-planner/screens/m2b-scheme-rule.png`, `m2b-proposal.png` and `m2b-board-draft.png`.
- [ ] **Docs and tag.** In the planner `CLAUDE.md`, set the status line to "M2b built (assessments drafted from her rule, Make it mine and Not this time, spare lessons labelled Exam practice)". Mark M2b built in the index's plan set, then tag `planner-m2b`.
- [ ] **Controller only, not the implementer, with Alberto.** Start the planner on a *copy* of her data folder: set `PLANNER_DATA_DIR` to the copy (never `data/` itself) and `PLANNER_NO_OPEN=1`. On the scheme screen, check that:
  - the four Year 13 A level reports read 15 Oct, 9 Dec, 23 Feb and 12 Mar;
  - Report 2 is covered by C26 and Report 4 by C35;
  - Report 3 says "The mocks count";
  - nothing is drafted.

  Then Gemma clicks through. Record counts and dates only.

## Self-review

**Spec coverage:**
- **Goals:** 1 (2b.1 to 2b.4), 2 (2b.1, and the re-import test in 2b.4), 3 (2b.2, 2b.7), 4 (2b.4 to 2b.7), 5 (2b.8).
- **The rule card,** with its defaults, "new" reports and "date unknown": 2b.1, 2b.4, 2b.6.
- **Only IAL switched on, core track only:** 2b.2, 2b.4.
- **`forReport` as one item for the whole course:** 2b.1, 2b.3.
- **Matching on the first pass:** 2b.1, 2b.3.
- **Drafting steps 1 to 4, with the fallback and its notice:** 2b.2, 2b.3.
- **Id, title and provenance:** 2b.1, 2b.2.
- **Ageing:** 2b.3, 2b.5.
- **The views:** 2b.5 to 2b.7.
- **Property tests, her Gherkin case, the browser test and Chrome:** 2b.2, 2b.3, 2b.6, 2b.7, 2b.9.

**Deliberately left out:**
- M6's `too-few-in-term` warning; the spec puts it in M6.
- AI help with covers and exam-practice questions (M7).
- Switching the rule on for IB and IGCSE (M4 and M6).
- Switching a draft itself between whole and in-lesson (Contract correction 4).
- The live check on her real data. That is the controller's step, not a test.

**Type consistency:**
- `ReportKey`, `ReportChoice`, `AssessmentRule`, `DraftingInputs`, `ReportPeriod` and `ReportRow` live in `assessment-rule.ts`.
- `DraftState` and `DraftPlacement` live in `plan.ts`.
- `ReportOutcome`, `ReportAnchor`, `CarriedDrafts` and `DraftResult` live in `drafts.ts`, and `AssessmentRuleView` reuses them.
- The draft id is the `lessonId` in diff entries and log rows, and the `itemId` in an `AssessmentView`.
