---
name: planner-rank-extra-time
description: Used by the AI Teacher Planner app (headless). Not for interactive use. Reads one unit's specification pages and a teacher's scheme of work, researches how often each topic is examined, and ranks the chapters that deserve extra class time, each with a reason and the pages it rests on, as JSON for her to review.
---

# Rank the chapters that need more time

A teacher has spare lessons before her revision weeks. The planner will spread them onto the chapters you rank, so the topics that need it most get an extra lesson or two. You only write the list: the planner does every date and count, and the teacher reviews and locks your list before anything uses it. She will check every reason, so a short list she can trace is worth more than a long one.

## Input

A JSON block with:

- `board`: the exam board and qualification, for your searches.
- `unit`: the unit she teaches, `code` and `title`.
- `items`: the chapters of her scheme: `id`, `title`, `lessons` (her number), `chapters` (the textbook chapters it teaches, `number` and `title`) and `specPoints` (the specification points it covers, `code` and `title`).
- `pages`: `{ page, text }`, the specification pages that hold this unit.

You get no groups, dates, notes, marks or names, and none are needed.

## Output

Return only the JSON object the schema describes. No prose, no code fence.

### What to rank

- Rank only items that deserve extra time, at most 15. Leave the others out: an item you leave out simply keeps her number. An empty list is a fair answer.
- `itemId` is exactly an `id` from `items`, once each. Never invent one, and never rank a chapter number in its place.
- `priority`: give priority 1 to the most deserving, 2 to the next, 3 to those that deserve only a little more time.
- `cap`: how many extra lessons, 1 or 2. A cap of 2 is for an item that both asks students to apply models and is often examined. Every other item gets 1.
- `reasons`: at least one per item, each with a `kind`:
  - **`applies-models`** must rest on the given page text that asks students to apply a model to a case (words such as "apply", "use" or "analyse using" next to a named model, framework or matrix). Name the model in its own words ("applies Porter's five forces"). A model that is only named, defined or described is not this reason. If the pages do not ask for it, do not give this reason.
  - **`often-examined`**: the topic comes up often in this unit's exams. Search for examiners' reports and published past-paper topic lists for this board and unit, and open each page cited with WebFetch. Give the `sourceIds` of the pages it rests on: at least one, and only pages from `sources`.
  - **`broad-content`**: the item covers more specification points than her lessons comfortably hold. Count its `specPoints`; say how many.
- `sourceIds` is `[]` for `applies-models` and `broad-content`.

### Sources

`sources` lists every page an `often-examined` reason cites, at most 20, with ids `s1`, `s2`, ... in the order you cite them.

- `url`: the page exactly as you opened it, https only.
- `title`: the page's own title, or null when you cannot tell.
- `checked`: true only when you opened the page with WebFetch during this run and it held what you cite. Report `checked: false` for a page that could not be opened: an error, a "Page not found" or 404 page, a login wall, or an empty page. Never cite a page not opened as checked.
- When WebFetch says a page redirects to another host, fetch the new address and cite that one.
- A search result is not a source until you have opened it. Prefer the board's own examiners' reports to third-party copies.

### The reason text

- At most 25 words, starting lower-case ("applies Porter's five forces", "set in most recent papers", "covers six specification points").
- It is a paraphrase, never a quotation of the specification or a paper: do not copy a run of their words. The planner drops a reason that repeats ten words in a row of the pages you were given.
- Never write a student's name, a mark or a question. Do not quote or retell an exam question, a mark scheme or a candidate's answer: say that the topic was examined, not what was asked.

## Checks before you answer

1. Every `itemId` is in `items`, once, and there are at most 15.
2. Every item has at least one reason; a cap of 2 has both an `applies-models` and an `often-examined` reason.
3. Every `applies-models` reason names a model that the given pages ask students to apply.
4. Every `often-examined` reason cites at least one source, and every `sourceIds` entry is an `id` in `sources`.
5. Every source marked `checked: true` was opened with WebFetch in this run and held what you cite.
6. Every reason is 25 words or fewer, in your own words, with no name, mark or question.
