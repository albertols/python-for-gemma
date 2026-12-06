import fs from "node:fs";
import { TEACHER_PRINCIPAL } from "@planner/domain";
import ExcelJS from "exceljs";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../app.ts";
import type { AiItem } from "../repos/ports.ts";
import { seededRepos, syntheticGateway, testConfig } from "../test-support.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** The m2-planned world (a plan accepted as of 26 Oct) with today fixed, and a way to add AI items. */
async function world(today = "2026-11-25") {
  const s = await seededRepos("m2-planned");
  dirs.push(s.dataDir);
  const app = await createApp({
    ai: null,
    config: { ...testConfig, fixedToday: today, dataDir: s.dataDir },
    db: s.db,
    now: () => new Date("2026-11-24T10:00:00Z"),
    gateway: await syntheticGateway(),
    principal: TEACHER_PRINCIPAL,
  });
  const suggest = (
    id: string,
    courseId: string | null,
    review: AiItem["review"] = "suggested",
  ) => {
    if (!s.repos.ai.getRun("run-1"))
      s.repos.ai.insertRun({
        id: "run-1",
        skillId: "planner-suggest-lesson-counts",
        status: "done",
        startedAt: "2026-11-24T09:00:00.000Z",
        durationMs: 10,
        provider: "fake",
        model: "fake",
        failure: null,
        note: null,
      });
    s.repos.ai.insertItem({
      id,
      runId: "run-1",
      kind: "lesson-count",
      target: "ch1",
      courseId,
      data: {},
      review,
      reviewedAt: null,
      sources: [],
    });
  };
  return { ...s, app, suggest };
}
type World = Awaited<ReturnType<typeof world>>;

const fortnightEnd = async (w: World, w1: string) => {
  const list = (await (
    await w.app.request("/api/fortnights")
  ).json()) as Json[];
  const f = list.find((x) => (x.w1 ?? x.w2) === w1);
  const last = f.w2 ?? f.w1;
  const d = new Date(`${last}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};
const w1Of = async (w: World, containing = "2026-11-23") => {
  const list = (await (
    await w.app.request("/api/fortnights")
  ).json()) as Json[];
  const f = list.find((x) => x.w1 === containing || x.w2 === containing);
  return (f.w1 ?? f.w2) as string;
};
const xlsx = async (w: World, w1: string) => {
  const res = await w.app.request(`/api/export/fortnight.xlsx?w1=${w1}`);
  const bytes = new Uint8Array(await res.clone().arrayBuffer());
  return { res, bytes };
};
const sheetsOf = async (bytes: Uint8Array) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return wb;
};
const cellTexts = (ws: ExcelJS.Worksheet) => {
  const out: string[] = [];
  ws.eachRow((row, r) => {
    if (r > 1 && r <= 7)
      row.eachCell((cell, c) => {
        if (c > 1) out.push(String(cell.value));
      });
  });
  return out;
};

test("the Excel route sends the fortnight as a workbook with the lessons the plan has, in her timetable's shape", async () => {
  const w = await world();
  const w1 = await w1Of(w);
  const { res, bytes } = await xlsx(w, w1);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe(
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  expect(res.headers.get("content-disposition")).toBe(
    `attachment; filename="fortnight-${w1}.xlsx"`,
  );
  expect(res.headers.get("x-planner-warning")).toBeNull();
  const wb = await sheetsOf(bytes);
  expect(wb.worksheets.map((s) => s.name)).toEqual(["Week 1", "Week 2"]);
  const texts = wb.worksheets.flatMap(cellTexts);
  // the same lessons the board shows for those days, with "(n of m)"
  const placed = (await (
    await w.app.request(
      `/api/placements?from=${w1}&to=${await fortnightEnd(w, w1)}`,
    )
  ).json()) as Json;
  expect(placed.placements.length).toBeGreaterThan(5);
  for (const p of placed.placements as Json[]) {
    // an unedited spare lesson is "Exam practice" in the file, whatever the board's button says
    const label =
      p.purposeFrom === "rule"
        ? "Exam practice"
        : p.of && p.of > 1
          ? `${p.title} (${p.index} of ${p.of})`
          : p.title;
    expect(
      texts.some((t) => t.startsWith(`${p.groupId}\n`) && t.includes(label)),
    ).toBe(true);
  }
});

test("the export shows the board's states: a past planned lesson is assumed, her log entry wins", async () => {
  const w = await world("2026-11-25");
  const w1 = await w1Of(w);
  const placed = (await (
    await w.app.request(`/api/placements?from=${w1}&to=2026-11-24`)
  ).json()) as Json;
  const first = (placed.placements as Json[]).find(
    (p) => p.state === "assumed",
  );
  if (!first) throw new Error("no past planned lesson to check");
  expect(
    (await sheetsOf((await xlsx(w, w1)).bytes)).worksheets
      .flatMap(cellTexts)
      .some(
        (t) => t.includes(first.title) && t.includes("Assumed, not confirmed"),
      ),
  ).toBe(true);
  // she says it was cover: the log entry wins
  const logged = await w.app.request("/api/checkin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      entries: [
        {
          groupId: first.groupId,
          lessonId: first.lessonId,
          outcome: "cover",
          note: null,
        },
      ],
    }),
  });
  expect(logged.status).toBe(200);
  const texts = (await sheetsOf((await xlsx(w, w1)).bytes)).worksheets.flatMap(
    cellTexts,
  );
  const cell = texts.find(
    (t) => t.startsWith(`${first.groupId}\n`) && t.includes(first.title),
  );
  expect(cell).toMatch(/\nCover$/);
  expect(cell).not.toContain("Assumed");
});

test("the export route sets the warning header when something was left out", async () => {
  const w = await world();
  const w1 = await w1Of(w);
  w.suggest("a", "ial-business-u4");
  w.suggest("b", "ial-business-u4");
  w.suggest("c", "ial-business-u4", "accepted"); // reviewed: not counted
  const { res, bytes } = await xlsx(w, w1);
  const warning =
    "2 AI suggestions were left out because you have not reviewed them.";
  expect(res.headers.get("x-planner-warning")).toBe(warning);
  // and in the file's own metadata
  expect((await sheetsOf(bytes)).description).toBe(warning);
});

test("an item awaiting review for another course is not left out of this course's export", async () => {
  const w = await world();
  const w1 = await w1Of(w);
  w.suggest("other", "ib-business");
  w.suggest("none", null);
  const { res } = await xlsx(w, w1);
  expect(res.headers.get("x-planner-warning")).toBeNull();
  w.suggest("mine", "ial-business-u4");
  expect((await xlsx(w, w1)).res.headers.get("x-planner-warning")).toBe(
    "1 AI suggestion was left out because you have not reviewed it.",
  );
});

test("a fortnight that does not exist is a 404 in the API's own shape", async () => {
  const w = await world();
  const res = await w.app.request("/api/export/fortnight.xlsx?w1=2026-11-24");
  expect(res.status).toBe(404);
  expect(((await res.json()) as Json).error.code).toBe("not-found");
  expect(
    (await w.app.request("/api/export/fortnight.xlsx?w1=nonsense")).status,
  ).toBe(422);
});

test("the Teams route sends the group's week as text, with the warning in the header and in the body", async () => {
  const w = await world();
  w.suggest("a", "ial-business-u4");
  const res = await w.app.request(
    "/api/export/teams?groupId=13%201&weekOf=2026-11-23",
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as Json;
  expect(body.warning).toBe(
    "1 AI suggestion was left out because you have not reviewed it.",
  );
  expect(res.headers.get("x-planner-warning")).toBe(body.warning);
  const lines = (body.text as string).split("\n");
  expect(lines[0]).toBe("13 1: week of 23 November");
  expect(lines.length).toBeGreaterThan(2);
  for (const l of lines.slice(1))
    expect(l).toMatch(/^(Mon|Tue|Wed|Thu|Fri) \d+ Nov P[1-6]: .+/);
  // the board's own lessons for that group and week are the ones listed
  const placed = (await (
    await w.app.request("/api/placements?from=2026-11-23&to=2026-11-29")
  ).json()) as Json;
  const board = [...placed.placements, ...placed.assessments] as Json[];
  expect(lines.length - 1).toBe(
    board.filter((p) => p.groupId === "13 1").length,
  );
});

test("the Teams route does not warn about another course's suggestions, and refuses a group that does not exist", async () => {
  const w = await world();
  w.suggest("other", "ib-business");
  const ok = await w.app.request(
    "/api/export/teams?groupId=13%201&weekOf=2026-11-23",
  );
  expect(((await ok.json()) as Json).warning).toBeNull();
  const bad = await w.app.request(
    "/api/export/teams?groupId=99%209&weekOf=2026-11-23",
  );
  expect(bad.status).toBe(404);
});

test("a title that looks like a formula reaches the workbook as text", async () => {
  const w = await world();
  const w1 = await w1Of(w);
  const placed = (await (
    await w.app.request(
      `/api/placements?from=${w1}&to=${await fortnightEnd(w, w1)}`,
    )
  ).json()) as Json;
  const shown = (placed.placements as Json[]).find((p) => p.itemId !== null);
  const items = w.repos.scheme.items("ial-business-u4");
  w.repos.scheme.replace(
    "ial-business-u4",
    items.map((i) =>
      i.id === shown.itemId
        ? { ...i, title: '=HYPERLINK("http://example.invalid","x")' }
        : i,
    ),
    w.repos.scheme.overrides("ial-business-u4"),
  );
  const wb = await sheetsOf((await xlsx(w, w1)).bytes);
  let formulas = 0;
  let found = 0;
  for (const ws of wb.worksheets)
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.type === ExcelJS.ValueType.Formula) formulas++;
        if (String(cell.value).includes("=HYPERLINK")) found++;
      }),
    );
  expect(found).toBeGreaterThan(0);
  expect(formulas).toBe(0);
});

test("the merged cells are exactly the timetable's doubles, and every board lesson is in its cell exactly once", async () => {
  const w = await world();
  const w1 = await w1Of(w);
  const end = await fortnightEnd(w, w1);
  const fortnight = (
    (await (await w.app.request("/api/fortnights")).json()) as Json[]
  ).find((f) => (f.w1 ?? f.w2) === w1);
  const placed = (await (
    await w.app.request(`/api/placements?from=${w1}&to=${end}`)
  ).json()) as Json;
  const slots = (await (
    await w.app.request(`/api/slots?from=${w1}&to=${end}`)
  ).json()) as Json[];
  const wb = await sheetsOf((await xlsx(w, w1)).bytes);
  const board = [...placed.placements, ...placed.assessments] as Json[];
  expect(board.length).toBeGreaterThan(10);

  // where a lesson lives in the workbook: sheet, column (Mon = B) and row (P1 = 2)
  const monday = (d: string) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  };
  const sheetOf = (d: string) =>
    monday(d) === fortnight.w1 ? "Week 1" : "Week 2";
  const colOf = (d: string) =>
    "BCDEF"[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7] as string;
  const has = (g: string, d: string, p: number) =>
    board.some((b) => b.groupId === g && b.date === d && b.period === p);

  // the timetable's doubles that have a lesson in both halves: first period, odd
  const expected = new Set<string>();
  for (const s of slots)
    if (
      s.doubleWith &&
      s.period % 2 === 1 &&
      has(s.groupId, s.date, s.period) &&
      has(s.groupId, s.date, s.period + 1)
    )
      expected.add(
        `${sheetOf(s.date)}!${colOf(s.date)}${s.period + 1}:${colOf(s.date)}${s.period + 2}`,
      );
  expect(expected.size).toBeGreaterThan(0);
  const actual = new Set(
    wb.worksheets.flatMap((ws) =>
      ws.model.merges.map((m) => `${ws.name}!${m}`),
    ),
  );
  expect([...actual].sort()).toEqual([...expected].sort());

  // every lesson is in its own cell, once (a double's two halves share the merged cell)
  const label = (p: Json) =>
    p.purposeFrom === "rule"
      ? "Exam practice"
      : p.of && p.of > 1
        ? `${p.title} (${p.index} of ${p.of})`
        : p.title;
  const wanted = new Map<string, number>();
  for (const p of board) {
    const first =
      slots.find(
        (s) =>
          s.groupId === p.groupId && s.date === p.date && s.period === p.period,
      )?.doubleWith &&
      p.period % 2 === 0 &&
      has(p.groupId, p.date, p.period - 1)
        ? p.period - 1
        : p.period;
    const key = `${sheetOf(p.date)}!${colOf(p.date)}${first + 1}\u0000${label(p)}`;
    wanted.set(key, (wanted.get(key) ?? 0) + 1);
  }
  for (const [key, times] of wanted) {
    const [address = "", title = ""] = key.split("\u0000");
    const [sheet = "", cell = ""] = address.split("!");
    const value = String(wb.getWorksheet(sheet)?.getCell(cell).value);
    expect(value.split("\n").filter((l) => l === title)).toHaveLength(times);
  }
});

test("an assessment that is in the past shows as assumed, like the board's past lessons", async () => {
  const w = await world("2026-11-30");
  const w1 = await w1Of(w);
  const placed = (await (
    await w.app.request(
      `/api/placements?from=${w1}&to=${await fortnightEnd(w, w1)}`,
    )
  ).json()) as Json;
  const past = (placed.assessments as Json[]).find(
    (a) => a.date < "2026-11-30",
  );
  if (!past) throw new Error("no past assessment");
  const texts = (await sheetsOf((await xlsx(w, w1)).bytes)).worksheets.flatMap(
    cellTexts,
  );
  const cell = texts.find(
    (t) => t.startsWith(`${past.groupId}\n`) && t.includes(past.title),
  );
  expect(cell).toContain("Assumed, not confirmed");
});

test("both exports call a lesson of the revision block Revision and exam practice, and another unedited spare lesson Exam practice", async () => {
  const w = await world();
  const first = (
    w.repos.plans.head("ial-business-u4")?.snapshot.placements ?? []
  )
    .filter((p) => p.groupId === "13 1" && p.purpose === "revision")
    .map((p) => (p.slotKey ?? "").split("|")[1] ?? "")
    .sort()[0];
  if (!first) throw new Error("no revision block");
  const d = new Date(`${first}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const monday = d.toISOString().slice(0, 10);
  // the Excel fortnight
  const w1 = await w1Of(w, monday);
  const texts = (await sheetsOf((await xlsx(w, w1)).bytes)).worksheets.flatMap(
    cellTexts,
  );
  expect(texts.some((t) => t.includes("Revision and exam practice"))).toBe(
    true,
  );
  // the Teams week
  const body = (await (
    await w.app.request(`/api/export/teams?groupId=13%201&weekOf=${monday}`)
  ).json()) as Json;
  const lines = (body.text as string).split("\n").slice(1);
  expect(lines.some((l) => l.endsWith(": Revision and exam practice"))).toBe(
    true,
  );
  expect(lines.some((l) => l.includes("Spare lesson"))).toBe(false);
  // an unedited spare lesson outside the block is "Exam practice" by her rule: 13 3 on 26 Nov
  const before = (await (
    await w.app.request("/api/export/teams?groupId=13%203&weekOf=2026-11-23")
  ).json()) as Json;
  expect(before.text).toContain("Exam practice");
  expect(before.text).not.toContain("Spare lesson");
  expect(before.text).not.toContain("Revision and exam practice");
});

test("with the exam practice setting off, the export keeps Spare lesson", async () => {
  const w = await world();
  const rule = w.repos.rules.get("ial-business-u4");
  if (!rule) throw new Error("no rule");
  w.repos.rules.save({ ...rule, examPractice: false });
  const before = (await (
    await w.app.request("/api/export/teams?groupId=13%203&weekOf=2026-11-23")
  ).json()) as Json;
  expect(before.text).toContain("Spare lesson");
  expect(before.text).not.toContain("Exam practice");
});
