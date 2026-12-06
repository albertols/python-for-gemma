import { expect, test } from "vitest";
import type { CoverageData } from "../../api/queries.ts";
import {
  evidenceWords,
  FILTERS,
  filterRows,
  stateWords,
  treeOf,
} from "./coverage-model.ts";

type Row = CoverageData["rows"][number];
const row = (over: Partial<Row>): Row => ({
  specPointId: "sp1",
  code: "1.1",
  title: "Demand",
  unitId: "u1",
  level: "core",
  state: "taught",
  linkedItems: [],
  deliveredItems: [],
  basis: [],
  assessedBy: [],
  comingAssessment: null,
  flag: null,
  readFrom: null,
  note: null,
  ...over,
});
const units: CoverageData["units"] = [
  { id: "u1", code: "1", title: "Markets", inScope: true },
  { id: "u2", code: "2", title: "Finance", inScope: false },
];

test("each state is said in words; a note the engine gave is shown as given", () => {
  expect(stateWords(row({ state: "taught" }))).toBe("Taught");
  expect(stateWords(row({ state: "partial" }))).toBe("Partly taught");
  expect(stateWords(row({ state: "not-started" }))).toBe("Not started");
  expect(stateWords(row({ state: "unmapped" }))).toBe(
    "Not linked to a chapter",
  );
  expect(
    stateWords(row({ state: "not-in-scheme", note: "Not in your scheme" })),
  ).toBe("Not in your scheme");
  expect(
    stateWords(
      row({ state: "not-in-scheme", note: "Not in this year's scheme" }),
    ),
  ).toBe("Not in this year's scheme");
  expect(
    stateWords(row({ state: "out-of-scope", note: "HL only (IB H)" })),
  ).toBe("HL only (IB H)");
});

test("the evidence is named in words, in the order the engine gives it", () => {
  expect(
    evidenceWords(
      row({ basis: ["declared", "assumed", "logged", "cover", "homework"] }),
    ),
  ).toBe(
    "the position you entered, assumed from the plan, your check-in answers, taught under cover, set as homework",
  );
  expect(evidenceWords(row({ state: "not-started" }))).toBe("none yet");
  expect(evidenceWords(row({ state: "not-in-scheme" }))).toBeNull();
  expect(evidenceWords(row({ state: "out-of-scope" }))).toBeNull();
});

test("gaps only keeps not started, partly taught and not in the scheme", () => {
  const rows = [
    row({ specPointId: "a", state: "taught" }),
    row({ specPointId: "b", state: "partial" }),
    row({ specPointId: "c", state: "not-started" }),
    row({ specPointId: "d", state: "not-in-scheme" }),
    row({ specPointId: "e", state: "out-of-scope" }),
    row({ specPointId: "f", state: "taught", flag: "taught-never-assessed" }),
  ];
  const ids = (f: (typeof FILTERS)[number]["id"]) =>
    filterRows(rows, f).map((r) => r.specPointId);
  expect(ids("all")).toEqual(["a", "b", "c", "d", "e", "f"]);
  expect(ids("gaps")).toEqual(["b", "c", "d"]);
  expect(ids("flagged")).toEqual(["f"]);
});

test("the tree is units in pack order, each with its rows; a unit out of scope says so", () => {
  const rows = [
    row({ specPointId: "a", unitId: "u2", state: "out-of-scope" }),
    row({ specPointId: "b", unitId: "u1" }),
  ];
  expect(treeOf(units, rows)).toEqual([
    { unit: units[0], rows: [rows[1]] },
    { unit: units[1], rows: [rows[0]] },
  ]);
  // a unit with no row left after a filter is not shown
  expect(treeOf(units, [rows[1] as Row])).toEqual([
    { unit: units[0], rows: [rows[1]] },
  ]);
});
