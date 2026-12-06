import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { openDatabase } from "./connection.ts";
import { migrate } from "./migrate.ts";

const realDir = path.join(import.meta.dirname, "migrations");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "planner-mig-"));
const tables = (db: ReturnType<typeof openDatabase>) =>
  (
    db.prepare("select name from sqlite_master where type = 'table'").all() as {
      name: string;
    }[]
  )
    .map((r) => r.name)
    .sort();

test("migrating an empty database creates the tables and records the version", () => {
  const db = openDatabase(":memory:");
  const r = migrate(db, { migrationsDir: realDir, beforeMigrating: () => {} });
  expect(r.applied).toEqual([
    "0001_calendar_timetable",
    "0002_report_raw_text",
    "0003_disruptions",
    "0004_calendar_corrections",
    "0005_event_classifications",
    "0006_external_exams",
    "0007_todos",
    "0008_ai",
    "0009_scheme_plans",
    "0010_ai_run_note",
    "0011_lesson_notes",
    "0012_assessment_rule",
    "0013_extra_time",
    "0014_unit_totals",
    "0015_hl_map",
    "0016_revision_decisions",
    "0017_course_end",
    "0018_log_half",
    "0019_homework_reminders",
    "0020_content_folder_links",
    "0021_content_folder_links_many",
    "0022_assessment_sittings",
    "0023_plan_redo",
  ]);
  expect(tables(db)).toEqual(
    expect.arrayContaining([
      "calendar_imports",
      "calendar_rows",
      "assessment_rule_choices",
      "assessment_rules",
      "draft_skips",
      "disruptions",
      "extra_time_lists",
      "extra_time_settings",
      "groups",
      "lesson_materials",
      "lesson_notes",
      "parents_evenings",
      "report_windows",
      "schema_migrations",
      "settings",
      "terms",
      "timetable_versions",
      "unit_totals",
      "hl_map_locks",
      "homework",
      "content_folder_links",
      "assessment_sittings",
    ]),
  );
  expect(db.prepare("select version from schema_migrations").all()).toEqual([
    { version: "0001_calendar_timetable" },
    { version: "0002_report_raw_text" },
    { version: "0003_disruptions" },
    { version: "0004_calendar_corrections" },
    { version: "0005_event_classifications" },
    { version: "0006_external_exams" },
    { version: "0007_todos" },
    { version: "0008_ai" },
    { version: "0009_scheme_plans" },
    { version: "0010_ai_run_note" },
    { version: "0011_lesson_notes" },
    { version: "0012_assessment_rule" },
    { version: "0013_extra_time" },
    { version: "0014_unit_totals" },
    { version: "0015_hl_map" },
    { version: "0016_revision_decisions" },
    { version: "0017_course_end" },
    { version: "0018_log_half" },
    { version: "0019_homework_reminders" },
    { version: "0020_content_folder_links" },
    { version: "0021_content_folder_links_many" },
    { version: "0022_assessment_sittings" },
    { version: "0023_plan_redo" },
  ]);
});

test("migrating twice applies nothing the second time", () => {
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: realDir, beforeMigrating: () => {} });
  const second = migrate(db, {
    migrationsDir: realDir,
    beforeMigrating: () => {},
  });
  expect(second.applied).toEqual([]);
});

test("an existing database is backed up before a new migration runs", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "0001_a.sql"), "create table a (x integer);");
  const db = openDatabase(":memory:");
  const calls: string[] = [];
  migrate(db, {
    migrationsDir: dir,
    beforeMigrating: () => calls.push("backup"),
  });
  expect(calls).toEqual([]); // empty database: nothing to protect
  fs.writeFileSync(path.join(dir, "0002_b.sql"), "create table b (x integer);");
  const r = migrate(db, {
    migrationsDir: dir,
    beforeMigrating: () => {
      calls.push("backup");
      expect(tables(db)).not.toContain("b"); // before the SQL runs
    },
  });
  expect(calls).toEqual(["backup"]);
  expect(r.applied).toEqual(["0002_b"]);
});

test("a failing migration leaves the database as it was", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "0001_a.sql"), "create table a (x integer);");
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: dir, beforeMigrating: () => {} });
  fs.writeFileSync(
    path.join(dir, "0002_bad.sql"),
    "create table b (x integer); this is not sql;",
  );
  expect(() =>
    migrate(db, { migrationsDir: dir, beforeMigrating: () => {} }),
  ).toThrow();
  expect(tables(db)).not.toContain("b");
  expect(db.prepare("select version from schema_migrations").all()).toEqual([
    { version: "0001_a" },
  ]);
});

test("the migration drops a flex edit stored without a slot and keeps one with a slot", () => {
  const upTo12 = tmp();
  for (const f of fs.readdirSync(realDir).filter((n) => n < "0013"))
    fs.copyFileSync(path.join(realDir, f), path.join(upTo12, f));
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: upTo12, beforeMigrating: () => {} });
  db.prepare(
    "insert into courses (id, title, board, revision_weeks) values ('c', 'C', 'IAL', 2)",
  ).run();
  const put = db.prepare(
    "insert into plan_decisions (course_id, kind, key, data) values ('c', ?, ?, ?)",
  );
  put.run(
    "flex-edit",
    "flex:13 1:x#1",
    JSON.stringify({ flexId: "flex:13 1:x#1", title: "old" }),
  );
  put.run(
    "flex-edit",
    "13 1|2026-11-09|5",
    JSON.stringify({ slotKey: "13 1|2026-11-09|5", title: "mine" }),
  );
  put.run("pin", "p1", JSON.stringify({ id: "p1" }));
  const second = migrate(db, {
    migrationsDir: realDir,
    beforeMigrating: () => {},
  });
  expect(second.applied).toEqual([
    "0013_extra_time",
    "0014_unit_totals",
    "0015_hl_map",
    "0016_revision_decisions",
    "0017_course_end",
    "0018_log_half",
    "0019_homework_reminders",
    "0020_content_folder_links",
    "0021_content_folder_links_many",
    "0022_assessment_sittings",
    "0023_plan_redo",
  ]);
  expect(
    db.prepare("select kind, key from plan_decisions order by kind, key").all(),
  ).toEqual([
    { kind: "flex-edit", key: "13 1|2026-11-09|5" },
    { kind: "pin", key: "p1" },
  ]);
});

test("0016: a revision stored before it keeps its snapshot and has no record of the decisions it replaced", () => {
  const upTo15 = tmp();
  for (const f of fs.readdirSync(realDir).filter((n) => n < "0016"))
    fs.copyFileSync(path.join(realDir, f), path.join(upTo15, f));
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: upTo15, beforeMigrating: () => {} });
  db.prepare(
    "insert into courses (id, title, board, revision_weeks) values ('c', 'C', 'IAL', 2)",
  ).run();
  db.prepare(
    "insert into plans (id, course_id, head_id) values ('c', 'c', 'r1')",
  ).run();
  db.prepare(
    "insert into plan_revisions (id, plan_id, parent_id, label, created_at, snapshot) values ('r1', 'c', null, 'First plan', 't', '{}')",
  ).run();
  expect(
    migrate(db, { migrationsDir: realDir, beforeMigrating: () => {} }).applied,
  ).toEqual([
    "0016_revision_decisions",
    "0017_course_end",
    "0018_log_half",
    "0019_homework_reminders",
    "0020_content_folder_links",
    "0021_content_folder_links_many",
    "0022_assessment_sittings",
    "0023_plan_redo",
  ]);
  expect(
    db.prepare("select id, snapshot, decisions from plan_revisions").all(),
  ).toEqual([{ id: "r1", snapshot: "{}", decisions: null }]);
});

test("0018: the lesson log keeps its rows and ids and now takes 'half'", () => {
  const upTo17 = tmp();
  for (const f of fs.readdirSync(realDir).filter((n) => n < "0018"))
    fs.copyFileSync(path.join(realDir, f), path.join(upTo17, f));
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: upTo17, beforeMigrating: () => {} });
  const put = db.prepare(
    "insert into lesson_log (group_id, lesson_id, slot_key, outcome, recorded_on, note) values (?, ?, ?, ?, ?, ?)",
  );
  put.run("13 1", "c1#1", "13 1|2026-11-09|5", "skipped", "2026-11-16", null);
  expect(() =>
    put.run("13 1", "c1#2", null, "half", "2026-11-16", null),
  ).toThrow();
  expect(
    migrate(db, { migrationsDir: realDir, beforeMigrating: () => {} }).applied,
  ).toEqual([
    "0018_log_half",
    "0019_homework_reminders",
    "0020_content_folder_links",
    "0021_content_folder_links_many",
    "0022_assessment_sittings",
    "0023_plan_redo",
  ]);
  put.run("13 1", "c1#2", null, "half", "2026-11-16", "ran out of time");
  expect(
    db
      .prepare("select id, lesson_id, outcome from lesson_log order by id")
      .all(),
  ).toEqual([
    { id: 1, lesson_id: "c1#1", outcome: "skipped" },
    { id: 2, lesson_id: "c1#2", outcome: "half" },
  ]);
});

test("0021: her links keep their rows, and a chapter can now have two folders", () => {
  const upTo20 = tmp();
  for (const f of fs.readdirSync(realDir).filter((n) => n < "0021"))
    fs.copyFileSync(path.join(realDir, f), path.join(upTo20, f));
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: upTo20, beforeMigrating: () => {} });
  const put = db.prepare(
    "insert into content_folder_links (course_id, chapter_id, folder_path, linked_at) values (?, ?, ?, ?)",
  );
  put.run("c", "ch27", "ial/1. Content/27 A", "t1");
  put.run("c", "ch28", "ial/1. Content/28 A", "t2");
  expect(() => put.run("c", "ch27", "ial/1. Content/C27 B", "t3")).toThrow();
  expect(
    migrate(db, { migrationsDir: realDir, beforeMigrating: () => {} }).applied,
  ).toEqual([
    "0021_content_folder_links_many",
    "0022_assessment_sittings",
    "0023_plan_redo",
  ]);
  put.run("c", "ch27", "ial/1. Content/C27 B", "t3");
  expect(() => put.run("c", "ch27", "ial/1. Content/C27 B", "t4")).toThrow();
  expect(
    db
      .prepare(
        "select chapter_id, folder_path, linked_at from content_folder_links order by chapter_id, folder_path",
      )
      .all(),
  ).toEqual([
    { chapter_id: "ch27", folder_path: "ial/1. Content/27 A", linked_at: "t1" },
    {
      chapter_id: "ch27",
      folder_path: "ial/1. Content/C27 B",
      linked_at: "t3",
    },
    { chapter_id: "ch28", folder_path: "ial/1. Content/28 A", linked_at: "t2" },
  ]);
});

test("0022: a sitting is one answer per course, assessment and group: sat or not", () => {
  const db = openDatabase(":memory:");
  migrate(db, { migrationsDir: realDir, beforeMigrating: () => {} });
  const put = db.prepare(
    "insert into assessment_sittings (course_id, item_id, group_id, sat, recorded_on) values (?, ?, ?, ?, ?)",
  );
  put.run("c", "a-ch2", "13 1", 1, "2026-11-30");
  put.run("c", "a-ch2", "13 3", 0, "2026-11-30");
  expect(() => put.run("c", "a-ch2", "13 1", 0, "2026-12-01")).toThrow();
  expect(() => put.run("c", "a-ch3", "13 1", 2, "2026-12-01")).toThrow();
  expect(
    db
      .prepare(
        "select item_id, group_id, sat from assessment_sittings order by group_id",
      )
      .all(),
  ).toEqual([
    { item_id: "a-ch2", group_id: "13 1", sat: 1 },
    { item_id: "a-ch2", group_id: "13 3", sat: 0 },
  ]);
});
