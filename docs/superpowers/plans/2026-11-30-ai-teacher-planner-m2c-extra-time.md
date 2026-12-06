# M2c: Spare lessons spread onto the topics that need more time — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Once per course, Claude drafts a short "needs more time" list: scheme items ranked by how much extra class time they deserve, each with a reason she can check. She reviews and locks it. From then on, every plan run spreads spare lessons onto the listed items. The spread keeps her buffer of 2 spare lessons per group and leaves the revision weeks alone. When spares shrink, the lowest-priority extras go first, and extras that would make an earlier deadline late are held back with a sentence that says why. Each extra lesson says why it is there.

**Architecture:**
- **What is stored (migration `0013`):** the list (an AI draft, her edits, the locked copy) and the settings (buffer, on or off).
- **The skill:** `planner-rank-extra-time` gets the unit's specification pages and her scheme items. It may use WebSearch and WebFetch only. It returns schema-checked JSON. The app does no outbound fetching. A source counts as checked only when the run's own stream shows the model fetched it.
- **The spread (pure, in `packages/domain`):** it runs after the M2b passes. From the plan without extras it works out a budget. It walks the list in priority order, one extra lesson at a time. Each extra is a sequencer pass, and the extra is kept only if no group becomes late at an earlier deadline.
- **Extras in the plan:** extras are ordinary placements with ids `x:${itemId}#${n}`. The snapshot carries a `spread` summary for the proposal, the board and the scheme line.

**Tech Stack:** As the index. Nothing new.

**Spec:** [`2026-11-30-ai-teacher-planner-extra-time-design.md`](../specs/2026-11-30-ai-teacher-planner-extra-time-design.md) (approved 30 Nov 2026; its "builder check, my call" lines are decisions). Context: sections 10.5 to 10.7 and 11 of the [planner spec](../specs/2026-11-19-ai-teacher-planner-design.md), and [M2b](../specs/2026-11-29-ai-teacher-planner-assessment-rule-design.md).

## Contract corrections

Where the code contradicts the spec, the spec's intent wins and this is the decision.

1. **Spare edits are keyed by slot, and an edited spare keeps its slot.** A spare's id is `flex:${groupId}:${checkpointId}#${n}`. The number is its place within a window, so an extra that shifts lessons would move her edit onto another spare.
   - `FlexEdit.flexId` becomes `FlexEdit.slotKey`.
   - The sequencer reserves an edited spare's slot, as it does a slot pin. The spare gets the stable id `flex:${slotKey}` (`editedSpareId`).
   - Nothing before M5 writes flex edits, so migration `0013` deletes any stored row without a `slotKey` (none exist in her data).
   - "Only unedited spares count" therefore means window spares only.
2. **The mocks are not a checkpoint.** She enters them as a teacher disruption that cancels Year 13 lessons. They shrink the spares, and so the budget. They are not a deadline to hold extras back for.
   The deadlines the hold-back guards are:
   - her dated assessments (checkpoints);
   - her undated items linked to a report (M2b);
   - block ends;
   - the final content checkpoint;
   - her scheme's own buffer lessons, which an extra must never cause to be absorbed.

   M2b drafts are not guards: a draft covers whatever is taught by then.
3. **"Short at an earlier checkpoint" means newly late.** The comparison is with the plan that has only the kept extras. A trial is late when:
   - any extra lesson appears in `overflow`;
   - a lesson of hers appears in `overflow` at a checkpoint where it was not before;
   - a buffer lesson of hers is newly `absorbed`;
   - a lesson that was before one of her report-linked items is no longer before it.

   Lateness that already exists never holds an extra back.
4. **Kept extras beat the buffer.** A started item keeps its extras, and they are never recalculated, even when that leaves a group below its buffer. Then no new extras are given, and the proposal says "13 3 has 1 spare lesson left, below your buffer of 2: extra lessons already started are kept." The buffer property applies to new extras.
5. **A held-back extra spends no budget.** The walk goes on down the priority order until the budget is spent. So a priority-3 item can still get an extra when a priority-1 item cannot fit. A smaller budget stops the same walk earlier, so the lowest-priority extras still go first.
6. **"Checked" is proven, not claimed.** The CLI adapter reads a top-level `sources` array only, and today it marks none as opened. So:
   - the schema puts sources at the top level, and reasons point at them by id;
   - a source is `opened: true` only when the model says `checked: true` *and* the run's stream holds a WebFetch of that URL whose result was not an error;
   - anything else shows as "source not checked";
   - the fake provider trusts its fixture's `checked`.
7. **WebSearch and WebFetch need an allow rule under `--permission-mode dontAsk`.** `buildArgs` notes that `--allowedTools` is unproven. A web skill gets `--tools "WebSearch,WebFetch"` and `--allowedTools "WebSearch,WebFetch"`, exactly its own tools. The controller's live run proves this. If the CLI still refuses the tools, the gate stops there.
8. **Positions never name an extra.** `savePositions` stays on her own lessons. An extra before her position is declared, like her lessons before it, and the check-in records extras by their id.
9. **"3 of 6 · extra" is an example.** Extras follow the item's own lessons. For an item of 4 lessons plus 2 extras, the extras read "5 of 6 · extra" and "6 of 6 · extra", and the proposal says "extra lesson 1 of 2".
10. **Off means none.** With the spread switched off, or no locked list, the next plan has no extras, kept ones included; history stays as it is. With the spread on, a started item keeps its extras even when a newly locked list drops it.
11. **Which specification text.** The specification PDF is the allowlist's fixed entry for the board (`SPEC_PDF`, built from `ALLOWLIST`). The pages sent are those of the locked pack's spec points in in-scope units (her Unit 4: 36 to 39).
12. **Review and lock.**
    - The AI draft is one `ai_items` row (kind `extra-time-list`). Her edits are a draft row in `extra_time_lists`.
    - Lock reviews that item: `accepted`, or `edited` with her rows. The handler's `apply` writes the locked list.
    - AI rows keep `ai` provenance, with review `accepted`, or `edited` where she changed priority or cap. Rows she added are `teacher`.
    - Locking rejects any older pending draft of the course. "Draft again" never touches the locked list.
13. **Her numbers stay hers.** `fitFor`'s `lessonsLeft` and the scheme totals leave extras out. `GroupFit` gains `extraLessons`.

## Global Constraints

The index's [Global Constraints](2026-11-24-ai-teacher-planner-v1.md#global-constraints), [Conventions](2026-11-24-ai-teacher-planner-v1.md#conventions) and [Shared contract](2026-11-24-ai-teacher-planner-v1.md#shared-contract) apply. Paths are relative to `prototypes/ai_teacher_planner/`, unless they start with `docs/` or `.claude/` (those are from the repo root). Also:

- **Buffer:** default 2 spare lessons per group, 0 to 20, per course.
- **Cap:** 1 or 2 extra lessons per listed item.
- **Priority:** 1 (most time), 2 or 3 (some time).
- **List size:** at most 15 rows. A reason is at most 200 characters.
- **Lesson id of an extra:** `` `x:${itemId}#${n}` ``, numbered from 1 within the item. Exam ids such as `x:wbs14` never meet lesson ids.
- **Provenance:**
  - extras are `engine`, with no AI badge, and can be exported;
  - rows of the draft list are `ai`, with the sparkle badge, until she locks it;
  - rows she adds are `teacher`.
- **Reason kinds:** `applies-models`, `often-examined` (needs at least one https source), `broad-content`. Labels: "Applies models", "Often examined", "Broad content". An unchecked source reads "source not checked".
- **Only IAL is switched on.** Settings are seeded `enabled` for `ial-business-u4` only. The API refuses `enabled: true` and Draft for any other board: "In this version extra time is spread for IAL courses only."
- **The list ranks scheme items:** teaching items of the core track, by id. It never ranks pack chapters.
- **The model checks its own sources. The app does no outbound fetching.** Nothing in `apps/api` or `packages/domain` calls `fetch`, `http` or `https` for this milestone.
- **Extras are never in the revision block**, and never in a group's revision weeks.
- **Started items keep their extras.** A listed item with a lesson in history, declared or frozen for any group keeps the head's count of extras, never recalculated.
- **Priority fill:** priority 1 items to their caps first, in scheme order, then priority 2, then 3, one extra lesson at a time.
- **Hold back an extra that makes any group newly late** at an earlier deadline (Contract correction 3). The proposal says why.
- **Only unedited spares count** for the budget: window spares, not edited, not frozen, not in the revision block, not after the final content checkpoint.
- **Spare edits are keyed by slot**, and an edited spare keeps its slot.
- **Copyright:** the list stores short paraphrases (the prompt says 25 words or fewer). A reason that shares 10 consecutive words with the specification text it was given is dropped.
- **The engine stays pure.** `today` is an argument; everything is sorted explicitly. The spread adds at most one sequencer pass per candidate extra, plus one reference pass, after the M2b passes (each pass is about 1 ms on the test world).
- **Words, verbatim:**
  - the card title: "Needs more time";
  - its buttons: "Draft the list", "Draft again", "Lock the list", "Add a chapter", "Remove";
  - its settings: "Buffer: [2] spare lessons per group" and "Spread extra time";
  - the scheme line: "Spare lessons used for extra time: 8 (C28 +2, C29 +2, C30 +1, C32 +1, C33 +1, C34 +1). Kept as buffer: 2 per group.";
  - on the board: "5 of 6 · extra", and in "Why is this here?" "Extra lesson: …";
  - in exports: "… (extra time)".
- **Diagrams:** a change to the data model, routes, screens or the AI flow updates its diagram in the same commit (`architecture-visual-docs`).

## Review Focus

1. **Spares shrink after she locks the list** (mocks moved, lessons cancelled). The lowest-priority extras go first and the buffer stays. Test (Task 2c.3): "cancelling 13 3's last four spare lessons leaves Topic 28 and Topic 29 only".
2. **A started item when the budget falls.** It keeps its extras, and no new ones are given. Test (Task 2c.3): "on 14 Dec Topic 28 has started: a buffer of 8 keeps its 2 extras and gives no new ones".
3. **Extras would make her own dated assessment late.** They are held back, and the proposal says which assessment and which groups. Test (Task 2c.3): "Assessment 30 on 1 March holds back Topic 27, Topic 29 and Topic 30's extras, and Topic 31 gets one".
4. **Her edited spare, or her scheme's buffer lesson, is eaten by an extra.** Neither happens. Tests (Tasks 2c.1 and 2c.3): "an edited spare keeps its slot and her title when the scheme grows" and "an extra that would drop her buffer lesson is held back".
5. **A reason she cannot trace.** Three cases. Tests (Task 2c.6):
   - A source the model never fetched shows as not checked: "a source the model says it checked but never fetched is not opened".
   - A reason that copies the specification is left out: "a reason that copies ten words of the specification is left out, and the run's note says so".
   - A row left with no reason is dropped: "a chapter left with no reason is not listed".

## The test world

`spreadWorld(options?: { a30?: IsoDate | null; buffer?: number; rows?: ExtraTimeRow[] }): PlanInputs` comes from `@planner/fixtures`. It is `ruleWorld()` (today 2026-11-30, the Year 13 mocks, WBS14 01 on 2027-06-01, two revision weeks, her report rule) changed as follows:
- **Items:**
  - c1 and c2, and `a1`, sat on 24 Nov;
  - `c27` (4), `c28` (5), `c29` (5), `c30` (5);
  - `a30`, order 30.5, titled "Assessment 30": planned on `options.a30 ?? "2027-03-08"`, 20 marks, 30 minutes, whole lesson, covering c27 to c30;
  - `c31` (4), `c32` (5), `c33` (5), `c34` (4).

  Teaching items are titled "Topic 27" to "Topic 34", with orders 27 to 34. `c3` and `c4` are gone.
- **Positions:** every group is at `c27#1`, with `doneItemIds: ["c1", "c2"]`.
- **Spread:** `{ rows: options.rows ?? SPREAD_ROWS, buffer: options.buffer ?? 2 }`.
- **Nothing is drafted:** Report 2 is covered by `a1`, Report 3 is the mocks and Report 4 by `a30`.

`SPREAD_ROWS` (synthetic, `ai` provenance, review `accepted`):

| Item | Priority | Cap | Reasons |
|---|---|---|---|
| c28 | 1 | 2 | applies-models "applies two invented models" |
| c29 | 1 | 2 | applies-models "applies an invented matrix"; often-examined "set in most invented past papers" (`https://example.org/invented-report`, opened) |
| c30 | 2 | 1 | often-examined "asked about in invented reports" (`https://example.org/invented-list`, not opened) |
| c32, c33, c34 | 2 | 1 | applies-models "applies the invented mix" |
| c27, c31 | 3 | 1 | broad-content "covers many invented points" |

Measured on 30 Nov 2026 with a scratch run that raised each item's count by its extras. The spread inserts extras in the same stream places, so it must give these numbers:

| | 13 1 | 13 3 | 13 5 |
|---|---|---|---|
| Spare lessons before revision, no extras | 14 | 10 | 12 |
| Last content lesson, no extras | 2027-04-21 P2 | 2027-04-22 P3 | 2027-04-20 P1 |
| `a30` slot (8 Mar) | `13 1\|2027-03-08\|5` | `13 3\|2027-03-09\|5` | `13 5\|2027-03-08\|6` |
| Revision block starts | 2027-05-24 | 2027-05-18 | 2027-05-25 |
| With the 8 extras: spares left, last content | 6, 2027-05-10 P5 | 2, 2027-05-11 P5 | 4, 2027-05-11 P2 |

The budget is min(14, 10, 12) - 2 = 8, as in her real year (14, 11 and 10 spares; buffer 2).

---

### Task 2c.1: Spare edits keyed by slot; the ids and types of extra lessons

**Files:**
- Create: `packages/domain/src/extra-time.ts` (types only in this task) and `lessons.test.ts` additions.
- Modify, domain:
  - `plan.ts`: `FlexEdit`, `PlanInputs.spread`, `PlanSnapshot.spread`, `spreadOf`;
  - `lessons.ts`;
  - `history.ts`: `carryHistory`'s `editedFlex` becomes `editedSlots`;
  - `sequence.ts`: edited spares are reserved;
  - `revisions.ts`: `isUpToDate`, `headAsOf`, `snapshotKey`;
  - `index.ts`.
- Modify, API: `repos/sqlite/decision-repo.ts` (key `r.slotKey`), `usecases/placements.ts` and `usecases/check-in.ts` (edits looked up by slot), `usecases/propose-plan.ts`, and `usecases/plan-inputs.ts` (`spread: null` until Task 2c.5).
- Modify, fixtures: `fixtures/src/pace-world.ts` (`spread: null`).
- Modify, tests that build a `FlexEdit` with `flexId`: in `packages/domain`, `apps/api` (`placements.test.ts`, `check-in.test.ts` and `decision-repo.test.ts`) and the M2b exam-practice tests.
- Modify, the plan index:
  - add an M2c row to "The plan set";
  - line 347 (`FlexEdit`);
  - the Shared contract line: "M2c adds `extra-time.ts` and `spread.ts`. `FlexEdit` is keyed by slot. `PlanInputs` gains `spread` and `PlanSnapshot` gains `spread`".
- Modify, diagrams: diagram 05.

**Interfaces:**

```ts
// plan.ts
export interface FlexEdit { slotKey: SlotKey; title: string | null; purpose: "exam-practice" | "support" | "independent-study" | "revision" | null }
export const editedSpareId = (slotKey: SlotKey): LessonId => `flex:${slotKey}`;
// PlanInputs gains `spread: SpreadInputs | null` (null: no extras).
// PlanSnapshot gains `spread?: SpreadSummary | null`: absent before M2c, always set by `sequence`.
export function spreadOf(s: PlanSnapshot): SpreadSummary | null;   // s.spread ?? null
// lessons.ts
export interface Lesson { id: LessonId; itemId: string; index: number; of: number; kind: Exclude<ItemKind, "assessment"> | "flex"; extra?: { n: number; of: number } }
export function extraLessonId(itemId: string, n: number): LessonId;   // `x:${itemId}#${n}`
export type ParsedLessonId = { kind: "spare" } | { kind: "lesson" | "extra"; itemId: string; n: number } | { kind: "other" };
export function parseLessonId(id: LessonId): ParsedLessonId;
export function expandLessons(items: readonly SowItem[], overrides: readonly GroupOverride[], groupId: GroupId, track: "core" | "hl",
  extras?: ReadonlyMap<string, number>): Lesson[];   // an item's extras follow its own lessons; none for a group whose count is 0
// extra-time.ts (types; helpers arrive in Task 2c.2)
export type ExtraReasonKind = "applies-models" | "often-examined" | "broad-content";
export interface ExtraReason { kind: ExtraReasonKind; text: string; sources: Source[] }   // sources: often-examined only
export interface ExtraTimeRow { itemId: string; priority: 1 | 2 | 3; cap: 1 | 2; reasons: ExtraReason[]; note: string | null /* her words */; provenance: Provenance }
export interface ExtraTimeSettings { courseId: CourseId; enabled: boolean; buffer: number }
export const EXTRA_TIME_DEFAULTS: Pick<ExtraTimeSettings, "enabled" | "buffer">;   // { enabled: true, buffer: 2 }
export interface SpreadInputs { rows: ExtraTimeRow[]; buffer: number }               // the locked list
export interface LateGuard { kind: Checkpoint["kind"] | "report" | "buffer"; label: string }
export interface HeldBack { itemId: string; count: number; guard: LateGuard; groupIds: GroupId[] }
export interface ExtraGiven { itemId: string; extras: number; kept: boolean; reason: string }
export interface SpreadSummary { buffer: number; budget: number; given: ExtraGiven[] /* scheme order */; heldBack: HeldBack[]; belowBuffer: { groupId: GroupId; spares: number }[] }
```

**The rule for edited spares.**
1. In `prepareGroup`, after the frozen rows and the report anchors and before the slot pins, take each `FlexEdit` whose slot is the group's and is usable and free. It must be after the horizon and before the group's revision block.
2. Reserve that slot and place `editedSpareId(slotKey)` on it, `planned`.
3. An edit on a revision-block slot reserves nothing. The block lesson shows her edit by slot.
4. `revisionBlock` is worked out inside `prepareGroup`, so `firstExam` is passed in.

- [ ] **Step 1: Write the failing tests**

```ts
test("an extra lesson's id, and what every lesson id is", () => {
  expect(extraLessonId("c28", 1)).toBe("x:c28#1");
  expect(parseLessonId("c28#3")).toEqual({ kind: "lesson", itemId: "c28", n: 3 });
  expect(parseLessonId("x:c28#1")).toEqual({ kind: "extra", itemId: "c28", n: 1 });
  expect(parseLessonId("flex:13 1:cp:revision#2")).toEqual({ kind: "spare" });
  expect(parseLessonId("flex:13 1|2027-04-22|2")).toEqual({ kind: "spare" });
  expect(parseLessonId("draft:ial-business-u4:13/A level/Report 4: Long")).toEqual({ kind: "other" });
});
test("extras follow the item's own lessons and count in its total", () => {
  const l = expandLessons([c28five], [], "13 1", "core", new Map([["c28", 2]]));
  expect(l.map((x) => x.id)).toEqual(["c28#1", "c28#2", "c28#3", "c28#4", "c28#5", "x:c28#1", "x:c28#2"]);
  expect(l[5]).toMatchObject({ itemId: "c28", index: 6, of: 7, extra: { n: 1, of: 2 } });
  expect(l[0]).toMatchObject({ index: 1, of: 7 });
  expect(expandLessons([c28five], [{ groupId: "13 1", itemId: "c28", lessons: 0 }], "13 1", "core", new Map([["c28", 2]]))).toEqual([]);
});
test("an edited spare keeps its slot and her title when the scheme grows", () => {
  const w = ruleWorld(); const slot = firstWindowSpare(sequence(w), "13 1");
  const grown = { ...w, flexEdits: [{ slotKey: slot, title: "Past paper", purpose: "exam-practice" as const }], items: withLessons(w.items, "c4", 8) };
  const s = sequence(grown);
  expect(s.placements.filter((p) => p.slotKey === slot)).toEqual([expect.objectContaining({ lessonId: `flex:${slot}`, state: "planned" })]);
});
test("a past edited spare stays as history, found by its slot", () => {});   // the M2 test that used flexId "flex:13 3:cp:a1#1", rewritten by slot
test("a snapshot stored before M2c equals one with spread null", () => expect(snapshotKey({ ...s, spread: undefined })).toBe(snapshotKey({ ...s, spread: null })));
// apps/api: "a flex edit round-trips by slot"; "the board titles a spare by her edit on its slot"; M2b's "her rename wins" keyed by slot
```

- [ ] **Step 2: Run them:** `pnpm test packages/domain apps/api`. Expected: FAIL.
- [ ] **Step 3: Implement.** `parseLessonId` takes `x:` before the `#` split, and `flex:` first. With `extras` absent, `expandLessons` gives exactly today's lessons, and `sequence` passes none yet.
- [ ] **Step 4: Run again.** Expected: PASS. Every M2 and M2b test still passes, after the `flexId` to `slotKey` rewrite in their fixtures.
- [ ] **Step 5: Commit,** with diagram 05. `refactor(planner): spare-lesson edits are keyed by slot, and an edited spare keeps its slot`

---

### Task 2c.2: The list's rules, the budget and the priority order (pure)

**Files:**
- Create: `packages/domain/src/spread.ts` and `spread.test.ts`; `fixtures/src/spread-world.ts` and `spread-world.test.ts`.
- Modify: `packages/domain/src/extra-time.ts` and `extra-time.test.ts`, `packages/domain/src/index.ts`, `fixtures/src/index.ts` (`spreadWorld`, `SPREAD_ROWS`).

**Interfaces:**

```ts
// extra-time.ts
export const MAX_BUFFER = 20; export const MAX_LIST_ROWS = 15; export const MAX_REASON_CHARACTERS = 200;
export function extraReason(row: Pick<ExtraTimeRow, "reasons" | "note">): string;   // reason texts joined by "; ", else her note, else "your choice"
export function sourceNotChecked(r: ExtraReason): boolean;                           // often-examined with no opened source
export function listIssues(rows: readonly ExtraTimeRow[], items: readonly SowItem[]): string[];
// spread.ts
export function spareCounts(s: PlanSnapshot, horizonEnd: IsoDate | null): Record<GroupId, number>;   // unedited window spares only
export function startedItems(s: PlanSnapshot, horizonEnd: IsoDate | null): Set<string>;
export function keptExtras(previous: PlanSnapshot | null, started: ReadonlySet<string>): Map<string, number>;
export function spreadBudget(args: { base: PlanSnapshot; inputs: PlanInputs; horizonEnd: IsoDate | null; kept: ReadonlyMap<string, number> }):
  { perGroup: Record<GroupId, number>; budget: number };
export function fillOrder(rows: readonly ExtraTimeRow[], items: readonly SowItem[], skip: ReadonlySet<string>): string[];   // one item id per extra lesson
// fixtures
export function spreadWorld(options?: { a30?: IsoDate | null; buffer?: number; rows?: ExtraTimeRow[] }): PlanInputs;  export const SPREAD_ROWS: ExtraTimeRow[];
```

**The rules.**
- `spareCounts` counts the group's placements that meet all of these:
  - the id is `flex:${g}:${cp}#n`, where `cp` is at or before the final content checkpoint;
  - the state is `planned`;
  - the date is after `horizonEnd`;
  - there is no `purpose: "revision"`.
- `startedItems` is every teaching item with a lesson (her own or an extra) that is declared, is history, or is dated from today to `horizonEnd`.
- `keptExtras` counts each started item's distinct `x:${item}#n` ids in `previous.placements`.

The budget:

```
teaches(g)   = g has at least one lesson (overrides applied) of a listed item
left(g)      = sum over kept items i that g teaches: kept(i) - g's extras of i in `base` that are declared, history or frozen
perGroup[g]  = spareCounts(base)[g] - buffer - left(g)
budget       = max(0, min of perGroup over the groups that teach a listed item); 0 when none does
```

`listIssues` gives one sentence per fault:
- `"c99" is not a chapter of this scheme.`
- `"a30" is an assessment, not a chapter.`
- `"c28" is listed twice.`
- `"c28": the priority is 1, 2 or 3.`
- `"c28": 1 or 2 extra lessons.`
- `"c28": a reason is at most 200 characters.`
- `"c28": a chapter Claude suggested needs a reason.` (rows she added may have none)
- `The list holds at most 15 chapters.`

- [ ] **Step 1: Write the failing tests.** In them, `base = sequence({ ...spreadWorld(), spread: null })` and `end = freezeHorizonEnd(today, slots)`.

```ts
test("spreadWorld's plan without extras leaves 14, 10 and 12 spare lessons before revision", () =>
  expect(spareCounts(base, end)).toEqual({ "13 1": 14, "13 3": 10, "13 5": 12 }));
test("spreadWorld drafts nothing and nothing is short", () => { expect(draftsOf(base)).toEqual([]); expect(base.overflow).toEqual([]); });
test("the budget is the smallest group's spares minus the buffer: 8", () =>
  expect(spreadBudget({ base, inputs: spreadWorld(), horizonEnd: end, kept: new Map() })).toEqual({ perGroup: { "13 1": 12, "13 3": 8, "13 5": 10 }, budget: 8 }));
test("a buffer of 12 floors the budget at 0", () => { /* perGroup["13 3"] is -2, budget 0 */ });
test("a group that teaches none of the listed items is not counted", () => { /* 13 3 has 0 lessons of every listed item: budget min(14, 12) - 2 = 10 */ });
test("an edited spare is not counted", () => { /* FlexEdit on 13 3's first window spare in base: 13 3 counts 9 */ });
test("priority 1 to its caps in scheme order, then 2, then 3", () =>
  expect(fillOrder(SPREAD_ROWS, items, new Set())).toEqual(["c28", "c28", "c29", "c29", "c30", "c32", "c33", "c34", "c27", "c31"]));
test("a started item is not in the order", () => expect(fillOrder(SPREAD_ROWS, items, new Set(["c28"]))[0]).toBe("c29"));
test("on 30 November only c1 and c2 have started", () => expect([...startedItems(base, end)].sort()).toEqual(["c1", "c2"]));
test("a started item keeps the extras the accepted plan gave it", () => {
  // previous holds x:c28#1 and x:c28#2 for each group: started {c28} gives Map { c28 => 2 }; nothing started gives an empty map
});
test("extraReason joins the reasons; her note, or 'your choice', when there are none", () => {
  expect(extraReason(rowOf("c29"))).toBe("applies an invented matrix; set in most invented past papers");
  expect(extraReason({ reasons: [], note: null })).toBe("your choice");
});
test("an often-examined reason whose sources were not opened is 'source not checked'", () => expect(sourceNotChecked(rowOf("c30").reasons[0]!)).toBe(true));
test("every listIssues sentence", () => {});
```

- [ ] **Step 2: Run them:** `pnpm test packages/domain/src/spread.test.ts packages/domain/src/extra-time.test.ts fixtures/src/spread-world.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** These are counts, filters and sorts only.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(domain): the needs-more-time list, the spare-lesson budget and the priority order`

---

### Task 2c.3: The sequencer spreads the extras

**Files:**
- Create: `packages/domain/src/sequence-spread.test.ts`, `sequence-spread.prop.test.ts` and `spread.steps.test.ts`; `features/m2c-her-year.feature`.
- Modify: `sequence.ts`, `spread.ts` (`newlyLate`, sentences); diagram 06.

**Interfaces:**

```ts
// sequence.ts: the internal pass gains the extras; explainDrafts and sequence keep their signatures
function sequencePass(inputs: PlanInputs, anchors: readonly ReportAnchor[], extras: ReadonlyMap<string, number>): PlanSnapshot;
// spread.ts
export function newlyLate(args: { trial: PlanSnapshot; ref: PlanSnapshot; inputs: PlanInputs }): (LateGuard & { groupIds: GroupId[] }) | null;
export function heldBackSentence(h: HeldBack, itemTitle: string): string;
export function belowBufferSentence(b: SpreadSummary["belowBuffer"][number], buffer: number): string;
```

**The spread.** It runs inside `explainDrafts`, after the M2b passes. The pseudocode below is the contract.

```
anchors = the M2b anchors ([] when drafting is off)
P0      = sequencePass(inputs, anchors, {})                  // the plan without extras
if inputs.spread is null or has no rows: return P0 with spread: null
end     = freezeHorizonEnd(today, the course's slots)
started = startedItems(P0, end);  kept = keptExtras(previous, started)   // only items still in the scheme
budget  = spreadBudget(P0, inputs, end, kept).budget
ref     = kept is empty ? P0 : sequencePass(inputs, anchors, kept)
given = copy of kept;  spent = 0;  held = [];  last = ref
for itemId in fillOrder(rows, items, started) while spent < budget:
  trial = given with itemId + 1
  P     = sequencePass(inputs, anchors, trial)
  late  = newlyLate(P, ref, inputs)
  if late: held += { itemId, guard: late }; continue           // spends no budget
  given = trial;  spent += 1;  last = P
snapshot = last with M2b's conflicts and drafts (covers recomputed on `last`), and
  spread = { buffer, budget,
             given: items of `given` in scheme order { extras, kept: itemId in kept, reason: extraReason(row) or the head's reason },
             heldBack: `held` grouped by item and guard, in scheme order, with the union of groupIds,
             belowBuffer: groups that teach a listed item whose spareCounts(last) < buffer }
```

**`newlyLate`** goes through checkpoints in order, up to the final content one, and for each group of the course:
- an extra in `trial.overflow` is late at that checkpoint;
- a lesson in `trial.overflow` at checkpoint `c` that `ref` does not list at `c` is late at `c`;
- a buffer lesson newly in `trial.absorbed` gives guard `buffer`, labelled with the item's title;
- for each of her report-linked items `a` in `trial.assessments`: a lesson of an earlier item that `ref` placed before `a`'s slot, and `trial` does not, gives guard `report`, labelled with `a`'s title.

It returns the first broken guard, with every group broken there. Checkpoints use their own `label`.

**The sentences:**
- Held back: `2 extra lessons held back for Topic 29: they would make the assessment "Assessment 30" late for 13 1, 13 3 and 13 5.`
  - With one lesson: "1 extra lesson".
  - A `block-end` guard says "the end of the block on Fri 12 Feb".
  - `revision` and `exam` say "the end of content before revision".
  - A `buffer` guard says `they would use your buffer lesson "Buffer" for 13 3.`
- Below the buffer: `13 3 has 1 spare lesson left, below your buffer of 2: extra lessons already started are kept.`

- [ ] **Step 1: Write the feature file.** It is tagged `@engine`, with steps in `spread.steps.test.ts` on `spreadWorld`.

```gherkin
@engine
Feature: My Unit 4 year with extra time
  Scenario: Spare lessons go to the topics on my list, and my buffer stays
    Given my Unit 4 scheme from Topic 27 to Topic 34, with Assessment 30 on 8 March
    And the plan leaves 14, 10 and 12 spare lessons before revision for 13 1, 13 3 and 13 5
    And my locked list: Topic 28 and Topic 29 first, up to 2 each; Topic 30, 32, 33 and 34 next, 1 each; Topic 27 and 31 last, 1 each
    And a buffer of 2 spare lessons per group
    When the planner plans on 30 November 2026
    Then 8 spare lessons are used for extra time: Topic 28 +2, Topic 29 +2, Topic 30 +1, Topic 32 +1, Topic 33 +1, Topic 34 +1
    And 13 1, 13 3 and 13 5 keep 6, 2 and 4 spare lessons before revision
    And no extra lesson is in the revision weeks
  Scenario: A bigger buffer takes the lowest priority first
    When I raise the buffer to 4
    Then Topic 33 and Topic 34 lose their extra lesson and the others keep theirs
```

- [ ] **Step 2: Write the failing tests.** In these, `s = sequence(spreadWorld())` and `given(s)` maps each item to its extras.

```ts
test("her case: 8 extras by priority, scheme order within a priority", () => {
  expect(given(s)).toEqual({ c28: 2, c29: 2, c30: 1, c32: 1, c33: 1, c34: 1 });
  expect(spreadOf(s)).toMatchObject({ buffer: 2, budget: 8, heldBack: [], belowBuffer: [] });
  expect(spreadOf(s)!.given[0]).toEqual({ itemId: "c28", extras: 2, kept: false, reason: "applies two invented models" });
});
test("each group teaches the extras after the item's own lessons, and keeps its buffer", () => {
  // for each group: x:c28#1 and x:c28#2 come right after c28#5 in slot order
  expect(spareCounts(s, end)).toEqual({ "13 1": 6, "13 3": 2, "13 5": 4 });
  expect(lastContent(s)).toEqual({ "13 1": "13 1|2027-05-10|5", "13 3": "13 3|2027-05-11|5", "13 5": "13 5|2027-05-11|2" });
  expect(slotsOf(s, "a30")).toEqual({ "13 1": "13 1|2027-03-08|5", "13 3": "13 3|2027-03-09|5", "13 5": "13 5|2027-03-08|6" });
  expect(neverPlaced(s)).toEqual({});
});
test("a buffer of 4 gives 6: Topic 33 and Topic 34 go first", () => {
  const b = sequence(spreadWorld({ buffer: 4 }));
  expect(given(b)).toEqual({ c28: 2, c29: 2, c30: 1, c32: 1 });
  expect(spareCounts(b, end)).toEqual({ "13 1": 8, "13 3": 4, "13 5": 6 });
});
test("Assessment 30 on 1 March holds back Topic 27, Topic 29 and Topic 30's extras, and Topic 31 gets one", () => {
  const h = sequence(spreadWorld({ a30: "2027-03-01" }));
  expect(given(h)).toEqual({ c28: 2, c31: 1, c32: 1, c33: 1, c34: 1 });
  const all = ["13 1", "13 3", "13 5"], guard = { kind: "assessment", label: "Assessment 30" };
  expect(spreadOf(h)!.heldBack).toEqual([{ itemId: "c27", count: 1, guard, groupIds: all }, { itemId: "c29", count: 2, guard, groupIds: all },
    { itemId: "c30", count: 1, guard, groupIds: all }]);
  expect(heldBackSentence(spreadOf(h)!.heldBack[1]!, "Topic 29"))
    .toBe('2 extra lessons held back for Topic 29: they would make the assessment "Assessment 30" late for 13 1, 13 3 and 13 5.');
  expect(h.overflow).toEqual([]);
});
test("cancelling 13 3's last four spare lessons leaves Topic 28 and Topic 29 only", () => {
  // set status "cancelled" on 13 3's last four window spares of the plan without extras: the budget is 4
  expect(given(c)).toEqual({ c28: 2, c29: 2 }); expect(spareCounts(c, end)["13 3"]).toBe(2);
});
test("an edited spare of 13 3 is not counted, keeps its slot, and the budget is 7", () => { /* given lacks c34; `flex:${slot}` still on its slot */ });
test("a group with 0 lessons of Topic 33 gets no extra of it", () => { /* override 13 5 c33 = 0: no x:c33#1 for 13 5; 13 1 and 13 3 have it; given unchanged */ });
test("on 14 Dec Topic 28 has started: a buffer of 8 keeps its 2 extras and gives no new ones", () => {
  const later = sequence({ ...spreadWorld({ buffer: 8 }), today: "2026-12-14", previous: s });
  expect(spreadOf(later)!.given).toEqual([{ itemId: "c28", extras: 2, kept: true, reason: "applies two invented models" }]);
  expect(later.placements.filter((p) => p.lessonId.startsWith("x:c28#")).length).toBe(6);
});
test("kept extras below the buffer: no new extras, and the proposal says so", () => {
  // 14 Dec, buffer 9: 13 3 counts 8 (10 - 2 kept): belowBuffer [{ groupId: "13 3", spares: 8 }]
  // belowBufferSentence(...) is "13 3 has 8 spare lessons left, below your buffer of 9: extra lessons already started are kept."
});
test("an extra that would drop her buffer lesson is held back", () => {
  // a buffer item b1 ("Buffer", 1 lesson, order 30.4) and Assessment 30 on 1 March: b1 is never in absorbed,
  // and a heldBack entry has guard { kind: "buffer", label: "Buffer" }
});
test("off is exactly M2b", () => {
  const off = sequence({ ...spreadWorld(), spread: null });
  expect(spreadOf(off)).toBeNull();
  expect(off.placements.some((p) => p.lessonId.startsWith("x:"))).toBe(false);
});
test("the spread does not depend on the order of the rows or the items", () => {});
```

`sequence-spread.prop.test.ts` uses fast-check on `spreadWorld()`, with `numRuns: 40`. It varies:
- the buffer, from 0 to 12;
- a random subset of `SPREAD_ROWS`, with random priorities and caps;
- `a30`, from 2027-02-15 to 2027-03-19, or none;
- up to 10% of the Year 13 slots cancelled;
- a replan with `today` from 2026-11-30 to 2027-02-01, on top of the plan made on 30 Nov.

The properties:
1. **The buffer holds for new extras.** For every group that teaches a listed item, `spareCounts(final) >= min(buffer, spareCounts(ref))`.
2. **Never in the revision block.** No `x:` placement is dated on or after the group's `cp:revision` `perGroupDate`, or carries `purpose`.
3. **A started item's extras never change.** On the replan, a started item's extra count equals the head's.
4. **The budget is a ceiling.** Total new extras are at most the budget.
5. **Lowest priority goes first.** With the buffer raised by 1 (when the budget is above 0), the new extras given are those of the buffer as it was, minus the last one in the walk's order.
6. **Never late.** No extra is in `overflow`, and every overflow entry of hers is also in `ref`'s at the same checkpoint.
7. **None without lessons.** A group with 0 lessons of an item has no extra of it.
8. **Everything else still holds.** Every M2 and M2b sequencer property holds with the spread on.

- [ ] **Step 3: Run them:** `pnpm test packages/domain`. Expected: FAIL.
- [ ] **Step 4: Implement** the pseudocode above. `sequencePass` passes `extras` to `expandLessons`, for each group and for `canonical`. Drafting stays on the passes without extras, and only `draftCovers` runs on `last`.
- [ ] **Step 5: Run again.** Expected: PASS, and every test from Tasks 2.2 to 2.5 and 2b.1 to 2b.3 still passes.
- [ ] **Step 6: Commit,** with diagram 06 in the same commit. `feat(domain): spare lessons spread onto her list, by priority, held back before an earlier deadline`

---

### Task 2c.4: Diffs, up to date, metrics and fit know the extras

**Files:**
- Modify: `packages/domain/src/revisions.ts`, `fit.ts`, `history.ts` (`nextLesson` counts extras as lessons), with their tests.

**Interfaces:**

```ts
// PlanDiffEntry gains `extra?: { n: number; of: number; reason: string }`, set when lessonId is an extra (reason from the snapshot's spread)
// PlanMetrics.perGroup[g] gains `extra: number` (extras placed, not history); `placed` counts her scheme's lessons only
// GroupFit gains `extraLessons: number`; lessonsLeft leaves extras out; slotsLeft is unchanged
```

**The rules.**
- `snapshotKey` reads `spreadOf`, so a missing summary equals `null`.
- `sameExceptHistoryStates` compares the summary as `given` (`itemId`, `extras`) and `heldBack` only. A falling budget, or an item starting, is not a change by itself.

- [ ] **Step 1: Write the failing tests**

```ts
test("the diff lists each new extra with its number and reason", () =>
  expect(diffSnapshots(sequence({ ...w, spread: null }), sequence(w), w.slots).entries).toContainEqual(expect.objectContaining({
    groupId: "13 1", lessonId: "x:c28#1", change: "added", extra: { n: 1, of: 2, reason: "applies two invented models" } })));
test("a bigger buffer removes Topic 33 and Topic 34's extras in the diff", () => { /* change "removed" for x:c33#1 and x:c34#1 in every group, with extra set */ });
test("time passing is not a change: on 14 Dec the plan of 30 Nov is up to date", () =>
  expect(isUpToDate({ head: s, fresh: sequence({ ...w, today: "2026-12-14", previous: s }), slots: w.slots, flexEdits: [] })).toBe(true));
test("metrics: spare lessons and extras apart", () => { /* perGroup["13 3"]: spare counts its window spares after extras (2 before revision), extra 8 */ });
test("fit: her lessons left are as without extras; extraLessons is 8", () => {});
test("the group's next lesson can be an extra", () => {});
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(domain): proposals, metrics and fit know the extra lessons`

---

### Task 2c.5: Storing the list and the settings, and their routes

**Files:**
- Create: `apps/api/src/db/migrations/0013_extra_time.sql`, `repos/sqlite/extra-time-repo.ts`, `usecases/extra-time.ts` and `routes/extra-time.ts`, each with its tests.
- Modify, API: `repos/ports.ts` (`Repos.extraTime`), `repos/sqlite/index.ts`, `db/schema.ts` (mirror comment), `usecases/plan-inputs.ts` (`spread`), `usecases/first-run.ts`, `routes/router.ts`, `routes/schemas.ts`.
- Modify, test seeding: `usecases/seed-m2.ts`, `usecases/reset-to-seed.ts` and `routes/test-reset.ts` (states `m2c-extra-time` and `m2c-list-locked`), `e2e/support/plan.ts`.
- Modify, docs:
  - the index Migrations line: "M2c uses `0013_extra_time.sql`; M3 takes `0014`";
  - in the M3 plan, the two mentions of `0013_disruptions_events.sql` become `0014_disruptions_events.sql`, and "(M2b takes `0012`)" becomes "(M2b takes `0012`, M2c `0013`)".
- Modify, diagrams: 03 and 05.

**Interfaces:**

```sql
-- 0013_extra_time.sql
create table extra_time_settings (course_id text primary key references courses (id),
  enabled integer not null check (enabled in (0, 1)), buffer integer not null check (buffer between 0 and 20));
create table extra_time_lists (course_id text not null references courses (id), state text not null check (state in ('draft', 'locked')),
  item_id text references ai_items (id), rows text not null /* JSON ExtraTimeRow[] */, saved_at text not null, primary key (course_id, state));
-- spare-lesson edits are keyed by slot from M2c; nothing before M5 writes them, so a row without one is dropped
delete from plan_decisions where kind = 'flex-edit' and json_extract(data, '$.slotKey') is null;
```

```ts
export interface StoredExtraTimeList { courseId: CourseId; state: "draft" | "locked"; itemId: string | null; rows: ExtraTimeRow[]; savedAt: string }
export interface ExtraTimeRepo { settings(courseId: CourseId): ExtraTimeSettings | null; saveSettings(s: ExtraTimeSettings): void;
  list(courseId: CourseId, state: "draft" | "locked"): StoredExtraTimeList | null; saveList(l: StoredExtraTimeList): void; dropList(courseId: CourseId, state: "draft" | "locked"): void }
export interface ExtraTimeRowView extends ExtraTimeRow { title: string; label: string /* "C28" when it links one pack chapter, else its title */ }
export interface ExtraTimeView { settings: ExtraTimeSettings; switchable: boolean; locked: { rows: ExtraTimeRowView[]; lockedAt: string } | null;
  draft: { itemId: string | null; runId: string | null; rows: ExtraTimeRowView[]; edited: boolean; note: string | null } | null;
  spread: SpreadSummary | null /* of a plan made today on the head; null until the course can be planned */ }
export interface DraftRowInput { itemId: string; priority: 1 | 2 | 3; cap: 1 | 2; note: string | null }
export function extraTimeView(repos: Repos, packs: PackStore, courseId: CourseId, today: IsoDate): ExtraTimeView;
export function saveExtraSettings(repos: Repos, courseId: CourseId, input: Omit<ExtraTimeSettings, "courseId">): ExtraTimeSettings;
export function saveExtraDraft(repos: Repos, courseId: CourseId, rows: readonly DraftRowInput[], now: Date): ExtraTimeView["draft"];
export function lockExtraTime(ctx: JobContext, principal: Principal, packs: PackStore, courseId: CourseId): Promise<ExtraTimeView>;
```

**The draft** is the newest `suggested` `extra-time-list` item of the course, with her edits when the draft row's `item_id` is that item's id. With no such item, it is the draft row alone, a list she built herself.

**Saving builds the rows on the server:**
- A row whose item is in the AI draft keeps its reasons and its `ai` provenance.
- A row she added is `teacher`, with no reasons.
- She never sends provenance or reasons.

**Lock:**
- With an AI item, it calls `reviewItem`, `accepted` or `edited` with her rows. The handler writes the list (Task 2c.6).
- Without an AI item, it writes the locked list directly.
- Either way, it then drops the draft row.

**`loadPlanInputs`** sets `spread` to `{ rows: locked.rows, buffer }` when the settings are enabled and a list is locked. Otherwise it is `null`.

**`firstRun`** seeds `ial-business-u4` as `{ enabled: true, buffer: 2 }` once, under the marker `extra-time-seeded`.

| Route | Does |
|---|---|
| `GET /api/courses/{courseId}/extra-time` | `ExtraTimeView`. A course with no settings row reads `EXTRA_TIME_DEFAULTS`, with `enabled: false` for a board that is not IAL. |
| `PUT /api/courses/{courseId}/extra-time/settings` | Guarded by `guard("scheme-of-work", "edit")`. The body is `{ enabled, buffer }`. 422, one reason each: "The buffer is 0 to 20 spare lessons per group."; "In this version extra time is spread for IAL courses only." |
| `PUT /api/courses/{courseId}/extra-time/draft` | The same guard. The body is `{ rows: DraftRowInput[] }`; returns the draft. 422 with `listIssues`; also "Her note is at most 200 characters." |
| `POST /api/courses/{courseId}/extra-time/lock` | The same guard. Returns the view. 409 `no-draft`: "There is no draft list to lock." 422 with `listIssues`. |

**The seed states:**
- `m2c-extra-time` is `m2-planned`. The settings are seeded and there is no list.
- `m2c-list-locked` is `m2c-extra-time` plus `FAKE_AI_OUTPUTS["planner-rank-extra-time"]`: a done run and its item are inserted, then locked as they are through `lockExtraTime` (this needs Task 2c.6's handler, so that part of the state lands there).

- [ ] **Step 1: Write the failing tests**

```ts
test("settings and lists round-trip; the draft and the locked list are kept apart", () => {});
test("the migration drops a flex edit stored without a slot and keeps one with a slot", () => {});
test("first run seeds the IAL settings once and never overwrites her edit", () => {});
test("plan inputs carry the locked list and the buffer; off or no locked list plans with spread null", () => {});
test("on m2c-extra-time (today 2026-11-20) the view has the defaults and no list", () =>
  expect(view).toMatchObject({ settings: { courseId: "ial-business-u4", enabled: true, buffer: 2 }, switchable: true, locked: null, draft: null, spread: null }));
test("a list she builds herself: Prices, priority 1, 1 extra lesson, locks and spreads", async () => {
  saveExtraDraft(repos, COURSE, [{ itemId: "ch4", priority: 1, cap: 1, note: "my pick" }], now);
  const v = await lockExtraTime(ctx, gemma, packs, COURSE);
  expect(v.locked!.rows).toEqual([expect.objectContaining({ itemId: "ch4", provenance: TEACHER, reasons: [], note: "my pick", label: "C4", title: "Prices" })]);
  expect(v.spread!.given).toEqual([{ itemId: "ch4", extras: 1, kept: false, reason: "my pick" }]);
});
test("every 422: a buffer of 21, switching it on for ib-business, an assessment in the list, a chapter twice", () => {});
test("lock with no draft is a 409", () => {});
```

  The route enumeration test must still pass.
- [ ] **Step 2: Run them:** `pnpm test apps/api`. Expected: FAIL.
- [ ] **Step 3: Implement.** The view's `spread` comes from `spreadOf(sequence({ ...loadPlanInputs(...), previous: head }))`.
- [ ] **Step 4: Run again.** Expected: PASS. Existing tests still pass, because no list is locked in any older seed state.
- [ ] **Step 5: Commit.** `feat(api): store the needs-more-time list, her buffer and the on/off switch`

---

### Task 2c.6: The skill `planner-rank-extra-time`, its review and the source check

**Files:**
- Create, the skill: `.claude/skills/planner-rank-extra-time/SKILL.md`; `schema.json` beside it (from `pnpm ai:schemas`); `packages/ai/src/skills/planner-rank-extra-time.ts`.
- Create, AI fixtures: `packages/ai/src/__fixtures__/claude-stream-web-ok.ndjson` (hand-written in the recorded format, synthetic URLs only); `fixtures/ai/rank-extra-time.input.json`.
- Create, API: `apps/api/src/usecases/rank-extra-time.ts` and its test.
- Modify, the AI package: `packages/ai/src/port.ts` (`SkillId`), `registry.ts`, `index.ts`, `claude-cli.ts` (`buildArgs`, `sourcesOf`), `stream.ts` (`fetched`), `fake.ts`.
- Modify, fixtures: `fixtures/src/fake-ai.ts` (`FAKE_AI_OUTPUTS`); `fixtures/src/synthetic-spec-pdf.ts` (`syntheticUnitPdf`: invented text on the synthetic pack's in-scope pages).
- Modify, API: `routes/extra-time.ts` (draft route); `routes/ai.ts` (imports the handler); `usecases/reset-to-seed.ts` (`m2c-list-locked`).
- Modify, diagrams: 07, 08 and 11.

**Interfaces:**

```ts
const input = z.object({ board: z.string(), unit: z.object({ code: z.string(), title: z.string() }),
  items: z.array(z.object({ id: z.string(), title: z.string(), lessons: z.number().int().min(0),
    chapters: z.array(z.object({ number: z.string(), title: z.string() })), specPoints: z.array(z.object({ code: z.string(), title: z.string() })) })),
  pages: z.array(z.object({ page: z.number().int().min(1), text: z.string() })) });
const output = z.object({
  items: z.array(z.object({ itemId: z.string(), priority: z.number().int().min(1).max(3), cap: z.number().int().min(1).max(2),
    reasons: z.array(z.object({ kind: z.enum(["applies-models", "often-examined", "broad-content"]), text: z.string().min(1).max(200), sourceIds: z.array(z.string()) })).min(1) })).max(15),
  sources: z.array(z.object({ id: z.string(), url: z.string(), title: z.string().nullable(), checked: z.boolean() })).max(20) });
export const rankExtraTime: SkillDefinition<RankExtraTimeInput, RankExtraTimeOutput> =
  { id: "planner-rank-extra-time", input, output, tools: ["WebSearch", "WebFetch"], model: "opus", promptPath: ".claude/skills/planner-rank-extra-time/SKILL.md" };
// stream.ts: parseStream resolves { output, model, fetched: string[] }: each WebFetch tool_use's input.url whose tool_result is not is_error
// claude-cli.ts
export function sourcesOf(data: unknown, fetched: readonly string[]): Source[];   // https only; opened = checked && fetched holds it (fragment and trailing slash ignored)
// buildArgs: when tools is not empty, also "--allowedTools", tools.join(",")
// apps/api
export const SPEC_PDF: Partial<Record<Course["board"], string>>;   // the board's specification entry of ALLOWLIST
export function draftExtraTime(ctx: JobContext, packs: PackStore, gateway: ResourceGateway, courseId: CourseId): Promise<AiRun>;
export function copiedRun(text: string, pages: readonly { text: string }[], words?: number /* 10 */): boolean;
export const extraTimeHandler: ItemHandler;   // kind "extra-time-list", resource "scheme-of-work"
export function registerExtraTimeHandler(): void;
// POST /api/courses/{courseId}/extra-time/draft-ai, guard("scheme-of-work", "edit"): 202 AiRun;
//   409 pack-not-locked, not IAL, or the AI off or unavailable (with why);
//   422 "spec-pages": "The locked pack does not say which pages of the specification hold this unit.", or the PDF is unreadable
```

**What the model gets**, built by `draftExtraTime`:
- the board, and the in-scope unit's code and title;
- the course's core-track teaching items: id, title, the course's lesson count, the chapters of their `packRefs` (number and title), and `specPointsFor` (code and title);
- the text of the pages that the in-scope unit's spec points name, read through the gateway from `SPEC_PDF[board]` with `extractPdfText`; pages past the PDF's end are left out.

It never gets group ids, dates, notes, assessments or file names.

**`SKILL.md`.** Its description starts "Used by the AI Teacher Planner app (headless). Not for interactive use." The prompt says:
- **What to rank.** Rank only items that deserve extra time, at most 15. Give priority 1 to the most deserving. A cap of 2 is for an item that both asks students to apply models and is often examined.
- **`applies-models`** must rest on the given page text that asks students to apply a model. Name the model in its own words.
- **`often-examined`:** search for examiners' reports and published past-paper topic lists, and open each page cited with WebFetch. Report `checked: false` for a page that could not be opened, and never cite a page not opened as checked.
- **The reason text:** at most 25 words, starting lower-case ("applies Porter's five forces"). It is a paraphrase, never a quotation of the specification or a paper.
- **Never** write a student's name, a mark or a question.

**`toItems`** makes one item: `{ target: courseId, courseId, data: { rows } }`, where each row's reasons carry `sourceUrls`. Opened flags come from `item.sources` (the run's `meta.sources`). It leaves out, and counts for `report`:
- an `itemId` that is not one of the input items;
- a repeated `itemId` (the first stays);
- a reason that `copiedRun` against the input pages;
- an `often-examined` reason with no https source;
- a row left with no reason.

`report` gives one sentence per cause, for example "1 chapter was left out: it is not in this scheme. 1 reason was left out: it copied the specification's words."

**`apply`** (on lock):
- It writes the locked list from the reviewed data.
- A row equal to the original keeps `provenanceOf(ctx, item)` with review `accepted`. A row whose priority or cap she changed gets review `edited`. Her own rows are `TEACHER`.
- Each reason's `Source[]` is resolved from `item.sources`.
- It then rejects the course's older `suggested` `extra-time-list` items and drops the draft row.

`FAKE_AI_OUTPUTS["planner-rank-extra-time"]` (synthetic, for the seeded scheme):

```json
{ "items": [
    { "itemId": "ch3", "priority": 1, "cap": 2, "reasons": [{ "kind": "applies-models", "text": "applies an invented pricing model to a case", "sourceIds": [] }] },
    { "itemId": "ch4", "priority": 2, "cap": 1, "reasons": [
      { "kind": "often-examined", "text": "set in most invented past papers", "sourceIds": ["s1", "s2"] },
      { "kind": "broad-content", "text": "covers four invented points", "sourceIds": [] }] } ],
  "sources": [ { "id": "s1", "url": "https://example.org/invented-examiners-report", "title": "Invented examiners' report", "checked": true },
               { "id": "s2", "url": "https://example.org/invented-topic-list", "title": "Invented topic list", "checked": false } ] }
```

- [ ] **Step 1: Write the failing tests**

```ts
// packages/ai
test("the skill is registered with WebSearch and WebFetch only, and its SKILL.md and schema.json are current", () => {
  expect(getSkill("planner-rank-extra-time").tools).toEqual(["WebSearch", "WebFetch"]);
  expect(skillFileProblems(repoRoot(), PENDING_SKILL_TEXT)).toEqual([]);
});
test("a web skill may use exactly its own tools; a skill without tools gets none", () => {
  const args = buildArgs("p", "opus", {}, ["WebSearch", "WebFetch"]);
  expect(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2)).toEqual(["--tools", "WebSearch,WebFetch"]);
  expect(args.slice(args.indexOf("--allowedTools"), args.indexOf("--allowedTools") + 2)).toEqual(["--allowedTools", "WebSearch,WebFetch"]);
  expect(buildArgs("p", "sonnet", {}, [])).not.toContain("--allowedTools");
});
test("parseStream lists the pages Claude fetched, leaving out a fetch that failed", async () =>
  expect((await parseStream(lines("claude-stream-web-ok.ndjson"), noop)).fetched).toEqual(["https://example.org/invented-examiners-report"]));
test("a source the model says it checked but never fetched is not opened", () =>
  expect(sourcesOf({ sources: [src("s1", "https://example.org/a", true), src("s2", "https://example.org/b", true), src("s3", "http://example.org/c", true)] },
    ["https://example.org/a/"])).toEqual([{ url: "https://example.org/a", title: null, opened: true }, { url: "https://example.org/b", title: null, opened: false }]));
test("the fake opens the sources its fixture marks checked", () => {});
// apps/api, with FakeAiProvider(FAKE_AI_OUTPUTS) and a gateway serving syntheticUnitPdf() at SPEC_PDF.IAL
test("the draft sends the in-scope unit's pages and the scheme's chapters, and no group, date or note", async () => {
  // fake.calls[0].input: pages are the in-scope spec points' pages; items are ch1..ch4 with chapters and spec points
  // JSON.stringify(input) contains none of "13 1", "2026-", "started last year", "20 mark"
});
test("no outbound fetching: the whole draft runs with fetch stubbed to throw", async () => { vi.stubGlobal("fetch", () => { throw new Error("no"); }); /* run done */ });
test("the fake's draft: Markets priority 1 up to 2, Prices priority 2 up to 1, with one source checked and one not", () => {
  // view.draft.rows: ch3 { label "C3", reasons: [applies-models] }, ch4 { reasons: [often-examined with sources
  //   [{ url: ".../invented-examiners-report", opened: true }, { url: ".../invented-topic-list", opened: false }], broad-content] }
});
test("a reason that copies ten words of the specification is left out, and the run's note says so", () => {
  // the fake's ch3 reason set to ten words from syntheticUnitPdf's page text: ch3 is not listed;
  // note: "1 reason was left out: it copied the specification's words. 1 chapter was left out: it had no reason left."
});
test("a chapter left with no reason is not listed", () => {});
test("an item that is not in the scheme, or listed twice, is left out and counted", () => {});
test("lock: unchanged rows are Claude's and accepted, a changed cap is edited, her row is hers", async () => {
  // save draft [ch3 p1 cap 1, ch4 p2 cap 1, ch2 p3 cap 1 note "my pick"]; lock:
  // ch3 provenance.ai.review "edited", ch4 "accepted", ch2 TEACHER; the ai item's review is "edited"
});
test("Draft again keeps the locked list until she locks the new one", async () => {});
test("on m2c-list-locked the spread gives Prices +1 and holds Markets' two back before the 12 mark assessment", () =>
  expect(view.spread).toMatchObject({ given: [{ itemId: "ch4", extras: 1, kept: false, reason: "set in most invented past papers; covers four invented points" }],
    heldBack: [{ itemId: "ch3", count: 2, guard: { kind: "assessment", label: "12 mark" }, groupIds: ["13 1", "13 3", "13 5"] }] }));
```

  The last values were measured on an approximation of the seed: `paceWorld` on 20 Nov with the synthetic scheme, where the plan is already short at both assessments. If the first run differs, stop and report. Do not loosen the test.
- [ ] **Step 2: Run them:** `pnpm test packages/ai apps/api fixtures`. Expected: FAIL.
- [ ] **Step 3: Implement.** Write `SKILL.md` in the same commit as the registration, so the id never goes into `PENDING_SKILL_TEXT`. Run `pnpm ai:schemas`. Then register the handler, the route, and the seed state's lock.
- [ ] **Step 4: Run again.** Expected: PASS. `pnpm ai:schemas` leaves no diff.
- [ ] **Step 5: Commit,** with diagrams 07, 08 and 11. `feat(ai): planner-rank-extra-time drafts the list with checked sources; she reviews and locks it`

**Controller step, not the implementer's (at the gate, Task 2c.9).** Implementers never run the `claude` CLI.

---

### Task 2c.7: The scheme screen: the "Needs more time" card and the spread line

**Files:**
- Create: `apps/web/src/screens/scheme/ExtraTimeCard.tsx`, `extra-time-model.ts` and its test; `features/m2c-extra-time-screens.feature` (tagged `@e2e`); `e2e/steps/extra-time.steps.ts`.
- Modify: `SchemeScreen.tsx`, `SchemeTotals.tsx` (the spread line), `api/queries.ts` (`useExtraTime`, `useSaveExtraSettings`, `useSaveExtraDraft`, `useLockExtraList`, `useDraftExtraList`), `lib/plan-words.ts` (the words above); diagram 04.

**Interfaces:**

```ts
export const REASON_LABEL: Record<ExtraReasonKind, string>;   // "Applies models", "Often examined", "Broad content"
export function rowLine(r: ExtraTimeRowView): string;          // "C3 · Markets · priority 1 · up to 2 extra lessons"
export function reasonLine(r: ExtraReason): string;            // "Applies models: applies an invented pricing model to a case"
export function sourceLabel(s: Source): string;                // "Invented examiners' report"; "Invented topic list (source not checked)"; no title: the URL's host
export function spreadLine(spread: SpreadSummary | null, labels: ReadonlyMap<string, string>, on: boolean): string;
```

**What the card shows.** It sits under the Assessment rule card.
- **The draft**, with the sparkle badge and AI provenance. Each row has:
  - `rowLine`, with a "Priority" select (1 "Most time", 2, 3 "Some time") and an "Extra lessons" select (1, 2);
  - each `reasonLine`, with its sources as links (`target="_blank"`, `rel="noreferrer"`) and the "source not checked" mark;
  - "Remove".

  Below the rows are "Add a chapter" (a select of the scheme's unlisted teaching items, with "Your note" up to 200 characters), "Lock the list", and the run's note.
- **The locked list**, read-only, with "Locked on Mon 30 Nov 2026". When a newer draft exists, it is shown above the locked list as "New draft".
- **"Draft the list"**, or "Draft again" once a list exists. It shows the job chip, as the lesson-count suggestions do.
- **The settings:** "Buffer: [2] spare lessons per group", "Spread extra time" (a checkbox) and "Save".
- **Under the totals:** `spreadLine`, then each `heldBackSentence` and `belowBufferSentence`.

| State | Shows |
|---|---|
| Loading or error | The usual loading and error states |
| Not an IAL course | "In this version extra time is spread for IAL courses only." |
| Pack not locked | "Lock the pack first: the list is built on its chapters." |
| No list, no draft | "No list yet. Draft one with Claude, or add chapters yourself." |
| `spread` null with a locked list | "Say where each group is to see the spread." |

- [ ] **Step 1: Write the failing tests**

```ts
test("her line, in scheme order", () => expect(spreadLine(herSummary, labelsC27toC34, true))
  .toBe("Spare lessons used for extra time: 8 (C28 +2, C29 +2, C30 +1, C32 +1, C33 +1, C34 +1). Kept as buffer: 2 per group."));
test("none given, and switched off", () => {
  expect(spreadLine({ ...herSummary, given: [] }, labels, true)).toBe("No spare lessons are used for extra time. Kept as buffer: 2 per group.");
  expect(spreadLine(null, labels, false)).toBe("Extra time is switched off.");
});
test("a row, a reason and a source", () => {
  expect(rowLine(ch3Row)).toBe("C3 · Markets · priority 1 · up to 2 extra lessons");
  expect(reasonLine(ch3Row.reasons[0]!)).toBe("Applies models: applies an invented pricing model to a case");
  expect(sourceLabel({ url: "https://example.org/invented-topic-list", title: "Invented topic list", opened: false })).toBe("Invented topic list (source not checked)");
});
```

```gherkin
@e2e
Feature: Extra time on screen
  Scenario: Claude drafts the list and I lock it
    Given the course has an accepted plan and no extra-time list
    When I press "Draft the list" on the "Needs more time" card
    Then the draft lists "C3 · Markets · priority 1 · up to 2 extra lessons" and "C4 · Prices · priority 2 · up to 1 extra lesson" with the AI badge
    And "Invented topic list (source not checked)" is a link
    When I press "Lock the list"
    Then the card shows the locked list and "Spare lessons used for extra time: 1 (C4 +1). Kept as buffer: 2 per group."
    And it says "2 extra lessons held back for Markets: they would make the assessment \"12 mark\" late for 13 1, 13 3 and 13 5."
    And the plan is out of date
    And the page has no serious accessibility violations
  Scenario: I add a chapter of my own and switch the spread off
    When I add "Supply" with the note "my pick" and lock the list
    Then "C2 · Supply" is listed as mine
    When I clear "Spread extra time" and save
    Then the line says "Extra time is switched off."
```

  "no extra-time list" resets the data to `m2c-extra-time`.
- [ ] **Step 2: Run them:** `pnpm test apps/web` and `pnpm e2e`. Expected: FAIL.
- [ ] **Step 3: Implement.** Every control has a visible label and works from the keyboard. Each action invalidates the extra-time, scheme and plan-status queries.
- [ ] **Step 4: Run again.** Expected: PASS. Then click through in Chrome (`planner-run-and-verify`).
- [ ] **Step 5: Commit.** `feat(web): the Needs more time card and the spread line on the scheme screen`

---

### Task 2c.8: Extras in the proposal, on the board, on Today, in the check-in, notes and exports

**Files:**
- Modify, API: `usecases/placements.ts` (`PlacementView.extra`), `check-in.ts`, `export-data.ts`, `lesson-notes.ts` (`lessonsInPlans` names extras), `routes/schemas.ts`; with their tests.
- Modify, web: `components/ProposalDiff.tsx` (`namesFrom` through `parseLessonId`, `withExtraNames`, the extra lines, the held-back sentences), `screens/board/board-plan.ts` (`CardModel.extra`), `components/LessonCard.tsx`, `screens/today/TodayScreen.tsx`; with their tests.
- Create: `components/ExtraWhy.tsx` (built from `ui/disclosure.tsx`).
- Modify: `features/m2c-extra-time-screens.feature` and its steps.

**Interfaces:**

```ts
// PlacementView gains `extra: { n: number; of: number; reason: string } | null`; for an extra, itemId is its item,
//   index and of count the item's own lessons plus its extras, and provenance is ENGINE
// CardModel gains `extra?: { n: number; of: number; reason: string }`
export function withExtraNames(names: LessonNames, plan: Pick<PlanSnapshot, "placements" | "spread">): LessonNames;
export function heldBackLines(s: SpreadSummary | null, names: LessonNames): string[];   // heldBackSentence and belowBufferSentence, in order
```

- [ ] **Step 1: Write the failing tests.** They use `m2c-list-locked`, with the proposal accepted and today 2026-11-20, unless a test says otherwise.

```ts
test("the board's data shows Prices' extra as lesson 3 of 3, from the engine, with its reason", () =>
  expect(extraView).toMatchObject({ lessonId: "x:ch4#1", itemId: "ch4", index: 3, of: 3, title: "Prices", kind: "teaching", provenance: ENGINE,
    extra: { n: 1, of: 1, reason: "set in most invented past papers; covers four invented points" } }));
test("an extra in the proposal: new, moved and removed", () => {
  expect(changeSentence(entry({ lessonId: "x:c28#1", change: "added", to: "13 1|2027-02-01|5", extra: { n: 1, of: 2, reason: "applies two invented models" } }), names))
    .toBe("Topic 28 — extra lesson 1 of 2: new, Monday 1 February, period 5: applies two invented models");
  expect(changeSentence(entry({ lessonId: "x:c34#1", change: "removed", from: "13 3|2027-05-11|5", extra: { n: 1, of: 1, reason: "applies the invented mix" } }), names))
    .toBe("Topic 34 — extra lesson 1 of 1: removed");
  // moved: "Topic 28 — extra lesson 2 of 2: moved, Monday 1 February, period 5 → Wednesday 3 February, period 2"
});
test("the proposal lists held-back extras and the buffer warning", () => { /* heldBackLines(spread of m2c-list-locked) has the Markets sentence */ });
test("an extra's card reads like her lesson", () => {
  expect(cardsFor([extraView], []).get(extraView.slotKey)).toMatchObject({ title: "Prices", sub: "3 of 3 · extra", extra: { n: 1, of: 1 } });
  expect(describeCard(card, "open")).toBe("Prices, 3 of 3 · extra, Extra lesson: set in most invented past papers; covers four invented points");
});
test("the check-in titles an extra 'Prices 3 of 3 · extra' and records it by its id", () => {});
test("the export titles an extra 'Prices (3 of 3) (extra time)'", () => {});
test("a note on an extra is named 'Prices, extra lesson 1 of 1', and is listed as removed when the extra goes", () => {});
```

```gherkin
  Scenario: An extra lesson in the proposal and on the board
    Given the course has an accepted plan and a locked extra-time list
    When I press "See what changes" on the board
    Then the proposal lists "Prices — extra lesson 1 of 1: new" for 13 1, 13 3 and 13 5
    And it says "2 extra lessons held back for Markets: they would make the assessment \"12 mark\" late for 13 1, 13 3 and 13 5."
    When I accept the proposal
    Then the board shows 13 1's "Prices" with "3 of 3 · extra"
    When I open "Why is this here?" on it
    Then I see "Extra lesson: set in most invented past papers; covers four invented points"
    And the page has no serious accessibility violations
```

  "a locked extra-time list" resets the data to `m2c-list-locked`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Every lesson-id parse goes through `parseLessonId`: in `placements.ts`, `check-in.ts`, `lesson-notes.ts`, `ProposalDiff.tsx` and `fit.ts`. `pastTheEnd` returns null for an extra.
- [ ] **Step 4: Run again.** Expected: PASS. Then click through the proposal, the board, Today and the check-in in Chrome.
- [ ] **Step 5: Commit,** updating diagram 04 for `ExtraWhy`. `feat(web): extra lessons in the proposal, on the board, Today, the check-in and exports`

---

### Task 2c.9: M2c gate

- [ ] **The checks:** `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e`, and `uv run pytest`. Add `m2c-her-year.feature` and `m2c-extra-time-screens.feature` to the index's scenario map.
- [ ] **The ADR.** Write `docs/adr/018-ai-ranked-list-engine-spread-extras.md` from `docs/adr/template.md`. The decision is approach C: Claude drafts and ranks the list once, she locks it, and the engine spreads deterministically. It records:
  - approaches A and B rejected, with why;
  - kept extras never recalculated;
  - priority fill replacing "round by round";
  - hold-back against earlier deadlines;
  - sources proven from the run's stream;
  - spare edits keyed by slot.
- [ ] **The diagrams,** using the `architecture-visual-docs` skill:
  - 02: the Claude CLI may reach the web for this one skill; the app does not;
  - 03: the routes, the repository and the handler;
  - 04: the card, the line and `ExtraWhy`;
  - 05: the list, `SpreadSummary` and `FlexEdit` by slot;
  - 06: the spread stage after the M2b passes;
  - 07: the skill, its tools and the source check;
  - 08 and 11: what reaches the model (the unit's pages and item titles), and that sources are fetched by the model only;
  - 10 (roadmap): M2c built.

  Then `sh docs/design/render.sh --check`.
- [ ] **Run and record.** Follow `planner-run-and-verify` on throwaway data seeded as `m2c-extra-time`, then `m2c-list-locked`. Click through every M2c scenario in Chrome with Claude in Chrome, and record `m2c-extra-time.gif`. Commit `docs/design/ai-teacher-planner/screens/m2c-scheme-extra-time.png`, `m2c-proposal-extras.png` and `m2c-board-extra.png`.
- [ ] **Docs and tag.**
  - In the planner `CLAUDE.md`, set the status line to "M2c built (a needs-more-time list Claude drafts and she locks; spare lessons spread onto it with her buffer kept; extras held back before an earlier deadline; spare edits kept by slot)".
  - In its "Headless Claude" section, add that a web skill also passes `--tools "WebSearch,WebFetch" --allowedTools "WebSearch,WebFetch"`, once the controller's run below proves it.
  - Mark M2c built in the index's plan set (the row is added in Task 2c.1), then tag `planner-m2c`.
- [ ] **Controller only, not the implementer, with Alberto.** Start the planner on a *copy* of her data folder: set `PLANNER_DATA_DIR` to the copy (never `data/` itself), `PLANNER_AI=claude` and `PLANNER_NO_OPEN=1`. On the scheme screen, press "Draft the list" for IAL Unit 4. Then check:
  - The run finishes. Its stream shows WebSearch and WebFetch calls, and none refused for permission. If any is refused, stop: Contract correction 7 did not hold.
  - **The reasons.** C28 to C30 and C32 to C34 are listed with `applies-models` reasons from pages 37 and 38. C27 and C31 are not ranked above them. No reason cites pages 36 or 39 for applying.
  - **The sources.** Every `often-examined` reason has a link. Open each one in Chrome: those marked checked open, and the rest say "source not checked".
  - **No copying.** No reason holds more than a short phrase of the specification.
  - **The spread.** After Gemma locks the list (with her edits), the line reads "Kept as buffer: 2 per group". The budget is 8 (her spares 14, 11 and 10). Every extra lies before the revision weeks, and content still ends before them.

  Then Gemma clicks through. Record counts, ranks and dates only: no reason text and no URLs in the repo.

## Self-review

**Spec coverage:**
- **Goals:** 1 (2c.5, 2c.6, 2c.7), 2 (2c.2, 2c.3), 3 (2c.3: the buffer, cancelling and started-item tests), 4 (2c.2 `extraReason`, 2c.8).
- **Non-goals:**
  - Her counts are unchanged and the extras can be switched off: Contract correction 13, 2c.5 and 2c.7.
  - The revision block, the M2b rule, positions and the pace line are unchanged: 2c.3 "off is exactly M2b", property 8, and Contract correction 8.
  - IAL only: 2c.5 and 2c.6.
- **Anti-goals:**
  - Every row is traceable: 2c.6 (no-reason rows and copied reasons are dropped).
  - Extras never eat the buffer or the revision weeks: properties 1 and 2.
  - Claude only writes the list: 2c.6 handler, and 2c.3 does the arithmetic.
- **Design 1 (the list):** the input and output (2c.6); the research and source check (2c.6, Contract correction 6); the card, review, lock and "Draft again" (2c.5 to 2c.7).
- **Design 2 (the spread):**
  - settings (2c.5);
  - budget, step 1 (2c.2);
  - kept extras, step 2 (2c.2, 2c.3);
  - priority fill, step 3 (2c.2, 2c.3);
  - hold-back, step 4 (2c.3);
  - ids, provenance, reason, per-group counts and spare edits by slot, step 5 (2c.1, 2c.3).
- **Design 3 (what she sees):** the scheme line (2c.7), the proposal (2c.4, 2c.8), the board (2c.8), exports (2c.8).
- **Constraints:** property tests (2c.3), her Gherkin case on synthetic numbers (2c.3), the browser test (2c.7, 2c.8), Chrome (2c.7 to 2c.9), copyright (2c.6).

**Deliberately left out:**
- App-side fetching of sources (M7).
- IB and IGCSE switched on (M4, M6).
- A position naming an extra (Contract correction 8).
- Editing reason texts; she adds a note to her own rows instead.

**Type consistency:**
- `ExtraReasonKind`, `ExtraReason`, `ExtraTimeRow`, `ExtraTimeSettings`, `SpreadInputs`, `LateGuard`, `HeldBack`, `ExtraGiven` and `SpreadSummary` live in `extra-time.ts`.
- `FlexEdit`, `editedSpareId`, `PlanInputs.spread`, `PlanSnapshot.spread` and `spreadOf` live in `plan.ts`.
- `extraLessonId`, `parseLessonId` and `Lesson.extra` live in `lessons.ts`.
- The budget helpers and `newlyLate` live in `spread.ts`.
- The API's `ExtraTimeView` and `DraftRowInput` reuse them.
- An extra's id is the `lessonId` in placements, diff entries, log rows and notes.
