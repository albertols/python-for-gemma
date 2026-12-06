# ADR-020: IB H is filled by what is ready, Claude proposes the prerequisite map and she locks it, and an accepted plan stays up to date as days pass

**Date:** 2026-12-01
**Status:** Accepted

## Context

Milestone 4 adds the IB course: IB S teaches the core topics, and IB H teaches the same core plus higher-level (HL) topics in its own lessons. An HL topic can only be taught once IB S has finished the core topics it builds on, so IB H cannot simply follow its own list in order. Gemma also needs to answer, in under a minute, "What can I teach IB H next?".

Building this showed a second problem. A plan she had accepted would read "out of date" on later days even though nothing had changed, because small things in it (the running number of a spare lesson, the date given to an undated assessment, extra lessons chosen from the budget) were worked out again each day. A planner that nags her daily is worse than none.

## Decision

- **IB H is filled by eligibility.** When a course has exactly one core group and one HL group, the HL group's lessons are placed one slot at a time: the topic in progress goes on, otherwise the first topic in her HL order whose prerequisites IB S has finished. A slot with nothing eligible becomes a spare lesson, and the helper says the runway is short. Any other course is planned as before. Cancelling a core lesson can only push an HL lesson later, never earlier.
- **The item in progress comes from history.** At the first slot the fill plans, the topic in progress is the topic of the latest HL lesson already delivered, assumed or frozen, or her mid-topic position, while it has lessons left. After that, the fill's own placements decide. Pins never count.
- **Claude proposes the prerequisite map, she reviews it, then locks it.** Claude suggests, for each HL topic, the core topics that must come first, with a one-sentence reason and the AI badge. She accepts, edits or rejects each one. The map can be locked only when no suggestion waits, and while it is locked a change to prerequisites is refused. The lock only freezes edits: the engine reads the prerequisites either way. A pin that puts an HL lesson where its prerequisite is not finished is allowed, and flagged.
- **Unit totals are per track.** She types the lessons each unit has in her outline; the core total belongs to IB S and the HL-only total, stored as `<unit>:hl`, to IB H. Claude may split a total between the topics, but a split that does not add up to the total, or leaves a topic without a lesson, is refused and nothing is stored. A topic left at 0 lessons stops a plan with a sentence naming it.
- **No IA allowlist.** The Internal Assessment folders stay denied by the narrowing-only rule (ADR-011), whatever an allowlist says. She types the IA items and milestones herself in the scheme screen.
- **An accepted plan stays up to date when nothing changes.** The check that says "out of date" compares only what the plan really reads. Spare lessons are compared by slot, window and purpose, not by their running number. Assessments dated before today are carried into every new plan as history. The report each of her assessments counts for is carried from the accepted plan (`reportMatch`) while a key of the plan-reading fields only is unchanged; a note, a title or a review mark does not change the key. Extra lessons the accepted plan holds are kept on a re-plan unless keeping them would make a group late at a checkpoint or overflow, and a pin on a slot that is already behind her is moot, not a conflict.
- Extra-time spread and the assessment rule stay IAL-only in M4. Migrations 0014 (unit totals) and 0015 (the map's lock) are the only new ones.

## Alternatives considered

- **Plan IB H by her HL order alone, and flag every lesson placed too early.** Simplest, but the plan would be wrong on most days and the flags would be noise. The fill costs a second planning pass that depends on the core plan.
- **Let Claude's map apply without review.** Faster, but a wrong link would quietly move her lessons, against the rule that AI output is reviewed first. Cost of ours: one review pass before she can lock.
- **One unit total for both tracks.** Fewer fields, but IB H teaches in its own slots, so one shared total would be wrong for one of them.
- **Allow the IA folder for a single file.** Would save her typing the milestones, but it weakens a deny rule that exists to keep student work out of reach. A later change would need Alberto's say-so.
- **Re-plan every day and accept the "out of date" notice.** Needs no new comparison, but she would see it on most days. Cost of ours: the carried match and its key are more to keep correct, and they are covered by a property test (nothing changed means up to date).

## Consequences

- IB H's plan moves when IB S's does. The preview shows which HL lessons are no longer allowed where they are, with what could go there instead.
- The map, the totals and the helper depend on her reviewing the Claude output once; the helper reads the plan made today, not the stored head.
- A rename can read as out of date once, in a plan that holds back an extra lesson. This is known and accepted.
- Her IB steps (the real pack, scheme, map and positions) are run with her at the M4 gate. Her outline totals are assumed to be core (IB S) hours, to be confirmed then.
