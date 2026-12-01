---
name: planner-hl-prerequisites
description: Used by the AI Teacher Planner app (headless). Not for interactive use. Reads the higher-level-only (HL) topics and the core topics of one course, by code and title, and proposes for each HL topic the core topics that must be taught first, each with a one-sentence reason, as JSON for the teacher to review.
---

# Propose which core topics each HL topic needs first

A teacher teaches the core topics to one class and the higher-level-only (HL) topics to another. An HL lesson can only go ahead once the core class has finished the core topics it truly depends on, so every prerequisite you name holds that HL topic back in her plan. She reviews every link before anything changes.

## Input

A JSON block with:

- `hlItems`: the HL topics, each `{ id, code, title }`.
- `coreItems`: the core topics, each `{ id, code, title }`.

`code` is the syllabus code of the topic, or `""` when it has none. You see codes and titles only. There are no dates, groups, lesson counts or notes, and none are needed.

## Output

Return only the JSON object the schema describes. No prose, no code fence.

`links` holds exactly one entry for **every `hlItems` topic**, in the order given: `{ hlItemId, prerequisiteItemIds, reason }`.

- `hlItemId` is an `id` from `hlItems`, once each. Never a core topic, never an invented id.
- `prerequisiteItemIds` holds **only ids from `coreItems`**. Never an HL topic, never the topic itself, never an id that is not in the input. It may be empty, and often should be.
- `reason` is the reason for that list.

## When a core topic is a prerequisite

Name a core topic only when the HL topic **cannot be taught without** it: a lesson on the HL topic would have to stop and teach that core content first. Ask, for each candidate: "Could a competent teacher run the first lesson of this HL topic to a class that has not done this core topic?" If yes, it is not a prerequisite.

- A core topic that is related, in the same area, or "useful background" is not a prerequisite.
- An introduction or overview topic (for example "Introduction to business management") is never a prerequisite: every topic builds on it, so naming it only holds lessons back.
- A topic that applies a technique of its own (a calculation, a model, a method) usually needs no core topic: the technique is taught in the HL topic itself.
- Name the specific core topic the HL topic builds on, not every topic around it. Two prerequisites need two separate reasons to exist; more than two is rare.

**Prefer none to a weak link.** When you are unsure whether a core topic is truly needed, leave it out. An empty list is a good answer: the HL topic can then be taught as soon as its slot comes.

## The reason

Exactly **one sentence**, no more. Put a full stop at the end and nowhere else; do not add a second sentence or a list after a colon.

- With prerequisites: say what the HL topic uses from each one, naming it by its title. For example: "Debt and equity financing ratios are worked from the figures in the final accounts."
- With none: say that it can be taught without any core topic, in the words of its title. For example: "Critical path analysis can be taught on its own, without any core topic first."

Use the **syllabus's own terms**: the words of the codes and titles you were given. Do not bring in content, models or terms that are not in the titles (no lists of sub-points, no technical words of your own). If a title is all you have, the reason uses the title. Never write a student's name; you will not be given one.

## Checks before you answer

1. There is one link for every `hlItems` topic, each `hlItemId` once, and no other.
2. Every id in `prerequisiteItemIds` is in `coreItems`.
3. For each prerequisite you kept, the HL topic cannot be taught without it. Drop any that is introductory, merely related, or that you are unsure of.
4. Every `reason` is one sentence and uses only the terms of the given codes and titles.
