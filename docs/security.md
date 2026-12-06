# 🔒 Security — how your secrets stay safe

You will never type a password or paste a token into a chat with Claude. This page explains why, in plain language — three separate safety nets, each one enough on its own.

## 🛡️ The three layers

**1. `.gitignore` blocks git.** Files like `.env`, anything inside a `secrets/` folder, and any file with `token_cache` or `msal_cache` in its name are listed in `.gitignore`. Git — the tool that saves your work and pushes it to GitHub — is told to pretend these files don't exist. They can never be committed, and they can never be pushed.

**2. Deny rules block Claude's eyes.** `.claude/settings.json` tells Claude Code, in writing, that it is *not allowed* to open those same files — even if you asked it to, even by accident. This isn't a polite request; it's a permission the tool enforces before Claude ever sees the file content.

**3. Device-code sign-in keeps tokens on your Mac only.** When an automation needs to talk to Microsoft (Teams, OneDrive, SharePoint), you sign in yourself, in your own browser, the normal way you already sign into Microsoft 365. Microsoft hands back a token — a temporary "yes, this is Gemma" pass — and that token is saved only in a local cache file on your Mac. It is never typed, pasted, or shown to Claude or any other AI model.

## 🗺️ Where a token goes (and where it never goes)

```mermaid
flowchart LR
    A["🧑‍🏫 You, in your browser"]:::concept
    B["🏢 Microsoft sign-in"]:::concept
    C["💻 Local cache on your Mac"]:::win
    S["✋ STOP — no path exists"]:::warn
    D["🤖 Any AI model, incl. Claude"]:::ai

    A -- "1. you sign in here, once" --> B
    B -- "2. sends back a short-lived token" --> A
    A -- "3. token saved here, and only here" --> C
    C -- "this is the end of the road" --> S
    S -. "blocked, always — never sent" .-> D

    classDef concept fill:#4F86C6,color:#fff,stroke:#2B4C7E
    classDef win     fill:#59A96A,color:#fff,stroke:#2E5E3A
    classDef warn    fill:#F4A259,color:#333,stroke:#B87333
    classDef ai      fill:#8E6BAF,color:#fff,stroke:#5D3F7A
```

The token's whole journey is: **your browser → Microsoft → your Mac's local cache.** There is no arrow, anywhere in this repo's code, from that cache to Claude or to any other AI model. The amber ✋ node is a wall, not a door.

## 📁 Your teaching resources folder

`prototypes/resources/` is a copy of your OneDrive teaching folder. The AI Teacher Planner needs some of it: the school calendar, the specifications, your planning sheets and your chapter PowerPoints. But the same folder also holds things no AI and no GitHub repository should ever see: students' essays and internal assessments in folders named after them, scanned exams, reports, and whole copyrighted textbooks.

So that folder gets its own four safety nets, on top of the three above:

**1. Git ignores the whole folder.** Nothing inside `prototypes/resources/` can be committed or pushed. (For a few days the ignore line had a typo and protected nothing. That is fixed, and the four files that had slipped onto GitHub are no longer tracked.)

**2. Deny rules block Claude's eyes on the student folders.** `.claude/settings.json` names the folders that hold student work, and Claude Code refuses to open anything in them. We tested this: Claude was refused before it could even check whether a file existed.

**3. The planner only opens a short allowlist.** The app reads files through one doorway, the `ResourceGateway`, which accepts your Planning folders, the three specification PDFs, your chapter PowerPoint folders and your per-topic exam practice. Everything else is refused, and a test proves it.

**4. The AI gets text, never the folder.** When the planner asks Claude for help, it first pulls the words out of the one file involved (say, the slide text of a chapter PowerPoint) and sends only those words. Claude is given no way to browse your files. The one exception is a picture you choose to upload of your own timetable: it is saved in `data/uploads`, checked (PNG or JPG, up to 5 MB) and read only from there, shown to Claude as an image, and deleted as soon as the job ends. See the ADR-007 amendment.

**One skill may look things up on the web, and only that.** When the planner drafts your "Needs more time" list, Claude gets your unit's specification pages and your chapter titles, plus two tools: web search and opening a web page (`WebSearch` and `WebFetch`). It uses them to find examiners' reports. It still has no way to read, write or list your files, and it never gets your groups, dates, notes or names. The planner itself fetches nothing from the internet. A source shows as checked only when Claude reports it opened the page *and* the run's own record shows it fetched that exact address; anything else says "source not checked". That proves the address was fetched, not that the page held what Claude says. **Accepted risk:** a page that answers with an ordinary-looking "not found" page (a soft 404) is marked checked if Claude wrongly reports it opened, because the record cannot tell it apart from a real page. The guard is Claude's own report and your review of each link before you lock the list. Every other skill has no tools at all. See the ADR-007 amendment of 30 Nov 2026.

```mermaid
flowchart LR
    A["📁 Your resources folder"]:::win
    B["🚧 Planner doorway<br/>allowlist only"]:::warn
    C["📝 Extracted text<br/>of one allowed file"]:::concept
    D["🤖 Claude"]:::ai
    E["🧑‍🎓 Student work, scans,<br/>reports, textbooks"]:::warn
    S["✋ STOP — never read,<br/>never sent, never committed"]:::warn

    A -- "allowed files only" --> B
    B --> C
    C -- "words only" --> D
    A -. "everything else" .-> E
    E --> S

    classDef concept fill:#4F86C6,color:#fff,stroke:#2B4C7E
    classDef win     fill:#59A96A,color:#fff,stroke:#2E5E3A
    classDef warn    fill:#F4A259,color:#333,stroke:#B87333
    classDef ai      fill:#8E6BAF,color:#fff,stroke:#5D3F7A
```

**Your topic PowerPoints are listed by name only.** So that each lesson can show the slides for its topic, the planner keeps a list of the files that sit directly inside each topic's `PP` (or `PPs`) folder under `1. Content`, and of the PowerPoints (`.pptx`, `.ppt` or Keynote `.key`, never a PDF or a Word file) that sit directly inside a numbered topic folder, whether or not it also has a `PP` folder: the file name, its size and the date it changed. It makes that list through the same doorway, so the denied folders never appear, and it is strict about names, because any folder could be named after a student: the topic folder must start with a chapter or sub-topic number ("4.1 Intro to Marketing", "26 Trading blocs", or a range such as "35-36 …"; a year such as "2025 …", a date (including a day and a month such as "12 and 13 March" or "31 December") or a number run into a word does not count), which may follow a single "C", or "Ch" or "Chapter" ("C27 …", "Chapter 27 …"), but no other letter or word, and a folder led by two chapter numbers ("35-36 …", "23 & 24 …", "23 and 24 …") counts for both; every word in the name of each folder between `1. Content` and the topic folder must be a one- or two-digit number, a year such as "Y13", or one of a fixed list of course, unit and subject words ("Y13 Content", "Unit 4 Global Business"), so a folder with any other word in its name, such as a person's name, hides everything below it; and a file inside any folder below `PP` or `PPs` is never listed or opened: the planner's doorway itself allows a file in a `PP` or `PPs` folder only when it sits directly inside it, and refuses anything below a subfolder of `PP` or `PPs`, even another `PP`, `Planning` or `Exam Practice` folder. In the same way, a PowerPoint in any other subfolder of a topic folder is never listed: only one sitting directly in the numbered topic folder is. Folders whose names say "assessment" stay refused, with one exception for textbook chapter titles: a chapter folder whose name is exactly its number (with an optional "C", "Ch" or "Chapter"), then "Assessment of", then a title made only of words from the planner's fixed course and subject list or its short list of title words (a, an, the, as, country, market, production, location), such as "C28 Assessment of a Country as a Market", is read like any other chapter folder. Anything before "Assessment" ("12 Peer Assessment of …"), any other word after "of" (a name, "IA", "mock"), or nothing after it keeps the folder refused, and the exception holds only where the folder sits as a topic folder, with every folder above it under `1. Content` passing the word rule: never under `Exam Practice`, a folder named otherwise, or below its `PP` folder. A future "Assessment of …" textbook title needs its words added to that short list before it is read. Only those folder names are shown in Setup or stored for a link. No file is opened until you press its name to open it, and nothing from these files, not even a name, is sent to Claude or put in an export. For IAL and IGCSE the planner suggests the folder whose number is the chapter's number (when two folders have that number, both are suggested — only those under the course's own unit folder when the course is named for a unit — and you can accept one or both); nothing is linked until you accept it, and the links you make are stored in the planner's own database on your Mac.

Two things to remember:

- **If you add a new folder of student work,** tell Alberto or ask Claude to "add a deny rule for this folder". The allowlist already keeps the planner out, but the deny rule is what stops a normal Claude session from opening it.
- **The planner stores no student data at all.** No names, no marks. If a future feature ever needs them, that is a new decision with its own ADR, not a quiet change.

The full reasoning is in [ADR-011](adr/011-resources-data-boundary.md).

## 🚨 If you think a secret leaked

If you ever accidentally paste a password or token somewhere it shouldn't be (a chat, a commit, a screenshot you shared) — don't panic, and don't try to quietly fix it yourself:

> **1. Rotate it.** Change that password (or, for Microsoft, sign out and back in to invalidate the old token) straight away — before anything else.
> **2. Tell Alberto.** A two-line message is all it takes: what leaked, and where. He'd rather get that message than have you spend an evening worrying about it alone.

Acting fast matters more than getting it perfect. A rotated secret is a non-event; a secret nobody rotated is the only real problem.
