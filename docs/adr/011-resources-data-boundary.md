# ADR-011: A data boundary around the teaching-resources folder

**Date:** 2026-11-19
**Status:** Accepted

## Context

`prototypes/resources/` is a 5 GB copy of Gemma's OneDrive folder. It holds what the planner needs (the school calendar, specifications, planning sheets, chapter PowerPoints) next to things it must never touch: student work in folders named after students, scanned exams, reports, and copyrighted textbooks. The line added to `.gitignore` for it began with a stray dot, so it ignored nothing, and four files were already on GitHub. The rule in [`docs/security.md`](../security.md) and `CLAUDE.md` is that no real student name reaches git or an AI model.

## Decision

Four layers, each enough to stop a mistake by itself:

1. **Git.** Ignore `prototypes/resources/` properly, stop tracking the four files (they stay on disk; history is not rewritten), and exclude the folder from the uv workspace.
2. **Claude deny rules** in `.claude/settings.json` for the student-work folders: `ibdp/EE`, `ibdp/IA/IAs 2025`, `ibdp/IA/IA 2026`, `ibdp/Scanned exams`, `ibdp/ibdp Reports`, `ibdp/Assessments`, `ial/Report Templates`, `ial/ial Mocks`, `igcse/Assessments/Mock`, plus the RAG tracker file and any file named "Sample Answers" or "Feedback".
3. **An app allowlist.** The planner reads files only through a `ResourceGateway` that accepts the calendar workbook and timetable image at the folder root, the Planning folders, the three specification PDFs, the chapter `PP` folders and the per-topic exam-practice folders, and nothing else.
4. **The model gets text, not files.** The app extracts the text it needs from an allowed file and passes that in. In-app AI runs have no file tools ([ADR-007](007-ai-provider-port-headless-claude.md)). The one exception is a timetable image she uploads herself, which is passed as a picture.

v1 stores no student data at all.

## Consequences

- Canary test, 19 Nov 2026: reading a canary file in a denied folder whose name has spaces and an ampersand was refused, while a control file beside it stayed readable. Probes into three real denied folders were refused before Claude even checked whether the file existed, and a probe into an allowed Planning folder gave the ordinary "file does not exist".
- Limit: a deny rule stops Claude's file tools. It does not stop a script that opens the file. The allowlist is the real guard, and a test proves a path outside it cannot be read.
- The rules are targeted, not the whole folder, so Gemma can still ask Claude about her own planning files in a normal session. Denying the whole folder is the stricter option if that changes.
- A new sensitive folder added later is not covered by a deny rule until someone adds one. The allowlist still keeps the app out of it.
- The image links in `template_prompt.md` and `QUESTIONS_FOR_GEMMA.md` now show only on her Mac. The timetable is re-encoded as a committed JSON fixture with group codes and room numbers only (spec appendix A), created in milestone M1.
- Trade-off: the four files remain in git history. They are the school's teaching calendar, two screenshots of its tab names and the timetable, which Gemma classed as not sensitive. Alberto chose not to rewrite history, which would disrupt both collaborators.
- Rules out: sending whole textbooks to a model, and any feature that needs names or marks.

## Amendment, 6 December 2026: her topic PowerPoints (M5b Task B.6, B.6b and the M6 gate)

The allowlist now also lets the planner list, by name only, the presentations that belong to a chapter, so each lesson can show its slides. Every rule narrows; none widens what a model sees (still nothing):

- **Where:** only under `{ial,ibdp,igcse}/1. Content/`. A file is listed only when it sits **directly** in a topic's `PP` or `PPs` folder, or is a `.pptx`, `.ppt` or `.key` directly in a numbered chapter folder. Nothing below `PP`/`PPs`, and no other subfolder of a chapter, is ever listed or opened.
- **Folder names are checked word by word.** Every folder between `1. Content` and the chapter folder may hold only one- or two-digit numbers, a year such as "Y13", and a fixed list of course, unit and subject words (`FOLDER_WORDS`). A folder with any other word (a name, for instance) hides everything below it. The chapter folder must start with a chapter number (optionally after "C", "Ch" or "Chapter"); two numbers joined by "-", "&" or "and" count for both chapters; a year, a date, or a day and month never count.
- **The denied folder words still win,** with one exact exception: a chapter folder in the chapter position whose name is the chapter number, then "Assessment of", then only listed subject words ("C28 Assessment of a Country as a Market"). These are textbook chapter titles. "Assessments", "Mock Assessment", "Peer Assessment of …" and any "Assessment of" folder deeper inside a topic stay refused. A future textbook title of this shape needs its words added to the list in `allowlist.ts`.
- **She decides the links.** For IAL and IGCSE the planner only suggests the folder whose number matches the chapter; nothing is linked until she accepts it. Links are stored in the planner's own database.

Each change had a security-first review; the checks on her real folder printed counts and word shapes only. The exact rule for her is in [`docs/security.md`](../security.md).
