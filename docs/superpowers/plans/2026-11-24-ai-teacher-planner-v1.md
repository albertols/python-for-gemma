# AI Teacher Planner v1 Implementation Plan (index)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the local web app that turns Gemma's calendar, timetable and schemes of work into a dated lesson plan per group, with AI help that is labelled and reviewed.

**Architecture:** A pnpm workspace under `prototypes/ai_teacher_planner/`. A pure TypeScript engine (`packages/domain`) is imported by both a local Hono API (SQLite, file access through one gateway, AI through one port) and a React app. Plans are immutable revisions derived from stored facts and decisions; every change is a proposal she accepts.

**Tech Stack:** Node 26, pnpm 12, TypeScript 7.0, Biome, React 19, Vite 8, Tailwind 4, shadcn/ui, TanStack Query, Hono 4 + `@hono/zod-openapi`, Zod 4, better-sqlite3 + Drizzle, Vitest 5, `@amiceli/vitest-cucumber`, fast-check, Playwright on the installed Chrome, playwright-bdd, axe.

**Spec:** [`docs/superpowers/specs/2026-11-19-ai-teacher-planner-design.md`](../specs/2026-11-19-ai-teacher-planner-design.md), approved 24 Nov 2026. Read it before any task; section numbers below refer to it. Its appendix D lists what changed after approval.

## The plan set

This file holds what every task shares. Each milestone has its own file, and each milestone leaves working, tested software behind.

| File | Milestone | Proves (spec section 17) |
|---|---|---|
| [`…-m1-calendar-timetable-board.md`](2026-11-24-ai-teacher-planner-m1-calendar-timetable-board.md) | M1: workspace, calendar, slots, Today, read-only board | Scenarios 1 to 4, 14, 15 |
| [`…-m1b-gemma-corrections.md`](2026-11-24-ai-teacher-planner-m1b-gemma-corrections.md) | M1b: her corrections after M1: day labels, import report, cancelled lessons, calendar events, exams, board filter and week view, to-do notes (added 24 Nov 2026, spec appendix E) | Scenario 4 extended; appendix E |
| [`…-m2-ial-sequencing.md`](2026-11-24-ai-teacher-planner-m2-ial-sequencing.md) | M2: IAL Unit 4 end to end, AI layer | Scenario 5 |
| [`…-m2b-assessment-rule.md`](2026-11-29-ai-teacher-planner-m2b-assessment-rule.md) | M2b: assessments drafted from her report rule (added 29 Nov 2026, [spec](../specs/2026-11-29-ai-teacher-planner-assessment-rule-design.md)) | Her report rule; scenarios 5 and 9 extended. Built (30 Nov 2026) |
| [`…-m2c-extra-time.md`](2026-11-30-ai-teacher-planner-m2c-extra-time.md) | M2c: spare lessons spread onto the topics that need more time (added 30 Nov 2026, [spec](../specs/2026-11-30-ai-teacher-planner-extra-time-design.md)) | Her "Needs more time" list and the spread of spare lessons onto it. Built (30 Nov 2026) |
| [`…-m3-disruptions-reflow-parity.md`](2026-11-24-ai-teacher-planner-m3-disruptions-reflow-parity.md) | M3: disruptions, reflow, parity | Scenarios 6, 7, 8, 16. Built (30 Nov 2026) |
| [`…-m4-ib-hl-helper.md`](2026-11-24-ai-teacher-planner-m4-ib-hl-helper.md) | M4: IB tracks and the HL helper | Scenario 10. Built; gate passed with Gemma on 4 Dec 2026 (`planner-m4`), then the fixes in `2026-12-04-…-m4-fixes.md` |
| [`…-m5-board-editing.md`](2026-11-24-ai-teacher-planner-m5-board-editing.md) | M5: moving lessons, views, AI marking | Scenarios 9, 13. Built; gate passed 5 Dec 2026 |
| [`…-m5b-board-feedback.md`](2026-12-05-ai-teacher-planner-m5b-board-feedback.md) | M5b: her feedback on the board (added 5 Dec 2026): half-done lessons, homework reminders, topic PowerPoints | Built (6 Dec 2026) |
| [`…-m6-igcse-coverage-assessments.md`](2026-11-24-ai-teacher-planner-m6-igcse-coverage-assessments.md) | M6: IGCSE, coverage, assessment calendar | Scenario 11 |
| [`…-m7-content-creator.md`](2026-11-24-ai-teacher-planner-m7-content-creator.md) | M7: resource refresher, cover lesson, independent task | Scenario 12 |
| [`…-m8-exports-validation.md`](2026-11-24-ai-teacher-planner-m8-exports-validation.md) | M8: exports, offline, tour, full validation | All |

Work the milestones in order. Inside a milestone, work the tasks in order unless a task says it is independent.

**Before starting a milestone after M1:** run the finish line (below) on the current branch, then compare the contract in this file with the code. If they differ, the code wins: correct this file in the first commit of the milestone, then carry on.

## Global Constraints

Every task's requirements include this section.

**Hard rules (spec section 4). If a task conflicts with one, stop and say so.**

- No credentials, passwords or tokens in anything a model sees or in git.
- No real student names or student work in prompts, fixtures, tests, screenshots or commits. No student personal data is stored.
- Every AI-generated item is reviewed by Gemma before it can be exported.
- No change to a plan is applied without a preview she accepts.
- A model never writes to disk or to the database. It returns data; the app validates and stores it.
- School files are read only through `ResourceGateway` and its allowlist.
- Never weaken the deny rules in `.claude/settings.json`. Never open, list or name the denied folders under `prototypes/resources/`.
- Board material may be read locally and cited, never republished: curriculum packs stay in `data/`, tests use the synthetic curriculum.

**Engine rules (spec section 9)**

- `packages/domain` is pure: dates are `YYYY-MM-DD` strings, `today` is an argument, no clock, randomness, disk, network, DOM or Node APIs, and no runtime dependencies.
- The week label is read per date and never computed.
- The same inputs always give the same plan. Sort explicitly; never rely on object key order or input order.
- Bad data is reported, never guessed.

**Toolchain (proven by spike on 19 Nov 2026; pin exactly, no `^` or `~`)**

- Node 26 and pnpm 12 through mise (`mise.toml` at the repo root). If `node` or `pnpm` is not found, prefix the command with `~/.local/bin/mise exec --`.
- `typescript` 7.0.2, `vitest` 5.1.0, `@amiceli/vitest-cucumber` 8.0.1, `fast-check` 4.10.2, `@biomejs/biome` 2.6.8, `vite` 8.3.8, `@vitejs/plugin-react` 6.3.0, `@types/node` 26.6.6, `@types/react` 19.3.0, `@types/react-dom` 19.3.0, `@types/better-sqlite3` 9.6.0.
- `react` and `react-dom` 19.3.1, `hono` 4.13.19, `@hono/zod-openapi` 1.6.3, `zod` 4.6.7, `drizzle-orm` 0.45.4, `better-sqlite3` 13.2.0, `exceljs` 4.4.0.
- The npm package `xlsx` is forbidden (two unpatched high advisories).
- Any other library a task names was **not** proven. Install its current release with `pnpm add --save-exact`, read its current documentation before using it, keep it behind the one adapter file the task names, and note the pinned version in the commit message.

**Machine (spec section 5):** 8 GB RAM. No Docker, no database server, no long-running dev server in tests, one Playwright worker, the installed Chrome (`channel: 'chrome'`), no browser download.

**AI (spec section 11)**

- Tests and CI use `FakeAiProvider`. CI has no access to Claude or to `prototypes/resources/`.
- The Claude adapter uses exactly this flag set, with `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` removed from the child environment, and never `--bare`:
  `claude -p "<prompt>" --model <alias> --tools "" --setting-sources "" --strict-mcp-config --disallowedTools "mcp__*" --permission-mode dontAsk --output-format stream-json --verbose --json-schema '<schema>' --no-session-persistence < /dev/null`
  A task with attachments (Task 2.20, ADR-007 amendment) uses `claude -p --input-format stream-json` with every other flag unchanged, no prompt argument, and standard input piped (`stdio[0]` is `"pipe"`, otherwise `"ignore"`): one JSON line holds the image block and then the prompt text, which still starts with the fixed first line. Pictures come only from `data/uploads/`.
- Task 2.8 tests exactly this flag set. A skill with no tools keeps `--tools ""` and gets no `--allowedTools`. A web skill (M2c's `planner-rank-extra-time` is the first) gets exactly its own tools twice: `--tools "WebSearch,WebFetch"` and `--allowedTools "WebSearch WebFetch"`, proven live on 30 Nov 2026 under `--permission-mode dontAsk` (ADR-007 amendment, Task 2c.6). A web source counts as opened only when the model reports it checked and the run's stream holds a WebFetch of that url whose result was not an error. Every task that runs a headless skill passes `--model <alias>` from its `SkillDefinition.model`. Attachments are PNG or JPEG pictures from `data/uploads/` only, sent as in the ADR-007 amendment.
- Every stored item has an origin: `engine`, `ai`, `teacher` or `import`. AI items also carry provider, model, skill, time, sources and a review state: `suggested`, `accepted`, `edited` or `rejected`.

**Interface (spec section 12)**

- Dark by default with a light option. Contrast at least 4.5 to 1. Everything reachable by keyboard, with visible focus. No meaning carried by colour alone.
- AI awaiting review: sparkle icon and dashed outline. Accepted: small sparkle. Edited by her: sparkle and pencil. Engine output has no badge.
- Legend text, verbatim: "Everything without the sparkle is calculated from your calendar and timetable."
- A flex lesson is called a "spare lesson" in every label she sees. Its explanation, verbatim: "A lesson this group has before the next checkpoint that the other groups do not. Use it for exam practice, support activities or independent study."
- Group ids are written exactly as on her timetable: `11D`, `IB H`, `IB S`, `13 1`, `13 3`, `13 5`.
- Every free-text note field carries the hint "No student names."
- House palette for diagrams and accents: blue `#4F86C6`, green `#59A96A`, amber `#F4A259`, AI purple `#8E6BAF`.

**Repo**

- The Python scaffold (`src/ai_teacher_planner/*.py`, `tests/`, `mock_data/`) is left alone. `template_prompt.md` is Gemma's and is not edited. ADR-005 is hers to write.
- `prototypes/resources/` and `prototypes/ai_teacher_planner/data/` are git-ignored. Check `git status` before every `git add`; never `git add -A`.
- A change to modules, ports, routes, the data model, the AI flow or the stack updates its diagram in the same commit, using the `architecture-visual-docs` skill.
- Conventional commits. End each message with the attribution lines your own session specifies.

## Review Focus

Conditions the spec implies and a person will meet, which no scenario in section 17 exercises. Each has a test in the task named.

1. **The school renames or moves a calendar column.** The import stops with a report naming the missing header; it never maps a column by position. Task 1.4.
2. **The app is opened on a day with no lessons, or just after midnight.** Today shows the next teaching day; "today" is the local date in the school's time zone, not the UTC date. Tasks 1.6, 1.8 and 1.12.
3. **She does not open the app for three weeks.** Past lessons become `assumed`, the check-in offers them week by week, and the plan still starts from the right lesson. Tasks 2.4 and 2.18.
4. **A proposal is accepted after the plan changed elsewhere** (a second tab, or an older preview). The accept is refused with a clear message and nothing is applied. Tasks 2.12 and 3.3.
5. **Claude is missing, signed out, slow or returns invalid data.** The job fails with a reason she can read, nothing is stored, and every engine screen still works. Tasks 2.8 and 2.9.

Each milestone file adds its own.

## Calls made while planning

Recorded in spec appendix D as well. Say so if any is wrong.

| Topic | Call |
|---|---|
| Staff-only days inside term | A whole-school disruption she confirms, so lost lessons show in the audit. Days outside term dates never have slots |
| Pace line | Exact rule in Task 2.3. A group that cannot fit the content due before an assessment is short alone |
| "Not after" deadlines | Checked and reported as a conflict when missed. They never reorder lessons |
| Assessments | A length in minutes and a "takes the whole lesson" choice, defaulted to yes when the length with 25% extra time is over 27 minutes (half of 55); a warning when the length with extra time is over 55. Undated assessments are streamed in scheme order. (Was a fixed 30-minute line; changed by her answer to question 16, spec appendix E) |
| Milestone M1b | Inserted before M2 after her M1 click-through, so plans never land in study leave, mocks or days she says have no lessons (spec appendix E) |
| Freeze horizon | Per plan: today through the next date on which any group of that plan has a usable slot |
| Timetable image upload | Moved from M1 to M2, with the AI layer |
| Router | `react-router`, declarative routes. The spec left it to the builder |
| Database migrations | Numbered SQL files and a small runner; Drizzle is used for typed queries only |
| API runtime | Node 26 runs the TypeScript source directly (type stripping). Task 1.6 proves it and names the fallback |
| "Today" | Comes from the API (`GET /api/config`), which uses the local date; `PLANNER_FIXED_TODAY` pins it in tests |
| Jitter | Measured at the end of each day over one undisrupted fortnight. For 13 1, 13 3 and 13 5 it is 1 |
| "Hold the leading groups" | A choice she makes (a `PaceHold`): the lesson a group is short of is taught after the assessment by every group, and the others gain a spare lesson |
| Her IAL sheet's total | It lists 70 classes across chapters 22 to 37 and states 65, because chapter 22's five were taught in Year 12. The import keeps both numbers |
| Speaker notes | Never sent to a model: that is where notes about students are written |
| Assessment in an exam week | Judged by the date she gave it in the scheme, not by the slot it moved to |
| Browser tests | Run with today fixed at 20 November 2026 and re-seed before every scenario. `POST /api/test/reset` takes an optional `{ state }`: `"m1b"` (default, what every M1 and M1b scenario expects), `"m2-draft-pack"`, `"m2-no-positions"`, `"m2-planned"` (Task 2.12), `"m2b-reports"`, `"m2c-extra-time"`, `"m2c-list-locked"` (M2b, M2c), `"m4-ib-pack"` (M4: `m2-planned` plus the IB pack locked, no scheme), `"m4-hl-map"` (M4: `m2-planned` plus the IB pack locked and the IB scheme, with no prerequisite map yet), `"m4-ib"` (M4: `m2-planned` plus the IB course from `seedIb`: scheme, positions and an accepted plan), `"m6-igcse"` (M6: `m2-planned`, then the synthetic pack locked for `igcse-business`, the synthetic scheme, 11D at `ch1#1` and a plan accepted on 20 Nov 2026), `"m6-coverage"` (M6 Task 6.5: `m6-assessment-past`, then ch1 to ch4 declared done for 13 1 and a-ch2 sat on 13 Nov; the Coverage and Assessments screens, `/coverage` and `/assessments`, are read on it, and Assessments also on `m6-igcse`), `"m6-assessment-past"` (M6 Task 6.4: `m2-planned`, but a-ch2 is dated 13 Nov before the first plan, so on 20 Nov the check-in asks whether each Year 13 group sat it), `"m3-short"` (M3 Task 3.9: `m2-planned`, then ch3 at 8 lessons and a second plan accepted on 20 November 2026, so one cancelled 13 3 lesson before the ch3 assessment leaves it short) |
| Revision block | A group's last `revisionWeeks` Monday-to-Sunday weeks that hold a usable slot, counted back from the week of its last usable slot before the plan's first official exam (or its last usable slot when there is no exam). All usable slots in them are spare lessons. 0 turns it off (M2 pre-flight, 25 Nov 2026) |
| Official exam | Each exam of the plan's groups is a checkpoint, and the latest is the plan's last. Block ends after it are dropped. Slots after a group's exam get no lesson and no spare lesson; the proposal says "N lessons after the official exam" |
| Past spare lessons | A spare lesson dated before today is dropped from the new snapshot. It is not history and not in the check-in, unless she edited it (`FlexEdit`), when it stays as `assumed` |
| Her M1b actions after a plan exists | Confirming an event or cancelling lessons still changes slots at once. The plan is then out of date (also when a head placement sits on a slot that is no longer usable) and moves only when she accepts a preview |
| Web tools | No M2 skill uses web tools. M2c's `planner-rank-extra-time` is the first web skill: the live runs of 30 Nov 2026 proved that `--allowedTools "WebSearch WebFetch"` beside `--tools "WebSearch,WebFetch"` searches and fetches with no permission denials, so it is added for skills that declare tools only (ADR-007 amendment, Task 2c.6) |
| Images to the CLI | Task 2.8 refuses every attachment. Task 2.20 Step 1 is a spike; if it works it amends ADR-007 and the flag set here in the same commit |
| Live Claude | Tests and CI never spawn `claude`. Steps that need it run locally, by the controller with Alberto, and say so |

## File structure

Everything below is under `prototypes/ai_teacher_planner/`.

```
package.json  pnpm-workspace.yaml  tsconfig.base.json  biome.json  vitest.config.ts
scripts/start.ts                 build if stale, start the API, open the browser
packages/domain/src/             the engine (pure)
  dates.ts calendar.ts timetable.ts slots.ts audit.ts reminders.ts permissions.ts
  provenance.ts                                                                        M1 (M2 extends it)
  corrections.ts events.ts exams.ts breaks.ts todos.ts                                 M1b
  scheme.ts lessons.ts plan.ts sequence.ts pace.ts history.ts revisions.ts pack.ts
  fit.ts timetable-diff.ts                                                             M2
  disruptions.ts reflow.ts parity.ts catchup.ts reimport.ts                            M3 (events.ts exists)
  hl.ts hl-sequence.ts hl-helper.ts pack-to-items.ts                                   M4
  moves.ts views.ts explain.ts card-actions.ts                                         M5
  homework.ts                                                                          M5b
  coverage.ts assessments.ts                                                           M6
  index.ts                       re-exports the public surface
packages/importers/src/
  calendar/ (read-calendar, day-off-findings, tidy-findings)  reports/  loose-date.ts
  sha256.ts resources-available.ts                                                     M1, M1b
  pack/  planning/  assessment-schedule/                                               M2
  resources/  pptx/                                                                    M7
packages/exporters/src/          xlsx/ teams/ (M2)  docx/ pptx/ (M8)
packages/ai/src/                 port.ts fake.ts claude-cli.ts registry.ts skills/     M2
packages/content-creator/src/    refresher.ts cover-lesson.ts independent-task.ts      M7
apps/api/src/
  main.ts app.ts config.ts today.ts errors.ts test-support.ts
  db/ (connection.ts migrate.ts backup.ts schema.ts migrations/NNNN_name.sql)
  repos/ (ports.ts sqlite/*.ts)
  gateway/resource-gateway.ts
  routes/ (router.ts require-access.ts schemas.ts test-reset.ts ...)
  usecases/ (planning.ts first-run.ts reset-to-seed.ts today-view.ts ...)
  jobs/queue.ts  materials/ (M2)
apps/web/src/
  main.tsx routes.tsx
  api/ (client.ts queries.ts)
  lib/ (dates.ts possible.ts utils.ts)
  theme/ (tokens.css group-colours.ts)
  components/ui/                 shadcn components (states.tsx)
  components/                    AppShell, GroupBadge (M1); LessonCard, ProposalDiff, AiBadge, ProvenancePopover,
                                 WhyPopover, ActivityDrawer, JobChip, Legend (M2 on)
  screens/                       today/ board/ audit/ setup/ (M1), scheme/ (M2), parity/ hl/ coverage/
                                 assessments/ resources/ (later)
features/                        NN-name.feature (spec section 17), m1-*.feature, m1b-*.feature, m2-*.feature
fixtures/                        package @planner/fixtures
  timetable.2026-27.json  terms.2026-27.json  groups.2026-27.json  external-exams.2026-27.json
  courses.2026-27.json (M2)  ai/ (M2)
  src/ (synthetic-calendar-model.ts synthetic-calendar.ts seed.ts domain-source.ts feature-file.ts
        pace-world.ts synthetic-pack.ts synthetic-planning.ts synthetic-spec-pdf.ts fake-ai.ts)
  deny-canary/                   exists already; do not touch
e2e/                             Playwright, playwright-bdd steps, axe helper
data/                            git-ignored: planner.sqlite, backups/, packs/, uploads/, materials/
```

Package names: `@planner/domain`, `@planner/importers`, `@planner/exporters`, `@planner/ai`, `@planner/content-creator`, `@planner/api`, `@planner/web`, `@planner/fixtures`, `@planner/e2e`. Each exports its source: `"exports": { ".": "./src/index.ts" }`. Relative imports carry the `.ts` or `.tsx` extension.

Dependency direction: `domain` imports nothing. `importers`, `exporters`, `ai` and `content-creator` import `domain`. `api` imports all of them. `web` imports `domain` and the API's types only.

## Conventions

**Commands** (run in `prototypes/ai_teacher_planner/`):

| Command | Does |
|---|---|
| `pnpm install` | Install the workspace |
| `pnpm typecheck` | `tsc --noEmit` in every package |
| `pnpm lint` | `biome check .` |
| `pnpm test` | Every unit, property and scenario test |
| `pnpm test <path or name>` | One file or one test |
| `pnpm build` | Build the web app |
| `pnpm e2e` | Browser tests against a seeded temporary data folder |
| `pnpm start` | Build if needed, start the API on `127.0.0.1:4319`, open the app |
| `pnpm seed:synthetic --data-dir <dir>` | Fill a data folder from the synthetic fixtures |

**Environment variables:** `PLANNER_DATA_DIR` (default `./data`), `PLANNER_RESOURCES_DIR` (default `../resources`), `PLANNER_PORT` (default `4319`), `PLANNER_AI` (`claude`, `fake` or `off`; default `claude`), `PLANNER_TIME_ZONE` and `PLANNER_NO_OPEN` (both described in the planner `CLAUDE.md`), and two for tests only: `PLANNER_FIXED_TODAY` and `PLANNER_TEST_ROUTES`.

**Routes.** Paths use the `{param}` syntax of `@hono/zod-openapi` (`/api/packs/{courseId}`), never `:param`. Each write route spreads `...guard(<resource>, "edit")` into `createRoute`; `routes.test.ts` fails any write route without it. Resources: packs, scheme, scheme import and lesson-count jobs use `scheme-of-work`; positions, plans, check-in, lesson notes, materials and the timetable image use `lesson-plans`. AI job start and cancel use `lesson-plans` on the route, and the review use case also checks the handler's own `resource` with `can()`.

**Reuse, do not redefine.** Domain: `bySlotOrder`, `versionOn`, `teachingBlocks`, `disruptionHitsSlot`, `lessonsHitBy`, `disruptionsFromEvents`, `possibleDisruptions`, `possibleTextsFor`, `lastDaysBeforeBreaks`, `auditSlots(...).lastLesson` (open slots only; the sequencer's last usable slot includes cover, so it needs its own one-liner with another name). Importers: `sha256Hex`, `parseLooseDate(text, academicYear)`, `ImportFinding`, `FindingKind`. API: `ApiError`, `createRouter`, `guard`, `schemas.ts` (`isoDate`, `period`, `slot`), `testConfig`, `migratedDb`, `fakeGateway`, `syntheticGateway` (extend them in `apps/api/src/test-support.ts`, never copy). Web: `call()`, the `InferResponseType` pattern in `api/queries.ts`, `groupColour`, `GroupBadge`, `components/ui/states.tsx`, `lib/dates.ts`.

**Migrations** are applied by sorted file name and the runner records the name. M1b reached `0007_todos.sql`. M2 uses `0008_ai.sql` (Task 2.9), `0009_scheme_plans.sql` (Task 2.12), `0010_ai_run_note.sql` (Task 2.14 fix) and `0011_lesson_notes.sql` (Task 2.17b). M2b uses `0012_assessment_rule.sql`. M2c uses `0013_extra_time.sql`. M3 needs no migration (its cover choices, homework and holds already live in `plan_decisions`, absences in `disruptions`, AI suggestions in `ai_items`); M4 uses `0014_unit_totals.sql` (Task 4.4) and `0015_hl_map.sql` (Task 4.5). The M4 fixes use `0016_revision_decisions.sql` (Task F.4) and `0017_course_end.sql` (Task F.5). M5 needs no migration (flex edits already live in `plan_decisions`). M5b uses `0018_log_half.sql` (Task B.1) and `0019_homework_reminders.sql` (Task B.4), `0020_content_folder_links.sql` and `0021_content_folder_links_many.sql` (Task B.6 and B.6b). M6 uses `0022_assessment_sittings.sql` (Task 6.4). Later milestones take the next free number. A task that adds Drizzle tables also updates the mirror comment at the top of `db/schema.ts`.

**Feature tags.** A scenario whose browser steps arrive in a later task is tagged `@engine @e2e @e2e-later`; the playwright config filters `@e2e and not @e2e-later`, so `pnpm e2e` stays green. The task that writes the browser steps removes `@e2e-later`.

**Test-first, every task.** Write the tests the task lists, run them, and see them fail for the reason given. Then implement. Then run them again. A test shown as a name with an empty body or a one-line comment is still a required test: write its assertions from the name, the comment and the task's rules. Where a value matters, the plan gives it.

**The finish line, every task.** `pnpm typecheck && pnpm lint && pnpm test` passes. If the task touched `apps/web` or `e2e/`, `pnpm e2e` passes too. Then one commit with the message the task gives. Tasks do not repeat these lines.

**Where tests live**

- Unit tests beside the code: `foo.ts` and `foo.test.ts`. Property tests: `foo.prop.test.ts`.
- Scenario tests: `features/NN-name.feature` is the Gherkin; the steps are `*.steps.test.ts` in the package that owns the behaviour, loaded with `loadFeature(featureFile("NN-name"))` and `describeFeature` from `@amiceli/vitest-cucumber`.
- Scenarios tagged `@e2e` also run in the browser through playwright-bdd, with steps in `e2e/steps/`.
- Golden tests on Gemma's real files are named `*.golden.test.ts`, start with `describe.skipIf(!resourcesAvailable())`, and so run on her Mac and skip in CI. They assert counts and dates only, and print no cell text.
- Every screen's e2e test ends with the axe helper `expectNoSeriousViolations(page)`.

**Identifiers**

| Thing | Form | Example |
|---|---|---|
| Course and plan | slug | `ial-business-u4`, `ib-business`, `igcse-business` |
| Scheme item | slug, stable across re-imports | `ch26`, `a-ch26`, `p-unit1-podcast` |
| Lesson | `${itemId}#${n}`, n from 1 | `ch26#2` |
| Spare lesson | `flex:${groupId}:${checkpointId}#${n}` | `flex:13 1:cp:a-ch26#1`, `flex:13 1:cp:revision#2` |
| Slot | `${groupId}\|${date}\|${period}` | `13 1\|2027-01-08\|6` |
| Checkpoint | `cp:${itemId}`, `cp:block:${blockId}`, `cp:exam:${code}` or `cp:revision` | `cp:a-ch26`, `cp:block:T1b`, `cp:exam:WBS14 01`, `cp:revision` |

Exam checkpoints use the exam's `code`, never its id: exam ids are random (`x:<uuid>`) and differ on every machine and after a re-seed.

**Web tasks.** A web task names the screen, what it shows, the states it must handle (loading, empty, error, AI unavailable) and its browser test. Component breakdown and visual detail are the builder's, inside spec section 12. Find elements in tests by role and accessible name, not by test id.

**Skills for teacher-side AI actions** (`.claude/skills/<id>/SKILL.md`). Follow superpowers:writing-skills: run the task once with a bare instruction and a synthetic input, note what is wrong with the output, then write the skill to fix exactly that, then run it again. The Zod schema in `packages/ai/src/skills/<id>.ts` is the source of truth; `schema.json` beside the `SKILL.md` is generated from it and a test fails when it is stale. Live runs are local only: `pnpm ai:try <skillId> <input.json>`.

**Milestone gate.** The last task of each milestone: the milestone's scenarios pass in the engine and, where tagged, in the browser; axe is clean on its screens; a pass through its scenarios with the `claude-in-chrome` skill saves screenshots to `docs/design/ai-teacher-planner/screens/mN-<screen>.png` (synthetic data only); diagrams and both `CLAUDE.md` files are true; the milestone is tagged `planner-mN`; the PR checklist is ticked.

## Shared contract

These names and shapes are used across tasks. The task that introduces each one is shown. Bodies are the implementer's.

### M1: calendar, timetable, slots

```ts
// dates.ts
export type IsoDate = string;                       // "YYYY-MM-DD"
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;    // ISO, Monday = 1
export function isIsoDate(s: string): boolean;
export function addDays(d: IsoDate, n: number): IsoDate;
export function weekdayOf(d: IsoDate): Weekday;
export function mondayOf(d: IsoDate): IsoDate;
export function daysBetween(a: IsoDate, b: IsoDate): number;   // b - a
export function eachDay(from: IsoDate, to: IsoDate): IsoDate[]; // inclusive

// calendar.ts
export type WeekLabel = "W1" | "W2";
export type YearGroup = 7 | 8 | 9 | 10 | 11 | 12 | 13;
export interface YearCells { events: string | null; communication: string | null; assessments: string | null; assessmentsALevel: string | null; assessmentsIb: string | null }
export interface CalendarRow { date: IsoDate; rawLabel: string | null; weekLabel: WeekLabel | null; afterSchool: string | null; datesOfImportance: string | null; secondaryEvent: string | null; byYear: Partial<Record<YearGroup, YearCells>>; hash: string }
export interface Term { id: "T1" | "T2" | "T3"; firstPupilDay: IsoDate; lastPupilDay: IsoDate }
export type DayKind = "pupil" | "weekend" | "outside-term" | "unlabelled" | "holiday";   // "holiday": labelled day marked official/school holiday (Task 1.14b)
export interface CalendarDay { date: IsoDate; weekLabel: WeekLabel | null; kind: DayKind; pupilDay: boolean; text: string | null }
export function toCalendarDays(rows: readonly CalendarRow[], terms: readonly Term[], corrections?: readonly LabelCorrection[]): CalendarDay[];   // corrections: M1b; CalendarDay gains labelSource
export interface LabelIssue { kind: "mixed-labels-in-week" | "labels-do-not-alternate"; weekOf: IsoDate; detail: string }
export function checkLabels(days: readonly CalendarDay[]): LabelIssue[];
export interface TeachingBlock { id: string; termId: Term["id"]; from: IsoDate; to: IsoDate }   // id "T1a", "T1b", ...
export function teachingBlocks(days: readonly CalendarDay[], terms: readonly Term[]): TeachingBlock[];
export interface Fortnight { w1: IsoDate | null; w2: IsoDate | null; breakBefore: boolean }       // Mondays
export function fortnights(days: readonly CalendarDay[]): Fortnight[];

// timetable.ts
export type Period = 1 | 2 | 3 | 4 | 5 | 6;
export type GroupId = string;
export type CourseId = string;
export interface TimetableEntry { week: WeekLabel; weekday: Weekday; period: Period; groupId: GroupId; room: string | null }
export interface DutyEntry { week: WeekLabel; weekday: Weekday; period: Period; label: string }
export interface TimetableVersion { id: string; validFrom: IsoDate; entries: TimetableEntry[]; duties: DutyEntry[] }
export interface Group { id: GroupId; yearGroup: YearGroup; programme: "IGCSE" | "IB" | "A level"; courseId: CourseId; track: "core" | "hl"; colour: string }
export const PERIOD_TIMES: Record<Period, { start: string; end: string }>;
export function validateTimetable(v: TimetableVersion, groups: readonly Group[]): string[];
export function lessonsPerFortnight(v: TimetableVersion): Record<GroupId, { W1: number; W2: number; total: number }>;

// slots.ts
export type SlotKey = string;
export type SlotStatus = "open" | "cancelled" | "cover";
export interface SlotReason { disruptionId: string; text: string; source: "calendar" | "teacher" }
export interface Slot { key: SlotKey; groupId: GroupId; date: IsoDate; period: Period; weekLabel: WeekLabel; room: string | null; status: SlotStatus; reasons: SlotReason[]; doubleWith: SlotKey | null }
export type DisruptionScope = { kind: "school" } | { kind: "year"; yearGroup: YearGroup } | { kind: "group"; groupId: GroupId } | { kind: "teacher" };
export interface Disruption { id: string; scope: DisruptionScope; from: IsoDate; to: IsoDate; periods: Period[] | null; effect: "cancelled" | "cover"; reason: string; source: "calendar" | "teacher" }
export function slotKey(groupId: GroupId, date: IsoDate, period: Period): SlotKey;
export function buildSlots(input: { days: readonly CalendarDay[]; timetables: readonly TimetableVersion[]; groups: readonly Group[]; disruptions: readonly Disruption[] }): Slot[];

// audit.ts, reminders.ts, permissions.ts: see Tasks 1.3, 1.5 and 1.13
// As built in M1: the API's AppDeps also carries `gateway: ResourceGateway` and `principal: Principal`; the board's
// `boardFor(fortnight, days, slots, timetables[])` returns BoardWeeks with `mixed` and `labels` (no single `label`);
// the seed lives at the `@planner/fixtures/seed` subpath. M1b adds corrections.ts, events.ts, exams.ts, breaks.ts.
```

### M2: scheme, lessons, plans

```ts
// provenance.ts (exists since M1b as a string union; Task 2.1 renames that union to Origin and adds the object)
export type Origin = "engine" | "ai" | "teacher" | "import";
export type ReviewState = "suggested" | "accepted" | "edited" | "rejected";
export interface Source { url: string; title: string | null; opened: boolean }
export interface Provenance { origin: Origin; ai: { runId: string; provider: string; model: string; skillId: string; at: string; sources: Source[]; review: ReviewState } | null }
// EventClassification.provenance is `Origin` (always "teacher": her confirmation). M3 keeps it; an AI suggestion is an `event-suggestion` row in ai_items with its own provenance.

// M2b adds `assessment-rule.ts` and `drafts.ts` (her rule, report keys, which of her assessments count, and the drafts); `AssessmentSpec` gains `forReport?: ReportKey` and `PlanInputs` gains `drafting: DraftingInputs | null`. See the M2b plan.

// M2c adds `extra-time.ts` and `spread.ts`. `FlexEdit` is keyed by slot. `PlanInputs` gains `spread` and `PlanSnapshot` gains `spread`. See the M2c plan.

// scheme.ts
export type ItemKind = "teaching" | "project" | "revision" | "buffer" | "assessment";
export interface AssessmentSpec { date: IsoDate | null; type: string; marks: number | null; durationMinutes: number | null; slotUse: "whole" | "in-lesson"; status: "planned" | "sat"; covers: string[] /* teaching item ids */; forReport?: ReportKey /* M2b */ }
export interface SowItem { id: string; courseId: CourseId; order: number; kind: ItemKind; title: string; lessons: number; track: "core" | "hl"; packRefs: string[]; prerequisites: string[]; prerequisitesProvenance?: Provenance /* M4: who set the prerequisites (AI map review or her); absent = hers or the import */; availableFrom: IsoDate | null /* used from M4 */; note: string | null; assessment: AssessmentSpec | null; provenance: Provenance }
export interface GroupOverride { groupId: GroupId; itemId: string; lessons: number }
// There is no course record in M1b: courses exist only as Group.courseId. Task 2.12 adds one:
export interface Course { id: CourseId; title: string; board: "IAL" | "IB" | "IGCSE"; revisionWeeks: number; endsOn?: IsoDate | null /* M4 fixes F.5, migration 0017: the day a course ends when it runs past this school year (IB: May of year 2); null/absent = ends with this year. `GET /api/scheme` totals carry continuesAfter = endsOn is after the calendar's last day; the engine never reads it */ }   // seeded from fixtures/courses.2026-27.json by firstRun, like groups; stored in 0009_scheme_plans.sql. `board` is the exam board; Group.programme stays as it is

// lessons.ts
export type LessonId = string;
export interface Lesson { id: LessonId; itemId: string; index: number; of: number; kind: Exclude<ItemKind, "assessment"> | "flex" }
export function expandLessons(items: readonly SowItem[], overrides: readonly GroupOverride[], groupId: GroupId, track: "core" | "hl"): Lesson[];

// plan.ts: decisions, facts and the snapshot
export type Pin =
  | { id: string; groupId: GroupId; lessonId: LessonId; kind: "slot"; slotKey: SlotKey }
  | { id: string; groupId: GroupId; lessonId: LessonId; kind: "not-after"; date: IsoDate };
export interface Merge { id: string; groupId: GroupId; first: LessonId; second: LessonId }
export interface Position { groupId: GroupId; nextLessonId: LessonId | null; doneItemIds: string[]; asOf: IsoDate }
export interface LessonLogEntry { seq: number /* the lesson_log row id, only grows; for one placement the highest seq wins, recordedOn plays no part; the engine and the board sort by it */; groupId: GroupId; lessonId: LessonId; slotKey: SlotKey | null; outcome: "taught" | "cover" | "skipped" | "half" | "homework" /* `skipped` is shown as "Not finished: teach it again", `half` as "Half done: carry on next lesson" (M5b B.1); both are history that is not delivered, and the lesson is placed again, the next one titled "(continued)" after a half */; recordedOn: IsoDate; note: string | null }
export interface CoverChoice { slotKey: SlotKey; choice: "keep" | "swap" | "lost"; swapLessonId: LessonId | null }   // used from M3
export interface HomeworkMode { groupId: GroupId; lessonId: LessonId }                                              // used from M3
export interface PaceHold { id: string; checkpointId: string; firstDeferredLessonId: LessonId }                     // used from M3
export interface FlexEdit { slotKey: SlotKey; title: string | null; purpose: "exam-practice" | "support" | "independent-study" | "revision" | null }   // "revision" is shown as "Revision and exam practice". Keyed by slot from M2c: the sequencer reserves an edited spare's slot and places `editedSpareId(slotKey)` = `flex:${slotKey}` on it
export type PlacementState = "planned" | "assumed" | "taught" | "cover" | "homework" | "skipped" | "half" | "declared";
export interface Placement { groupId: GroupId; lessonId: LessonId; slotKey: SlotKey | null; state: PlacementState; pinned: boolean; mergedInto: LessonId | null; viaCover: boolean }
export interface AssessmentPlacement { groupId: GroupId; itemId: string; slotKey: SlotKey; slotUse: "whole" | "in-lesson" }
export interface Checkpoint { id: string; kind: "assessment" | "block-end" | "revision" | "exam"; date: IsoDate; label: string; itemId: string | null; perGroupDate?: Record<GroupId, IsoDate> /* revision: each group's first revision slot date */ }
export interface Overflow { checkpointId: string | null /* null when the plan has no checkpoint */; groupId: GroupId; lessonIds: LessonId[] }
export type Conflict =
  | { kind: "assessment-no-slot"; groupId: GroupId; itemId: string; date: IsoDate /* the assessment's date; today for an undated one */ }
  | { kind: "position-unknown"; groupId: GroupId; lessonId: LessonId }   // her position names a lesson not in the scheme: nothing is planned for the group
  | { kind: "pin-lesson-unknown"; pinId: string; groupId: GroupId; lessonId: LessonId; slotKey: SlotKey | null }   // slotKey is null for a not-after pin
  | { kind: "pin-frozen"; pinId: string; groupId: GroupId; lessonId: LessonId; slotKey: SlotKey }   // a slot pin would move a lesson in the freeze horizon; it stays. Message: "This lesson is in the next two teaching days, so it stays where it is."
  | { kind: "anchor-frozen"; groupId: GroupId; itemId: string; date: IsoDate; slotKey: SlotKey }   // a dated assessment in the freeze horizon was re-dated to another slot; it stays on `slotKey`. Message: "This assessment is in the next two teaching days, so it stays where it is."
  | { kind: "pin-slot-unavailable"; pinId: string; groupId: GroupId; lessonId: LessonId; slotKey: SlotKey }
  | { kind: "swap-unavailable"; groupId: GroupId; lessonId: LessonId; slotKey: SlotKey }   // M3: the swap lesson is unknown, already taught or frozen; the cover slot falls back to keep
  | { kind: "homework-unavailable"; groupId: GroupId; lessonId: LessonId; reason: "unknown" | "frozen" }   // M3: homework on a lesson not in the scheme, or in today or the next teaching day (it stays where it is); on a lesson already behind her it is moot and not reported
  | { kind: "hold-lesson-unknown"; holdId: string; lessonId: LessonId }   // M3: a pace hold from a lesson no group has; nothing is held back. It names no group
  | { kind: "not-after-missed"; pinId: string; groupId: GroupId; lessonId: LessonId; date: IsoDate; plannedDate: IsoDate | null }
  | { kind: "hl-prerequisite"; groupId: GroupId; lessonId: LessonId; prerequisiteItemId: string; finishesOn: IsoDate | null };   // produced from M4 for slot pins and frozen HL lessons not eligible on their slot
export interface PlanSnapshot { courseId: CourseId; today: IsoDate; placements: Placement[]; assessments: AssessmentPlacement[]; checkpoints: Checkpoint[]; overflow: Overflow[]; absorbed: { groupId: GroupId; lessonId: LessonId; checkpointId: string }[]; conflicts: Conflict[] }
// absorbed: a buffer lesson dropped to make room, with its checkpoint. Once that checkpoint is before today the buffer is used up (spec 10.4): carryHistory carries it from `previous` into the new snapshot's `absorbed` and it is never planned again; one absorbed at a checkpoint still ahead can come back if the loss goes away (Task 2.12 fix round)
export interface PlanInputs { courseId: CourseId; today: IsoDate; groups: Group[]; slots: Slot[]; blocks: TeachingBlock[]; items: SowItem[]; overrides: GroupOverride[]; positions: Position[]; log: LessonLogEntry[]; pins: Pin[]; merges: Merge[]; coverChoices: CoverChoice[]; homework: HomeworkMode[]; holds: PaceHold[]; flexEdits: FlexEdit[]; previous: PlanSnapshot | null; exams: ExternalExam[] /* the plan's groups only; ExternalExam is from M1b exams.ts */; revisionWeeks: number }
// Task 2.3 adds `exams` and `revisionWeeks`; Task 2.12's loadPlanInputs fills them (revisionWeeks from Course).

// sequence.ts
export function sequence(inputs: PlanInputs): PlanSnapshot;

// pace.ts (Task 2.3): the pace line, called by `sequence` once per track
export interface StreamAssessment { kind: "assessment"; id: string /* the item id */; itemId: string }   // an undated whole-slot assessment uses a slot in the stream
export type StreamEntry = Lesson | StreamAssessment;
export interface WindowPlan { checkpoint: Checkpoint; perGroup: Record<GroupId, { slots: SlotKey[]; required: LessonId[]; broughtForward: LessonId[]; spare: number; short: LessonId[]; absorbed: LessonId[] /* buffer lessons dropped to make room */ }> }
export function planWindows(args: { groups: readonly Group[]; checkpoints: readonly Checkpoint[] /* sorted inside */; streams: Record<GroupId, readonly StreamEntry[]>; windowSlots: (groupId: GroupId, checkpoint: Checkpoint) => SlotKey[]; requiredBefore: (checkpoint: Checkpoint) => { items: Set<string>; deferred: Set<LessonId> } /* M3: a lesson is due when its item is due and it is not deferred by a PaceHold; nothing from the first deferred lesson on is brought forward into that window */; canonical: Lesson[]; itemOrder: readonly string[] /* the track's item ids in scheme order: items are ranked by their place in the scheme */ }): WindowPlan[];   // a short group is short alone: the run is computed from the groups that are not short (spec 10.6)
export function finalContentIndex(checkpoints: readonly Checkpoint[]): number;   // revision, else the first exam, else the last checkpoint: everything left is due there, later windows are spare only
export function byCheckpointOrder(a: Checkpoint, b: Checkpoint): number;          // date, then kind (assessment, block-end, revision, exam), then id

// revisions.ts
export interface PlanDiffEntry { groupId: GroupId; lessonId: LessonId; change: "moved" | "added" | "removed" | "state" | "correction" | "covers" | "cover-work"; from: SlotKey | null; to: SlotKey | null; fromState: PlacementState | null; toState: PlacementState | null; hitByDisruption: boolean; slotGone: boolean /* Task 2.17 fix: the old slot is not in `slots` at all; implies hitByDisruption */; draft?: { title: string; reason: string; replacedBy: string | null; covers?: { before: string[]; after: string[] } } /* M2b */; extra?: { n: number; of: number; reason: string } /* M2c */; cover?: "lost" | "swap" | "kept" /* M3: set only on a lesson that lost a slot with cover (hit by her absence, not a `cover-work` entry): "lost" (she marked it lost), "swap" (it made room for the lesson she swapped in) or "kept" (the class did it as cover work, but the plan moved it on all the same). Absent for a cancelled slot. A `cover-work` entry is a lesson that stays on its cover slot and never carries it */ }
export interface PlanDiff { entries: PlanDiffEntry[]; changedByGroup: Record<GroupId, number> }
export interface PlanMetrics { perGroup: Record<GroupId, { placed: number; extra: number /* M2c */; spare: number; revision: number; overflow: number; lastContentDate: IsoDate | null; officialExam: { code: string; date: IsoDate } | null }> }
export function sameExceptHistoryStates(a: PlanSnapshot, b: PlanSnapshot): boolean;   // via snapshotKey of a copy with history states normalised, except `skipped` and `half` (a skip or a half-done lesson is a change); Task 2.12's upToDate uses it
export function isUpToDate(args: { head: PlanSnapshot; fresh: PlanSnapshot /* sequence of today's inputs on top of head */; slots: readonly Slot[]; flexEdits: readonly FlexEdit[] }): boolean;   // Task 2.12: sameExceptHistoryStates(fresh, the head as of fresh.today: past planned lessons assumed, past spare lessons, assessments and checkpoints gone), and every head lesson or assessment from today still on a usable slot
export interface Proposal { planId: string; baseRevisionId: string | null; label: string; candidate: PlanSnapshot; diff: PlanDiff; before: PlanMetrics | null; after: PlanMetrics; conflicts: Conflict[] }
export function diffSnapshots(before: PlanSnapshot | null, after: PlanSnapshot, slots: readonly Slot[]): PlanDiff;
export function planMetrics(s: PlanSnapshot, slots: readonly Slot[]): PlanMetrics;
export function propose(args: { planId: string; baseRevisionId: string | null; head: PlanSnapshot | null; inputs: PlanInputs; label: string }): Proposal;

// pack.ts (types only; the Zod schema is in packages/importers/src/pack/schema.ts)
export interface PackUnit { id: string; code: string; title: string; inScope: boolean }
export interface SpecPoint { id: string; unitId: string; code: string; title: string; level: "core" | "hl-only"; page: number | null }
export interface PackChapter { id: string; unitId: string; number: string; title: string; specPointIds: string[]; hlOnly: boolean; page: number | null }
export interface CurriculumPack { schemaVersion: 1; courseId: CourseId; board: string; subject: string; version: string; units: PackUnit[]; specPoints: SpecPoint[]; chapters: PackChapter[]; source: { fileName: string; pages: number }; lockedAt: string | null; hash: string | null }
// importers: hashing is async (Web Crypto, through sha256Hex)
export function packHash(pack: CurriculumPack): Promise<string>;
export function lockPack(pack: CurriculumPack, now: Date): Promise<CurriculumPack>;
export function isLockedAndIntact(pack: CurriculumPack): Promise<boolean>;
// API, M4 fixes: GET /api/packs/{courseId} -> { draft, locked, review, unlockedChanges: boolean } (true when the draft differs from the locked pack by packHash); a unit may be ticked on a locked course only while unlockedChanges is true; POST .../lock replaces the locked pack. packIssues also refuses a chapter filed under a unit none of its linked points is in, and a chapter linked only to HL-only points with hlOnly false.
// API, M4 fixes (F.4): POST /api/plans/{courseId}/undo takes { baseRevisionId: string } (the head she sees). In one transaction it puts back the course's decision rows (pins, merges, homework, holds, cover choices) that the head's change replaced, then moves the head to its parent, and answers the plan status plus `restored: number` (decision rows put back; 0 for a plain re-plan, and the board's line names the choices only when it is above 0); facts (disruptions, calendar rows, the log) and school-wide rows (confirmed events, timetable, terms) stay (spec 10.8). What a change replaced is kept with its revision, once: plan_revisions.decisions (migration 0016) is JSON { [kind]: { before, after } }, '{}' for a plain accept, null on a revision stored before 0016. 409 nothing-to-undo (a first plan), stale-undo (the head is not baseRevisionId), decisions-changed (a restored row differs from what the change stored; `issues` names each, e.g. "pin 13 3 ch4#1"), undo-unknown (a pre-0016 revision labelled exactly "Plan decisions" or "Cover choices", or starting "Absent " or "Lessons cancelled ": frozen literals in undo-plan.ts, never derived from changeLabel). PlanRepo: insertHead(revision, courseId, decisions: RevisionDecisions); decisionsOf(revisionId): RevisionDecisions | null.

// fit.ts (Task 2.12; pure, runs `sequence`): the one rule for "does it fit"
export interface GroupFit { groupId: GroupId; lessonsLeft: number; slotsLeft: number; fits: boolean; over: number }
export function fitFor(inputs: PlanInputs): GroupFit[];
```

```ts
// API (apps/api), as built from M1: AppDeps = { config, db, now, gateway, principal, webDir? }; M2 adds `ai: AiProvider | null`
// (main.ts picks it from config.ai; test-support passes null unless a test gives a FakeAiProvider).
// Route factories take small context objects ({ repos, now }, { config, repos, gateway, now }), not AppDeps.
export function loadPlanInputs(repos: Repos, packs: PackStore, courseId: CourseId, today: IsoDate): PlanInputs;   // built on loadPlanning(repos); never calls buildSlots
// ResourceGateway.find(pattern: "calendar-workbook" | "timetable-image" | "planning-files"); "planning-files" returns allowlisted .xlsx and .docx under <ial|ibdp|igcse>/Planning/
// GET /api/placements?from&to returns { placements, assessments }; the web's PlacementView and AssessmentView are the InferResponseType of it (api/queries.ts)
// Web board: BoardOptions gains `cards?: ReadonlyMap<SlotKey, CardModel>` and BoardCell gains `card: CardModel | null` (Task 2.17)
```

### AI port (M2, `packages/ai/src/port.ts`)

```ts
export type SkillId = "planner-import-timetable" | "planner-build-curriculum-pack" | "planner-classify-calendar-events" | "planner-suggest-lesson-counts" | "planner-rank-extra-time" | "planner-hl-prerequisites" | "content-refresh-resource" | "content-cover-lesson" | "content-independent-task";
export interface AiTask<T> { skillId: SkillId; input: unknown; text: string | null; attachments: { path: string; mediaType: string }[]; schema: z.ZodType<T>; tools: ("WebSearch" | "WebFetch")[] }
export interface AiMeta { provider: string; model: string; skillId: SkillId; startedAt: string; durationMs: number; sources: Source[] }
export interface AiResult<T> { data: T; meta: AiMeta }
export type AiProgress = { kind: "started" } | { kind: "working"; note: string } | { kind: "done" } | { kind: "failed"; reason: string };
export interface AiProvider { id: string; available(): Promise<{ ok: true } | { ok: false; reason: string }>; run<T>(task: AiTask<T>, opts: { signal: AbortSignal; onProgress: (p: AiProgress) => void }): Promise<AiResult<T>> }
export class AiError extends Error { reason: "unavailable" | "signed-out" | "timeout" | "invalid-output" | "cancelled" | "failed" }
```

```ts
// apps/api (Task 2.9): jobs and item handlers take a context, not AppDeps
export interface JobContext { repos: Repos; ai: AiProvider | null; now: () => Date; config: Config }
export interface AiItem { id: string; runId: string; kind: string; target: string; courseId: CourseId | null; data: unknown; review: ReviewState; reviewedAt: string | null; sources: Source[] }
export interface ItemHandler { kind: string; resource: Resource; toItems(output: unknown, input: unknown): { target: string; courseId: CourseId | null; data: unknown }[]; apply(item: AiItem, ctx: JobContext, original: AiItem): Promise<void> }
export function startJob(ctx: JobContext, request: { skillId: SkillId; input: unknown; text: string | null; attachments: string[] }): AiRun;
// `AiItem.courseId` lets Task 2.19 leave out only the pending items of the course being exported.
// Task 2.14: a `lesson-count` item's data is `{ itemId, title, from, to, reason, tricky }` (`to` is the suggested count, 1 to 99; `from` is her number when asked, and accepting refuses with 409 if the scheme's count is no longer `from`).
// `ItemHandler.report?(output, input)` gives a counts-only sentence for the finished run's `note` (AiRun gains `note: string | null`, never a failure). Handlers are registered where the app is built (`registerLessonCountHandler()` in createApp).
```

### Later milestones

The engine functions added in M3 to M6 are defined in the task that introduces each, in that milestone's file: `strandedPlacements`, `eventCandidates`, `previewChange`, `parity`, `catchUpOptions`, `coreFinishOf` and `coreFinish` (M4), `diffCalendar` (M3); `hlStatus`, `eligibleAt`, `teachableAt`, `runway` (M4); `canMove`, `moveTargets`, `moveChange`, `outOfOrder`, `outOfOrderAhead` (Task 5.8a: lessons later in the scheme that a move makes come first; the move preview shows a sentence for each direction), `pinRefusal`, `mergeNext`, `monthCells`, `itemSpans`, `explainPlacement` (M5; signatures in the M5 plan's "Changed by the M5 pre-flight"); `coverage`, `coverageSummary`, `assessmentEntries`, `assessmentWarnings` (M6; as-built signatures are added here when each task lands). M6 changes to the contract, from the pre-flight of 6 Dec 2026: `parity` args gain `againstDepartment?: boolean` and `ParityReport` gains `against` (Task 6.2); `CheckInLesson.kind` gains `"assessment"` (Task 6.4).

M6, Task 6.3 (`packages/domain/src/coverage.ts`, as built): `coverage({ pack, items, head, log, slots, groups, overrides?, groupId, today, sittings, continuesAfter? }): SpecCoverage[]` (one row per spec point, pack order; throws for a group not in `groups`), `SpecCoverage { specPointId; code; title; unitId; level; state: CoverageState; linkedItems; deliveredItems; basis: TaughtBasis[]; assessedBy: { itemId; confirmed }[]; comingAssessment: { itemId; date } | null /* the first assessment or draft still to come (planned for the group read, on a slot today or later) that would assess the point */; flag: "taught-never-assessed" | null; readFrom: GroupId | null /* the group whose lessons are read: an HL group's core point reads the course's core group */; note: string | null /* "Taught in another year", "HL only (IB H)", "Not in your scheme" or, with continuesAfter, "Not in this year's scheme" */ }`, `AssessmentSitting { itemId; groupId; sat }` (empty until Task 6.4), `COVERAGE_STATES`, `coverageSummary(rows): Record<CoverageState, number> & { flagged }`, `coverageSentence(summary, courseEnds: IsoDate | null)` ("Taught 12, partly 3, not started 9, not in your scheme 1"; with the end of a course that runs past this year, "not in this year's scheme 1 (the course ends May 2028)"; "not linked to a chapter N" only when N > 0) `assessedSentence(title, confirmed)` and `comingSentence(title, date)` ("Assessment coming: 20 mark, 27 November"). Lessons are read through `itemSpans` (her log first, a past planned lesson assumed); `ItemSpan` gains `basis: TaughtBasis[]` (`"declared" | "assumed" | "logged" | "cover" | "homework"`, sorted, each once; cover = logged as cover or on a `viaCover` placement), and `views.ts` reuses `DELIVERED` from `history.ts`. An item is delivered when its delivered lessons equal the larger of its placed lessons and its count for the group (a lesson the plan could not place is not delivered). Linked items: the reading track's non-assessment items whose `packRefs` hold a chapter linking the point, without those set to 0 for the group read. Sat: her item with a sitting `sat: true` or status `sat` (confirmed), a `sat: false` sitting leaves it out, else its slot for the group before today, not cancelled since and not a lesson she logged as skipped or not finished (assumed); a draft logged or stored as taught (confirmed), skipped (out), else its slot passed in the same sense (assumed). The flag needs the point taught, nothing sat that covers it, and every item of the reading track that reaches the point's unit delivered; with `continuesAfter`, a unit with any point not in this year's scheme has not ended, so none of its points is flagged (fix round 1); and no assessment that would assess the point may still be to come (M6 gate, 6 Dec: an assessment not sat or missed does not hold the flag back). For an HL group's HL-only point, the core group's assessments and drafts (read for the core group) also count when what they cover shares a chapter (`packRefs`) with a linked HL item: her answer of 6 Dec, "IB S assessments count for IB H: the IB H content is included in the same assessment as an extra or a different question". `@planner/fixtures` gains `coverageWorld()` (`CoverageWorld`: paceWorld's year and Year 13 groups at `ch1#1` on 9 Nov, `syntheticScheme`, the synthetic pack). API: `GET /api/coverage/{courseId}?groupId=` (`guard("parity-and-coverage","view")`, `usecases/coverage.ts`) reads the head the board shows and the log and returns `{ courseId; groupId; revisionId; pack: { version; lockedAt; unlockedChanges }; note /* "Your pack changes are not locked yet; coverage uses the locked pack." or null */; units; rows /* SpecCoverage, each assessedBy entry and the comingAssessment with title and text */; summary; sentence; titles }`; 409 `pack-not-locked` "Review and lock the pack for this course first." with `link: "setup/courses/{courseId}/pack"` (the error body gains an optional `link`); 404 for an unknown course, a group of another course, or no plan; 422 without `groupId`. `GET /api/plans/{courseId}/spans` rows carry `basis` too.

M6, Task 6.4 (`packages/domain/src/assessments.ts`, as built; ADR-021): `coverage.ts` gains `SittingState` (`"planned" | "sat" | "assumed" | "not-sat" | "missed"`) and `sittingReader({ head, log, slots, sittings, today }): { hers(item, groupId); draft(d) }`, the one reading of "sat" that coverage, the calendar and the check-in share (a sitting row, else the lesson log for a draft; then `status: "sat"`; then the slot: before today, not cancelled since and its lesson not logged skipped or half is `assumed`, else `missed`; today or later, or no slot, `planned`); coverage counts `sat` (confirmed) and `assumed`. `AssessmentEntry { courseId; groupId; itemId /* her item id or the draft id */; origin: "scheme" | "rule"; title; type /* "Drafted from your rule" for a draft */; marks; durationMinutes; extraTimeMinutes /* withExtraTime, null when no length */; extraTimeWarning /* extraTimeWarning(duration) */; date /* the group's slot date, else her date */; scheduledDate /* her date in the scheme (the department's date), null for an undated one and a draft */; slotKey; slotUse; state: SittingState /* replaces the plan's status */; termId /* the term of date; null for one of hers with no date of its own */; planned /* false: the course has no plan, the entry is her date */; noSlot /* the engine's assessment-no-slot; never true for a placed one (M6 gate fix) */ }`, `assessmentEntries({ plans: { snapshot: PlanSnapshot | null; items; groups; log }[], slots, terms, sittings, today })` (one entry per assessment item of the group's track per group, then one per draft; a plan of `null` lists her dated items only; sorted by date, undated last, then group), `AssessmentWarning` as the plan's union, `assessmentWarnings({ entries, groups, terms, examEvents, today })` (groups with a plan only; an entry not sat or missed counts for nothing; same-week per group in a Monday-to-Friday week; in-exam-week on her date, a draft's slot date; too-few-in-term for terms not ended, a mock event of the group in the term counting one, T3 not checked for Years 11 and 13, an HL group counting its course's core group's entries too; no-date for one of hers with no date still planned; no-slot from `noSlot`; a same-week or exam-week warning about a week already over is not given, a no-slot warning stays until she acts (fix round 1), and is given only while the entry is still `planned` (none once she has answered; M6 gate fix); sorted by date (a term's first pupil day; no-date last), then group), `ExamEvent { groupIds; from; to; text; category: "mock-exams" | "external-exam"; countsFor /* the groups whose term it counts for as a mock: a teacher-scope cancellation only for the groups whose year or board its wording names (fix round 1), none for an external exam */ }` and `examEventsOf({ disruptions, groups, exams })` (cancellations whose `presortOf(reason)` is mock-exams, where "mock" is now a whole word for exams only, not "Mock interviews", or external-exam, for the groups their scope hits, one per wording, dates and groups; each `ExternalExam` as "{title} ({code})" on its day; a cover absence is not one). M6 gate fix: `sequence` no longer reports `assessment-no-slot` for a dated assessment behind her that it carries from the previous plan as history (it has its slot), so a plan stays up to date after an assessment's day whether or not it is marked sat; the web Assessments table shows the weeks from the current term (and any earlier week still waiting for an answer), runs of two or more empty weeks in one line (`weekRows`, `emptyWords`), and "Show the whole year". M6 gate fix (her 11D plan): `lessons.ts` gains `undatedBehind(items, positions, groups, overrides?)`: one of her undated assessments of the group's own track (never another track's) is behind a group's position when she has already taught a lesson after it in the scheme (her next lesson is a later item's second lesson or more, or an item lies between that the group teaches: its own track, lessons for it > 0, never a buffer; review fix), every lesson is behind her, or she marked it done; one right before her next lesson with nothing taught since stays the next thing to do (M2). `sequence` never places it; `sittingReader` takes `behind` and reads it as `assumed` (her answer first); `coverage` and `assessmentEntries` take the positions (optional); the check-in asks about it with `slotKey: ""` and `date` = her position's `asOf`; the PUT and the web Sat box accept it (no date, but assumed), and a changed answer later (an undated entry is refused only while `planned`; review fix); the calendar card says "No date: before your position"; the web check-in names no period for it. `ruleSwitchable("IGCSE")` is true (defaults as IAL, stored off). Migration `0022_assessment_sittings.sql`; `Repos.sittings: SittingRepo { list(courseId?); set(courseId, itemId, groupId, sat, recordedOn) }`. API: `GET /api/assessments` (`guard("assessment-calendar","view")`, `usecases/assessment-calendar.ts`) reads each course's `freshOnHead` and returns `{ courses: { courseId; title; board; groupIds; hasPlan; revisionId; upToDate; note /* "No plan yet" */ }[]; entries; warnings; examEvents; reportWindows; parentsEvenings }`; `PUT /api/assessments/{courseId}/{itemId}/groups/{groupId}` `{ sat }` (`"edit"`) stores a sitting and returns it; 404 unknown course, a group not the course's, or an item that is not one of her assessments for that group; 409 `not-sat-yet` when the entry's date is today or later or null. `GET /api/coverage` reads the stored sittings. The check-in's `CheckInLesson.kind` gains `"assessment"` (`lessonId` = her item id): her assessments on the fresh plan whose state is `assumed` or `missed` (a `missed` row carries `missed: true` and is left out of the week's one-click "Confirm {group}", answered alone; fix round 1); "taught" stores sat, "skipped" not sat, any other outcome or a note is refused (422); the web check-in asks "{title}: did this assessment happen?" with "Sat" and "Not sat".

M5, Task 5.1 (`packages/domain/src/moves.ts`, as built): `canMove({ head, slots, today, groupId, lessonId })`, `moveTargets({ head, slots, today, groupId, lessonId, exams?, titleOf? }): MoveTarget[]` (`MoveTarget { slotKey; date; period; holds: LessonId | null /* the head's lesson there (a merged pair's first), else an assessment's item id or a draft id */; allowed; reason: string | null }`; the lesson's own slot says "This lesson is here already."), `moveChange({ courseId, groupId, lessonId, toSlotKey, pins }): PlanChange` (pin `move:${groupId}:${lessonId}` and `removePinIds` for the lesson's other slot pins; a spare lesson: `moveSpare: { lessonId, to }` since the Task 5.4 fix round, the server moving her edit), `outOfOrder(candidate, slots, items, groupId, lessonId): LessonId[]`, `pinRefusal({ head, slots, today, pin, replacing, exams?, titleOf? }): string | null` (the lesson as `canMove` checks it when the head places it, the slot as `moveTargets` does; a slot holding a lesson she pinned is free only when `replacing`, the pins the change names by id or in `removePinIds`, holds that pin), `changePinConflicts(pinIds, conflicts)` (the `pin-slot-unavailable`, `pin-frozen` and `pin-lesson-unknown` conflicts naming those pins) and `pinConflictReason(conflict)`. `exams` (the plan's) gives "After the official exam"; `titleOf` names a pinned lesson in "You put {title} here. Unpin it first." (the API: "Markets 2 of 4"). The `decisions` change gains `flexEdits?: FlexEdit[]` and `removeFlexEdits?: SlotKey[]` (title at most 60 characters; a slot of another course's group is 422 `group-not-in-course`); Task 5.4 adds `removeHomework` and the `not-a-spare` check. API: `decisionsFor` keeps one slot pin per slot and per lesson for every caller (a stored slot pin under another id on the same slot or for the same lesson is dropped); `POST /api/changes/preview` answers 422 `move-not-allowed` with the reason when `pinRefusal` refuses a new slot pin of a `decisions` change on the course's head; `POST /api/changes/apply` answers 409 `pin-unavailable`, in both modes and storing nothing, for the same pins or when the plan sequenced on the head with the change stored has a pin conflict naming a pin of the change. The web's change preview turns off both ways to record when a proposal has such a conflict (`changeFlowOf(..., pinIds)`, `blocked`). The HL helper's `FortnightLesson` gains `chosenPinIds` (every slot pin on that slot, sorted); `chosen` is any slot pin there; "Back to the planned topic" removes those ids, and a choice sends them as `removePinIds`.

M5, Task 5.4 (`packages/domain/src/card-actions.ts`, as built): `mergeNext({ head, slots, today, items, overrides, groupId, lessonId, titleOf? }): { ok: true; second: LessonId } | { ok: false; reason: string }` (the group's next lesson in scheme order, extras left out; both must pass `canMove` and be neither a spare, an extra, a buffer lesson, pinned nor merged; a refusal about the next lesson names it: "The next lesson, {title}, cannot be merged with it. …"), `homeworkRefusal({ head, slots, today, groupId, lessonId }): string | null` (`canMove`, not a spare or an extra, not pinned, not one of a merged pair), `spareEditRefusal(head, slotKey): string | null` (`NOT_A_SPARE` when the head has no spare lesson on the slot, `REVISION_BLOCK` for one of the revision block), `unreservedEdits(edits, fresh): FlexEdit[]` (her edits with no spare lesson on their slot in `fresh`), and the changes `mergeChange` (id `merge:${groupId}:${first}`), `splitChange` (every stored merge of the group holding one of the card's lessons), `homeworkChange`, `inClassChange` (`removeHomework`), `unpinChange` (the group's slot pins of the card's lessons; not-after pins stay) and `spareEditChange` (a blank title is null, at most `SPARE_TITLE_LIMIT` = 60 characters). `moves.ts` gains `spareTargetRefusal({ head, slots, today, slotKey, exams?, titleOf? })` (a spare lesson's move target checked as `moveTargets` checks a spare's targets), `spareMoveRefusal({ head, slots, today, lessonId, to, exams?, titleOf? })` and `placementRefusalFor({ head, slots, today, groupId, lessonId })`. `plan.ts` gains `SPARE_PURPOSES` (the four purposes, which the route schemas use) and `SparePurpose`. The `decisions` change gains `removeHomework?: HomeworkMode[]` and `moveSpare?: { lessonId: LessonId; to: SlotKey }` (a spare lesson's move: the server checks that the head places that spare, outside the revision block, else 422 `not-a-spare`, and moves her edit, title and purpose, from the spare's slot to `to`); each edit in `flexEdits` is always a rename of the spare on its slot, and `removeFlexEdits` only removes edits. API: `decisionsFor` refuses 422 `not-a-spare` a renaming edit whose slot has no spare lesson in the head (or one of the revision block), and 422 `invalid-merges` (with an issue per merge) a merge `mergeIssues(repos, courseId, merges, kept)` refuses; `mergeIssues` replaces `saveMerges` (deleted: it had no caller), and a new merge may not share a lesson with a stored one that stays; an extra lesson counts as the group's when its chapter is. `decisionRefusalOf` (was `pinRefusalOf`) also refuses a spare lesson's move (`spareMoveRefusal`: the spare frozen or behind her, its own slot, or a target `spareTargetRefusal` refuses) and a merge or homework the change adds whose lesson the head places behind her or inside the freeze horizon (`placementRefusalFor`, the placement part of `canMove`; any kind of lesson passes, so a catch-up may condense two extras): 422 `move-not-allowed` at preview, 409 `pin-unavailable` at apply. The change preview never shows raw lesson ids: each plan's diff says "Loading the lesson names..." and recording is off until the course's scheme has loaded. A rename or purpose is a previewed change ("No lesson moves.", then "Record and apply"), never a direct save: her edit reserves its slot (ADR-018). `GET /api/plans/{courseId}/pins` (`guard("lesson-plans","view")`, `usecases/pins.ts`; 404 for an unknown course or one with no plan) reads `freshOnHead` and returns `{ problems: PinRow[] /* pins with a pin conflict, then those with not-after-missed */; edits: { slotKey; groupId; date; period; title; purpose }[] /* her edits that reserve nothing */; pins: PinRow[] /* the rest, by date */; homework: { groupId; lessonId; title }[] }`, `PinRow { id; kind: "slot" | "not-after"; groupId; lessonId; title /* "Prices 1 of 2" */; slotKey: SlotKey | null; date /* the slot's, or the finish-by date */; period: number | null; fromHelper /* hl-slot:… */; conflict: Conflict | null }`. Web: `lessonActions(card, where, { move, lost, change? })` lists Move to…, then "Merge with the next lesson" (or "Split merged lessons" on a merged pair), "Set as homework", "Unpin" (pinned only), "Rename or set a purpose" (spare lessons only, instead of merge and homework), then A lesson was lost…; the change dialog (`LessonChangeDialog`, `SpareLessonEditor`) and the board's "Pinned lessons" panel (`PinsPanel`: "Remove this pin", "Remove" for an edit "Not in the plan any more", "Unpin", "Teach it in class" for her homework) preview each change and offer "Record and apply" only.

M5, Task 5.6 (`packages/domain/src/explain.ts`, as built): `explainPlacement({ snapshot, inputs, groupId, lessonId, slotKey? }): Explanation` (`Explanation { rule: PlacementRule; sentence: string; inputs: { label; value }[] }`; `PLACEMENT_RULES` lists the rules: the plan's eleven plus `extra`, `revision`, `edited-spare`, `hl-spare`, `hl-in-progress`, `homework`, `declared`, and `unknown` for a placement of a kind it does not know, which tests assert never appears). It reads only the snapshot, today's inputs and the slots, never `sequence` or `planWindows`. Order: a merged second, declared, homework, cover ("You will be absent. The class will do this lesson as cover work." from today on, the plan's past-tense sentence before today) or swapped-in (her `swap` choice on the slot), history (not planned, or a slot before today), pinned, frozen (from today to `freezeHorizonEnd`), then by kind: a spare lesson she edited (`flex:${slotKey}`), the revision block, an HL group's spare (the course has one core and one HL group), a window spare: with nothing of the group's scheme after it, "Everything in the scheme of work is already planned, so this is a spare lesson."; else, when the group has more lessons than the tightest group of its track before the checkpoint (N > M), `SPARE_EXPLANATION` plus "{group} has N lessons before {the assessment on 27 November | the holiday on 22 December | the revision block on … | the official exam on …}; the group with the fewest has M."; else "This is a spare lesson: everything the scheme needs before {checkpoint} is already planned." (the counts being each track group's usable slots from the plan's day between the previous checkpoint and this one, the revision block and whole-slot assessments left out), an extra (`extraWhy`), an HL lesson (`hl-in-progress` after its item's first lesson, else `hl-eligible` naming the core group), brought forward (the lesson's item is after, in scheme order, the item of the first assessment still ahead of it for the group), else scheme order for one of her lessons and `unknown` for anything else. An assessment the group sits is `assessment-anchor` (dated) or `scheme-order`. `inputs` are always "Date" (with the calendar's week label "(from the school calendar)"), "Timetable" (group, period, room, double, status) and "Scheme of work" ("Prices, lesson 1 of 2: topic 4 of 8 in your scheme of work"). A lesson the snapshot does not place throws `NOT_IN_THE_PLAN`. `SPARE_EXPLANATION`, `REVISION_EXPLANATION` and `extraWhy` moved from the web's `plan-words.ts` to the domain (re-exported there). API: `GET /api/plans/{courseId}/explain?groupId&lessonId&slotKey?` (`guard("lesson-plans","view")`, `usecases/explain.ts`) reads the head the board shows and returns `{ explanation, state /* shownState, as the board */, specPoints: { code; title }[] /* specPointsFor on the locked pack */, log: { outcome; recordedOn; slotKey; note }[], notes: LessonNoteView | null /* null for a spare lesson */ }`; 404 for an unknown course, no plan, a group of another course or a lesson the plan does not place. M5b, Task B.3: `GET /api/lesson-notes/all` (`guard("lesson-plans","view")`) returns `{ items: LessonNoteView[] }`, every lesson that has a plan or files, in one read; the web's `useLessonNotesAll` feeds `LessonGlance` (the first lines of the plan with "Show all", file names as download links) on each Day view card and on the one board card opened in place (`LessonExpansion` context in the board: a click or Enter on a card's title toggles it, one at a time; the title button keeps its name "Open {words}" and gains `aria-expanded`). Web: `LessonDrawer` (a modal `<dialog>` at the side; `OpenLessonDrawer` context; "More…" in an opened card, or "Open the lesson", the menu's first item, the only way in for a spare, and in the Day view the title still opens it) shows where and when, her plan and files (`LessonNotes`, via `DrawerFacts`'s `plan` slot), `WhyPopover` ("Why is this here?"), the specification points with codes, the history, the actions, and the provenance popover for an AI item, and lists `lessonActions(card)` as buttons (an action closes the drawer and opens its dialog, returning to the card). Escape closes a panel inside the drawer first, then the drawer, and the focus goes back to the card. Without the drawer (Today, a picture) a card's title is not a button.

M5b, Task B.4 (homework reminders, as built; `packages/domain/src/homework.ts`): `Homework { id; courseId; groupId; lessonId; setInSlotKey /* the card she set it on */; text /* at most HOMEWORK_TEXT_LIMIT = 200, homeworkTextIssue */; due: { kind: "next-lesson" } | { kind: "date"; date }; checkedAt: string | null; createdAt }`, stored in `homework` (migration `0019_homework_reminders.sql`, `HomeworkRepo`); never sent to a model, not in the exports, not a plan change (no preview, no revision). `resolveHomework({ homework, placements /* the head as the board shows it, her logged outcomes first */, slots, today }): HomeworkReminder[]` gives one reminder per homework: `setIn` (the lesson's placement on `setInSlotKey`, else, when the lesson moved, its last placement; for a spare lesson, whose id changes on a re-plan, `setInSlotKey` itself; null when the plan does not place the lesson), `checkIn` (the group's first open slot with no lesson under cover on it, on a later day than `setIn` for `next-lesson`, on or after the date for a date; null when none) and `status` (`upcoming`, `due`, `overdue`, `no-lesson`, `checked`); `homeworkToCheck` keeps due, overdue and no-lesson, oldest due first. It follows the lesson: a move puts the lesson elsewhere on the next head and `checkIn` moves with it; homework set on the "(continued)" card of a half-done lesson, or on a lesson taught again after "Not finished", is checked after that card. API (`routes/homework.ts`): `GET /api/homework` (`guard("lesson-plans","view")`) returns `{ items: HomeworkView[] }` (the row plus `setIn`, `checkIn`, `status`); `POST /api/homework` `{ groupId, lessonId, slotKey, text, due }` (edit; the course is the group's; spare lessons are allowed; 422 for an empty or long text, an id that is not a lesson's, a slot that is not one of the group's in the timetable `not-a-slot`, a wrong date; 404 for an unknown group); `PATCH /api/homework/{id}` `{ checked: boolean }` (edit; "Checked" stores the time, "Not checked yet" clears it); `DELETE /api/homework/{id}` (edit). Web: the query key is `["board", "homework"]`, so a plan change refreshes it; `lessonActions` gains `add-homework` ("Add homework for after this lesson", listed with its reason on a lesson replaced with homework or a declared one) and the M3 action is relabelled "Replace this lesson with homework"; `AddHomeworkDialog` (`OpenAddHomework` context) saves it; `HomeworkCheck` ("Check homework: {group}, {text}" and "Checked") draws at the top of the lesson she checks it in (`HomeworkAtSlot` context, `homeworkByCheckSlot`) and in Today's "Check homework" section; the drawer's `DrawerHomework` lists what was set on that card (by the resolved `setIn` slot) and what is checked in it, with "Checked" / "Not checked yet" and Remove.

M5b, Task B.6 (her topic PowerPoints, as built): `ResourceGateway.presentations(): Promise<PresentationFile[]>` (`PresentationFile { path; size; modifiedAt }`; every file `contentPresentation(segments)` accepts, `allowlist.ts`: a `.pptx`, `.ppt`, `.key` or `.pdf` directly inside the `PP` folder of `<board>/1. Content/<…>/<topic>/` (never in a folder below `PP`), not a `~$` or `._` file, the topic folder starting with `topicNumber` (one or two digits, maybe `.` and one or two more, or the first of a range `NN-NN`; Unicode-aware end, never a year, a date, a third level or a number run into a word), every folder between `1. Content` and the topic passing `isShownPathSegment` (every word a 1–2 digit number, `Y13`-style year, or one of `FOLDER_WORDS`), on the allowlist, at its requested and its real path; walked only through `list`). `subTopicCode(name)` is the dotted code a name starts with ("4.1"; a plain "26" is none). `apps/api/src/usecases/content-folder.ts`: `buildIndex(presentations): ContentFolder[]` (only what `contentPresentation` accepts); `ContentFolder { id; path; board; label /* below 1. Content, " / " */; code; number /* topicNumber */; files: ContentFile[] }`, ids are a SHA-256 prefix of the path (24 hex) so the browser never gets a path; `createContentIndex(gateway)` keeps the index 30 s. A chapter's files: the folder she linked to it, else the folders whose code equals `subTopicCode(chapter.number)` on the course's board folder (`IAL` → `ial`, `IB` → `ibdp`, `IGCSE` → `igcse`). Links: `content_folder_links (course_id, chapter_id, folder_path, linked_at)`, one per chapter (migration `0020_content_folder_links.sql`, `ContentFolderLinkRepo`). `ALLOWLIST`'s PP entry is `{ial,ibdp,igcse}/1. Content/**/PP/*` (files directly in PP only, for `read` and `list` too; `isAllowedSegments` and `leadsToAllowed` also refuse any path that goes through a PP folder before its parent, so nothing below a subfolder of PP is allowed, not even another PP, Planning or Exam Practice folder; `FOLDER_WORDS` holds only the course, year and unit words and the subject words her folders use), and Open re-checks `contentPresentation` before `gateway.read`. Routes: `GET /api/content-folder/lessons` (`lesson-plans` view) → `{ items: { groupId; itemId; files: { id; name; size; modifiedAt }[] }[] }` (an item's files are its `packRefs` chapters' files; a lesson `item#n` or `x:item#n` shows them, a spare none); `GET /api/content-folder/files/{id}` (Open: `gateway.read`, attachment with the content type by extension, nosniff, no-store; 404 for anything not in the index or refused by the gateway); `GET /api/content-folder/courses/{courseId}` → `{ courseId; pack: "locked" | "none"; folders: { id; label; code }[]; chapters: { id; number; title; matchedBy: "number" | "link" | null; matchedFolderIds; linkedFolderId; linkMissing; files; suggestedFolderId /* for a chapter with no link and no folder by code: the one plain-numbered folder of the board whose number is the chapter's ("26 …" for 26), or, when there are several, the one under a folder named for the course title's unit ("Unit 4"); never linked until she accepts */ }[] }`; `POST /api/content-folder/courses/{courseId}/suggestions/accept` (`lesson-plans` edit) `{ chapterIds: string[] }` → the same view, each chapter linked to its suggestion worked out again on the server (422 and nothing stored when one has none); `PUT /api/content-folder/courses/{courseId}/links` (`lesson-plans` edit) `{ chapterId; folderId: string | null }` → the same view (404 unknown chapter or folder, 409 no locked pack, 422 another board's folder). Not a plan change; never sent to a model, never in the exports.

M5b, Task B.6b (IAL chapters whose PowerPoints did not link), changing the B.6 contract above: `topicNumber` also takes the number after a single `C`, or `Ch`/`Chapter` with at most one space, any letter case ("C27 …" is 27; "A27", "Cara 27", "C 27" are nothing; the number rule after it is unchanged). `isChapterFolderPresentation(segments)` (`allowlist.ts`, exported with `CHAPTER_FOLDER_FILE = /^(?![~.]).+\.(pptx|ppt|key)$/i`): a `.pptx`, `.ppt` or `.key` directly inside a folder starting with `topicNumber` under `<board>/1. Content/`, every folder between passing `isShownPathSegment`, no PP folder on its path. It is the one code rule of the allowlist: `isAllowedSegments` = no denied folder, not through PP, and (an `ALLOWLIST` pattern or `isChapterFolderPresentation`), so `read`, `list` and `presentations()` take those files too; `contentPresentation` returns them with the folder holding them as `topic`. A PDF or Word file beside them, or a file in any other subfolder of a chapter folder, stays refused. Links: migration `0021_content_folder_links_many.sql` makes the key `(course_id, chapter_id, folder_path)` (rows kept); `ContentFolderLinkRepo.set` replaces every link of the chapter, `add` adds one (idempotent), `remove` clears them all. The course view's chapters carry `linkedFolderIds: string[]` and `suggestedFolderIds: string[]` (both sorted by label) instead of `linkedFolderId` and `suggestedFolderId`: the suggestions are the board's plain-numbered folders with the chapter's number (one alone; several narrowed to those under the course title's unit, none if none is; all of them for a title with no unit), less those linked, offered while every folder she linked is one of them and none has gone. `POST …/suggestions/accept` takes `{ chapterIds: string[]; folderId?: string }`: all suggestions of each chapter, or (with one chapter) that one folder; 422 and nothing stored if a chapter has none or the folder is not one; each accepted folder is `add`ed. `PUT …/links` sets the chapter's only folder (or clears with null). Setup shows each suggestion with its own Accept, "Accept both" for two, "Linked: …" and an "N linked folders" option when a chapter has several.

M6 gate, after Task B.6b (her IAL and IGCSE chapters that still did not link): `ALLOWLIST`'s presentations entry is `{ial,ibdp,igcse}/1. Content/**/{PP,PPs}/*`, and `isPresentationFolder(name)` ("pp" or "pps", folded) replaces every literal PP check (`throughPp`, `contentPresentation`, `isChapterFolderPresentation`). `topicNumbers(name): string[]` gives the one number of `topicNumber` or two, for "35-36", "23 & 24" or "23 and 24" (the second 1–2 digits; a year, date or word after the joiner leaves the name with no number; a dotted code keeps only its own); `ContentFolder.numbers` holds them and suggestions match any of them. Denied folder names: `hasDeniedFolder(segments, "file" | "dir")` replaces `segments.some(isDeniedFolderName)` in `isAllowedSegments`, `leadsToAllowed` and `list`; it exempts one name, `isAssessmentOfChapterTitle` (after its review: the whole folded name is the chapter number with its optional C/Ch/Chapter mark, one space, "assessment of", one space, then single-spaced words each in `FOLDER_WORDS` or `ASSESSMENT_OF_TITLE_WORDS` = a, an, the, as, country, market, production, location), and only at the chapter-folder place of `<board>/1. Content` (the folder holding PP/PPs, or holding a PowerPoint directly, or that directory itself) with every folder between `1. Content` and it passing `isShownPathSegment`. `topicNumbers` also refuses a month name (full or short) after the number or numbers, and a dotted code before "&"/"and". `isDeniedFolderName` itself is unchanged.

`GET /api/parity/{courseId}` (Task 3.4, guard `parity-and-coverage` view) returns `{ revisionId: string | null; upToDate: boolean; reports: ParityReport[] }`: the reports are counted on the plan sequenced from today's inputs on top of the head, `upToDate` false means they include lessons not yet re-planned, and `revisionId` is null when there is no plan.

M3 as built. `ChangePreview` (`packages/domain/src/reflow.ts`): `{ proposals: Proposal[]` (one per plan the change re-plans), `affected: AffectedLesson[]` (head lessons on the slots it hits, each with `kind: "lesson" | "draft"`), `teacherLedLost: Record<GroupId, number>` (teacher-led lessons missed in the candidate minus the head, groups with no change left out), `corrections: number` (= `logChanges.length`), `logChanges: CorrectionEntry[]` (the lesson-log entries it would write for past lessons, each carrying `CHANGE_LOG_NOTE`) `}`.

`GET /api/parity/{courseId}/options?groupId=&checkpointId=` returns `{ revisionId, options }`: the catch-up options for one group at one checkpoint, read from the plan sequenced from today's inputs on top of the head; each option that changes something carries its proposal and `candidateKey`, and choosing it is `POST /api/changes/apply`. No plan: no options. The parity response also carries `positions: GroupPosition[]` (one per group of a report, in group order): `{ groupId, nextLessonId, itemTitle, lessonName, slotKey, delivered }`, where the next lesson is a lesson or an extra, never a spare lesson, and is null when none is left.

`GET /api/hl/{courseId}` (Task 4.6, guard `lesson-plans` view; `apps/api/src/usecases/hl-helper.ts`, `HlHelperView`) reads `freshOnHead(inputs, head)` and returns `{ revisionId: string; upToDate: boolean; coreGroupId: GroupId; hlGroupId: GroupId; titles: Record<string, string> /* every item's title */; statuses: HlStatus[] /* hlStatus on today */; now: { slot: Slot; teachable: Teachable[] } | null /* the HL group's next usable lesson from today */; runway: Runway | null /* null when no fortnight is left */; nextFortnight: { slot: Slot; lessonId: LessonId | null; title: string; spare: boolean; alternatives: (Teachable & { pinLessonId: LessonId | null })[] /* teachableAt */; notReady: (NotReady & { pinLessonId: LessonId | null })[] /* notReadyAt */ }[]; topics: { itemId: string; title: string; lastLessonId: LessonId | null; finishBy: IsoDate | null }[]; paper3: { itemId: string; title: string; date: IsoDate | null; slotsBefore: number | null } | null; conflicts: (Extract<Conflict, { kind: "hl-prerequisite" }> & { slotKey: SlotKey | null; instead: Teachable[] })[] }`. `pinLessonId` is the item's first lesson neither delivered nor slot-pinned under another pin id. The screen's pins are `hl-slot:${slotKey}` (one per slot) and `hl-finish:${groupId}:${itemId}` (a not-after pin on `lastLessonId`), sent as a `decisions` change through `POST /api/changes/preview|apply`. 404 for an unknown course or one without exactly one core and one HL group ("This course has no HL group, so there is nothing for the HL helper to show."); 409 "Make a plan for this course first." without a plan.

M4 as built (additions to the contract above). Domain: `PlanSnapshot.reportMatch?: ReportMatch` (`plan.ts`; which report each of her assessments counts for, per group, with an `inputs` key of plan-reading fields only; carried from the head while the key is unchanged, so an accepted plan stays up to date when nothing changed, and `snapshotKey` ignores it). `itemInProgress({ behind, slot, midItem, hasLeft }): string | null` (`hl.ts`; the item of the latest HL lesson before the slot among history and frozen rows, or her mid-item position, while it has lessons left; pins never count). `coreFinishOf(placements, slots, coreGroupId, items, overrides?)` and `coreFinish(snapshot, slots, coreGroupId, items, overrides?)`; `hlStatus` and `eligibleAt` take the same optional trailing `overrides` (the core group's `GroupOverride` counts). `teachableAt(args & { slotKey }): Teachable[]` and `notReadyAt` (`hl-helper.ts`; `args` is `{ items, snapshot, slots, coreGroupId, hlGroupId, overrides? }`), `runway(args & { fortnight }): Runway` (`{ fortnight, hlSlots, eligibleLessons, enough }`), `nextFortnight(all: Fortnight[], today): Fortnight | null` (the first whose first Monday is after today), `slotsBeforeAssessment(snapshot, slots, hlGroupId, itemId, from): number | null`. `planHlSet` (`hl-sequence.ts`) fills the HL group by eligibility when a course has exactly one core and one HL group. Importers: `packToItems(pack, courseId, unitOrder, hlUnitOrder)` (`packages/importers/src/pack/to-items.ts`). AI: `class OutputRefused extends Error { constructor(readonly sentence: string) }` exported from `ai-jobs.ts`; a handler's `toItems` may throw it and the run fails with that sentence and no items (used when a split does not add up). Unit totals are stored per track: the core total under the unit id and the HL-only total under `<unitId>:hl` in `unit_totals`. Migrations: `0014_unit_totals.sql`, `0015_hl_map.sql` (`hl_map_locks`). Reset states: `m4-ib-pack`, `m4-hl-map`, `m4-ib` (see the Browser tests row above). Extra-time spread and the assessment rule stay IAL-only in M4. Decisions: ADR-020.

## Scenario map

| # | Scenario | Feature file | Engine steps in | Browser |
|---|---|---|---|---|
| 1 | Cycle from the calendar | `01-cycle-from-calendar` | Task 1.3 | Task 1.11 |
| 2 | Two-day week | `02-two-day-week` | Task 1.3 | |
| 3 | One-day week | `03-one-day-week` | Task 1.3 | |
| 4 | Staff days | `04-staff-days` | Task 1.3 | |
| 5 | Schedule from my documents | `05-schedule-from-documents` | Task 2.3 (domain, `paceWorld`) and Task 2.13 (`apps/api`, full year) | Task 2.21 (`e2e/steps/schedule.steps.ts`, on the seeded `m2-planned` course) |
| 6 | The worked example | `06-worked-example` | Task 3.4 | Task 3.9 (done) |
| 7 | Absence | `07-absence` | Task 3.3 | Task 3.7 (done) |
| 8 | Undo | `08-undo` | Task 2.5 | Task 2.17 |
| 9 | Pins survive | `09-pins-survive` | Task 5.1 | Task 5.2 |
| 10 | HL prerequisites | `10-hl-prerequisites` | Tasks 4.2 and 4.3 | Task 4.6 (done) |
| 11 | Coverage | `11-coverage` | Task 6.3 | Task 6.5 |
| 12 | Resource refresher | `12-resource-refresher` | Task 7.4 | Task 7.7 |
| 13 | AI is marked and reviewed | `13-ai-marked-reviewed` | Task 2.19 | Task 5.7 |
| 14 | The allowlist holds | `14-allowlist` | Task 1.7 | |
| 15 | Report reminder | `15-report-reminder` | Task 1.5 | Task 1.12 |
| 16 | Re-import | `16-reimport` | Task 3.6 | Task 3.8 (done) |

M1b feature files (`features/m1b-*.feature`, each also run in the browser by `pnpm e2e`, with axe checks in both themes):

| Feature file | What it proves |
|---|---|
| `m1b-cancelled` | "Lessons were cancelled": photo day takes one lesson, removing it puts the lesson back, an empty range is refused, typed text is shown as text |
| `m1b-corrections` | Her corrections: day off confirmed from the import report, undo, week label corrected, notes outside the year folded away |
| `m1b-events` | Calendar events: nothing is cancelled until she confirms, the Year 13 mock week, study leave lasting to the end of the year, undo |
| `m1b-exams-audit` | The audit groups lost lessons by reason, lists last lessons and official exams, study leave moves the last lesson; Setup lists, adds and removes exams |
| `m1b-board` | Board class filter, one-week view, the last day before the holiday marked on the board and on Today |
| `m1b-todos` | To-do notes on Today: for today or the week, undone notes carry over, removal, typed text never run |

M2 feature files (`features/m2-*.feature`, each also run in the browser by `pnpm e2e`, with axe checks in both themes):

| Feature file | What it proves |
|---|---|
| `m2-pack-review` | A pack with an unmapped point cannot be locked, checked units persist, every point shows its page, AI reasons and doubts are marked until the lock, keyboard use |
| `m2-scheme` | Totals follow edits at once, importing the planning sheet is a preview, a count suggestion is a difference she can reject, "does not fit" is said, keyboard reordering, revision weeks |
| `m2-plan` | Positions lead to a proposal, a stale proposal is refused, spare lessons are explained, a cancelled slot waits for her answer, accepting from Today, undo then a new change, a slot gone from the timetable is never silent |
| `m2-checkin` | One click confirms a group's week, a skipped lesson offers a new plan, weeks away, the two halves of a double, a refused save keeps what she typed |
| `m2-ai-marking` | Suggestions are marked by icon and outline, provenance popover, layered Escape, accept and edit change the mark, the legend, progress and cancel, AI unavailable or signed out |
| `m2-timetable-image` | A picture becomes a suggested grid beside hers; accept replaces, reject leaves hers; a non-picture is refused |
| `m2-lesson-notes` | A plan and files for a lesson persist, the paper clip on the board, bad and oversized files are refused, a removed lesson keeps its notes |

M2b feature files (`features/m2b-*.feature`; the last two also run in the browser by `pnpm e2e`):

| Feature file | What it proves |
|---|---|
| `m2b-her-year` | Her real Year 13 case (engine only): her own assessments cover every report, so nothing is drafted |
| `m2b-assessment-rule` | A report with no assessment of hers gets one in each group's own lesson, "Not this time" drafts nothing, "Make it mine" keeps the same three lessons |
| `m2b-rule-screens` | The rule card and the drafts on the scheme screen, saving the rule, Draft it again, a group with no position, a draft in the proposal and on the board, spare lessons say Exam practice |

M2c feature files (`features/m2c-*.feature`; the second also runs in the browser by `pnpm e2e`):

| Feature file | What it proves |
|---|---|
| `m2c-her-year` | Her Unit 4 case with synthetic numbers (engine only): spare lessons go to her list by priority and her buffer stays; a bigger buffer takes the lowest priority first |
| `m2c-extra-time-screens` | Claude drafts the list and she locks it, her own chapter and the spread off, a new draft above the locked list, keyboard changes while saving, and an extra lesson in the proposal and on the board |

Write each feature file with the wording of spec section 17, in the task that first needs it.

## Go-live data

Gemma described where each group is on 23 Nov 2026 (spec appendix D). Each course's gate task enters those positions in Setup with her, on her real data, after the automated checks pass. They are never hard-coded and never put in a fixture.
