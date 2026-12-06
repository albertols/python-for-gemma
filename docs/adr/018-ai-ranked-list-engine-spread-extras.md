# ADR-018: Claude ranks a "Needs more time" list once, she locks it, and the engine spreads spare lessons onto it

**Date:** 2026-11-30
**Status:** Accepted

## Context

Gemma's Year 13 groups have spare lessons left over once the scheme is sequenced (her spares before the revision weeks come to 14, 11 and 10). Some topics need more class time than her counts give them: the ones where students must apply a model, the ones examiners ask about often, and the broad ones. She asked the planner to use the spare lessons there, without ever touching the buffer she keeps or the revision weeks. Her anti-goal still holds: checking the plan must take less time than doing it by hand.

Three approaches were on the table (spec `2026-11-30-ai-teacher-planner-extra-time-design.md`):

- **A.** A fixed rule from the specification's wording only ("application of ..." gets one more lesson).
- **B.** Claude suggests the spread every time she presses a button.
- **C.** Claude drafts and ranks a list once, she reviews and locks it, and the engine spreads deterministically.

A is predictable but blind to how often a topic is examined and how big it is. B has the most judgement, but it changes from run to run, would need checking every time, and would put arithmetic with dates and budgets in a model's hands.

## Decision

Approach C, chosen by Gemma on 30 Nov 2026.

- **The list.** A headless skill, `planner-rank-extra-time`, reads one unit's specification pages (extracted text through the `ResourceGateway`, never the PDF) and her scheme's item titles. It returns, for each item it ranks, a priority (1 most time, 3 some), a suggested cap (1 or 2 extra lessons) and reasons of three kinds: `applies-models`, `often-examined` and `broad-content`. A reason is a short phrase of hers or Claude's own words, never a copy of the specification. An `often-examined` reason carries its sources. The draft is one stored AI item. She changes priority and cap, removes a row or adds a chapter of her own (teacher provenance), and then locks the list. Only a locked list is used. "Draft again" makes a new draft and leaves the locked list alone until she locks the new one.
- **The spread.** A pure engine step (`spread.ts`, `extra-time.ts` in `packages/domain`) runs on every plan run after the first sequencing pass. Switching the spread off, or having no locked list, gives exactly the M2b plan.

The details that were decided while building it:

- **Budget and buffer.** The budget is the smallest, over the groups that teach the listed items, of their unedited window spare lessons before the revision block minus her buffer (default 2 per group, 0 to 20), floored at 0. A spare she edited does not count, and her scheme's own buffer items are untouched.
- **Kept extras are never recalculated.** An item that has started keeps the extras the accepted plan gave it, for all its remaining lessons. They count against the budget first. A later change to the list, the buffer or the spares never moves them. If they leave a group below its buffer, no new extras are given and the proposal says so, only for a group they actually pushed below it.
- **Started means declared, taught or frozen.** An item has started when a lesson of it is declared by her position, is in the lesson history, or is frozen in the plan before it (`previous`). A lesson only planned inside the freeze horizon does not start an item. A skipped lesson counts as history: she has moved through that item, so it starts it.
- **Priority fill replaces "round by round".** Items not yet started are filled to their caps, priority 1 first (in scheme order), then 2, then 3, until the budget is spent. A smaller budget therefore always removes the lowest-priority extras first. A held-back extra spends no budget, so the walk goes on to the next item.
- **Hold-back against earlier deadlines.** Each extra is tried and kept only if it makes no group newly late at an earlier deadline: her dated assessments, her undated items linked to a report, block ends, the final content checkpoint, and her scheme's own buffer lessons (which an extra must not cause to be absorbed). "Newly late" is measured against the plan that has only the kept extras, so lateness that already exists never holds an extra back. The mocks are not a deadline: she enters them as a disruption that cancels lessons, which shrinks the spares and so the budget. M2b drafts are not guards either, because a draft covers whatever is taught by then. The proposal says which extras were held back and why.
- **Spread off keeps what is already taught.** Switching the spread off, or locking a list without an item, removes future extras only. Extras already taught or frozen stay, with their recorded count and their reason, so the board, diff, check-in and notes can still name them. History is never rewritten. A plan that already holds an extra keeps that count when the spread is off, so the next run does not read out of date for no reason.
- **Her numbers stay hers.** The scheme totals and the fit numbers leave extras out. The spread line under the totals ("Spare lessons used for extra time: ... Kept as buffer: 2 per group") and the proposal show them. An extra's id is `x:${itemId}#${n}`, numbered within the item. It is the lesson id in placements, diff entries, log rows and notes. Positions never name an extra. Exam ids such as `x:wbs14` also start with `x:`, so an extra is recognised only through `parseLessonId`.
- **Spare edits are keyed by slot.** A spare lesson's id used to include its number within a window, so an extra that shifted lessons would have moved her edit onto another spare. `FlexEdit` now carries a `slotKey`, the sequencer reserves an edited spare's slot, and the spare gets the stable id `flex:${slotKey}`. Migration `0013` deletes any stored edit without a slot key (none existed in her data).
- **Sources are proven from the run's stream.** The model itself opens each source it cites. The app fetches nothing in this milestone (that arrives with M7). A source counts as checked only when the model reports it opened and the stream holds a WebFetch of that exact URL, ignoring only a fragment and a trailing slash. Anything else shows as "source not checked". Every source is a link she can open. The recorded streams of a fetch that worked and a fetch of a missing page are the test fixtures.
- **Accepted risk: a soft 404.** A page that answers with an ordinary-looking "not found" page is marked checked if the model wrongly says it opened it, because the stream cannot tell it from a real page. The guards are the model's own report and her review of each link before she locks. Recorded here, in ADR-007's amendment and in `docs/security.md`.
- **The web flags.** A skill that declares tools gets them twice: `--tools "WebSearch,WebFetch"` and `--allowedTools "WebSearch WebFetch"` (the space form, proven live on 30 Nov 2026 under `--permission-mode dontAsk`; a comma form was the plan's first guess and was not what the live run proved). A skill without tools keeps `--tools ""` and gets no `--allowedTools`. Only `planner-rank-extra-time` declares tools. See the ADR-007 amendment.
- **IAL only.** IB and IGCSE switch this on in M4 and M6.

## Consequences

- Every extra can be explained: its row in the list has a reason and sources, and the board's "Why is this here?" says it takes one of her spare lessons. The same inputs always give the same plan, and the spread works without Claude once the list is locked.
- Extras never eat the buffer or the revision weeks. A smaller budget removes the lowest priority first. A started item's extras do not move under her.
- Claude only writes the list. It never sets a date, a budget or a placement, and nothing it drafts is used before she locks it.
- On the synthetic seed the result is one extra for C4 (Prices) and nothing held back. The held-back behaviour is proven by the engine tests, including eight properties each broken and restored.
- Trade-off: the list goes stale as the year moves, and a kept extra can leave a group below its buffer after a disruption. The proposal says so; she decides.
- Trade-off: the source check cannot see a soft 404, and a web run takes about 17 seconds or more (the timeout stays 300 seconds).
- Rules out: extras decided by a model on each press, extras in the revision block or below the buffer for new extras, and any fetching by the app itself before M7.
