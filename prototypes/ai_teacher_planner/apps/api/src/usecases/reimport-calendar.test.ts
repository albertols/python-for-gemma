import fs from "node:fs";
import { TEACHER_PRINCIPAL } from "@planner/domain";
import {
  buildSyntheticWorkbook,
  type SyntheticWorkbookOptions,
} from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { fakeGateway, SYNTHETIC_FILE, seededRepos } from "../test-support.ts";
import { importCalendar } from "./import-calendar.ts";
import { applyReimport, previewReimport } from "./reimport-calendar.ts";

const TODAY = "2026-11-20";
const NOW = () => new Date("2026-11-24T10:00:00Z");
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/**
 * The synthetic year, seeded as `state`. The resources folder holds one
 * calendar workbook, which `publish` replaces as the school would. Two files
 * built with the same options in the same second are the same bytes, so a
 * test that needs another file changes something harmless (the AssRep tab).
 */
async function world(state: "m1b" | "m2-planned" = "m1b") {
  const seeded = await seededRepos(state);
  dirs.push(seeded.dataDir);
  const files: Record<string, Uint8Array> = {};
  const deps = {
    gateway: fakeGateway(files),
    repos: seeded.repos,
    packs: seeded.packs,
    now: NOW,
  };
  return {
    ...seeded,
    deps,
    publish: async (options: SyntheticWorkbookOptions = {}) => {
      files[SYNTHETIC_FILE] = await buildSyntheticWorkbook(options);
    },
    importDirect: () => importCalendar(deps),
    preview: () => previewReimport(deps, TEACHER_PRINCIPAL, TODAY),
  };
}

const UNREADABLE = { reportDates: "unreadable" } as const;
const y7Report = (w: Awaited<ReturnType<typeof world>>) => {
  const found = w.repos.calendar
    .windows()
    .find((r) => r.yearGroup === 7 && r.name === "Report 1: Short");
  if (!found) throw new Error("no Year 7 report");
  return found;
};
const y11Evening = (w: Awaited<ReturnType<typeof world>>) => {
  const found = w.repos.calendar
    .evenings()
    .find((e) => e.yearGroup === 11 && e.label === "Parent Meeting");
  if (!found) throw new Error("no Year 11 evening");
  return found;
};

test("importing the very same file again stores nothing, by either route, and the preview says nothing changed", async () => {
  const w = await world("m2-planned");
  await w.publish();
  await w.importDirect();
  const first = w.repos.calendar.latestImport();
  expect(first).not.toBeNull();

  // the direct route: no new import is stored
  await w.importDirect();
  expect(w.repos.calendar.latestImport()?.id).toBe(first?.id);

  const p = await w.preview();
  expect(p).toMatchObject({
    ok: true,
    unchanged: true,
    fileHash: first?.fileHash,
    changes: [],
    newEvents: [],
    schoolChangedDates: [],
    preview: { proposals: [], affected: [] },
  });
  const res = await applyReimport(
    w.deps,
    TEACHER_PRINCIPAL,
    { fileHash: p.fileHash, mode: "apply", accept: [] },
    TODAY,
  );
  expect(res).toEqual({ disruptions: [], corrections: 0, accepted: [] });
  expect(w.repos.calendar.latestImport()?.id).toBe(first?.id);
});

test("another file with the same days is not 'unchanged': it is compared day by day", async () => {
  const w = await world();
  // only the AssRep tab differs from the seeded file
  await w.publish({ assRepMismatchOn: "2026-11-23" });
  const p = await w.preview();
  expect(p.unchanged).toBe(false);
  expect(p.changes).toEqual([]);
});

test("her hand-fixed report and parents' evening dates survive a re-import whose text for them is unchanged", async () => {
  const w = await world();
  await w.publish(UNREADABLE);
  await w.importDirect();
  expect(y7Report(w).dataDeadline).toBeNull();
  expect(y11Evening(w).date).toBeNull();
  // she reads the dates off the school's email and fixes them
  expect(
    w.repos.calendar.setWindowDate(
      y7Report(w).id,
      "dataDeadline",
      "2027-03-12",
    ),
  ).toBe(true);
  expect(w.repos.calendar.setEveningDate(y11Evening(w).id, "2026-10-29")).toBe(
    true,
  );

  // the same text in another file (its AssRep tab differs): the direct route keeps her dates
  await w.publish({ ...UNREADABLE, assRepMismatchOn: "2026-11-23" });
  await w.importDirect();
  expect(y7Report(w).dataDeadline).toBe("2027-03-12");
  expect(y11Evening(w).date).toBe("2026-10-29");

  // and so does the preview and apply route
  await w.publish({ ...UNREADABLE, assRepMismatchOn: "2026-11-30" });
  const p = await w.preview();
  expect(p.unchanged).toBe(false);
  expect(p.schoolChangedDates).toEqual([]);
  await applyReimport(
    w.deps,
    TEACHER_PRINCIPAL,
    { fileHash: p.fileHash, mode: "apply", accept: [] },
    TODAY,
  );
  expect(y7Report(w).dataDeadline).toBe("2027-03-12");
  expect(y11Evening(w).date).toBe("2026-10-29");
});

test("when the school changed the text of a date she fixed, the preview lists it and the school's date is taken", async () => {
  const w = await world();
  await w.publish(UNREADABLE);
  await w.importDirect();
  w.repos.calendar.setWindowDate(y7Report(w).id, "dataDeadline", "2027-03-12");
  w.repos.calendar.setEveningDate(y11Evening(w).id, "2026-10-28");

  // the school now writes readable dates
  await w.publish();
  const p = await w.preview();
  expect(p.schoolChangedDates).toEqual([
    {
      kind: "report-window",
      label: "Year 7 Report 1: Short",
      field: "dataDeadline",
      yours: "2027-03-12",
      raw: "Wednesday 10th March 2027",
      date: "2027-03-10",
    },
    {
      kind: "parents-evening",
      label: "Year 11 Parent Meeting",
      field: "date",
      yours: "2026-10-28",
      raw: "Parent Meeting: Oct 29",
      date: "2026-10-29",
    },
  ]);
  // nothing stored by the preview
  expect(y7Report(w).dataDeadline).toBe("2027-03-12");
  await applyReimport(
    w.deps,
    TEACHER_PRINCIPAL,
    { fileHash: p.fileHash, mode: "apply", accept: [] },
    TODAY,
  );
  expect(y7Report(w).dataDeadline).toBe("2027-03-10");
  expect(y11Evening(w).date).toBe("2026-10-29");
});

test("a date the import read itself is never listed, whatever the school does to its text", async () => {
  const w = await world();
  await w.publish(UNREADABLE);
  const p = await w.preview();
  // the Year 7 date became unreadable, but she never fixed it: no "check it" line
  expect(p.schoolChangedDates).toEqual([]);
});
