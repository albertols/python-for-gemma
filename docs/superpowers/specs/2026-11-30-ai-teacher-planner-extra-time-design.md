# AI Teacher Planner: spare lessons spread onto the topics that need more time (milestone M2c)

Status: draft for approval, 30 Nov 2026. Builds on the planner spec (`2026-11-19-ai-teacher-planner-design.md`, sections 10.5 to 10.7 and 11) and M2b (`2026-11-29-ai-teacher-planner-assessment-rule-design.md`). Approach C chosen by Gemma on 30 Nov 2026. To be built after the M2b gate.

## Why

Her accepted Unit 4 plan finishes content on 15–16 Mar 2027 and then leaves 10 to 14 spare lessons per group (13 1: 14, 13 3: 11, 13 5: 10) before the two revision weeks. She asked (30 Nov 2026): "If there are too many spare lessons left at the end of the year, will there be a way to spread out the lessons prior, spending longer on some topics?" Then:

- "I would still like to keep two weeks prior to study leave for general exam practice."
- "I do like the idea of spread of the spare lessons being automised — maybe consider some of the trickier topics or topics that tend to appear often on official exams from Unit 4 and spend a little more time on those — consider this from some research and the specification. For example C28, C29 or C30."
- "You can decide on the topics that you think may need more time, or maybe consider the topics that require 'Application of … Porter's, marketing mix' etc at the end of their specification points as this normally requires more time in class."
- "I would like to keep 2 lessons per group as a buffer."

Her anti-goal still applies: checking must take less time than planning by hand.

## Goals

1. Once per course, Claude drafts a short **"needs more time" list**: chapters ranked by how much extra class time they deserve, each with a reason she can check (spec wording that asks students to apply a model; how often the topic is examined, with a source). She reviews and locks it, like the curriculum pack.
2. From then on the **engine spreads spare lessons onto that list automatically**, keeping her buffer (2 lessons per group) and the revision weeks untouched, and shows the result in a proposal she accepts.
3. When spare lessons shrink (mocks, cancelled lessons, a scheme change), the extra lessons shrink first, from the lowest priority, before her buffer is touched. When they grow, extras come back.
4. Each extra lesson says why it is there ("Extra lesson: applies Porter's and the marketing mix; examined in most recent papers").

## Non-goals

- No change to her own lesson counts: extras are an overlay she can see and switch off, not edits to her numbers.
- No change to the revision block, the M2b assessment rule, positions or the pace line.
- IB and IGCSE: built for any course, switched on for IAL Unit 4 only in this milestone.
- No marking, no student data, no exam questions (M7).

## Anti-goals

- A topic on the list she cannot trace to a reason.
- Extras eating her buffer or her revision weeks.
- Claude changing the plan: Claude only writes the list; the engine does all arithmetic and dates.

## Approaches considered

- **A. Fixed rule from spec wording only** ("application of …" gets +1). Predictable but blind to exam frequency and topic size.
- **B. Claude suggests the spread on every button press.** Most judgement, but varies run to run and needs re-checking each time.
- **C. Claude drafts the list once; the engine spreads automatically (chosen).** Research once and reviewed; arithmetic deterministic and re-run whenever spares change.

## What we found (30 Nov 2026)

On the IAL specification's Unit 4 pages, only pages 37 and 38 (chapters 27 to 34) name models students apply: page 37 names Porter; page 38 (global marketing, chapters 32 to 34) asks students to apply Ansoff, Porter's and the marketing mix. Pages 36 and 39 ask for no applying. This supports her C28–C30 instinct and adds C32–C34.

## The design

### 1. The "needs more time" list (stored decision, per course)

- A new headless skill, `planner-rank-extra-time`, gets: the in-scope unit's specification text (extracted through `ResourceGateway`, never the PDF), her scheme's teaching items (in Unit 4 one per chapter) with their pack chapters, spec links and lesson counts, and the board. The list ranks **scheme items**, not pack chapters (builder check, my call). It returns JSON validated by a schema: for each item it ranks, a **priority** (1 = most time, 3 = some), a **suggested cap** of extra lessons (1 or 2), and **reasons**, each with its kind (`applies-models`, `often-examined`, `broad-content`) and, for `often-examined`, the **sources** it relied on.
- **Research:** the skill may use web search and fetch, as `content-refresh-resource` does, to judge how often a topic is examined (examiners' reports, published past-paper topic lists). **The model itself opens each source it cites during its run** and reports each as checked or not checked; the app does no outbound fetching in this milestone (that arrives with M7). A source the model could not open keeps its reason but is marked "source not checked", and every source is shown to her as a link (builder check, my call). No school folder is read by the model.
- **Her review:** a "Needs more time" card on the scheme screen shows the draft (sparkle badge, AI provenance), one row per item: priority, cap, reasons with links. She can change priority or cap, remove a row, or add a chapter of her own (teacher provenance), then **Lock the list**. Only a locked list is used. "Draft again" makes a new draft without touching the locked one until she locks the new one.

### 2. The spread (engine, pure, derived on every plan run)

Settings on the same card: **Buffer: 2 spare lessons per group** (her value, editable), and **Spread extra time: on/off**.

On every plan run, after the first sequencing pass (and after M2b drafting):

1. **Budget** for the course = for each group of the track, its spare lessons before the revision block that she has not edited (no title or purpose of hers; the default "Exam practice" label does not protect a spare), minus the buffer; the course budget is the **smallest** of these over the groups that teach the listed items (one scheme serves all parallel groups), floored at 0. Her scheme's own "buffer" items are separate and untouched.
2. **Kept extras:** a listed item that has started for any group (a lesson of it in the past, frozen or declared) keeps the extras the accepted plan gave it, for every remaining lesson of that item; they count against the budget first and are never recalculated (builder check, my call).
3. **Allocation for items not yet started:** fill **priority 1 items to their caps first** (in scheme order), then priority 2, then priority 3, until the budget is spent. A smaller budget therefore always removes the lowest-priority extras first (builder check, my call: replaces "round by round").
4. **Earlier deadlines win:** an extra is held back if it would make any group short at an earlier checkpoint (a dated or report assessment, a block end, the mocks). The engine adds extras in the order above and keeps each one only if the sequencer still places everything due before every checkpoint; the proposal says "2 extra lessons held back: they would make the C30 assessment late for 13 5" (builder check, my call).
5. The extras are **added lessons of those items** for every group that teaches the item (a group whose own count for it is 0 gets none), lesson ids `x:${itemId}#${n}`, provenance `engine`, reason from the list, placed by the normal sequencer in scheme order — so content still finishes before the revision block and nothing is lost silently. Saved edits on spare lessons stay attached to the same spare (key them by slot, not by their number within a window).

### 3. What she sees

- **Scheme screen:** the card (list, buffer, on/off) and a line under the totals: "Spare lessons used for extra time: 8 (C28 +2, C29 +2, C30 +1, C32 +1, C33 +1, C34 +1). Kept as buffer: 2 per group."
- **Proposal:** extras that appear or go are listed like lessons ("Assessment Of A Country: Market — extra lesson 1 of 2: new, … because it applies Porter's").
- **Board:** an extra lesson reads like her lesson ("3 of 6 · extra"), with its reason in "Why is this here?".
- **Exports:** extras are exported as ordinary lessons marked "(extra time)".

## Constraints

- Planner rules: engine pure; nothing applied silently; decisions stored, placements derived; models never read school folders and return schema-checked JSON; AI items need her review before use (the list is used only once locked); every cited source fetched.
- Copyright: the list stores reasons in her words or short paraphrases, never long specification or exam text.
- Tests: property tests (extras never reduce any group's unedited spare lessons below the buffer; never in the revision block; a started item's extras never change; total new extras ≤ budget; lowering the budget removes lowest priority first; an extra never makes a group short at an earlier checkpoint; a group with 0 lessons of an item gets no extras of it); her Unit 4 case as a Gherkin scenario with synthetic numbers; browser test; Chrome click-through.

## Left to the builder

Table and column names, the skill's exact schema field names, the card layout, the proposal wording beyond the examples, and how the extras appear in the scheme totals.
