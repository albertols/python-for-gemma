# CLAUDE.md — AI Teacher Planner

A local web app that turns Gemma's syllabus, scheme of work, school calendar and two-week timetable into a dated lesson plan for each group. Fixed rules do the dates; Claude helps with judgement calls and is labelled wherever it does.

**Status:** M1 built (calendar, timetable, slots, Setup, board, Today, slot audit). M1b built (her corrections: day labels, import report, cancelled lessons, calendar events she confirms, official exams, board class filter and week view, to-do notes); M2 built (IAL Unit 4 end to end: the AI layer, the curriculum pack, the scheme of work, sequencing with the pace line and revision block, revisions with undo, positions, the weekly check-in, exports as an Excel fortnight and Teams text, a timetable read from a picture, and plans and files for each lesson). M2b built (assessments drafted from her rule, Make it mine and Not this time, spare lessons labelled Exam practice). M2c built (a needs-more-time list Claude drafts and she locks; spare lessons spread onto it with her buffer kept; extras held back before an earlier deadline; spare edits kept by slot). M3 built (absences and closures recorded with a preview — apply or decide later; cover choices; calendar events she confirms with Claude's suggestions marked; calendar re-import as a preview that keeps her confirmations and fixed dates; parity before each checkpoint with catch-up options). M4 built (IB tracks: IB H filled by eligibility from IB S's plan; prerequisite map Claude proposes and she locks; HL helper with teachable now, unlock dates, runway and fortnight fill; IB scheme from the pack with unit totals per track; plans stay up to date as days pass). M4 gate passed with Gemma on 4 Dec 2026 (her IB pack, a Year 1 scheme from the guide's hours, the map, positions; the simpler HL helper answers "what can IB H do next" in under a minute; the IB Year 2 scheme waits in `data/ib-business-year2-scheme.json`). M5 built (board editing: "Move to…" by keyboard and drag, both through a preview, with today and the next teaching day protected; merge, homework, spare-lesson names and a pins panel from the card; day, week, month and unit views; a lesson drawer with "Why is this here?"; the AI activity list filtered to what waits for review). M5 gate passed with Gemma on 5 Dec 2026 (planning the next fortnight took about 10 minutes). M5b built (her feedback: arrows and day navigation; a lesson's plan and files on the board and in the Day view; homework reminders; a brighter Today; check-in "Not finished"/"Half done"; her topic PowerPoints from her content folders, names only, through the gateway). M6 built (IGCSE and 11D against the department's dates; specification coverage per group with its evidence; the assessment calendar with sittings, warnings and reports). M6 gate passed with Gemma on 6 Dec 2026 (her IGCSE pack locked, 11D live, coverage checked for every group in one sitting, about 10 minutes). Next: her next round of requests. The M2 gate's live steps with Gemma's real files run with Alberto.

## Read first
- Spec: `docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md` (appendix D lists what changed after approval)
- Plan: `docs/superpowers/plans/2026-11-24-ai-teacher-planner-v1.md` is the index (constraints, conventions, shared types); one file per milestone beside it. Work the tasks in order
- Diagrams, one glance each: `docs/design/ai-teacher-planner/README.md`
- Decisions: `docs/adr/006` to `021` (005 is reserved for Gemma)
- Gemma's requirements: `src/ai_teacher_planner/template_prompt.md`. It is her document: do not edit it

## Map (M1 to M6 are built; `content-creator` arrives with M7)
- `packages/domain` — the engine. Pure TypeScript
- `packages/importers` — files in: calendar workbook, specification PDF text, planning sheet, assessment schedule
- `packages/exporters` — files out: the Excel fortnight and the Teams post, leaving out AI items she has not reviewed
- `packages/ai` — `AiProvider` port, skill registry, stream parser, Claude CLI adapter, fake adapter, and the JSON schemas the skills answer with
- `packages/content-creator` — resource refresher, cover lesson, independent task
- `apps/api` — local Node API, SQLite, `ResourceGateway`; serves the built web app
- `apps/web` — React app
- `features/` Gherkin · `fixtures/` synthetic data · `e2e/` browser tests · `data/` git-ignored local data
- `src/ai_teacher_planner/*.py`, `tests/`, `mock_data/` — the Python scaffold from the course. Leave it alone

## Commands (keep this list true)
Tools come from mise. If `node` or `pnpm` is "not found", prefix with `~/.local/bin/mise exec --`.
- `pnpm install`
- `pnpm start` — builds the web app if it is out of date, starts the API on port 4319, opens the browser. Ctrl+C stops it. If a planner already answers on the port it just opens the browser
- `pnpm typecheck` · `pnpm lint` · `pnpm test` (Vitest, all packages) · `pnpm e2e` (builds, then runs the Gherkin browser tests with axe on port 4320)
- `pnpm ai:try` — runs one AI skill by hand against the fake or the real provider, to see what comes back (see `packages/ai/scripts/try.ts`)
- `pnpm ai:schemas` — rewrites the JSON schemas of the AI skills from their Zod definitions
- `pnpm pack:draft --course <id> --spec <file>` — drafts a curriculum pack from a specification PDF with Claude; Gemma reviews and locks it on the pack screen. The pack stays in `data/`
- `pnpm seed:synthetic --data-dir <dir>` — fills a folder with the synthetic school year. Refuses `data/` unless `--force`
- Environment variables, read once in `apps/api/src/config.ts`: `PLANNER_DATA_DIR` (default `data/`), `PLANNER_RESOURCES_DIR` (default `prototypes/resources`), `PLANNER_PORT` (4319), `PLANNER_AI` (`claude`, `fake` or `off`), `PLANNER_FIXED_TODAY` (a date such as 2026-11-20, for tests and screenshots), `PLANNER_TIME_ZONE`, `PLANNER_TEST_ROUTES=1` (browser tests only; refused outside a seeded temporary folder), `PLANNER_NO_OPEN=1` (`pnpm start` does not open a browser; use it when an agent starts the app)
- `sh docs/design/render.sh` — re-render diagrams

## Rules that must hold
1. **The engine is pure.** Dates are `YYYY-MM-DD` strings, `today` is an argument. No clock, randomness, disk, network, DOM or Node APIs in `packages/domain`.
2. **Read the week label, never compute it.** The calendar says which days are Week 1 or Week 2. Real cases: a two-day Week 2 (21 to 22 Dec 2026), a one-day Week 1 (8 Jan 2027).
3. **Nothing is applied silently.** Every plan change is a proposal with a diff that Gemma accepts, and it can be undone.
4. **Decisions are stored; placements are derived.** Accepted plans are immutable revisions.
5. **Models never write and never read school folders.** They get extracted text and return JSON that is validated against a schema.
6. **Files are read only through `ResourceGateway`** and its allowlist.
7. **Every stored item has provenance** (`engine`, `ai`, `teacher`, `import`). AI items need her review before export, and show the AI badge in the GUI.
8. **No student data.** No names, no marks, in code, fixtures, tests, commits or prompts.
9. **Never guess bad data.** Odd calendar cells go into the import report.

## How to work
- Spec, then a Gherkin scenario in `features/`, then a failing test, then code.
- Scheduler invariants are property tests (spec section 10.14).
- Tests use `FakeAiProvider`. CI has no access to Claude or to `prototypes/resources/`.
- Tests on Gemma's real files are local-only and skip when the folder is absent.
- Run axe and the browser tests from the first screen onward; keyboard "Move to…" before pointer drag.
- A change to modules, ports, routes, the data model, the AI flow or the stack updates its diagram in the same commit. Use the `architecture-visual-docs` skill for that; it lists which diagrams each kind of change touches.
- When a teacher-side AI action has been done by hand more than twice, promote it to a skill in `.claude/skills/` with an output schema, and register it in `packages/ai`.
- Before saying a change works, follow the `planner-run-and-verify` skill: throwaway synthetic data, look at every touched screen as an image, stop what you started.
- Validate end to end in the real Chrome with the Claude in Chrome extension (`mcp__claude-in-chrome__*`): click through every touched screen and each milestone scenario. The steps and the sandbox caveat are in `planner-run-and-verify`.

## Definition of done
Scenario written and passing; tests written first; type-check and lint clean; no real names or student data; AI output has provenance and a review step; diagrams updated; clicked through in Chrome with Claude in Chrome and looked at as an image (screenshots are committed to `docs/design/ai-teacher-planner/screens/` at each milestone gate); Gemma has clicked through it.

## Headless Claude, as proven on 19 Nov 2026 (web tools on 30 Nov 2026)
`claude -p "<prompt>" --model <alias> --tools "" --setting-sources "" --strict-mcp-config --disallowedTools "mcp__*" --permission-mode dontAsk --output-format stream-json --verbose --json-schema '<schema>' --no-session-persistence < /dev/null`, with `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` unset. A task with a picture (the timetable import, built in M2) uses `claude -p --input-format stream-json` with the same flags and no prompt argument, and pipes one JSON line (the image block, then the prompt) on stdin instead of `< /dev/null`; pictures are read only from `data/uploads/`. A skill that declares tools (only `planner-rank-extra-time`, M2c) gets `--tools "WebSearch,WebFetch" --allowedTools "WebSearch WebFetch"` instead of `--tools ""`, proven on 30 Nov 2026; a source it cites counts as opened only when it says so and the stream shows the fetch. Never `--bare`: it ignores the subscription sign-in. See ADR-007 and its amendments.

## Machine limits
M1 Air, 8 GB RAM. No Docker, no database server, no long-running dev server in daily use, one Playwright worker, use the installed Chrome (`channel: 'chrome'`).
